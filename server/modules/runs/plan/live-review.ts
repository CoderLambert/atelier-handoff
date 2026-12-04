/**
 * @file 管理同轮规划评审的持久记录与有界等待。
 * @implementation 事务提交后唤醒本进程中的原生调用；批准仅在运行时核对成功批次后兑现。
 * @updated 2026-11-30T14:30:00+08:00
 */
import { randomUUID } from 'node:crypto';
import {
  livePlanDecisionSchema,
  planRevisionDetailSchema,
  type LivePlanDecision,
  type LivePlanRevisionSummary,
  type PlanRevisionDetail,
} from '#shared/sessions/session-commands.js';
import { AppError, now, type Run, type Session } from '#shared/types.js';
import type { StoreContract as Store } from '#server/infra/store/store-types.js';
import { planChanged, requireSessionPlan, storePlanMode } from './session-mode.js';

type LivePlanStateStore = Pick<Store, 'get' | 'update' | 'event' | 'transaction'>;
type ReviewStore = LivePlanStateStore & Pick<Store, 'repos' | 'sideChats' | 'gitWorktrees'>;
type ReviewIdentity = { revision: string; sdkSessionId: string; toolUseId: string };
type ReviewOutcome = {
  revision: string;
  action: LivePlanDecision['action'] | 'expired' | 'interrupted';
  feedback?: string;
};
type ReviewState = LivePlanRevisionSummary['state'];
type ReviewWaiter = { revision: string; settle(outcome?: ReviewOutcome): void; live(): boolean };
const reviewWaiters = new WeakMap<LivePlanStateStore, Map<string, ReviewWaiter>>();
export const livePlanReviewTimeoutMs = 10 * 60_000;

export function stalePlan(): AppError {
  return new AppError('PLAN_STALE', '方案已变化，请刷新或重新规划。', 409);
}

function missing(): AppError {
  return new AppError('NOT_FOUND', '方案不存在。', 404);
}

/** Recognize an ATX H1, not an example contained in a fenced code block. */
export function livePlanTitle(text: string): string | undefined {
  let fence: string | undefined;
  for (const line of text.split(/\r?\n/u)) {
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    const marker = opening?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && !opening[2]?.trim())
        fence = undefined;
      continue;
    }
    if (fence) continue;
    const title = /^ {0,3}#[\t ]+(.+)$/u
      .exec(line)?.[1]
      ?.trim()
      .replace(/(?:^|[ \t])#+$/u, '')
      .trim();
    if (title) return title;
  }
  return undefined;
}

function workspaceBinding(store: ReviewStore, session: Session): string {
  if (!session.projectId) throw stalePlan();
  const { path, available } = store.get('projects', session.projectId);
  if (!available) throw stalePlan();
  const row = store.gitWorktrees.forSession(session.id);
  return JSON.stringify({
    path,
    ...(row && {
      id: row.id,
      projectId: row.projectId,
      repositoryId: row.repositoryId,
      mode: row.mode,
      branch: row.branch,
      directoryIdentity: row.directoryIdentity,
      adminIdentity: row.adminIdentity,
    }),
  });
}

function assertPlanning(store: ReviewStore, session: Session, run: Run): void {
  requireSessionPlan(store, session);
  if (
    run.status !== 'running' ||
    run.mode !== 'readonly' ||
    !run.workspacePath ||
    run.purpose !== 'plan-proposal' ||
    run.livePlan?.phase !== 'planning' ||
    run.projectId !== session.projectId ||
    session.planMode?.mode !== 'on' ||
    session.agentRevisionId !== run.agent?.revisionId ||
    store.repos.runs.latestBySession(session.id)?.id !== run.id
  )
    throw stalePlan();
}

function requireEditAgent(store: ReviewStore, run: Run): void {
  if (run.agent && store.get('agentRevisions', run.agent.revisionId).config.mode !== 'edit')
    throw new AppError('AGENT_MODE_DENIED', '此智能体只允许只读运行。', 403);
}

