/**
 * @file 验证运行中即时切换审批档位的领域逻辑、校验、队列同步、竞态复核与 HTTP 路由。
 * @implementation 覆盖 PermissionService 动态策略生效、挂起审批不受影响、各类非法状态拒绝、基线检查期间的竞态回退/文案对齐、队列 intent 同步及 POST /api/runs/:id/permission-mode。
 * @updated 2026-12-15T00:12:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { PermissionService } from '../server/infra/agent/permissions.js';
import { MessageQueue } from '../server/modules/runs/message-queue.js';
import { changeRunPermissionMode } from '../server/modules/runs/permissions/mode.js';
import { Store } from '../server/store.js';
import { runPermissionModeInputSchema } from '../shared/run/permission-tier.js';
import { AppError, emptyDraft, now, type Run, type ToolCall } from '../shared/types.js';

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
    // Ineligible: native-v1
    const nativeItem = queue.enqueue(
      run.sessionId,
      randomUUID(),
      'hash-4',
      { text: 'native' },
      makeIntent({ approvalMode: undefined, permissionTier: 'trusted' }, { executor: 'native-v1' }),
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
