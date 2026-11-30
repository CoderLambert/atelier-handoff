/**
 * @file 校验定时任务引用的会话及其当前工作区。
 * @implementation 隐藏侧聊不能作为目标；工作区归属由项目引用与工作树共同决定。
 * @updated 2026-11-30T00:00:00+08:00
 */
import { AppError } from '../../../shared/errors.js';
import { requireConsumerWorkspace, type ConsumerScopeStore } from '../runs/consumer-scope.js';

export function requireScheduleTarget(
  store: ConsumerScopeStore,
  projectId: string,
  sessionId: string,
) {
  if (store.sideChats.isHidden(sessionId)) throw new AppError('NOT_FOUND', '会话不存在。', 404);
  const session = store.get('sessions', sessionId);
  const scope = requireConsumerWorkspace(store, sessionId, projectId);
  if (session.status !== 'active') {
    throw new AppError('SCHEDULE_TARGET_ARCHIVED', '目标会话已归档，请先恢复或更换目标。', 409);
  }
  return scope;
}

export function isUnavailableScheduleTarget(error: unknown): error is AppError {
  return (
    error instanceof AppError &&
    (error.code === 'NOT_FOUND' ||
      error.code === 'RUN_SCOPE_MISMATCH' ||
      error.code === 'WORKTREE_UNAVAILABLE' ||
      error.code === 'SCHEDULE_TARGET_ARCHIVED')
  );
}
