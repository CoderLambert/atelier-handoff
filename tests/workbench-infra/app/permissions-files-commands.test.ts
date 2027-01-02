/**
 * @file 验证审批权限机制、崩溃恢复、文件边界安全与隔离命令执行。
 * @implementation 覆盖自动审批与跨项目 MCP 手动门禁、一次性自动化运行幂等、基线变更/超时/重复决策/取消竞争、重启恢复、BOM/换行字节级预览、路径穿越与符号链接防护及隔离命令取消。
 * @updated 2027-01-01T22:50:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { applyPatch } from 'diff';
import { createApp } from '#server/app.js';
import { Store } from '#server/store.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { applyText, readProjectText, textDiff } from '#server/infra/attachments/files.js';
import { commandsAvailable, runCommand } from '#server/infra/tools/commands.js';
import { emptyDraft, now } from '#shared/types.js';
import { fixture, runData, source } from './helpers.js';

test('automatic approval resolves all operation kinds without waiting and still checks the file baseline and cancellation', async () =>
  fixture(async (base, project) => {
    const store = new Store(join(base, 'data'));
    const service = new PermissionService(store);
    const run = store.put('runs', { ...runData(), approvalMode: 'automatic' });
    const request = (
      operation: Omit<Parameters<PermissionService['request']>[2], 'toolCallId'>,
      signal: AbortSignal,
    ) => {
      const tool = store.put('tools', {
        id: randomUUID(),
        runId: run.id,
        sessionId: run.sessionId,
        name: operation.kind,
        inputSummary: '',
        output: '',
        status: 'running',
        startedAt: now(),
        endedAt: null,
      });
      return service.request(run, project, { ...operation, toolCallId: tool.id }, signal);
    };
    try {
      const signal = new AbortController().signal;
      for (const kind of ['command', 'mcp', 'browser'] as const) {
        const decision = await request({ kind, command: 'fixture', reason: 'test' }, signal);
        assert.equal(decision.status, 'allowed');
        assert.equal(decision.decisionSource, 'automatic');
      }
      for (const kind of ['write', 'edit', 'delete'] as const) {
        const decision = await request(
          {
            kind,
            path: 'note.txt',
            before: 'ORIGINAL\n',
            after: kind === 'delete' ? null : 'new',
            reason: 'test',
          },
          signal,
        );
        assert.equal(decision.status, 'allowed');
        assert.equal(decision.decisionSource, 'automatic');
      }
      await assert.rejects(
        request(
          { kind: 'edit', path: 'note.txt', before: 'STALE', after: 'new', reason: 'test' },
          signal,
        ),
        { code: 'OPERATION_CHANGED' },
      );
      const controller = new AbortController();
      const pending = request(
        { kind: 'delete', path: 'note.txt', before: 'ORIGINAL\n', reason: 'test' },
        controller.signal,
      );
      controller.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      assert.equal(store.get('runs', run.id).status, 'running');
      assert.equal(
        store.list('permissions').filter(({ status }) => status === 'allowed').length,
        6,
      );
      assert.equal(store.list('permissions').filter(({ status }) => status === 'denied').length, 1);
      const { events } = store.runHistory(run.id);
      assert.equal(events.length, 7);
      assert.ok(
        events.every(
          (event) =>
            event.type === 'permission.resolved' && event.payload.decisionSource === 'automatic',
        ),
      );
    } finally {
      service.cancelRun(run.id);
      store.close();
    }
  }));

test('a cross-project MCP approval cannot be decided by automatic mode', async () =>
  fixture(async (base, project) => {
    const store = new Store(join(base, 'data'));
    const service = new PermissionService(store);
    const run = store.put('runs', { ...runData(), approvalMode: 'automatic' });
    const tool = store.put('tools', {
      id: randomUUID(),
      runId: run.id,
      sessionId: run.sessionId,
      name: 'shared-mcp',
      inputSummary: '',
      output: '',
      status: 'running',
      startedAt: now(),
      endedAt: null,
    });
    try {
      const pending = service.request(
        run,
        project,
        {
          toolCallId: tool.id,
          kind: 'mcp',
          command: 'fixture',
          reason: 'test',
          requireManual: true,
        },
        AbortSignal.timeout(2000),
      );
      const [permission] = store.list('permissions');
      assert.ok(permission);
      assert.equal(permission.status, 'pending');
      assert.equal(store.get('runs', run.id).status, 'awaiting_permission');
      await service.decide(permission.id, 'allow', permission.version);
      const result = await pending;
      assert.equal(result.status, 'allowed');
      assert.notEqual(result.decisionSource, 'automatic');
    } finally {
      service.cancelRun(run.id);
      store.close();
    }
  }));

test('automation is explicit for one edit run, participates in idempotency, and does not survive retry', async () =>
  fixture(async (base, project) => {
    const app = await createApp({
      root: source,
      data: join(base, 'data'),
      runnerFactory: (store) => ({
        start(run) {
          store.update('runs', run.id, { status: 'stopped', endedAt: now() });
        },
        stop() {},
        async shutdown() {},
      }),
    });
    try {
      await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
      const address = app.server.address();
      assert.ok(address && typeof address === 'object');
      const url = `http://127.0.0.1:${address.port}`;
      const boot = await fetch(url + '/api/bootstrap').then((res) => res.json());
      const post = async (path: string, body: unknown, expected: number, method = 'POST') => {
        const res = await fetch(url + path, {
          method,
          headers: { 'content-type': 'application/json', 'x-atelier-token': boot.csrfToken },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        assert.equal(res.status, expected, JSON.stringify(data));
        return data;
      };
      const { project: bound } = await post('/api/projects', { path: project }, 201);
      const { session } = await post('/api/sessions', { projectId: bound.id }, 201);
      const route = `/api/sessions/${session.id}/messages`;
      const message = {
        text: 'fixture',
        mode: 'edit',
        approvalMode: 'automatic',
        maxSearchChargeFen: 500,
        idempotencyKey: randomUUID(),
      };
      const { run } = await post(route, message, 202);
      assert.equal(run.approvalMode, 'automatic');
      assert.equal(run.maxSearchChargeFen, 500);
      assert.equal(app.store.get('sessions', session.id).draft.mode, 'readonly');
      assert.equal((await post(route, message, 202)).run.id, run.id);
      assert.equal(
        (await post(route, { ...message, maxSearchChargeFen: 501 }, 409)).error.code,
        'IDEMPOTENCY_CONFLICT',
      );
      assert.equal(
        (await post(route, { ...message, mode: 'readonly', idempotencyKey: randomUUID() }, 400))
          .error.code,
        'AUTOMATION_MODE_INVALID',
      );
      const sessionRoute = `/api/sessions/${session.id}`;
      const automaticDraft = { ...session.draft, mode: 'edit', approvalMode: 'automatic' };
      await post(sessionRoute, { draft: automaticDraft }, 200, 'PATCH');
      await post(route, { ...message, idempotencyKey: randomUUID() }, 202);
      assert.equal(app.store.get('sessions', session.id).draft.approvalMode, 'automatic');
      const { run: retry } = await post(
        `/api/runs/${run.id}/retry`,
        { idempotencyKey: randomUUID() },
        202,
      );
      assert.equal(retry.mode, 'readonly');
      assert.equal(retry.approvalMode, undefined);
      assert.equal(retry.maxSearchChargeFen, undefined);
      const savedDraft = app.store.get('sessions', session.id).draft;
      assert.equal(savedDraft.mode, 'edit');
      assert.equal(savedDraft.approvalMode, 'automatic');
      await post(sessionRoute, { draft: { ...session.draft, mode: 'edit' } }, 200, 'PATCH');
      assert.equal(app.store.get('sessions', session.id).draft.approvalMode, undefined);
    } finally {
      await app.close();
    }
  }));

test('permission expiry during the file baseline check prevents approval', async () =>
  fixture(async (base, project) => {
    const store = new Store(join(base, 'data'));
    const service = new PermissionService(store);
    const run = runData();
    store.put('runs', run);
    store.put('tools', {
      id: run.id,
      runId: run.id,
      sessionId: run.sessionId,
      name: 'edit_file',
      inputSummary: '',
      status: 'running',
      output: '',
      startedAt: now(),
      endedAt: null,
    });
    try {
      const request = service.request(
        run,
        project,
        {
          toolCallId: run.id,
          kind: 'edit',
          path: 'note.txt',
          before: 'ORIGINAL\n',
          after: 'APPROVED\n',
          reason: 'fixture',
        },
        new AbortController().signal,
      );
      const rejected = assert.rejects(request, { code: 'PERMISSION_DENIED' });
      const permission = store.list('permissions')[0];
      assert.ok(permission);
      const decision = service.decide(permission.id, 'allow', permission.version);
      store.update('permissions', permission.id, { expiresAt: new Date(0).toISOString() });
      await assert.rejects(decision, { code: 'PERMISSION_EXPIRED' });
      await rejected;
      const expired = store.get('permissions', permission.id);
      assert.equal(expired.status, 'expired');
      assert.equal(expired.reason, 'fixture');
      assert.match(expired.resolutionReason ?? '', /超时/);
      assert.equal(await readFile(join(project, 'note.txt'), 'utf8'), 'ORIGINAL\n');
    } finally {
      service.cancelRun(run.id);
      store.close();
    }
  }));

test('approval baseline change, duplicate decisions and cancel race cannot apply stale writes', async () =>
  fixture(async (base, project) => {
    const store = new Store(join(base, 'data'));
    const service = new PermissionService(store, 1000);
    const prepare = () => {
      const run = runData();
      store.put('runs', run);
      store.put('tools', {
        id: run.id,
        runId: run.id,
        sessionId: run.sessionId,
        name: 'edit_file',
        inputSummary: '',
        status: 'running',
        output: '',
        startedAt: now(),
        endedAt: null,
      });
      return run;
    };
    try {
      let run = prepare();
      let controller = new AbortController();
      let pending = service.request(
        run,
        project,
        {
          toolCallId: run.id,
          kind: 'edit',
          path: 'note.txt',
          before: 'ORIGINAL\n',
          after: 'APPROVED\n',
          reason: 'test',
        },
        controller.signal,
      );
      const rejected = assert.rejects(pending, /拒绝/);
      const permission = store.list('permissions').find((p) => p.runId === run.id);
      assert.ok(permission);
      await writeFile(join(project, 'note.txt'), 'EXTERNAL CHANGE\n');
      await assert.rejects(
        service.decide(permission.id, 'allow', permission.version),
        /文件内容已变化/,
      );
      await rejected;
      assert.equal(await readFile(join(project, 'note.txt'), 'utf8'), 'EXTERNAL CHANGE\n');
      await writeFile(join(project, 'note.txt'), 'ORIGINAL\n');
      run = prepare();
      controller = new AbortController();
      pending = service.request(
        run,
        project,
        {
          toolCallId: run.id,
          kind: 'edit',
          path: 'note.txt',
          before: 'ORIGINAL\n',
          after: 'APPROVED\n',
          reason: 'test',
        },
        controller.signal,
      );
      const p2 = store.list('permissions').find((p) => p.runId === run.id);
      assert.ok(p2);
      const results = await Promise.all([
        service.decide(p2.id, 'allow', p2.version),
        service.decide(p2.id, 'allow', p2.version),
      ]);
      assert.ok(results.every((p) => p.status === 'allowed'));
      await pending;
      await applyText(project, 'note.txt', 'ORIGINAL\n', 'APPROVED\n', controller.signal);
      await assert.rejects(
        applyText(project, 'note.txt', 'ORIGINAL\n', 'APPROVED\n', controller.signal),
        /变化/,
      );
      run = prepare();
      controller = new AbortController();
      pending = service.request(
        run,
        project,
        {
          toolCallId: run.id,
          kind: 'delete',
          path: 'note.txt',
          before: 'APPROVED\n',
          after: null,
          reason: 'test',
        },
        controller.signal,
      );
      const canceled = assert.rejects(pending);
      const p3 = store.list('permissions').find((p) => p.runId === run.id);
      assert.ok(p3);
      store.update('runs', run.id, { status: 'stopping' });
      controller.abort();
      await canceled;
      await assert.rejects(service.decide(p3.id, 'allow', p3.version), /取消|过期/);
      assert.equal(await readFile(join(project, 'note.txt'), 'utf8'), 'APPROVED\n');
    } finally {
      store.close();
    }
  }));

test('restart persists distinct runs and invalidates ordinary pending approvals', async () =>
  fixture(async (base) => {
    const directory = join(base, 'data');
    let store = new Store(directory);
    const run = runData();
    store.put('sessions', {
      id: run.sessionId,
      projectId: run.projectId,
      title: 'Recovered session',
      status: 'active',
      sdkSessionId: randomUUID(),
      sdkConfigKey: 'before-crash',
      createdAt: now(),
      updatedAt: now(),
      draft: emptyDraft(),
    });
    store.put('runs', run);
    store.put('messages', {
      id: 'message',
      sessionId: run.sessionId,
      runId: run.id,
      role: 'user',
      text: 'preserved',
      createdAt: now(),
    });
    store.put('permissions', {
      id: 'permission',
      runId: run.id,
      sessionId: run.sessionId,
      toolCallId: 'tool',
      kind: 'write',
      path: 'note.txt',
      command: null,
      before: null,
      after: 'test',
      diff: 'test',
      baseFingerprint: null,
      version: randomUUID(),
      status: 'pending',
      createdAt: now(),
      expiresAt: now(),
      reason: 'test',
    });
    store.event(run.id, run.sessionId, 'run.created', {});
    const cursor = store.cursor();
    store.close();
    store = new Store(directory);
    store.recover();
    try {
      assert.equal(store.get('runs', run.id).status, 'interrupted');
      assert.equal(store.get('permissions', 'permission').status, 'canceled');
      assert.equal(store.get('messages', 'message').text, 'preserved');
      assert.ok(store.cursor() > cursor);
    } finally {
      store.close();
    }
  }));

test('approval preview describes exactly the bytes applied, including BOM and final newline', async () =>
  fixture(async (_base, project) => {
    const before = '﻿first\r\nline\r\nlast\r\n';
    const after = '﻿first\r\nchanged\r\nlast';
    const file = join(project, 'note.txt');
    await writeFile(file, before);
    assert.equal(await readProjectText(project, 'note.txt'), before);
    const patch = textDiff('note.txt', before, after);
    assert.match(patch, /@@/);
    assert.equal(applyPatch(before, patch), after);
    assert.equal(applyPatch('', textDiff('new.md', null, 'new')), 'new');
    assert.equal(applyPatch('old\n', textDiff('old.md', 'old\n', null)), '');
    const signal = new AbortController().signal;
    await applyText(project, 'note.txt', before, after, signal);
    assert.deepEqual(await readFile(file), Buffer.from(after));
    const results = await Promise.allSettled(
      ['alpha', 'beta'].map((text) => applyText(project, 'shared.txt', null, text, signal)),
    );
    assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(
      await readFile(join(project, 'shared.txt'), 'utf8'),
      results[0]?.status === 'fulfilled' ? 'alpha' : 'beta',
    );
  }));

test('project file access rejects traversal, symlinks and private files; create/delete stay inside project', async () =>
  fixture(async (base, project) => {
    const outside = join(base, 'outside.txt');
    await writeFile(outside, 'outside');
    await symlink(outside, join(project, 'escape.txt'));
    await writeFile(join(project, '.env'), 'SECRET');
    for (const value of ['../outside.txt', outside, 'escape.txt', '.env'])
      await assert.rejects(readProjectText(project, value));
    const signal = new AbortController().signal;
    await applyText(project, 'docs/new.md', null, 'document', signal);
    assert.equal(await readFile(join(project, 'docs/new.md'), 'utf8'), 'document');
    await applyText(project, 'docs/new.md', 'document', null, signal);
    await assert.rejects(readFile(join(project, 'docs/new.md')));
    assert.equal(await readFile(outside, 'utf8'), 'outside');
  }));

test('isolated commands execute and abort without writing a late side-effect', async (t) =>
  fixture(async (_base, project) => {
    if (!commandsAvailable()) {
      t.skip('bubblewrap is unavailable on this machine');
      return;
    }
    const result = await runCommand(
      project,
      'node -e "process.stdout.write(process.cwd())"',
      new AbortController().signal,
    );
    assert.equal(result.code, 0);
    assert.equal(result.output, '/workspace');
    const oldSecret = process.env.ATELIER_TEST_SECRET;
    process.env.ATELIER_TEST_SECRET = 'synthetic-command-boundary-marker';
    try {
      const environment = await runCommand(
        project,
        `node -e 'let inherited = !!process.env.ATELIER_TEST_SECRET; try { inherited ||= require("node:fs").readFileSync("/proc/1/environ", "utf8").includes("ATELIER_TEST_SECRET="); } catch {} process.stdout.write(inherited ? "leaked" : "clean")'`,
        new AbortController().signal,
      );
      assert.equal(environment.code, 0);
      assert.equal(environment.output, 'clean');
    } finally {
      if (oldSecret === undefined) delete process.env.ATELIER_TEST_SECRET;
      else process.env.ATELIER_TEST_SECRET = oldSecret;
    }
    const controller = new AbortController();
    const work = runCommand(
      project,
      'printf started > heartbeat.txt; sleep 20; printf late > after.txt',
      controller.signal,
    );
    const rejected = assert.rejects(work, /停止/);
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      try {
        if ((await readFile(join(project, 'heartbeat.txt'), 'utf8')) === 'started') break;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(await readFile(join(project, 'heartbeat.txt'), 'utf8'), 'started');
    controller.abort();
    await rejected;
    await assert.rejects(readFile(join(project, 'after.txt')));
  }));
