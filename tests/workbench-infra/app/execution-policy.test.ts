/**
 * @file 验证工作台执行策略、项目 Skills 继承、自动化令牌与子代理停止权限。
 * @implementation 覆盖项目目录 Skills 继承与陈旧版本拒绝、本地自动化令牌路径边界、native-v1 权威门禁与队列固定，以及手动停止子代理的令牌/配对/归属与幂等校验。
 * @updated 2027-01-02T01:45:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '#server/app.js';
import type { LiveInput } from '#server/modules/runs/runner/agent-runner.js';
import { MessageQueue } from '#server/modules/runs/message-queue.js';
import {
  emptyDraft,
  now,
  type Run,
  type Session,
  type SendSessionMessageResult,
  type SessionMessageQueue,
} from '#shared/types.js';
import type { SkillInheritanceItem } from '#shared/extensions/skill-inheritance.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import {
  externalPluginAutomationTokenHeader,
  externalPluginUpdateAllLocalPath,
} from '#shared/plugins/external-api.js';
import { appClient, fixture, runData, source } from './helpers.js';

test(
  'project directory Skills are discovered via inheritance, reject stale versions, and mount without prompt inlining',
  { skip: process.platform !== 'linux' },
  async () =>
    fixture(async (base, project) => {
      const directory = join(project, '.claude', 'skills', 'fixture-notes');
      await mkdir(directory, { recursive: true });
      await writeFile(
        join(directory, 'SKILL.md'),
        '---\ndescription: Scope fixture\n---\nPROJECT_FIXTURE_INSTRUCTIONS',
      );
      const pairing = 'paired-project-skill-fixture';
      const captured: { executor: Run['executor']; input: string; skillIds: string[] }[] = [];
      const app = await createApp({
        root: source,
        data: join(base, 'data'),
        nativeExecution: true,
        desktopPairing: pairing,
        runnerFactory: (store) => ({
          start(run, input, _mcp, skills) {
            captured.push({
              executor: run.executor,
              input,
              skillIds: skills?.map(({ id }) => id) ?? [],
            });
            store.update('runs', run.id, { status: 'completed', endedAt: now() });
          },
          stop() {},
          async shutdown() {},
        }),
      });
      try {
        const { request } = await appClient(app, pairing);
        const { project: bound } = await request<{ project: { id: string } }>(
          '/api/projects',
          'POST',
          { path: project },
          201,
        );
        const { session } = await request<{ session: Session }>(
          '/api/sessions',
          'POST',
          { projectId: bound.id },
          201,
        );
        const scope = `/api/skill-inheritance?sessionId=${session.id}`;
        const read = async (suffix: string) =>
          (
            await request<{
              items: SkillInheritanceItem[];
            }>(scope + suffix)
          ).items.find(({ source: itemSource }) => itemSource === 'workspace');
        let workspaceSkillId = '';
        let workspaceSkillVersion = 0;
        for (const suffix of ['', '&automatic=1', '&native=1']) {
          const item = await read(suffix);
          assert.ok(item, `Expected workspace skill for suffix "${suffix}"`);
          assert.equal(item.name, 'fixture-notes');
          workspaceSkillId = item.id;
          workspaceSkillVersion = item.version;
        }
        await request(scope + '&automatic=1&native=1', 'GET', undefined, 400);
        // A stale draft selection with an outdated version must be rejected with 409.
        const stale = {
          id: workspaceSkillId,
          version: workspaceSkillVersion + 1,
        };
        const requestMessage = (policy: object, selected: boolean) =>
          request(
            `/api/sessions/${session.id}/messages`,
            'POST',
            {
              text: 'Use available Skills if needed',
              mode: 'edit',
              idempotencyKey: randomUUID(),
              extensionSelections: selected ? [stale] : [],
              ...policy,
            },
            selected ? 409 : 202,
          );
        for (const policy of [
          {},
          { approvalMode: 'automatic' },
          { executionPreference: 'native-v1' },
        ]) {
          await requestMessage(policy, true);
          await requestMessage(policy, false);
        }
        assert.deepEqual(
          captured.map(({ executor }) => executor),
          ['project-v1', 'project-v1', 'native-v1'],
        );
        assert.ok(
          captured.every(
            ({ input, skillIds }) =>
              !input.includes('PROJECT_FIXTURE_INSTRUCTIONS') &&
              skillIds.includes(workspaceSkillId),
          ),
        );
      } finally {
        await app.close();
      }
    }),
);

test('local automation token only opens the plugin update path without desktop pairing', async () =>
  fixture(async (base) => {
    const token = 'a'.repeat(64);
    const app = await createApp({
      root: source,
      data: join(base, 'data'),
      desktopPairing: 'automation-fixture',
      automationToken: token,
    });
    try {
      const { url } = await appClient(app, 'automation-fixture');
      const call = (headers: Record<string, string>) =>
        fetch(url + externalPluginUpdateAllLocalPath, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: '{}',
        });
      assert.equal((await call({})).status, 403);
      assert.equal(
        (
          await call({
            [externalPluginAutomationTokenHeader]: token,
            origin: 'http://evil.example',
          })
        ).status,
        403,
      );
      assert.equal(
        (await call({ [externalPluginAutomationTokenHeader]: 'b'.repeat(64) })).status,
        403,
      );
      const updated = await call({ [externalPluginAutomationTokenHeader]: token });
      assert.equal(updated.status, 200);
      const body = (await updated.json()) as { total: number; failedCount: number };
      assert.equal(body.total, 0);
      assert.equal(body.failedCount, 0);
      const otherPath = await fetch(url + '/api/plugins/external/preview', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [externalPluginAutomationTokenHeader]: token,
        },
        body: JSON.stringify({ source: 'local:/tmp/atelier-fixture-plugin' }),
      });
      assert.equal(otherPath.status, 403);
    } finally {
      await app.close();
    }
  }));

for (const settings of [
  {
    nativeExecution: true,
    desktopPairing: 'paired-fixture',
    enabled: process.platform === 'linux',
  },
  { nativeExecution: true, desktopPairing: undefined, enabled: false },
  { nativeExecution: false, desktopPairing: 'paired-fixture', enabled: false },
]) {
  test(`native execution is authoritative with enabled=${settings.nativeExecution} paired=${Boolean(settings.desktopPairing)}`, async () =>
    fixture(async (base, project) => {
      const app = await createApp({
        root: source,
        data: join(base, 'data'),
        ...settings,
        runnerFactory: (store) => ({
          start(run) {
            store.update('runs', run.id, { status: 'stopped', endedAt: now() });
          },
          stop() {},
          async shutdown() {},
        }),
      });
      try {
        const { request, boot, url, headers } = await appClient(app, settings.desktopPairing);
        assert.equal(boot.capabilities.nativeExecution, settings.enabled);
        if (settings.desktopPairing) {
          const unpaired = await fetch(url + '/api/sessions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-atelier-token': boot.csrfToken },
            body: JSON.stringify({ nativeExecution: true }),
          });
          assert.equal(unpaired.status, 403);
          assert.equal(
            ((await unpaired.json()) as { error: { code: string } }).error.code,
            'DESKTOP_PAIRING_REQUIRED',
          );
          assert.equal(headers[desktopPairingHeader], settings.desktopPairing);
        }
        const { project: bound } = await request<{ project: { id: string } }>(
          '/api/projects',
          'POST',
          { path: project },
          201,
        );
        const { session } = await request<{ session: Session }>(
          '/api/sessions',
          'POST',
          { projectId: bound.id },
          201,
        );
        assert.equal(session.draft.mode, settings.enabled ? 'edit' : 'readonly');
        assert.equal(session.draft.executionPreference, settings.enabled ? 'native-v1' : undefined);
        const route = `/api/sessions/${session.id}/messages`;
        const native = {
          text: 'local task',
          mode: 'edit',
          executionPreference: 'native-v1',
          idempotencyKey: randomUUID(),
        };
        if (!settings.enabled) {
          await request(route, 'POST', native, 403);
          await request(
            `/api/sessions/${session.id}`,
            'PATCH',
            { draft: { ...session.draft, mode: 'edit', executionPreference: 'native-v1' } },
            403,
          );
        } else {
          const first = await request<{ run: Run }>(route, 'POST', native, 202);
          assert.equal(first.run.executor, 'native-v1');
          assert.equal(
            (await request<{ run: Run }>(route, 'POST', native, 202)).run.id,
            first.run.id,
          );
          await request(route, 'POST', { ...native, executionPreference: 'project-v1' }, 409);
          for (const invalid of [{ mode: 'readonly' }, { approvalMode: 'automatic' }])
            await request(
              route,
              'POST',
              { ...native, ...invalid, idempotencyKey: randomUUID() },
              400,
            );
          const retried = await request<{ run: Run }>(
            `/api/runs/${first.run.id}/retry`,
            'POST',
            { idempotencyKey: randomUUID() },
            202,
          );
          assert.equal(retried.run.mode, 'readonly');
          assert.equal(retried.run.executor, 'project-v1');
          assert.equal(
            app.store.get('sessions', session.id).draft.executionPreference,
            'native-v1',
          );
        }
        for (const explicit of [
          { mode: 'readonly' },
          { mode: 'edit' },
          { mode: 'edit', approvalMode: 'automatic' },
          {
            mode: 'edit',
            executionPreference: 'project-v1',
            executor: 'native-v1',
            nativeExecution: true,
          },
        ]) {
          const { run } = await request<{ run: Run }>(
            route,
            'POST',
            { text: 'explicit policy', ...explicit, idempotencyKey: randomUUID() },
            202,
          );
          assert.equal(run.executor, 'project-v1');
          assert.equal(run.mode, explicit.mode);
        }
        if (settings.enabled) {
          // A lost draft PATCH must not preserve a previous automatic choice after an explicit send.
          for (const preference of ['native-v1', 'project-v1'] as const) {
            app.store.update('sessions', session.id, {
              draft: { ...emptyDraft(), mode: 'edit', approvalMode: 'automatic' },
            });
            await request(
              route,
              'POST',
              { ...native, executionPreference: preference, idempotencyKey: randomUUID() },
              202,
            );
            const saved = app.store.get('sessions', session.id).draft;
            assert.equal(saved.mode, 'edit');
            assert.equal(saved.approvalMode, undefined);
            assert.equal(saved.executionPreference, preference);
          }
          const { agent } = await request<{ agent: { revisionId: string } }>(
            `/api/projects/${bound.id}/agents`,
            'POST',
            {
              name: 'Restricted fixture',
              description: 'fixture',
              instructions: 'Only read the project.',
              starters: [],
              mode: 'readonly',
              capabilities: ['read'],
              skills: [],
              mcp: [],
            },
            201,
          );
          const boundSession = await request<{ session: Session }>(
            '/api/sessions',
            'POST',
            {
              projectId: bound.id,
              agentRevisionId: agent.revisionId,
            },
            201,
          );
          assert.equal(boundSession.session.draft.executionPreference, undefined);
          assert.equal(boundSession.session.draft.mode, 'readonly');
          await request(
            `/api/sessions/${boundSession.session.id}/messages`,
            'POST',
            { ...native, idempotencyKey: randomUUID() },
            403,
          );
          // An old or forked session can opt in only through an explicit saved choice.
          app.store.update('sessions', session.id, {
            draft: emptyDraft(),
            fork: {
              sourceSessionId: randomUUID(),
              sourceMessageId: randomUUID(),
              sourceTitle: 'fixture origin',
            },
          });
          const nativeDraft = { ...emptyDraft(), mode: 'edit', executionPreference: 'native-v1' };
          await request(`/api/sessions/${session.id}`, 'PATCH', { draft: nativeDraft });
          assert.equal(
            app.store.get('sessions', session.id).draft.executionPreference,
            'native-v1',
          );
          await request(`/api/sessions/${session.id}`, 'PATCH', {
            draft: { ...emptyDraft(), mode: 'edit', executionPreference: 'project-v1' },
          });
          assert.equal(
            app.store.get('sessions', session.id).draft.executionPreference,
            'project-v1',
          );
          app.store.update('sessions', session.id, { agentRevisionId: randomUUID() });
          await request(route, 'POST', { ...native, idempotencyKey: randomUUID() }, 403);
          await request(`/api/sessions/${session.id}`, 'PATCH', { draft: nativeDraft }, 403);
        }
      } finally {
        await app.close();
      }
    }));
}

test('native executor is pinned across queued turns, live dispatch and reopening; missing intent stays project', async () =>
  fixture(async (base, project) => {
    const starts: Run[] = [];
    let live: LiveInput | undefined;
    let inputSlotReady = false;
    const pairing = 'queue-fixture';
    const launch = async () => {
      const app = await createApp({
        root: source,
        data: join(base, 'data'),
        desktopPairing: pairing,
        nativeExecution: true,
        runnerFactory: (store) => ({
          start(run) {
            starts.push(run);
            store.update('runs', run.id, { status: 'running', startedAt: now() });
          },
          insert(_id, input) {
            live = input;
          },
          hasLiveInputSlot: () => inputSlotReady,
          stop(id) {
            store.update('runs', id, { status: 'stopped', endedAt: now() });
          },
          async shutdown() {},
        }),
      });
      return { app, ...(await appClient(app, pairing)) };
    };
    let running = await launch();
    try {
      const { project: bound } = await running.request<{ project: { id: string } }>(
        '/api/projects',
        'POST',
        { path: project },
        201,
      );
      const { session } = await running.request<{ session: Session }>(
        '/api/sessions',
        'POST',
        { projectId: bound.id },
        201,
      );
      const path = `/api/sessions/${session.id}`;
      const send = (text: string, executor: 'native-v1' | 'project-v1') => ({
        text,
        mode: 'edit',
        executionPreference: executor,
        idempotencyKey: randomUUID(),
      });
      const firstBody = send('native first', 'native-v1');
      const first = await running.request<{ run: Run }>(path + '/messages', 'POST', firstBody, 202);
      assert.equal(first.run.executor, 'native-v1');
      const controlled = await running.request<SendSessionMessageResult>(
        path + '/messages',
        'POST',
        send('controlled queued', 'project-v1'),
        202,
      );
      const nativeBody = send('native queued', 'native-v1');
      const native = await running.request<SendSessionMessageResult>(
        path + '/messages',
        'POST',
        nativeBody,
        202,
      );
      assert.ok(controlled.queuedMessage && native.queuedMessage);
      assert.equal(native.queuedMessage.insertion, undefined);
      await running.request(
        `${path}/message-queue/${native.queuedMessage.id}/insert`,
        'POST',
        { runId: first.run.id, mode: 'live' },
        409,
      );
      assert.equal(Boolean(live), false);
      inputSlotReady = true;
      const snapshot = await running.request<{ messageQueue: SessionMessageQueue }>(path);
      assert.equal(
        snapshot.messageQueue.items.find((item) => item.id === controlled.queuedMessage?.id)
          ?.insertion,
        'priority',
      );
      assert.equal(
        snapshot.messageQueue.items.find((item) => item.id === native.queuedMessage?.id)?.insertion,
        'live',
      );
      await running.request(
        `${path}/message-queue/${controlled.queuedMessage.id}/insert`,
        'POST',
        { runId: first.run.id, mode: 'live' },
        409,
      );
      await running.request(`${path}/message-queue/${native.queuedMessage.id}/insert`, 'POST', {
        runId: first.run.id,
        mode: 'live',
      });
      assert.ok(live);
      assert.equal(live.canDispatch?.(), true);
      running.app.store.update('runs', first.run.id, { executor: 'project-v1' });
      assert.equal(live.canDispatch?.(), false);
      running.app.store.update('runs', first.run.id, { executor: 'native-v1' });
      live.released();
      // Build a historical intent using the exact old scope, without either new field.
      const queue = new MessageQueue(running.app.store);
      const pending = queue.pending(session.id, controlled.queuedMessage.id);
      assert.ok(pending);
      const oldIntent = pending.intent as {
        request: Record<string, unknown>;
        scope: string;
        model: string;
      };
      const { executionPreference: _preference, ...oldRequest } = oldIntent.request;
      const legacy = queue.enqueue(
        session.id,
        `${session.id}:${randomUUID()}`,
        'legacy-hash',
        { text: 'legacy queued' },
        {
          request: { ...oldRequest, text: 'legacy queued', idempotencyKey: randomUUID() },
          model: oldIntent.model,
          scope: oldIntent.scope,
        },
      );
      await running.request(path, 'PATCH', {
        draft: { ...session.draft, executionPreference: 'native-v1' },
      });
      await running.app.close();
      running = await launch();
      assert.equal(running.app.store.get('runs', first.run.id).executor, 'native-v1');
      assert.equal(
        running.app.store.get('sessions', session.id).draft.executionPreference,
        'native-v1',
      );
      assert.equal(
        (await running.request<{ run: Run }>(path + '/messages', 'POST', firstBody, 202)).run.id,
        first.run.id,
      );
      const finish = (id: string) => {
        running.app.store.update('runs', id, { status: 'completed', endedAt: now() });
        running.app.store.event(id, session.id, 'run.finished', {});
      };
      await running.request(`${path}/message-queue/resume`, 'POST', {});
      const awaitStarts = async (count: number) => {
        const end = Date.now() + 10_000;
        while (starts.length < count) {
          assert.ok(Date.now() < end);
          await delay(10);
        }
      };
      await awaitStarts(2);
      const second = starts[1];
      assert.ok(second);
      assert.equal(second.executor, 'project-v1');
      finish(second.id);
      await awaitStarts(3);
      const third = starts[2];
      assert.ok(third);
      assert.equal(third.executor, 'native-v1');
      finish(third.id);
      await awaitStarts(4);
      const fourth = starts[3];
      assert.ok(fourth);
      assert.equal(fourth.executor, 'project-v1');
      assert.equal(fourth.prompt, legacy.text);
      assert.equal(
        (
          await running.request<SendSessionMessageResult>(
            path + '/messages',
            'POST',
            nativeBody,
            202,
          )
        ).run?.id,
        third.id,
      );
    } finally {
      await running.app.close();
    }
  }));

test('manual subtask stop checks token, pairing and ownership and remains idempotent after completion', async () =>
  fixture(async (base, project) => {
    const stopped: string[] = [];
    const app = await createApp({
      root: source,
      data: join(base, 'data'),
      desktopPairing: 'stop-fixture',
      runnerFactory: (store) => ({
        start(run) {
          store.update('runs', run.id, { status: 'running' });
        },
        stop() {},
        async stopSubagent(runId, id) {
          stopped.push(id);
          store.finishSubagent(id, runId, 'stopped', '用户停止');
        },
        async shutdown() {},
      }),
    });
    try {
      const { request, url, headers } = await appClient(app, 'stop-fixture');
      const { project: bound } = await request<{ project: { id: string } }>(
        '/api/projects',
        'POST',
        { path: project },
        201,
      );
      const { session } = await request<{ session: Session }>(
        '/api/sessions',
        'POST',
        { projectId: bound.id },
        201,
      );
      const { run } = await request<{ run: Run }>(
        `/api/sessions/${session.id}/messages`,
        'POST',
        { text: 'task', idempotencyKey: randomUUID() },
        202,
      );
      const child = (id: string, runId = run.id, sessionId = session.id) => ({
        id,
        runId,
        sessionId,
        title: id,
        kind: 'worker' as const,
        status: 'running' as const,
        summary: null,
        startedAt: now(),
        endedAt: null,
      });
      app.store.startSubagent(child('worker'));
      app.store.startSubagent(child('peer'));
      const foreignRun = { ...runData(session.id, bound.id), mode: 'readonly' as const };
      app.store.put('runs', foreignRun);
      app.store.startSubagent(child('foreign', foreignRun.id));
      const route = `/api/runs/${run.id}/subagents/worker/stop`;
      const { 'x-atelier-token': _token, ...missingToken } = headers;
      assert.equal(
        (await fetch(url + route, { method: 'POST', headers: missingToken, body: '{}' })).status,
        403,
      );
      const { [desktopPairingHeader]: _pairing, ...missingPair } = headers;
      assert.equal(
        (await fetch(url + route, { method: 'POST', headers: missingPair, body: '{}' })).status,
        403,
      );
      await request(`/api/runs/${run.id}/subagents/foreign/stop`, 'POST', {}, 404);
      await request(route, 'POST', { runId: foreignRun.id }, 400);
      await request(route, 'POST', {});
      await request(route, 'POST', {});
      assert.deepEqual(stopped, ['worker']);
      const work = app.store.sessionSnapshots.read(session.id).subagents;
      assert.equal(work.find((item) => item.id === 'worker')?.status, 'stopped');
      assert.equal(work.find((item) => item.id === 'peer')?.status, 'running');
      assert.equal(app.store.get('runs', run.id).status, 'running');
      app.store.update('runs', run.id, { status: 'completed' });
      await request(`/api/runs/${run.id}/subagents/peer/stop`, 'POST', {}, 409);
    } finally {
      await app.close();
    }
  }));
