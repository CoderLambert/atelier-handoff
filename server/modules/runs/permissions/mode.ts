/**
 * @file 提供运行中即时切换审批档位的领域用例。
 * @implementation 拒绝外部会话提升至自动化档位，保留受控运行降权，并在同一事务内同步队列与审计事件。
 * @updated 2027-01-01T03:11:44+08:00
 */
import type { RunPermissionModeInput } from '#shared/run/permission-tier.js';
import { AppError, activeStatuses, type Run } from '#shared/types.js';
import type { Store } from '#server/store.js';
import type { MessageQueue } from '../message-queue.js';

export type PermissionModeStore = Pick<
  Store,
  'get' | 'put' | 'event' | 'transaction' | 'repos' | 'sideChats'
>;

export function changeRunPermissionMode(
  {
    store,
    messageQueue,
  }: {
    store: PermissionModeStore;
    messageQueue: Pick<MessageQueue, 'updatePendingApprovalMode'>;
  },
  runId: string,
  input: RunPermissionModeInput,
): Run {
  return store.transaction(() => {
    const run = store.get('runs', runId);
    if (!activeStatuses.includes(run.status) || run.status === 'stopping')
      throw new AppError('RUN_NOT_ACTIVE', '当前运行已停止或结束，无法切换权限档位。', 409);

    const binding = store.repos.interop.binding(run.sessionId);
    if (
      (binding && binding.engine !== 'claude' && input.approvalMode) ||
      run.mode !== 'edit' ||
      run.executor === 'native-v1' ||
      run.retryOf !== null ||
      run.projectId === null ||
      run.livePlan?.phase === 'planning' ||
      run.purpose === 'plan-proposal' ||
      run.purpose === 'compact' ||
      store.sideChats.get(run.sessionId)?.promoted === false
    ) {
      throw new AppError(
        'RUN_PERMISSION_MODE_UNSUPPORTED',
        '当前运行不支持即时切换审批档位。',
        403,
      );
    }

    const session = store.get('sessions', run.sessionId);
    if (session.status !== 'active')
      throw new AppError('SESSION_ARCHIVED', '请先恢复归档会话。', 409);

    if (input.maxSearchChargeFen !== undefined && input.approvalMode !== 'automatic')
      throw new AppError('AUTOMATION_BUDGET_INVALID', '费用上限适用于本轮全工具自动化。', 400);

    if (
      input.maxSearchChargeFen !== undefined &&
      (!Number.isInteger(input.maxSearchChargeFen) ||
        input.maxSearchChargeFen < 0 ||
        input.maxSearchChargeFen > 100_000)
    ) {
      throw new AppError('AUTOMATION_BUDGET_INVALID', '费用上限须为 0 至 100000 的整数。', 400);
    }

    const previous = run.approvalMode ?? null;
    const nextApprovalMode = input.approvalMode ?? undefined;
    const nextMaxSearchChargeFen =
      nextApprovalMode === 'automatic' ? input.maxSearchChargeFen : undefined;

    const { approvalMode: _prevMode, maxSearchChargeFen: _prevBudget, ...baseRun } = run;
    const nextRun: Run = {
      ...baseRun,
      ...(nextApprovalMode ? { approvalMode: nextApprovalMode } : {}),
      ...(nextMaxSearchChargeFen !== undefined
        ? { maxSearchChargeFen: nextMaxSearchChargeFen }
        : {}),
    };

    store.put('runs', nextRun);
    const updatedQueued = messageQueue.updatePendingApprovalMode(
      run.sessionId,
      input.approvalMode,
      nextMaxSearchChargeFen,
    );
    store.event(run.id, run.sessionId, 'run.permission_mode_changed', {
      previous,
      approvalMode: input.approvalMode,
      maxSearchChargeFen: nextMaxSearchChargeFen ?? null,
      updatedQueued,
    });
    return nextRun;
  });
}
