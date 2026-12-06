/**
 * @file 验证 Phase 3 四档权限模型、同目录写互斥并发槽、auto_edits 真实 SDK 行为与历史库兼容。
 * @implementation 覆盖四档双向归一化、execution-slots 按写模式互斥、auto_edits 写自动/命令与删除人工审批、及旧 native-v1/project-v1/automatic 解码兼容。
 * @updated 2026-12-06T05:25:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { AgentRunner } from '../server/infra/agent/agent.js';
import { PermissionService } from '../server/infra/agent/permissions.js';
import { FileRecords } from '../server/infra/attachments/artifacts.js';
import { assertNativeExecution } from '../server/modules/runs/execution-policy.js';
import { createExecutionSlots } from '../server/modules/runs/execution-slots.js';
import { sessionMessageInput } from '../server/modules/runs/message-input.js';
import { Store } from '../server/store.js';
import {
  AppError,
  emptyDraft,
  isWriteExecutionMode,
  now,
  permissionTierToExecutionFields,
  resolvePermissionTier,
  type Run,
  type Session,
} from '../shared/types.js';
import { sendModelReply } from './fixtures/subagent-gateway.js';

const model = 'fixture-phase3-permission-tiers';

async function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const value = read();
    if (value !== undefined) return value;
    await delay(20);
  }
  throw new Error('Timed out waiting for condition.');
}

test('Phase 3 shared 4-tier permission normalization and guardrails', () => {
  for (const tier of ['readonly', 'approval', 'auto_edits', 'trusted'] as const) {
    const fields = permissionTierToExecutionFields(tier);
    assert.equal(resolvePermissionTier(fields), tier);
  }
  // Legacy automatic maps cleanly into auto_edits tier while remaining distinct on Run.approvalMode
  assert.equal(
    resolvePermissionTier({ mode: 'edit', executor: 'project-v1', approvalMode: 'automatic' }),
    'auto_edits',
  );
  assert.equal(resolvePermissionTier({ mode: 'edit', executor: 'native-v1' }), 'trusted');
  assert.equal(isWriteExecutionMode('readonly', 'project-v1'), false);
  assert.equal(isWriteExecutionMode('edit', 'project-v1'), true);
  assert.equal(isWriteExecutionMode(undefined, 'native-v1'), true);

  const parsed = sessionMessageInput.parse({
    text: 'hello',
    idempotencyKey: randomUUID(),
    permissionTier: 'auto_edits',
  });
  assert.equal(parsed.permissionTier, 'auto_edits');

  const dummySession = { id: randomUUID(), agentRevisionId: undefined } as unknown as Session;
  assert.throws(
    () => assertNativeExecution(true, dummySession, 'edit', 'auto_edits'),
    (err: unknown) => err instanceof AppError && err.code === 'NATIVE_EXECUTION_INVALID',
  );
});

test('Phase 3 execution-slots allows parallel sessions in the same directory (Claude Code CLI parity) while blocking same-session and nested overlap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-p3-slots-'));
  const rootA = join(dir, 'proj-a');
  const rootB = join(dir, 'proj-b');
  await mkdir(rootA);
  await mkdir(rootB);
  const store = new Store(join(dir, 'data'));
  try {
    const projA = store.put('projects', {
      id: randomUUID(),
      name: 'Proj A',
      path: rootA,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const s1 = store.put('sessions', {
      id: randomUUID(),
      projectId: projA.id,
      title: 'S1',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const s2 = store.put('sessions', {
      id: randomUUID(),
      projectId: projA.id,
      title: 'S2',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const slots = createExecutionSlots({
      store,
      directory: () => rootA,
      assertUnlocked: () => {},
      hasPending: () => false,
      usingForkSource: () => false,
    });

    // Active readonly run on rootA
    const r1 = store.put('runs', {
      id: randomUUID(),
      projectId: projA.id,
      sessionId: s1.id,
      prompt: 'read',
      mode: 'readonly',
      executor: 'project-v1',
      status: 'running',
      createdAt: now(),
      startedAt: now(),
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: {
        gateway: 'http://127.0.0.1:1',
        model,
        limitExecution: true,
        maxTurns: 10,
        timeoutMs: 30_000,
      },
    });

    // Parallel sessions on the same directory are allowed across readonly / edit / auto_edits / trusted
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'project-v1', 'readonly'));
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'project-v1', 'edit'));
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'native-v1', 'edit'));
    // Same session still cannot run concurrently
    assert.throws(
      () => slots.assertExecutionSlot(s1.id, rootA, 'project-v1', 'readonly'),
      (err: unknown) => err instanceof AppError && err.code === 'RUN_ACTIVE',
    );
    // Nested overlapping directory still blocks
    assert.throws(
      () => slots.assertExecutionSlot(s2.id, join(rootA, 'nested'), 'project-v1', 'edit'),
      (err: unknown) => err instanceof AppError && err.code === 'RUN_ACTIVE',
    );
    // Separate directory (e.g. git worktree) is allowed
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootB, 'project-v1', 'edit'));

    // Even when r1 is in active write mode (auto_edits / trusted), another session on rootA can run in parallel
    store.update('runs', r1.id, { mode: 'edit', approvalMode: 'auto_edits' });
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'project-v1', 'readonly'));
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'project-v1', 'edit'));
    assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, rootA, 'native-v1', 'edit'));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('Phase 3 legacy DB compatibility: native-v1, project-v1, automatic, auto_edits, and historical MCP tool traces decode cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-p3-db-'));
  const projectPath = join(dir, 'project');
  await mkdir(projectPath);
  const dataDir = join(dir, 'data');
  const store1 = new Store(dataDir);
  const project = store1.put('projects', {
    id: randomUUID(),
    name: 'Legacy DB',
    path: projectPath,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = store1.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Legacy Session',
    status: 'active',
    sdkSessionId: null,
    draft: {
      ...emptyDraft(),
      mode: 'edit',
      approvalMode: 'auto_edits',
      executionPreference: 'project-v1',
    },
    createdAt: now(),
    updatedAt: now(),
  });
  const runAuto = store1.put('runs', {
    id: randomUUID(),
    projectId: project.id,
    sessionId: session.id,
    prompt: 'legacy automatic',
    mode: 'edit',
    executor: 'project-v1',
    approvalMode: 'automatic',
    status: 'completed',
    createdAt: now(),
    startedAt: now(),
    endedAt: now(),
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1:1',
      model,
      limitExecution: true,
      maxTurns: 10,
      timeoutMs: 30_000,
    },
  });
  const runNative = store1.put('runs', {
    ...runAuto,
    id: randomUUID(),
    executor: 'native-v1',
    approvalMode: undefined,
  });
  store1.put('tools', {
    id: `${runAuto.id}:legacy_cmd`,
    runId: runAuto.id,
    sessionId: session.id,
    name: 'mcp__atelier__run_command',
    inputSummary: '{"command":"echo hi"}',
    status: 'succeeded',
    output: '{"output":"hi","code":0,"truncated":false}',
    startedAt: now(),
    endedAt: now(),
  });
  store1.close();

  // Reopen from SQLite to verify deserialization
  const store2 = new Store(dataDir);
  try {
    const reloadedSession = store2.get('sessions', session.id);
    assert.equal(reloadedSession.draft.approvalMode, 'auto_edits');
    assert.equal(store2.get('runs', runAuto.id).approvalMode, 'automatic');
    assert.equal(store2.get('runs', runNative.id).executor, 'native-v1');
    assert.equal(store2.get('tools', `${runAuto.id}:legacy_cmd`).name, 'mcp__atelier__run_command');
  } finally {
    store2.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'real SDK auto_edits tier auto-approves Write/Edit while requiring manual approval for Bash and delete_file',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-p3-auto-edits-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const target = join(projectPath, 'feature.txt');
    const errors: unknown[] = [];
    let round = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages: unknown[];
          system: unknown;
        };
        round++;
        if (round === 1) {
          assert.match(JSON.stringify(request.system), /自动改代码/);
          sendModelReply(res, model, [
            {
              name: 'Write',
              id: 'toolu_ae_write',
              input: { file_path: target, content: 'alpha\n' },
            },
          ]);
        } else if (round === 2) {
          sendModelReply(res, model, [
            {
              name: 'Edit',
              id: 'toolu_ae_edit',
              input: { file_path: target, old_string: 'alpha', new_string: 'beta' },
            },
          ]);
        } else if (round === 3) {
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: 'toolu_ae_bash',
              input: { command: 'printf AUTO_EDITS_BASH_OK', description: 'Run check' },
            },
          ]);
        } else if (round === 4) {
          assert.ok(JSON.stringify(request.messages).includes('AUTO_EDITS_BASH_OK'));
          sendModelReply(res, model, [
            {
              name: 'mcp__atelier__delete_file',
              id: 'toolu_ae_delete',
              input: { path: 'feature.txt', reason: 'Try deleting feature.txt' },
            },
          ]);
        } else {
          sendModelReply(res, model, 'AUTO_EDITS_TIER_VERIFIED');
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
    const project = store.put('projects', {
      id: randomUUID(),
      name: 'Auto Edits Fixture',
      path: projectPath,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'Auto Edits Session',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const run: Run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt: 'Test auto_edits tier',
      mode: 'edit',
      executor: 'project-v1',
      approvalMode: 'auto_edits',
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
        gateway: `http://127.0.0.1:${address.port}`,
        model,
        limitExecution: true,
        maxTurns: 10,
        timeoutMs: 30_000,
      },
    });
    try {
      const done = runner.start(run, run.prompt);

      // Write and Edit must auto-approve; the first manual pending permission must be Bash!
      const bashPerm = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_ae_bash')),
      );
      assert.equal(bashPerm.kind, 'command');
      assert.equal(await readFile(target, 'utf8'), 'beta\n');
      await permissions.decide(bashPerm.id, 'allow', bashPerm.version);

      // delete_file must also require manual approval; deny it
      const deletePerm = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((p) => p.toolCallId.endsWith('toolu_ae_delete')),
      );
      assert.equal(deletePerm.kind, 'delete');
      await permissions.decide(deletePerm.id, 'deny', deletePerm.version);

      await done;
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');
      assert.equal(await readFile(target, 'utf8'), 'beta\n');

      const allPerms = store.list('permissions');
      const writePerm = allPerms.find((p) => p.toolCallId.endsWith('toolu_ae_write'));
      const editPerm = allPerms.find((p) => p.toolCallId.endsWith('toolu_ae_edit'));
      assert.equal(writePerm?.status, 'allowed');
      assert.equal(writePerm?.decisionSource, 'automatic');
      assert.equal(editPerm?.status, 'allowed');
      assert.equal(editPerm?.decisionSource, 'automatic');
      assert.equal(store.get('tools', bashPerm.toolCallId).status, 'succeeded');
      assert.equal(store.get('tools', deletePerm.toolCallId).status, 'denied');
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
