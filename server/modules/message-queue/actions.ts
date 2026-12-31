/**
 * @file 执行会话待处理消息的插入、撤回与恢复。
 * @implementation 复核投递与队首状态，外部引擎队列仅允许已验证档位，保留撤回、复核和降权。
 * @updated 2027-01-01T03:11:44+08:00
 */
import type { RunPermissionModeInput } from '#shared/run/permission-tier.js';
import { AppError, type Session } from '#shared/types.js';
import {
  type Runner,
  queueExtensionResend,
  queueScopeChanged,
  type MessageQueue,
  type StartRun,
} from '#server/modules/runs/index.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { LiveInsertion } from './live-insertion.js';

export function createQueueActions({
  store,
  messageQueue,
  runner,
  liveInsertion,
  worktrees,
  createRun,
  queueChanged,
  wakeQueue,
}: {
  store: Pick<Store, 'get' | 'event' | 'transaction' | 'gitWorktrees' | 'repos' | 'sideChats'>;
  messageQueue: Pick<
    MessageQueue,
    | 'pending'
    | 'prioritize'
    | 'withdraw'
    | 'resume'
    | 'snapshot'
    | 'block'
    | 'updatePendingApprovalMode'
  >;
  runner: Pick<Runner, 'stop'>;
  liveInsertion: Pick<LiveInsertion, 'insertionAction' | 'insertLive'>;
  worktrees: Pick<DevelopmentWorktrees, 'resolveSession'>;
  createRun: StartRun;
  queueChanged(id: string): void;
  wakeQueue(): void;
}) {
  const notify = (id: string) => {
    queueChanged(id);
    wakeQueue();
  };

  return {
    async insert(id: string, itemId: string, runId: string, mode: 'live' | 'priority') {
      const active = store.get('runs', runId);
      if (active.sessionId !== id)
        throw new AppError('QUEUE_CHANGED', '消息和当前运行不属于同一会话。', 409);
      const item = messageQueue.pending(id, itemId);
      if (!item && store.repos.messages.existsInRun(itemId, runId)) return;
      if (
        item?.target_run_id === runId &&
        (item.delivery === 'waiting' || item.delivery === 'sending')
      )
        return;
      if (
        !item ||
        item.delivery ||
        !['running', 'awaiting_permission'].includes(active.status) ||
        mode !== liveInsertion.insertionAction(item, active)
      )
        throw new AppError('QUEUE_CHANGED', '当前运行或排队消息已变化，请刷新后重试。', 409);
      if (mode === 'priority') {
        messageQueue.prioritize(item);
        runner.stop(runId);
        notify(id);
        return;
      }
      await liveInsertion.insertLive(item, active, 'now');
    },
    withdraw(id: string, itemId: string) {
      store.get('sessions', id);
      messageQueue.withdraw(id, itemId);
      notify(id);
    },
    async resume(session: Session, reviewItemId?: string) {
      const { id } = session;
      if (session.status !== 'active')
        throw new AppError('SESSION_ARCHIVED', '请先恢复归档会话。', 409);
      if (store.gitWorktrees.forSession(id)) await worktrees.resolveSession(session);
      store.get('sessions', id);
      const head = messageQueue.snapshot(id).items.find((item) => !item.delivery);
      const cannotResume = () => new AppError('QUEUE_EXTENSION_STALE', queueExtensionResend, 409);
      if (head?.error === queueExtensionResend) throw cannotResume();
      if (reviewItemId) {
        const item = messageQueue.pending(id, reviewItemId);
        if (!item || head?.id !== reviewItemId || !head.scopeChanged)
          throw new AppError('QUEUE_CHANGED', '待复核的队列消息已变化。', 409);
        try {
          await createRun(id, undefined, null, item, { reviewScope: true });
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'EXTENSION_CHANGED') throw error;
          if (messageQueue.block(item, queueExtensionResend)) notify(id);
          throw cannotResume();
        }
      } else {
        if (head?.scopeChanged)
          throw new AppError(queueScopeChanged, '请复核当前授权后继续这条消息。', 409);
        messageQueue.resume(id);
      }
      notify(id);
    },
    syncPermissionMode(session: Session, input: RunPermissionModeInput) {
      if (session.status !== 'active')
        throw new AppError('SESSION_ARCHIVED', '请先恢复归档会话。', 409);
      if (session.projectId === null || store.sideChats.get(session.id)?.promoted === false) {
        throw new AppError('RUN_PERMISSION_MODE_UNSUPPORTED', '当前会话不支持同步审批档位。', 403);
      }
      const binding = store.repos.interop.binding(session.id);
      if (binding && binding.engine !== 'claude' && input.approvalMode)
        throw new AppError('RUN_PERMISSION_MODE_UNSUPPORTED', '当前引擎不支持自动审批。', 403);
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
      const nextMaxSearchChargeFen =
        input.approvalMode === 'automatic' ? input.maxSearchChargeFen : undefined;
      const updatedQueued = store.transaction(() => {
        const count = messageQueue.updatePendingApprovalMode(
          session.id,
          input.approvalMode,
          nextMaxSearchChargeFen,
        );
        if (count > 0) {
          store.event(
            `session-${session.id}`,
            session.id,
            'session.queue_permission_mode_changed',
            {
              approvalMode: input.approvalMode,
              maxSearchChargeFen: nextMaxSearchChargeFen ?? null,
              updatedQueued: count,
            },
          );
        }
        return count;
      });
      if (updatedQueued > 0) queueChanged(session.id);
      return { updatedQueued };
    },
  };
}

export type QueueActions = ReturnType<typeof createQueueActions>;