function updateRevision(
  store: LivePlanStateStore,
  run: Run,
  state: ReviewState,
  phase?: 'editing' | 'ended',
): void {
  if (!run.livePlan) throw stalePlan();
  const latest = run.livePlan.revisions.at(-1);
  store.update('runs', run.id, {
    livePlan: {
      phase: phase ?? run.livePlan.phase,
      revisions: latest
        ? [...run.livePlan.revisions.slice(0, -1), { ...latest, state, decidedAt: now() }]
        : [],
    },
  });
  planChanged(store, run.sessionId);
}

export async function awaitLivePlanReview(
  store: Store,
  run: Run,
  input: { sdkSessionId: string; toolUseId: string; text: string; title: string },
  signal: AbortSignal,
): Promise<ReviewOutcome> {
  const { sdkSessionId, toolUseId, text, title } = input;
  const revision = randomUUID();
  if (signal.aborted) return { revision, action: 'interrupted' };
  const summary = {
    revision,
    title,
    state: 'review',
    createdAt: now(),
  } satisfies LivePlanRevisionSummary;
  const validated = planRevisionDetailSchema.safeParse({ ...summary, text });
  if (!validated.success || !sdkSessionId || !toolUseId || livePlanTitle(text) !== title)
    throw new AppError('PLAN_INVALID', '方案必须含有非空一级标题并符合长度限制。', 400);
  const waiters = reviewWaiters.get(store) ?? new Map<string, ReviewWaiter>();
  reviewWaiters.set(store, waiters);
  const initialDeadline = Date.now() + livePlanReviewTimeoutMs;
  return new Promise<ReviewOutcome>((resolve, reject) => {
    const stop = (action: 'expired' | 'interrupted') => {
      try {
        store.transaction(() => {
          const current = store.get('runs', run.id);
          const latest = current.livePlan?.revisions.at(-1);
          if (latest?.revision === revision && ['review', 'approving'].includes(latest.state))
            updateRevision(store, current, action, 'ended');
        });
      } catch (error) {
        reject(error);
      } finally {
        waiter.settle({ revision, action });
      }
    };
    const abort = () => stop('interrupted');
    const timer = setTimeout(() => stop('expired'), livePlanReviewTimeoutMs);
    timer.unref();
    const waiter: ReviewWaiter = {
      revision,
      live: () => !signal.aborted && Date.now() < initialDeadline,
      settle(outcome) {
        if (outcome?.action !== 'approve') {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          if (waiters.get(run.id) === waiter) waiters.delete(run.id);
        }
        if (outcome) resolve(outcome);
      },
    };
    try {
      store.transaction(() => {
        const session = store.get('sessions', run.sessionId);
        const current = store.get('runs', run.id);
        assertPlanning(store, session, current);
        if (!current.livePlan || waiters.has(run.id)) throw stalePlan();
        if (
          !store.repos.livePlanReviews.insert({
            revision,
            runId: run.id,
            sessionId: session.id,
            sdkSessionId,
            toolUseId,
            text,
            workspaceBinding: workspaceBinding(store, session),
          })
        )
          throw stalePlan();
        store.update('runs', run.id, {
          livePlan: { phase: 'planning', revisions: [...current.livePlan.revisions, summary] },
        });
        waiters.set(run.id, waiter);
        signal.addEventListener('abort', abort, { once: true });
        planChanged(store, run.sessionId);
      });
    } catch (error) {
      waiter.settle();
      reject(error);
    }
  });
}

export function livePlanRevision(
  store: ReviewStore,
  sessionId: string,
  run: Run,
  revision: string,
): PlanRevisionDetail {
  if (run.sessionId !== sessionId) throw missing();
  const summary = run.livePlan?.revisions.find((item) => item.revision === revision);
  const row = summary && store.repos.livePlanReviews.get(sessionId, run.id, revision);
  if (!summary || !row) throw missing();
  return { ...summary, text: row.text, ...(row.feedback !== null && { feedback: row.feedback }) };
}

