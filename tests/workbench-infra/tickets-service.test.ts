/**
 * @file 验证项目工单领域服务状态机、Run 状态同步与消费方插件隔离。
 * @implementation 覆盖建单、启动、Plan 确认/随时跳过、审批挂起、打回 Fix、验收回收及 ScopeProvider/DeletionParticipant 约束。
 * @updated 2026-12-07T07:01:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  listHiddenSessionIds,
  registerSessionScopeProvider,
  requireConsumerWorkspace,
} from '#server/infra/store/consumer-scope.js';
import { Store } from '#server/store.js';
import {
  createTicketDeletionParticipant,
  createTicketService,
  syncTicketFromRun,
  ticketScopeProvider,
  type DispatchStageRunInput,
} from '#server/modules/tickets/index.js';

function createTempStore() {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tickets-svc-'));
  const store = new Store(dir);
  const projectId = randomUUID();
  store.put('projects', {
    id: projectId,
    name: 'atelier-handoff',
    path: '/tmp/atelier-repo',
    branch: 'main',
    available: true,
    createdAt: '2026-12-07T00:00:00Z',
  });
  return {
    store,
    projectId,
    cleanup: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('ticket lifecycle: Plan -> Gate -> Implement -> Permission -> Review -> Fix -> Done + ScopeProvider isolation', async () => {
  const { store, projectId, cleanup } = createTempStore();
  const unregister = registerSessionScopeProvider(ticketScopeProvider);
  const dispatched: DispatchStageRunInput[] = [];
  let reclaimed = false;

  try {
    const worktreeId = randomUUID();
    const service = createTicketService({
      store,
      provisionWorkspace: async (project, ticket) => {
        store.gitWorktrees.saveWorktree({
          id: worktreeId,
          projectId: project.id,
          repositoryId: 'repo-1',
          mode: ticket.useWorktree ? 'linked' : 'in_place',
          branch: ticket.branch,
          directoryName: 'atelier-t-001-12345678',
          directoryIdentity: null,
          adminIdentity: null,
          snapshotId: null,
          snapshotDigest: null,
          retained: null,
          rebuildable: [],
        });
        return { worktreeId };
      },
      dispatchStageRun: async (input) => {
        dispatched.push(input);
      },
      reclaimWorkspace: async () => {
        reclaimed = true;
      },
    });

    // 1. Create ticket
    const created = await service.create({
      title: '实现 ScopeProvider 扩展点',
      description: '解耦项目树引用与工作区执行授权',
      projectId,
    });
    assert.equal(created.code, 'T-001');
    assert.equal(created.branch, 'ticket/t-001');
    assert.equal(created.status, 'backlog');
    assert.equal(created.stages.length, 3);

    // 2. Start ticket -> Plan stage
    const started = await service.start(created.id);
    assert.equal(started.status, 'in_progress');
    assert.equal(started.worktreeId, worktreeId);
    const planSessionId = started.stages[0]?.sessionId;
    assert.ok(planSessionId);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0]?.permissionTier, 'readonly');

    // Verify ScopeProvider & VisibilityFilter & Deletion blocker
    assert.deepEqual(store.projectSessionRefs.listProjectIdsBySession(planSessionId), []);
    assert.deepEqual(requireConsumerWorkspace(store, planSessionId), {
      kind: 'workspace',
      projectId,
      worktreeId,
    });
    assert.equal(listHiddenSessionIds(store).has(planSessionId), true);
    const deletion = createTicketDeletionParticipant(store);
    assert.equal(deletion.inspect(planSessionId)[0]?.kind, 'blocker');

    // 3. Plan completes -> awaiting_gate -> needs_attention
    const afterPlan = syncTicketFromRun(store, {
      sessionId: planSessionId,
      status: 'completed',
      summary: '修改 3 个核心文件并补充单测',
    });
    assert.equal(afterPlan?.status, 'needs_attention');
    assert.equal(afterPlan?.attentionKind, 'gate');
    assert.equal(service.attentionCount(), 1);

    // 4. Confirm Plan -> Implement atomic session on same worktree
    const afterConfirm = await service.confirmPlan(created.id);
    assert.equal(afterConfirm.status, 'in_progress');
    const implSessionId = afterConfirm.stages[1]?.sessionId;
    assert.ok(implSessionId);
    assert.notEqual(implSessionId, planSessionId);
    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[1]?.permissionTier, 'auto_edits');
    assert.match(dispatched[1]?.prompt ?? '', /修改 3 个核心文件并补充单测/);
    assert.deepEqual(
      store.gitWorktrees.sessions(worktreeId).sort(),
      [planSessionId, implSessionId].sort(),
    );

    // 5. Permission pause -> resume -> completed -> in_review
    const paused = syncTicketFromRun(store, {
      sessionId: implSessionId,
      status: 'awaiting_permission',
    });
    assert.equal(paused?.status, 'needs_attention');
    assert.equal(paused?.attentionKind, 'permission');

    const resumed = syncTicketFromRun(store, { sessionId: implSessionId, status: 'running' });
    assert.equal(resumed?.status, 'in_progress');

    const inReview = syncTicketFromRun(store, { sessionId: implSessionId, status: 'completed' });
    assert.equal(inReview?.status, 'in_review');

    // 6. Request Fix -> appends Fix #1 on same worktree
    const fixing = await service.requestFix(created.id, { feedback: '请补充空列表边界测试' });
    assert.equal(fixing.status, 'in_progress');
    assert.equal(fixing.stages.length, 4);
    assert.equal(fixing.stages[3]?.label, 'Fix #1');
    assert.match(dispatched[2]?.prompt ?? '', /请补充空列表边界测试/);

    // 7. Accept -> done -> deletion no longer blocked -> cleanupWorktree
    const done = await service.accept(created.id);
    assert.equal(done.status, 'done');
    assert.equal(deletion.inspect(planSessionId)[0]?.kind, 'detach');

    const cleaned = await service.cleanupWorktree(created.id);
    assert.equal(reclaimed, true);
    assert.equal(cleaned.worktreeCleaned, true);
    assert.equal(cleaned.worktreeId, null);
  } finally {
    unregister();
    cleanup();
  }
});

test('skipPlan works both at creation (autoStart) and mid-flight during Plan, plus cancel/restore', async () => {
  const { store, projectId, cleanup } = createTempStore();
  const dispatched: DispatchStageRunInput[] = [];
  try {
    const service = createTicketService({
      store,
      dispatchStageRun: async (input) => {
        dispatched.push(input);
      },
    });

    // Skip Plan at creation with autoStart
    const direct = await service.create({
      title: '简单文案修复',
      projectId,
      skipPlan: true,
      autoStart: true,
    });
    assert.equal(direct.status, 'in_progress');
    assert.equal(direct.stages[0]?.status, 'skipped');
    assert.equal(direct.stages[1]?.status, 'running');
    assert.equal(dispatched[0]?.stage.kind, 'implement');

    // Skip Plan mid-flight while Plan is running
    const complex = await service.create({
      title: '中途决定跳过规划',
      projectId,
      skipPlan: false,
      autoStart: true,
    });
    assert.equal(complex.stages[0]?.status, 'running');
    const skipped = await service.skipPlan(complex.id);
    assert.equal(skipped.stages[0]?.status, 'skipped');
    assert.equal(skipped.stages[1]?.status, 'running');

    // Cancel & Restore
    const canceled = await service.cancel(complex.id);
    assert.equal(canceled.status, 'canceled');
    const restored = service.restore(complex.id);
    assert.equal(restored.status, 'backlog');
  } finally {
    cleanup();
  }
});

test('hardening: dispatch failure moves ticket to needs_attention, late Plan events are ignored after skip, and ref-counted providers stay isolated', async () => {
  const { store, projectId, cleanup } = createTempStore();
  const stopped: string[] = [];
  const u1 = registerSessionScopeProvider(ticketScopeProvider);
  const u2 = registerSessionScopeProvider(ticketScopeProvider);
  try {
    // Releasing first handle must NOT drop provider while second handle is active
    u1();
    let shouldFailDispatch = false;
    const service = createTicketService({
      store,
      stopSessionRun: async (sessionId) => {
        stopped.push(sessionId);
      },
      dispatchStageRun: async () => {
        if (shouldFailDispatch) throw new Error('GATEWAY_OFFLINE');
      },
    });

    const ticket = await service.create({ title: '容错验证', projectId, autoStart: true });
    const planSessionId = ticket.stages[0]?.sessionId;
    assert.ok(planSessionId);
    // Provider still active after u1()
    assert.equal(listHiddenSessionIds(store).has(planSessionId), true);

    // Mid-flight skipPlan stops running Plan session
    await service.skipPlan(ticket.id);
    assert.deepEqual(stopped, [planSessionId]);

    // Late Plan completion event must NOT revert Implement back to needs_attention (gate)
    const afterLate = syncTicketFromRun(store, {
      sessionId: planSessionId,
      status: 'completed',
      summary: '迟到的 Plan 结果',
    });
    assert.equal(afterLate?.status, 'in_progress');
    assert.equal(afterLate?.stages[0]?.status, 'skipped');

    // Accept archives all bound sessions so DevelopmentWorktrees.reclaim() can succeed
    await service.accept(ticket.id);
    assert.equal(store.get('sessions', planSessionId).status, 'archived');

    // Dispatch failure transitions ticket cleanly to needs_attention (error) instead of zombie in_progress
    shouldFailDispatch = true;
    const failing = await service.create({ title: '派发失败回滚测试', projectId });
    await assert.rejects(() => service.start(failing.id), /GATEWAY_OFFLINE/);
    const afterFail = service.get(failing.id);
    assert.equal(afterFail.status, 'needs_attention');
    assert.equal(afterFail.attentionKind, 'error');
    assert.equal(afterFail.stages[0]?.status, 'failed');
    assert.equal(afterFail.stages[0]?.summary, 'GATEWAY_OFFLINE');
  } finally {
    u2();
    cleanup();
  }
});

test('accept stops active running stage session and marks queued/awaiting_permission stages completed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-ticket-accept-stop-'));
  const store = new Store(dir);
  try {
    const projectId = randomUUID();
    store.put('projects', {
      id: projectId,
      name: 'Demo',
      path: dir,
      branch: 'main',
      available: true,
      createdAt: '2026-12-07T00:00:00Z',
    });

    const stoppedSessions: string[] = [];
    const service = createTicketService({
      store,
      dispatchStageRun: async () => {},
      stopSessionRun: async (sessionId) => {
        stoppedSessions.push(sessionId);
      },
    });

    const ticket = await service.create({
      projectId,
      title: 'Running ticket accepted early',
      skipPlan: true,
      autoStart: true,
    });
    const implStage = ticket.stages.find((s) => s.kind === 'implement');
    assert.ok(implStage?.sessionId);

    const accepted = await service.accept(ticket.id);
    assert.equal(accepted.status, 'done');
    assert.deepEqual(stoppedSessions, [implStage.sessionId]);
    assert.equal(accepted.stages.find((s) => s.id === implStage.id)?.status, 'completed');
    assert.equal(store.get('sessions', implStage.sessionId).status, 'archived');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('create inherits project branch, confirmPlan injects Plan summary into Implement, and runReview executes Review stage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-ticket-gaps-'));
  const store = new Store(dir);
  try {
    const projectId = randomUUID();
    store.put('projects', {
      id: projectId,
      name: 'Demo',
      path: dir,
      branch: 'feat/custom-base',
      available: true,
      createdAt: '2026-12-08T00:00:00Z',
    });

    const prompts: Array<{ kind: string; prompt: string }> = [];
    const service = createTicketService({
      store,
      dispatchStageRun: async ({ stage, prompt }) => {
        prompts.push({ kind: stage.kind, prompt });
      },
      readStageSummary: () => '1. 新增 foo.ts\n2. 补充单测并运行 check',
    });

    const created = await service.create({
      projectId,
      title: 'Gap verification ticket',
    });
    assert.equal(created.baseBranch, 'feat/custom-base');

    const started = await service.start(created.id);
    const planSessionId = started.stages[0]?.sessionId;
    assert.ok(planSessionId);

    syncTicketFromRun(store, { sessionId: planSessionId, status: 'completed' });
    const afterConfirm = await service.confirmPlan(created.id);
    assert.equal(afterConfirm.stages[0]?.summary, '1. 新增 foo.ts\n2. 补充单测并运行 check');
    assert.match(prompts[1]?.prompt ?? '', /已确认的方案摘要：/);
    assert.match(prompts[1]?.prompt ?? '', /新增 foo\.ts/);

    const implSessionId = afterConfirm.stages[1]?.sessionId;
    assert.ok(implSessionId);
    syncTicketFromRun(store, { sessionId: implSessionId, status: 'completed' });

    const reviewing = await service.runReview(created.id);
    assert.equal(reviewing.status, 'in_progress');
    const reviewStage = reviewing.stages.find((s) => s.kind === 'review');
    assert.equal(reviewStage?.status, 'running');
    assert.ok(reviewStage?.sessionId);
    assert.match(prompts[2]?.prompt ?? '', /Review 只读自检阶段/);

    const reviewed = syncTicketFromRun(store, {
      sessionId: reviewStage.sessionId,
      status: 'completed',
      summary: 'Diff 完整，单测通过。',
    });
    assert.equal(reviewed?.status, 'in_review');
    assert.equal(reviewed?.stages.find((s) => s.kind === 'review')?.status, 'completed');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
