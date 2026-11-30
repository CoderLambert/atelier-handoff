/**
 * @file 校验定时任务派发回执。
 * @implementation 按任务、会话和持久回执匹配派发，并在运行提交事务关联实际 Run。
 * @updated 2026-11-30T18:22:00+08:00
 */
import { AppError } from '../../../shared/errors.js';
import type { Store } from '../../store.js';
import type { ScheduleDispatch } from './message-input.js';

type DispatchStore = Pick<Store, 'repos'>;

export function requireScheduleDispatch(
  store: DispatchStore,
  dispatch: ScheduleDispatch,
  sessionId: string,
  runId?: string,
) {
  const task = store.repos.schedules.find(dispatch.taskId);
  const receipt = store.repos.schedules.findRunById(dispatch.runRecordId);
  if (
    !task ||
    !receipt ||
    receipt.taskId !== task.id ||
    receipt.targetSessionId !== sessionId ||
    (receipt.runId !== null && receipt.runId !== runId) ||
    (!runId && receipt.status !== 'dispatched') ||
    (task.targetMode !== 'new' && task.targetSessionId !== sessionId) ||
    task.pauseReason === 'target_deleted'
  )
    throw new AppError('SCHEDULE_CONFLICT', '定时任务派发目标已变化。', 409);
  return task;
}

export function associateScheduleRun(
  store: DispatchStore,
  dispatch: ScheduleDispatch,
  sessionId: string,
  runId: string,
) {
  requireScheduleDispatch(store, dispatch, sessionId, runId);
  if (!store.repos.schedules.associateRun(dispatch.taskId, dispatch.runRecordId, sessionId, runId))
    throw new AppError('SCHEDULE_CONFLICT', '定时任务派发回执已变化。', 409);
}