export function decideLivePlan(
  store: Store,
  sessionId: string,
  runId: string,
  input: LivePlanDecision,
): void {
  const decision = livePlanDecisionSchema.parse(input);
  const { revision, action, feedback } = decision;
  const waiter = reviewWaiters.get(store)?.get(runId);
  const applied = store.transaction(() => {
    const session = store.get('sessions', sessionId);
    requireSessionPlan(store, session);
    const run = store.get('runs', runId);
    if (run.sessionId !== sessionId || !run.livePlan) throw missing();
    const latest = run.livePlan.revisions.at(-1);
    const row =
      latest?.revision === revision && store.repos.livePlanReviews.get(sessionId, runId, revision);
    if (!latest || !row) throw stalePlan();
    if (row.action !== null) {
      const same = row.action === action && row.feedback === (feedback ?? null);
      if (
        same &&
        ((action === 'approve' && latest.state === 'approved') ||
          (action === 'approve' &&
            latest.state === 'approving' &&
            waiter?.revision === revision &&
            waiter.live()) ||
          (action === 'revise' && latest.state === 'revised') ||
          (action === 'dismiss' && latest.state === 'dismissed'))
      )
        return false;
      throw stalePlan();
    }
    assertPlanning(store, session, run);
    if (
      latest.state !== 'review' ||
      waiter?.revision !== revision ||
      !waiter.live() ||
      workspaceBinding(store, session) !== row.workspaceBinding
    )
      throw stalePlan();
    if (action === 'approve') requireEditAgent(store, run);
    if (!store.repos.livePlanReviews.decide(sessionId, runId, decision)) throw stalePlan();
    const state =
      action === 'approve' ? 'approving' : action === 'revise' ? 'revised' : 'dismissed';
    updateRevision(store, run, state, action === 'dismiss' ? 'ended' : undefined);
    return true;
  });
  if (applied) waiter?.settle({ revision, action, feedback });
}

export function activateLivePlan(
  store: Store,
  run: Run,
  proposal: ReviewIdentity & { workspace: string },
): void {
  const { revision, sdkSessionId, toolUseId, workspace } = proposal;
  const waiter = reviewWaiters.get(store)?.get(run.id);
  store.transaction(() => {
    const current = store.get('runs', run.id);
    const session = store.get('sessions', run.sessionId);
    assertPlanning(store, session, current);
    const latest = current.livePlan?.revisions.at(-1);
    const row = store.repos.livePlanReviews.get(session.id, run.id, revision);
    if (
      waiter?.revision !== revision ||
      !waiter.live() ||
      latest?.revision !== revision ||
      latest.state !== 'approving' ||
      row?.action !== 'approve' ||
      row.sdkSessionId !== sdkSessionId ||
      row.toolUseId !== toolUseId ||
      row.workspaceBinding !== workspaceBinding(store, session) ||
      current.workspacePath !== workspace ||
      run.workspacePath !== workspace
    )
      throw stalePlan();
    requireEditAgent(store, current);
    store.update('runs', current.id, { mode: 'edit' });
    updateRevision(store, current, 'approved', 'editing');
    storePlanMode(store, session, 'off');
  });
  waiter?.settle();
}

export function endLivePlan(store: LivePlanStateStore, run: Run): void {
  if (!run.livePlan) return;
  const waiter = reviewWaiters.get(store)?.get(run.id);
  store.transaction(() => {
    const current = store.get('runs', run.id);
    const plan = current.livePlan;
    if (!plan || plan.phase === 'ended') return;
    const latest = plan.revisions.at(-1);
    if (latest && (latest.state === 'review' || latest.state === 'approving')) {
      updateRevision(store, current, 'interrupted', 'ended');
    } else {
      store.update('runs', current.id, { livePlan: { ...plan, phase: 'ended' } });
      planChanged(store, current.sessionId);
    }
  });
  if (waiter) waiter.settle({ revision: waiter.revision, action: 'interrupted' });
}
