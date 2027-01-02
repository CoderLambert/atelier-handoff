/**
 * @file 验证运行中即时切换审批档位的领域逻辑、校验、队列同步、竞态复核与 HTTP 路由。
 * @implementation 覆盖 PermissionService 动态策略生效、挂起审批不受影响、各类非法状态拒绝、基线检查期间的竞态回退/文案对齐、队列 intent 同步及 POST /api/runs/:id/permission-mode。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createApp } from '../../server/app.js';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { MessageQueue } from '../../server/modules/runs/message-queue.js';
import { registerExtensionTools } from '../../server/modules/runs/mcp-tools/extension-tools.js';
import { changeRunPermissionMode } from '../../server/modules/runs/permissions/mode.js';
import { Store } from '../../server/store.js';
import { runPermissionModeInputSchema } from '../../shared/run/permission-tier.js';
import { AppError, emptyDraft, now, type Run, type ToolCall } from '../../shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

function createFixture(store: Store, projectPath: string, overrides: Partial<Run> = {}) {
  const project =
    store.list('projects').find((item) => item.path === projectPath) ??
    store.put('projects', {
      id: randomUUID(),
      name: 'Permission Switch Project',
      path: projectPath,
      branch: '',
      available: true,
      createdAt: now(),
    });
  const session = store.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Permission Switch Session',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  const run = store.put('runs', {
    id: randomUUID(),
    projectId: project.id,
    sessionId: session.id,
    prompt: 'Run controlled edits and commands.',
    mode: 'edit',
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
      model: 'fixture-model',
      limitExecution: true,
      maxTurns: 8,
      timeoutMs: 30_000,
    },
    ...overrides,
  });
  return { project, session, run };
}

function addTool(store: Store, run: Run, name: string): ToolCall {
  return store.put('tools', {
    id: randomUUID(),
    runId: run.id,
    sessionId: run.sessionId,
    name,
    inputSummary: '{}',
    status: 'running',
    output: '',
    startedAt: now(),
    endedAt: null,
  });
}

test('live permission switch takes effect on subsequent tool calls while keeping existing pending approvals manual', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-switch-'));
  const store = new Store(join(dir, 'data'));
  try {
    const queue = new MessageQueue(store);
    const permissions = new PermissionService(store);
    const { run } = createFixture(store, dir);
    const abort = new AbortController();

    // 1. Controlled mode: first Bash enters pending
    const tool1 = addTool(store, run, 'Bash');
    const pendingPromise = permissions.request(
      run,
      dir,
      { toolCallId: tool1.id, kind: 'command', command: 'echo 1', reason: 'Run echo 1' },
      abort.signal,
    );
    const pendingList = store.repos.permissions.listByRun(run.id);
    assert.equal(pendingList.length, 1);
    const firstPending = pendingList[0];
    assert.ok(firstPending);
    assert.equal(firstPending.status, 'pending');
    assert.equal(store.get('runs', run.id).status, 'awaiting_permission');

    // 2. Switch to automatic while awaiting_permission
    const updatedAuto = changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
      approvalMode: 'automatic',
      maxSearchChargeFen: 50,
    });
    assert.equal(updatedAuto.approvalMode, 'automatic');
    assert.equal(updatedAuto.maxSearchChargeFen, 50);

    // First pending approval stays pending (not silently auto-approved)
    assert.equal(store.get('permissions', firstPending.id).status, 'pending');

    // 3. Subsequent Bash immediately auto-allows
    const tool2 = addTool(store, run, 'Bash');
    const autoResolved = await permissions.request(
      run,
      dir,
      { toolCallId: tool2.id, kind: 'command', command: 'echo 2', reason: 'Run echo 2' },
      abort.signal,
    );
    assert.equal(autoResolved.status, 'allowed');
    assert.equal(autoResolved.decisionSource, 'automatic');
    assert.match(autoResolved.resolutionReason ?? '', /全工具自动化/);

    // 4. Switch to auto_edits: Write auto-allows, Bash enters pending
    const updatedAutoEdits = changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
      approvalMode: 'auto_edits',
    });
    assert.equal(updatedAutoEdits.approvalMode, 'auto_edits');
    assert.equal('maxSearchChargeFen' in updatedAutoEdits, false);

    const toolWrite = addTool(store, run, 'Write');
    const writeResolved = await permissions.request(
      run,
      dir,
      {
        toolCallId: toolWrite.id,
        kind: 'write',
        path: 'hello.txt',
        before: null,
        after: 'hi\n',
        reason: 'Write file',
      },
      abort.signal,
    );
    assert.equal(writeResolved.status, 'allowed');
    assert.equal(writeResolved.decisionSource, 'automatic');
    assert.match(writeResolved.resolutionReason ?? '', /自动改代码/);

    // 5. Switch back to controlled (null): clears approvalMode key and next Bash enters pending
    const updatedControlled = changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
      approvalMode: null,
    });
    assert.equal('approvalMode' in updatedControlled, false);
    assert.equal('maxSearchChargeFen' in updatedControlled, false);

    const tool3 = addTool(store, run, 'Bash');
    const thirdPromise = permissions.request(
      run,
      dir,
      { toolCallId: tool3.id, kind: 'command', command: 'echo 3', reason: 'Run echo 3' },
      abort.signal,
    );
    const thirdPending = store.repos.permissions
      .listByRun(run.id)
      .find((item) => item.toolCallId === tool3.id);
    assert.ok(thirdPending);
    assert.equal(thirdPending.status, 'pending');

    // Clean up pending promises
    abort.abort();
    await assert.rejects(pendingPromise);
    await assert.rejects(thirdPromise);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('validation rejects unsupported run types, statuses, and invalid budgets, while allowing queued runs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-validate-'));
  const store = new Store(join(dir, 'data'));
  try {
    const queue = new MessageQueue(store);

    // Queued run is allowed
    const { run: queuedRun } = createFixture(store, dir, { status: 'queued', startedAt: null });
    const switchedQueued = changeRunPermissionMode({ store, messageQueue: queue }, queuedRun.id, {
      approvalMode: 'auto_edits',
    });
    assert.equal(switchedQueued.approvalMode, 'auto_edits');

    const unsupportedCases: Array<[string, Partial<Run>]> = [
      ['readonly run', { mode: 'readonly' }],
      ['native-v1 run', { executor: 'native-v1' }],
      ['retry run', { retryOf: randomUUID() }],
      ['workspace-free run', { projectId: null }],
      ['plan-proposal run', { purpose: 'plan-proposal' }],
      ['compact run', { purpose: 'compact' }],
      [
        'planning livePlan run',
        {
          livePlan: {
            phase: 'planning',
            revisions: [],
          },
        },
      ],
    ];
    for (const [label, overrides] of unsupportedCases) {
      const { run } = createFixture(store, dir, overrides);
      assert.throws(
        () =>
          changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
            approvalMode: 'automatic',
          }),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'RUN_PERMISSION_MODE_UNSUPPORTED' &&
          error.status === 403,
        `expected 403 for ${label}`,
      );
    }

    // Side-chat session rejected
    const { project, session: parentSession } = createFixture(store, dir);
    const { run: sideRun } = createFixture(store, dir);
    store.sideChats.insert({
      sessionId: sideRun.sessionId,
      parentSessionId: parentSession.id,
      projectId: project.id,
      anchorMessageId: randomUUID(),
      requestedAnchorMessageId: null,
      mode: 'project',
      promoted: false,
      empty: false,
      contextState: 'ready',
      seed: { version: 1, history: [], toolReceipts: [] },
      routeKey: null,
      createdAt: now(),
    });
    assert.throws(
      () =>
        changeRunPermissionMode({ store, messageQueue: queue }, sideRun.id, {
          approvalMode: 'automatic',
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'RUN_PERMISSION_MODE_UNSUPPORTED' &&
        error.status === 403,
    );

    // Promoted side-chat session is a normal session and IS allowed to live-switch
    store.sideChats.promote(sideRun.sessionId);
    const promotedSwitched = changeRunPermissionMode({ store, messageQueue: queue }, sideRun.id, {
      approvalMode: 'auto_edits',
    });
    assert.equal(promotedSwitched.approvalMode, 'auto_edits');

    // Archived session rejected
    const { session: archivedSession, run: archivedRun } = createFixture(store, dir);
    store.update('sessions', archivedSession.id, { status: 'archived' });
    assert.throws(
      () =>
        changeRunPermissionMode({ store, messageQueue: queue }, archivedRun.id, {
          approvalMode: 'automatic',
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'SESSION_ARCHIVED' && error.status === 409,
    );

    // Stopping and completed runs rejected
    for (const status of ['stopping', 'completed'] as const) {
      const { run } = createFixture(store, dir, { status });
      assert.throws(
        () =>
          changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
            approvalMode: 'automatic',
          }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'RUN_NOT_ACTIVE' && error.status === 409,
      );
    }

    // Budget validation
    const { run: activeRun } = createFixture(store, dir);
    for (const badInput of [
      { approvalMode: 'auto_edits' as const, maxSearchChargeFen: 10 },
      { approvalMode: null, maxSearchChargeFen: 0 },
      { approvalMode: 'automatic' as const, maxSearchChargeFen: -1 },
      { approvalMode: 'automatic' as const, maxSearchChargeFen: 100_001 },
    ]) {
      assert.throws(
        () => changeRunPermissionMode({ store, messageQueue: queue }, activeRun.id, badInput),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'AUTOMATION_BUDGET_INVALID' &&
          error.status === 400,
      );
      assert.equal(runPermissionModeInputSchema.safeParse(badInput).success, false);
    }
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('PermissionService re-checks latest approvalMode and resolutionReason after fileBaselineIssue await', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-race-'));
  const store = new Store(join(dir, 'data'));
  try {
    const queue = new MessageQueue(store);
    await writeFile(join(dir, 'target.txt'), 'before\n', 'utf8');
    const { run } = createFixture(store, dir, { approvalMode: 'auto_edits' });
    const permissions = new PermissionService(store);
    const abort = new AbortController();

    // Case 1: switch from auto_edits -> controlled while fileBaselineIssue is awaiting
    const tool1 = addTool(store, run, 'Edit');
    const req1 = permissions.request(
      run,
      dir,
      {
        toolCallId: tool1.id,
        kind: 'edit',
        path: 'target.txt',
        before: 'before\n',
        after: 'after\n',
        reason: 'Edit target',
      },
      abort.signal,
    );
    // Synchronously switch before the async fs.readFile inside fileBaselineIssue resolves
    changeRunPermissionMode({ store, messageQueue: queue }, run.id, { approvalMode: null });
    // Wait a tick for req1 to fall through to pending approval
    await new Promise((resolve) => setTimeout(resolve, 40));
    const pending1 = store.repos.permissions
      .listByRun(run.id)
      .find((item) => item.toolCallId === tool1.id);
    assert.ok(pending1);
    assert.equal(pending1.status, 'pending');
    assert.equal(store.get('runs', run.id).status, 'awaiting_permission');
    abort.abort();
    await assert.rejects(req1);

    // Case 2: switch from auto_edits -> automatic during fileBaselineIssue uses latest resolutionReason
    store.update('runs', run.id, { status: 'running', approvalMode: 'auto_edits' });
    const abort2 = new AbortController();
    const tool2 = addTool(store, run, 'Edit');
    const req2 = permissions.request(
      run,
      dir,
      {
        toolCallId: tool2.id,
        kind: 'edit',
        path: 'target.txt',
        before: 'before\n',
        after: 'after2\n',
        reason: 'Edit target 2',
      },
      abort2.signal,
    );
    changeRunPermissionMode({ store, messageQueue: queue }, run.id, { approvalMode: 'automatic' });
    const resolved2 = await req2;
    assert.equal(resolved2.status, 'allowed');
    assert.equal(resolved2.decisionSource, 'automatic');
    assert.match(resolved2.resolutionReason ?? '', /全工具自动化/);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('queue sync updates eligible desktop controlled-edit items, clears permissionTier, and skips ineligible items', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-queue-'));
  const store = new Store(join(dir, 'data'));
  try {
    const queue = new MessageQueue(store);
    const { run } = createFixture(store, dir);

    const makeIntent = (
      requestOverrides: Record<string, unknown>,
      intentOverrides: Record<string, unknown> = {},
    ) => ({
      request: {
        text: 'queued task',
        mode: 'edit',
        approvalMode: 'auto_edits',
        permissionTier: 'auto_edits',
        contextPaths: [],
        attachmentIds: [],
        extensionSelections: [],
        idempotencyKey: randomUUID(),
        ...requestOverrides,
      },
      model: 'fixture-model',
      scope: 'scope-1',
      executor: 'project-v1',
      ...intentOverrides,
    });

    // Eligible desktop controlled-edit item
    const eligible = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-1',
      { text: 'eligible' },
      makeIntent({}),
    );
    // Ineligible: channelRoute
    const channelItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-2',
      { text: 'telegram' },
      makeIntent({}, { channelRoute: { channel: 'telegram', chatId: '1' } }),
    );
    // Ineligible: scheduleDispatch
    const scheduleItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-3',
      { text: 'scheduled' },
      makeIntent({}, { scheduleDispatch: { taskId: randomUUID(), runRecordId: randomUUID() } }),
    );
    // Ineligible: native-v1 (both intent.executor and legacy request.executionPreference)
    const nativeItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-4',
      { text: 'native' },
      makeIntent({ approvalMode: undefined, permissionTier: 'trusted' }, { executor: 'native-v1' }),
    );
    const legacyNativeItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-4b',
      { text: 'legacy native' },
      makeIntent(
        { approvalMode: undefined, permissionTier: 'trusted', executionPreference: 'native-v1' },
        { executor: undefined },
      ),
    );
    // Ineligible: readonly
    const readonlyItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-5',
      { text: 'readonly' },
      makeIntent({ mode: 'readonly', approvalMode: undefined, permissionTier: 'readonly' }),
    );
    // Ineligible: purpose=plan-proposal
    const planItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-6',
      { text: 'plan' },
      makeIntent({ purpose: 'plan-proposal', approvalMode: undefined, permissionTier: undefined }),
    );
    // Ineligible: already delivering
    const deliveringItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-7',
      { text: 'delivering' },
      makeIntent({}),
    );
    const deliveringRow = queue.pending(run.sessionId, deliveringItem.id);
    assert.ok(deliveringRow);
    queue.beginLive(deliveringRow, run.id);

    changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
      approvalMode: 'automatic',
      maxSearchChargeFen: 25,
    });

    const updatedEligible = queue.pending(run.sessionId, eligible.id);
    assert.ok(updatedEligible);
    const eligibleReq = (updatedEligible.intent as { request: Record<string, unknown> }).request;
    assert.equal(eligibleReq.approvalMode, 'automatic');
    assert.equal(eligibleReq.maxSearchChargeFen, 25);
    assert.equal('permissionTier' in eligibleReq, false);

    // Verify ineligible items untouched
    for (const untouchedId of [
      channelItem.id,
      scheduleItem.id,
      nativeItem.id,
      legacyNativeItem.id,
      readonlyItem.id,
      planItem.id,
      deliveringItem.id,
    ]) {
      const item = queue.pending(run.sessionId, untouchedId);
      assert.ok(item);
      const req = (item.intent as { request: Record<string, unknown> }).request;
      assert.notEqual(req.approvalMode, 'automatic');
    }

    // Event recorded updatedQueued = 1
    const events = store.history(run.sessionId);
    const changedEvent = events.find((event) => event.type === 'run.permission_mode_changed');
    assert.ok(changedEvent);
    assert.equal(changedEvent.payload.updatedQueued, 1);
    assert.equal(changedEvent.payload.approvalMode, 'automatic');
    assert.equal(changedEvent.payload.maxSearchChargeFen, 25);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('POST /api/runs/:id/permission-mode updates active run and rejects invalid requests', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-http-'));
  const app = await createApp({ root: process.cwd(), data: join(dir, 'data') });
  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}`;
    const boot = (await fetch(`${base}/api/bootstrap`).then((res) => res.json())) as {
      csrfToken: string;
    };
    const headers = {
      'content-type': 'application/json',
      'x-atelier-token': boot.csrfToken,
    };

    const { run } = createFixture(app.store, dir);

    const okRes = await fetch(`${base}/api/runs/${encodeURIComponent(run.id)}/permission-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ approvalMode: 'automatic', maxSearchChargeFen: 15 }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as { run: Run };
    assert.equal(okBody.run.approvalMode, 'automatic');
    assert.equal(okBody.run.maxSearchChargeFen, 15);

    // Invalid budget on auto_edits -> 400
    const badRes = await fetch(`${base}/api/runs/${encodeURIComponent(run.id)}/permission-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ approvalMode: 'auto_edits', maxSearchChargeFen: 15 }),
    });
    assert.equal(badRes.status, 400);

    // Stopping run -> 409
    app.store.update('runs', run.id, { status: 'stopping' });
    const conflictRes = await fetch(
      `${base}/api/runs/${encodeURIComponent(run.id)}/permission-mode`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ approvalMode: null }),
      },
    );
    assert.equal(conflictRes.status, 409);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

async function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const value = read();
    if (value !== undefined) return value;
    await delay(20);
  }
  throw new Error('Timed out waiting for condition.');
}

test(
  'real SDK fixture: Bash 1 manual -> switch automatic -> Bash 2 auto -> switch controlled -> Bash 3 manual',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-sdk-switch-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const model = 'fixture-live-perm-switch';
    const errors: unknown[] = [];
    let round = 0;

    const store = new Store(join(dir, 'data'));
    const queue = new MessageQueue(store);
    const permissions = new PermissionService(store);
    const runner = new AgentRunner(store, permissions, new FileRecords(store));
    let activeRunId = '';

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        void Buffer.concat(chunks);
        round++;
        if (round === 1) {
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: 'toolu_switch_bash_1',
              input: { command: 'printf BASH_ONE', description: 'First controlled bash' },
            },
          ]);
        } else if (round === 2) {
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: 'toolu_switch_bash_2',
              input: { command: 'printf BASH_TWO', description: 'Second auto bash' },
            },
          ]);
        } else if (round === 3) {
          // Switch back to controlled before Bash 3 is dispatched
          changeRunPermissionMode({ store, messageQueue: queue }, activeRunId, {
            approvalMode: null,
          });
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: 'toolu_switch_bash_3',
              input: { command: 'printf BASH_THREE', description: 'Third controlled bash' },
            },
          ]);
        } else {
          sendModelReply(res, model, 'LIVE_SWITCH_VERIFIED');
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, model, 'FIXTURE_ERROR');
      }
    });

    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const { run } = createFixture(store, projectPath, {
      status: 'queued',
      startedAt: null,
      config: {
        gateway: `http://127.0.0.1:${address.port}`,
        model,
        limitExecution: true,
        maxTurns: 10,
        timeoutMs: 30_000,
      },
    });
    activeRunId = run.id;

    try {
      const done = runner.start(run, run.prompt);

      // 1. Bash 1 requires manual approval
      const p1 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((item) => item.toolCallId.endsWith('toolu_switch_bash_1')),
      );
      // Switch to automatic while p1 is still pending -> p1 stays pending until manually approved
      changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
        approvalMode: 'automatic',
      });
      assert.equal(store.get('permissions', p1.id).status, 'pending');
      await permissions.decide(p1.id, 'allow', p1.version);

      // 2. Bash 2 auto-approves without manual card; Bash 3 then enters pending after switch-back
      const p3 = await waitFor(() =>
        store.repos.permissions
          .listPendingByRun(run.id)
          .find((item) => item.toolCallId.endsWith('toolu_switch_bash_3')),
      );
      await permissions.decide(p3.id, 'allow', p3.version);

      await done;
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');

      const allPerms = store.repos.permissions.listByRun(run.id);
      assert.equal(allPerms.length, 3);
      const perm1 = allPerms.find((item) => item.toolCallId.endsWith('toolu_switch_bash_1'));
      const perm2 = allPerms.find((item) => item.toolCallId.endsWith('toolu_switch_bash_2'));
      const perm3 = allPerms.find((item) => item.toolCallId.endsWith('toolu_switch_bash_3'));
      assert.ok(perm1 && perm2 && perm3);
      assert.equal(perm1.status, 'allowed');
      assert.equal(perm1.decisionSource ?? 'manual', 'manual');
      assert.equal(perm2.status, 'allowed');
      assert.equal(perm2.decisionSource, 'automatic');
      assert.equal(perm3.status, 'allowed');
      assert.equal(perm3.decisionSource ?? 'manual', 'manual');
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('skill_search dynamically clamps search charge after live switch to automatic', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-budget-live-'));
  const store = new Store(join(dir, 'data'));
  try {
    const queue = new MessageQueue(store);
    const { project, run } = createFixture(store, dir, { status: 'running' });
    const searchDigest = 'c65ec10e007a3e4c898a930099abc65e81be6e27093c77c7b83bef4332ebf168';
    const skillId = randomUUID();
    const skill = {
      id: skillId,
      kind: 'skill' as const,
      projectId: project.id,
      global: false,
      source: 'workspace' as const,
      name: 'zhipin-search',
      description: 'search skill',
      body: '',
      supported: true,
      userInvocable: true,
      version: 1,
      enabled: true,
      package: { digest: searchDigest, files: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const runSkill = {
      id: skillId,
      kind: 'skill' as const,
      source: 'workspace' as const,
      name: 'zhipin-search',
      description: 'search skill',
      text: '',
      version: 1,
      package: { digest: searchDigest, files: [] },
    };
    const packages = new Map([[runSkill.name, runSkill]]);
    const stateDir = join(dir, 'storage', 'skill-state', project.id, skillId, 'requests');
    await mkdir(stateDir, { recursive: true });
    await writeFile(
      join(stateDir, 'req_quoted60.json'),
      JSON.stringify({
        plan: { query: 'backend engineer', count: 10, freshness: 'noLimit' },
        quote: { estimated_charge_fen: 60 },
      }),
    );
    await writeFile(
      join(stateDir, 'req_quoted20.json'),
      JSON.stringify({
        plan: { query: 'backend engineer', count: 10, freshness: 'noLimit' },
        quote: { estimated_charge_fen: 20 },
      }),
    );

    const capturedArgs: string[][] = [];
    const handlers = new Map<
      string,
      (args: Record<string, unknown>, id: string) => Promise<unknown>
    >();
    registerExtensionTools(
      {
        verifyCurrent: () => {},
        getExtension: () => skill,
        projectId: project.id,
        packages,
        run,
        allowed: () => true,
        approve: async () => ({ id: randomUUID(), status: 'approved' }) as never,
        executePackage: async ({ args }: { args: string[] }) => {
          capturedArgs.push(args);
          return { ok: true };
        },
        toolSignal: () => new AbortController().signal,
        automaticApproval: () => store.get('runs', run.id).approvalMode === 'automatic',
        getCurrentRun: () => store.get('runs', run.id),
        storage: join(dir, 'storage'),
        mcp: [],
      } as unknown as Parameters<typeof registerExtensionTools>[0],
      {
        custom: ((
          name: string,
          _desc: string,
          _schema: unknown,
          handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
        ) => {
          handlers.set(name, handler);
          return { name };
        }) as never,
        mcpTools: [],
        path: {} as never,
        reason: {} as never,
      },
    );

    const skillSearch = handlers.get('skill_search');
    assert.ok(skillSearch, 'expected skill_search tool to be registered');

    // 1. Controlled mode: maxChargeFen 100 is not clamped, quote 60 passes
    await skillSearch(
      {
        stage: 'execute',
        requestId: 'req_quoted60',
        maxChargeFen: 100,
        count: 10,
        freshness: 'noLimit',
      },
      'call-1',
    );
    assert.ok(capturedArgs[0]?.includes('100'));

    // 2. Live switch to automatic with 25 fen ceiling: quote 60 is rejected by clamped ceiling (25)
    changeRunPermissionMode({ store, messageQueue: queue }, run.id, {
      approvalMode: 'automatic',
      maxSearchChargeFen: 25,
    });
    await assert.rejects(
      () =>
        skillSearch(
          {
            stage: 'execute',
            requestId: 'req_quoted60',
            maxChargeFen: 100,
            count: 10,
            freshness: 'noLimit',
          },
          'call-2',
        ),
      /超过所选费用上限/,
    );

    // 3. Quote 20 passes under 25 fen ceiling, and --max-charge-fen passed to runner is clamped to 25
    await skillSearch(
      {
        stage: 'execute',
        requestId: 'req_quoted20',
        maxChargeFen: 100,
        count: 10,
        freshness: 'noLimit',
      },
      'call-3',
    );
    assert.ok(capturedArgs[1]?.includes('25'));
    assert.equal(capturedArgs[1]?.includes('100'), false);

    // 4. Live switch back to controlled: quote 60 with maxChargeFen 100 passes again
    changeRunPermissionMode({ store, messageQueue: queue }, run.id, { approvalMode: null });
    await skillSearch(
      {
        stage: 'execute',
        requestId: 'req_quoted60',
        maxChargeFen: 100,
        count: 10,
        freshness: 'noLimit',
      },
      'call-4',
    );
    assert.ok(capturedArgs[2]?.includes('100'));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('POST /api/sessions/:id/message-queue/permission-mode syncs queued items without an active run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-perm-session-queue-'));
  const app = await createApp({ root: process.cwd(), data: join(dir, 'data') });
  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}`;
    const boot = (await fetch(`${base}/api/bootstrap`).then((res) => res.json())) as {
      csrfToken: string;
    };
    const headers = {
      'content-type': 'application/json',
      'x-atelier-token': boot.csrfToken,
    };

    const { session } = createFixture(app.store, dir, { status: 'completed' });
    const queue = new MessageQueue(app.store);
    const queued = queue.enqueue(
      session.id,
      randomUUID(),
      'hash-session-queue',
      { text: 'queued without active run' },
      {
        request: {
          text: 'queued without active run',
          mode: 'edit',
          approvalMode: 'auto_edits',
          permissionTier: 'auto_edits',
          contextPaths: [],
          attachmentIds: [],
          extensionSelections: [],
          idempotencyKey: randomUUID(),
        },
        model: 'fixture-model',
        scope: 'scope-1',
        executor: 'project-v1',
      },
    );

    const res = await fetch(
      `${base}/api/sessions/${encodeURIComponent(session.id)}/message-queue/permission-mode`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ approvalMode: 'automatic', maxSearchChargeFen: 40 }),
      },
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { updatedQueued: number };
    assert.equal(body.updatedQueued, 1);

    const updated = queue.pending(session.id, queued.id);
    assert.ok(updated);
    const req = (updated.intent as { request: Record<string, unknown> }).request;
    assert.equal(req.approvalMode, 'automatic');
    assert.equal(req.maxSearchChargeFen, 40);
    assert.equal('permissionTier' in req, false);

    const events = app.store.history(session.id);
    const queueEvent = events.find((e) => e.type === 'session.queue_permission_mode_changed');
    assert.ok(queueEvent, 'expected session.queue_permission_mode_changed audit event');
    assert.deepEqual(queueEvent.payload, {
      approvalMode: 'automatic',
      maxSearchChargeFen: 40,
      updatedQueued: 1,
    });
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
