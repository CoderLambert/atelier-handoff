/**
 * @file 管理桌面会话规划模式及忙时待生效意图。
 * @implementation 在接受消息和写入会话模式时复核版本；旧队列不会读取或修改该意图。
 * @updated 2026-11-30T14:20:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import type {
  PlanMode,
  PlanModeInput,
  SessionPlanMode,
} from '#shared/sessions/session-commands.js';
import { AppError, now, type Session } from '#shared/types.js';
import type { StoreContract as Store } from '#server/infra/store/store-types.js';

type ModeStore = Pick<Store, 'get' | 'update' | 'event' | 'transaction' | 'repos' | 'sideChats'>;
type ModeScope = Pick<Store, 'sideChats'>;

export function supportsSessionPlan(store: ModeScope, session: Session): boolean {
  return (
    session.projectId !== null &&
    session.projectId !== channelAssistantProjectId &&
    !session.origin &&
    !session.creatingFork &&
    !store.sideChats.get(session.id)
  );
}

export function requireSessionPlan(store: ModeScope, session: Session, writable = true): void {
  if (!supportsSessionPlan(store, session) || (writable && session.status !== 'active'))
    throw new AppError('SESSION_COMMAND_UNAVAILABLE', '此会话不能使用桌面规划命令。', 403);
}

export function planVersionConflict(): AppError {
  return new AppError('PLAN_MODE_CHANGED', '规划模式已变化，请确认后重试。', 409);
}

export function planChanged(store: Pick<Store, 'event'>, sessionId: string): void {
  store.event(`session-${sessionId}`, sessionId, 'session.plan_changed');
}

export function storePlanMode(
  store: Pick<Store, 'update' | 'event'>,
  session: Session,
  mode: PlanMode,
  pending?: PlanMode,
): SessionPlanMode | undefined {
  const before = session.planMode;
  if ((before?.mode ?? 'off') === mode && before?.pending === pending) return before;
  // Once used, keep an off tombstone so a stale initial null cannot win an on/off ABA race.
  const planMode: SessionPlanMode = { mode, ...(pending && { pending }), version: randomUUID() };
  store.update('sessions', session.id, { planMode, updatedAt: now() });
  planChanged(store, session.id);
  return planMode;
}

export function changeSessionPlanMode(
  store: ModeStore,
  sessionId: string,
  input: PlanModeInput,
): SessionPlanMode | undefined {
  return store.transaction(() => {
    const session = store.get('sessions', sessionId);
    requireSessionPlan(store, session);
    if ((session.planMode?.version ?? null) !== input.expectedVersion) throw planVersionConflict();
    const active = store.repos.runs.findActiveBySession(sessionId);
    if (active?.livePlan?.phase === 'planning')
      throw new AppError('SESSION_COMMAND_BUSY', '请先处理当前规划或停止本轮。', 409);
    if (active || store.repos.messageQueue.hasPending(sessionId)) {
      const current = session.planMode?.mode ?? 'off';
      return storePlanMode(
        store,
        session,
        current,
        current === input.mode ? undefined : input.mode,
      );
    }
    return storePlanMode(store, session, input.mode);
  });
}
