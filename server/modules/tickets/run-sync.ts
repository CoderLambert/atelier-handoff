/**
 * @file 将底层原子会话的 Run 状态同步到工单与阶段状态机。
 * @implementation 映射运行中、待审批、失败中断与阶段完成事件，自动驱动工单在执行中、待介入与待验收间流转。
 * @updated 2026-12-07T07:05:00-06:00
 */
import { now } from '#shared/errors.js';
import type { TicketDetail, TicketStageStatus, TicketStatus } from '#shared/tickets/types.js';
import type { Run } from '#shared/types.js';
import type { Store } from '#server/store.js';

export interface TicketRunSyncInput {
  sessionId: string;
  status: Run['status'];
  summary?: string | null;
}

export function syncTicketFromRun(
  store: Pick<Store, 'transaction' | 'tickets'>,
  run: TicketRunSyncInput,
): TicketDetail | undefined {
  const ref = store.tickets.findSessionRef(run.sessionId);
  if (!ref) return undefined;

  return store.transaction(() => {
    const detail = store.tickets.getDetail(ref.ticketId);
    if (!detail) return undefined;
    if (detail.status === 'done' || detail.status === 'canceled') return detail;

    const stage = detail.stages.find((item) => item.id === ref.stageId);
    if (!stage) return detail;
    if (stage.status === 'skipped' || stage.status === 'completed') return detail;

    const at = now();
    let nextStageStatus: TicketStageStatus = stage.status;
    let nextTicketStatus: TicketStatus = detail.status;
    let nextAttention = detail.attentionKind;

    if (run.status === 'queued') {
      nextStageStatus = 'queued';
      nextTicketStatus = 'in_progress';
      nextAttention = null;
    } else if (run.status === 'running') {
      nextStageStatus = 'running';
      nextTicketStatus = 'in_progress';
      nextAttention = null;
    } else if (run.status === 'awaiting_permission') {
      nextStageStatus = 'awaiting_permission';
      nextTicketStatus = 'needs_attention';
      nextAttention = 'permission';
    } else if (
      run.status === 'failed' ||
      run.status === 'interrupted' ||
      run.status === 'stopped'
    ) {
      nextStageStatus = 'failed';
      nextTicketStatus = 'needs_attention';
      nextAttention = 'error';
    } else if (run.status === 'completed') {
      if (stage.kind === 'plan') {
        nextStageStatus = 'awaiting_gate';
        nextTicketStatus = 'needs_attention';
        nextAttention = 'gate';
      } else {
        nextStageStatus = 'completed';
        nextTicketStatus = 'in_review';
        nextAttention = null;
      }
    }

    store.tickets.saveStage({
      ...stage,
      status: nextStageStatus,
      ...(run.summary !== undefined ? { summary: run.summary } : {}),
      updatedAt: at,
    });
    store.tickets.saveTicket({
      id: detail.id,
      seq: detail.seq,
      code: detail.code,
      title: detail.title,
      description: detail.description,
      projectId: detail.projectId,
      baseBranch: detail.baseBranch,
      branch: detail.branch,
      useWorktree: detail.useWorktree,
      worktreeId: detail.worktreeId,
      worktreeCleaned: detail.worktreeCleaned,
      status: nextTicketStatus,
      attentionKind: nextAttention,
      skipPlan: detail.skipPlan,
      sortOrder: detail.sortOrder,
      createdAt: detail.createdAt,
      updatedAt: at,
      archivedAt: detail.archivedAt,
    });
    return store.tickets.getDetail(detail.id);
  });
}
