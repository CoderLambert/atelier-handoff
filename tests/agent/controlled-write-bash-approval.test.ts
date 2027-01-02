/**
 * @file 验证 Phase 2 受控原生 Write/Edit/Bash 经 canUseTool + PermissionService 统一审批闭环。
 * @implementation 覆盖输入校验、Edit 差异预览与歧义预检、基线漂移拦截、只读/写 Bash 强制审批、delete_file 保留、preset 统一及真实 SDK 0.3.332 端到端链路。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { nativeSdkOptions } from '../../server/infra/agent/native-harness.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { systemPromptForRun } from '../../server/modules/runs/run-execution-scope.js';
import {
  createControlledCanUseTool,
  validateControlledWriteInput,
} from '../../server/modules/runs/sdk/controlled-approval.js';
import { buildRunSdkToolOptions } from '../../server/modules/runs/sdk/tool-options.js';
import { Store } from '../../server/store.js';
import { AppError, emptyDraft, now, type Run, type ToolCall } from '../../shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const model = 'fixture-controlled-write-bash';

function makeRun(
  store: Store,
  projectPath: string,
  gateway: string,
  overrides: Partial<Run> = {},
): Run {
  const project = store.put('projects', {
    id: randomUUID(),
    name: 'Controlled Approval Fixture',
    path: projectPath,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = store.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Controlled Approval Session',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  return store.put('runs', {
    id: randomUUID(),
    projectId: project.id,
    sessionId: session.id,
    prompt: 'Execute controlled write/edit/bash operations.',
    mode: 'edit',
    status: 'queued',
    createdAt: now(),
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway,
      model,
      limitExecution: true,
      maxTurns: 12,
      timeoutMs: 30_000,
    },
    ...overrides,
  });
}

async function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const value = read();
    if (value !== undefined) return value;
    await delay(20);
  }
  throw new Error('Timed out waiting for condition.');
}

test('Phase 2 unit guards: controlled preset, no bare allowedTools, and input/preview validation', async () => {
  const nativeOpts = nativeSdkOptions('plan');
  assert.deepEqual(nativeOpts.allowedTools, []);

  const prompt = systemPromptForRun({
    workspaceFree: false,
    approvalMode: undefined,
    delegate: false,
    planGuidance: '',
    assistant: false,
  });
  assert.ok(typeof prompt === 'object' && prompt !== null && 'preset' in prompt);
  assert.equal(prompt.preset, 'claude_code');

  const toolOpts = buildRunSdkToolOptions({
    native: false,
    read: true,
    glob: true,
    search: true,
    write: true,
    command: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.deepEqual(toolOpts.allowedTools, []);
  assert.ok(Array.isArray(toolOpts.tools));
  assert.ok(toolOpts.tools.includes('Write'));
  assert.ok(toolOpts.tools.includes('Edit'));
  assert.ok(toolOpts.tools.includes('Bash'));
  assert.ok(toolOpts.tools.includes('TaskStop'));

  const dir = await mkdtemp(join(tmpdir(), 'atelier-p2-unit-'));
  const projectPath = join(dir, 'project');
  await mkdir(projectPath);
  await writeFile(join(projectPath, 'dup.txt'), 'foo\nfoo\n');
  const store = new Store(join(dir, 'data'));
  const permissions = new PermissionService(store);
  try {
    await assert.rejects(
      validateControlledWriteInput(projectPath, 'Write', {
        file_path: '../escape.txt',
        content: 'bad',
      }),
      AppError,
    );
    await assert.rejects(
      validateControlledWriteInput(projectPath, 'Write', {
        file_path: '.env',
        content: 'SECRET=1',
      }),
      AppError,
    );

    const run = makeRun(store, projectPath, 'http://127.0.0.1:1', { status: 'running' });
    const toolId = `${run.id}:toolu_ambiguous`;
    store.put('tools', {
      id: toolId,
      runId: run.id,
      sessionId: run.sessionId,
      name: 'Edit',
      inputSummary: '{}',
      status: 'running',
      output: '',
      startedAt: now(),
      endedAt: null,
    });
    const finished: Array<{ id: string; ok: boolean | 'stopped' | 'unknown'; output: string }> = [];
    const canUseTool = createControlledCanUseTool({
      run,
      workingDirectory: projectPath,
      runSignal: new AbortController().signal,
      permissions,
      appToolId: (id) => `${run.id}:${id}`,
      branchSignal: () => undefined,
      finishTool: (id, ok, output): ToolCall | undefined => {
        finished.push({ id, ok, output });
        return undefined;
      },
      cleanError: (e) => (e instanceof Error ? e.message : String(e)),
      allowed: () => true,
      isEditMode: () => true,
      verifyDispatch: async () => {},
    });
    const denied = await canUseTool(
      'Edit',
      { file_path: join(projectPath, 'dup.txt'), old_string: 'foo', new_string: 'bar' },
      {
        signal: new AbortController().signal,
        toolUseID: 'toolu_ambiguous',
        requestId: 'req_ambiguous',
      },
    );
    assert.ok(denied && denied.behavior === 'deny');
    assert.match(denied.message, /出现多次/);
    assert.equal(store.list('permissions').length, 0);
    assert.equal(finished.length, 1);
    assert.equal(finished[0]?.id, toolId);
    assert.equal(finished[0]?.ok, false);

    // Relative path canonicalization + replace_all preview in automatic mode
    const autoRun = store.put('runs', {
      ...run,
      id: randomUUID(),
      status: 'running',
      approvalMode: 'automatic',
    });
    const autoToolId = `${autoRun.id}:toolu_replace_all`;
    store.put('tools', {
      id: autoToolId,
      runId: autoRun.id,
      sessionId: autoRun.sessionId,
      name: 'Edit',
      inputSummary: '{}',
      status: 'running',
      output: '',
      startedAt: now(),
      endedAt: null,
    });
    const autoCanUseTool = createControlledCanUseTool({
      run: autoRun,
      workingDirectory: projectPath,
      runSignal: new AbortController().signal,
      permissions,
      appToolId: (id) => `${autoRun.id}:${id}`,
      branchSignal: () => undefined,
      finishTool: () => undefined,
      cleanError: (e) => (e instanceof Error ? e.message : String(e)),
      allowed: () => true,
      isEditMode: () => true,
      verifyDispatch: async () => {},
    });
    const allowedEdit = await autoCanUseTool(
      'Edit',
      { file_path: 'dup.txt', old_string: 'foo', new_string: 'bar', replace_all: true },
      {
        signal: new AbortController().signal,
        toolUseID: 'toolu_replace_all',
        requestId: 'req_replace_all',
      },
    );
    assert.ok(allowedEdit && allowedEdit.behavior === 'allow');
    assert.equal(allowedEdit.updatedInput?.file_path, join(projectPath, 'dup.txt'));
    const editPerm = store.list('permissions').find((entry) => entry.toolCallId === autoToolId);
    assert.equal(editPerm?.after, 'bar\nbar\n');

    // Post-approval verifyDispatch drift blocks execution
    let dispatchCalls = 0;
    const driftToolId = `${autoRun.id}:toolu_post_drift`;
    store.put('tools', {
      id: driftToolId,
      runId: autoRun.id,
      sessionId: autoRun.sessionId,
      name: 'Bash',
      inputSummary: '{}',
      status: 'running',
      output: '',
      startedAt: now(),
      endedAt: null,
    });
    const driftFinished: Array<{ id: string; ok: boolean | 'stopped' | 'unknown' }> = [];
    const driftCanUseTool = createControlledCanUseTool({
      run: autoRun,
      workingDirectory: projectPath,
      runSignal: new AbortController().signal,
      permissions,
      appToolId: (id) => `${autoRun.id}:${id}`,
      branchSignal: () => undefined,
      finishTool: (id, ok) => {
        driftFinished.push({ id, ok });
        return undefined;
      },
      cleanError: (e) => (e instanceof Error ? e.message : String(e)),
      allowed: () => true,
      isEditMode: () => true,
      verifyDispatch: async () => {
        if (++dispatchCalls > 1) throw new AppError('RUN_STOPPED', '工作区状态已变化。', 409);
      },
    });
    const driftResult = await driftCanUseTool(
      'Bash',
      { command: 'printf hi' },
      {
        signal: new AbortController().signal,
        toolUseID: 'toolu_post_drift',
        requestId: 'req_post_drift',
      },
    );
    assert.ok(driftResult && driftResult.behavior === 'deny');
    assert.match(driftResult.message, /工作区状态已变化/);
    assert.deepEqual(driftFinished, [{ id: driftToolId, ok: false }]);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'real SDK controlled Write, Edit, baseline-drift rejection, and retained delete_file',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-p2-write-edit-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const target = join(projectPath, 'notes.txt');
    const errors: unknown[] = [];
    let round = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          tools: Array<{ name: string }>;
          messages: unknown[];
        };
        round++;
        if (round === 1) {
          const names = request.tools.map(({ name }) => name);
          assert.ok(names.includes('Write'));
          assert.ok(names.includes('Edit'));
          assert.ok(names.includes('Bash'));
          assert.ok(names.includes('mcp__atelier__delete_file'));
          assert.ok(!names.includes('mcp__atelier__write_file'));
          assert.ok(!names.includes('mcp__atelier__edit_file'));
          assert.ok(!names.includes('mcp__atelier__run_command'));
          sendModelReply(res, model, [
            {
              name: 'Write',
              id: 'toolu_write_new',
              input: { file_path: target, content: 'line1\nline2\n' },
            },
          ]);
        } else if (round === 2) {
          sendModelReply(res, model, [
            {
              name: 'Edit',
              id: 'toolu_edit_ok',
              input: { file_path: target, old_string: 'line1', new_string: 'LINE_ONE' },
            },
          ]);
        } else if (round === 3) {
          sendModelReply(res, model, [
            {
              name: 'Edit',
              id: 'toolu_edit_drift',
              input: { file_path: target, old_string: 'line2', new_string: 'LINE_TWO' },
            },
          ]);
        } else if (round === 4) {
          const wire = JSON.stringify(request.messages);
          assert.match(wire, /文件内容已变化|PERMISSION_DENIED|拒绝/);
          sendModelReply(res, model, [
            {
              name: 'mcp__atelier__delete_file',
              id: 'toolu_delete_notes',
              input: { path: 'notes.txt', reason: 'Clean up test file' },
            },
          ]);
        } else {
          sendModelReply(res, model, 'ALL_CONTROLLED_FILE_OPS_VERIFIED');
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, model, 'FIXTURE_ERROR');
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const store = new Store(join(dir, 'data'));
    const permissions = new PermissionService(store);
    const runner = new AgentRunner(store, permissions, new FileRecords(store));
    const run = makeRun(store, projectPath, `http://127.0.0.1:${address.port}`);
    try {
      const done = runner.start(run, run.prompt);

      const p1 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_write_new')),
      );
      assert.equal(p1.kind, 'write');
      assert.equal(p1.before, null);
      assert.equal(p1.after, 'line1\nline2\n');
      await permissions.decide(p1.id, 'allow', p1.version);

      const p2 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_edit_ok')),
      );
      assert.equal(p2.kind, 'edit');
      assert.equal(p2.before, 'line1\nline2\n');
      assert.equal(p2.after, 'LINE_ONE\nline2\n');
      await permissions.decide(p2.id, 'allow', p2.version);

      const p3 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_edit_drift')),
      );
      assert.equal(p3.kind, 'edit');
      // Simulate external drift before approval
      await writeFile(target, 'EXTERNAL_DRIFT\n');
      await assert.rejects(
        permissions.decide(p3.id, 'allow', p3.version),
        (err: unknown) => err instanceof AppError && err.code === 'OPERATION_CHANGED',
      );
      assert.equal(await readFile(target, 'utf8'), 'EXTERNAL_DRIFT\n');

      const p4 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_delete_notes')),
      );
      assert.equal(p4.kind, 'delete');
      await permissions.decide(p4.id, 'allow', p4.version);

      await done;
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');
      await assert.rejects(stat(target), { code: 'ENOENT' });
      assert.equal(store.get('tools', p1.toolCallId).status, 'succeeded');
      assert.equal(store.get('tools', p2.toolCallId).status, 'succeeded');
      assert.equal(store.get('tools', p3.toolCallId).status, 'denied');
      assert.equal(store.get('tools', p4.toolCallId).status, 'succeeded');
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  'real SDK forces ALL controlled Bash commands (including read-only) through PermissionService allow/deny',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-p2-bash-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const errors: unknown[] = [];
    let round = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages: unknown[];
        };
        round++;
        const reply = (tools: FixtureTool[]) => sendModelReply(res, model, tools);
        if (round === 1) {
          reply([
            {
              name: 'Bash',
              id: 'toolu_bash_readonly',
              input: { command: 'printf READONLY_OK', description: 'Check stdout' },
            },
          ]);
        } else if (round === 2) {
          assert.ok(JSON.stringify(request.messages).includes('READONLY_OK'));
          reply([
            {
              name: 'Bash',
              id: 'toolu_bash_denied',
              input: {
                command: 'printf MUST_NOT_RUN > blocked.txt',
                description: 'Denied command',
              },
            },
          ]);
        } else {
          assert.match(JSON.stringify(request.messages), /PERMISSION_DENIED|拒绝/);
          sendModelReply(res, model, 'CONTROLLED_BASH_VERIFIED');
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, model, 'FIXTURE_ERROR');
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const store = new Store(join(dir, 'data'));
    const permissions = new PermissionService(store);
    const runner = new AgentRunner(store, permissions, new FileRecords(store));
    const run = makeRun(store, projectPath, `http://127.0.0.1:${address.port}`);
    try {
      const done = runner.start(run, run.prompt);

      const p1 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_bash_readonly')),
      );
      assert.equal(p1.kind, 'command');
      assert.equal(p1.command, 'printf READONLY_OK');
      await permissions.decide(p1.id, 'allow', p1.version);

      const p2 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_bash_denied')),
      );
      assert.equal(p2.kind, 'command');
      await permissions.decide(p2.id, 'deny', p2.version);

      await done;
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');
      await assert.rejects(stat(join(projectPath, 'blocked.txt')), { code: 'ENOENT' });
      assert.equal(store.get('tools', p1.toolCallId).status, 'succeeded');
      assert.equal(store.get('tools', p2.toolCallId).status, 'denied');
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  'real SDK automatic approval mode auto-approves controlled Write and Bash without manual cards',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-p2-auto-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const target = join(projectPath, 'auto.txt');
    const errors: unknown[] = [];
    let round = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages: unknown[];
        };
        round++;
        if (round === 1) {
          sendModelReply(res, model, [
            {
              name: 'Write',
              id: 'toolu_auto_write',
              input: { file_path: target, content: 'AUTO_CONTENT' },
            },
          ]);
        } else if (round === 2) {
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: 'toolu_auto_bash',
              input: { command: 'cat auto.txt', description: 'Verify auto.txt' },
            },
          ]);
        } else {
          assert.ok(JSON.stringify(request.messages).includes('AUTO_CONTENT'));
          sendModelReply(res, model, 'AUTO_APPROVAL_VERIFIED');
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, model, 'FIXTURE_ERROR');
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const store = new Store(join(dir, 'data'));
    const permissions = new PermissionService(store);
    const runner = new AgentRunner(store, permissions, new FileRecords(store));
    const run = makeRun(store, projectPath, `http://127.0.0.1:${address.port}`, {
      approvalMode: 'automatic',
    });
    try {
      await runner.start(run, run.prompt);
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');
      assert.equal(await readFile(target, 'utf8'), 'AUTO_CONTENT');
      const perms = store.list('permissions');
      assert.equal(perms.length, 2);
      assert.ok(perms.every((p) => p.status === 'allowed' && p.decisionSource === 'automatic'));
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
