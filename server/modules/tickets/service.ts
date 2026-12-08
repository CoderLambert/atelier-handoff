/**
 * @file 实现项目工单核心领域服务与状态机编排。
 * @implementation 协调建单、分支与按需 Worktree 准备、Plan 确认/跳过、阶段原子会话创建与派发、打回 Fix、验收及取消恢复。
 * @updated 2026-12-07T07:05:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { AppError, now } from '#shared/errors.js';
import {
  permissionTierToExecutionFields,
  type PermissionTier,
} from '#shared/run/permission-tier.js';
import {
  createTicketInputSchema,
  defaultTicketBranch,
  formatTicketCode,
  startTicketInputSchema,
  ticketFixInputSchema,
  updateTicketInputSchema,
  type Ticket,
  type TicketDetail,
  type TicketStage,
} from '#shared/tickets/types.js';
import { emptyDraft, type Project, type Session } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { buildStagePrompt } from './prompts.js';

export interface ProvisionTicketWorkspaceResult {
  worktreeId: string | null;
}

export interface DispatchStageRunInput {
  ticket: Ticket;
  stage: TicketStage;
  sessionId: string;
  projectId: string;
  prompt: string;
  permissionTier: PermissionTier;
}

export interface TicketServiceDependencies {
  store: Pick<Store, 'get' | 'put' | 'update' | 'transaction' | 'tickets' | 'gitWorktrees'>;
  provisionWorkspace?: (
    project: Project,
    ticket: Ticket,
  ) => Promise<ProvisionTicketWorkspaceResult>;
  dispatchStageRun?: (input: DispatchStageRunInput) => Promise<void>;
  stopSessionRun?: (sessionId: string) => Promise<void>;
  reclaimWorkspace?: (project: Project, ticket: Ticket) => Promise<void>;
  readStageSummary?: (sessionId: string) => string | null;
  onTicketChanged?: (ticket: TicketDetail) => void;
}

function stripDetail(detail: TicketDetail): Ticket {
  const { stages: _stages, sessionRefs: _refs, ...ticket } = detail;
  return ticket;
}

export function createTicketService({
  store,
  provisionWorkspace,
  dispatchStageRun,
  stopSessionRun,
  reclaimWorkspace,
  readStageSummary,
  onTicketChanged,
}: TicketServiceDependencies) {
  function requireDetail(id: string): TicketDetail {
    const detail = store.tickets.getDetail(id);
    if (!detail) throw new AppError('NOT_FOUND', '工单不存在或已删除。', 404);
    return detail;
  }

  function emitChanged(id: string): TicketDetail {
    const detail = requireDetail(id);
    onTicketChanged?.(detail);
    return detail;
  }

  function allocateStageSession(
    ticket: Ticket,
    stage: TicketStage,
    role: 'primary' | 'retry' = 'primary',
  ): Session {
    const at = now();
    const fields = permissionTierToExecutionFields(stage.permissionTier);
    const session: Session = {
      id: randomUUID(),
      projectId: null,
      title: `${ticket.code} · ${stage.label}`,
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: {
        ...emptyDraft(),
        mode: fields.mode,
        executionPreference: fields.executionPreference,
        ...(fields.approvalMode ? { approvalMode: fields.approvalMode } : {}),
      },
    };
    if (stage.sessionId && stage.sessionId !== session.id) {
      try {
        store.update('sessions', stage.sessionId, { status: 'archived', updatedAt: at });
      } catch {
        /* Ignore if previous stage session was already cleaned up. */
      }
    }
    store.put('sessions', session);
    if (ticket.worktreeId) {
      store.gitWorktrees.bind(session.id, ticket.worktreeId);
    }
    store.tickets.attachSession({
      ticketId: ticket.id,
      stageId: stage.id,
      sessionId: session.id,
      projectId: ticket.projectId,
      worktreeId: ticket.worktreeId,
      role,
      createdAt: at,
    });
    store.tickets.saveStage({
      ...stage,
      sessionId: session.id,
      status: 'running',
      updatedAt: at,
    });
    return session;
  }

  async function launchStage(
    ticket: Ticket,
    stage: TicketStage,
    options?: { planSummary?: string | null },
  ): Promise<TicketDetail> {
    const session = store.transaction(() => {
      const created = allocateStageSession(ticket, stage);
      store.tickets.saveTicket({
        ...ticket,
        status: 'in_progress',
        attentionKind: null,
        updatedAt: now(),
      });
      return created;
    });
    const updated = emitChanged(ticket.id);
    if (dispatchStageRun) {
      try {
        await dispatchStageRun({
          ticket: stripDetail(updated),
          stage: updated.stages.find((s) => s.id === stage.id) ?? stage,
          sessionId: session.id,
          projectId: ticket.projectId,
          prompt: buildStagePrompt(stripDetail(updated), stage, options),
          permissionTier: stage.permissionTier,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '派发阶段运行失败。';
        store.transaction(() => {
          const latest = requireDetail(ticket.id);
          const curStage = latest.stages.find((s) => s.id === stage.id);
          const at = now();
          if (curStage) {
            store.tickets.saveStage({
              ...curStage,
              status: 'failed',
              summary: message,
              updatedAt: at,
            });
          }
          store.tickets.saveTicket({
            ...stripDetail(latest),
            status: 'needs_attention',
            attentionKind: 'error',
            updatedAt: at,
          });
        });
        emitChanged(ticket.id);
        throw error;
      }
    }
    return emitChanged(ticket.id);
  }

  async function create(raw: unknown): Promise<TicketDetail> {
    const input = createTicketInputSchema.parse(raw);
    const project = store.get('projects', input.projectId);
    const resolvedBaseBranch = input.baseBranch ?? (project.branch?.trim() || 'main');
    const ticketId = store.transaction(() => {
      const seq = store.tickets.nextSeq();
      const at = now();
      const id = randomUUID();
      const ticket: Ticket = {
        id,
        seq,
        code: formatTicketCode(seq),
        title: input.title,
        description: input.description,
        projectId: input.projectId,
        baseBranch: resolvedBaseBranch,
        branch: input.branch ?? defaultTicketBranch(seq),
        useWorktree: input.useWorktree,
        worktreeId: null,
        worktreeCleaned: false,
        status: 'backlog',
        attentionKind: null,
        skipPlan: input.skipPlan,
        sortOrder: 0,
        createdAt: at,
        updatedAt: at,
        archivedAt: null,
      };
      store.tickets.saveTicket(ticket);
      const defaults: Array<Pick<TicketStage, 'seq' | 'kind' | 'label' | 'permissionTier'>> = [
        { seq: 1, kind: 'plan', label: 'Plan', permissionTier: 'readonly' },
        { seq: 2, kind: 'implement', label: 'Implement', permissionTier: 'auto_edits' },
        { seq: 3, kind: 'review', label: 'Review', permissionTier: 'readonly' },
      ];
      for (const def of defaults) {
        store.tickets.saveStage({
          id: randomUUID(),
          ticketId: id,
          seq: def.seq,
          kind: def.kind,
          label: def.label,
          status: def.kind === 'plan' && input.skipPlan ? 'skipped' : 'pending',
          permissionTier: def.permissionTier,
          summary: def.kind === 'plan' && input.skipPlan ? '建单时已跳过 Plan。' : null,
          feedback: null,
          sessionId: null,
          createdAt: at,
          updatedAt: at,
        });
      }
      return id;
    });
    const created = emitChanged(ticketId);
    return input.autoStart ? start(ticketId) : created;
  }

  function update(id: string, raw: unknown): TicketDetail {
    const input = updateTicketInputSchema.parse(raw);
    store.transaction(() => {
      const detail = requireDetail(id);
      const isBacklog = detail.status === 'backlog';
      if (
        !isBacklog &&
        (input.baseBranch !== undefined ||
          input.branch !== undefined ||
          input.useWorktree !== undefined)
      ) {
        throw new AppError(
          'TICKET_ALREADY_STARTED',
          '工单启动后不能更改分支或 Worktree 模式。',
          409,
        );
      }
      const at = now();
      const skipPlan = input.skipPlan ?? detail.skipPlan;
      store.tickets.saveTicket({
        ...stripDetail(detail),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.baseBranch !== undefined ? { baseBranch: input.baseBranch } : {}),
        ...(input.branch !== undefined ? { branch: input.branch } : {}),
        ...(input.useWorktree !== undefined ? { useWorktree: input.useWorktree } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        skipPlan,
        updatedAt: at,
      });
      if (isBacklog && input.skipPlan !== undefined) {
        const plan = detail.stages.find((s) => s.kind === 'plan');
        if (plan) {
          store.tickets.saveStage({
            ...plan,
            status: skipPlan ? 'skipped' : 'pending',
            summary: skipPlan ? '用户选择跳过 Plan。' : null,
            updatedAt: at,
          });
        }
      }
    });
    return emitChanged(id);
  }

  async function start(id: string, raw?: unknown): Promise<TicketDetail> {
    const input = raw ? startTicketInputSchema.parse(raw) : {};
    const detail = requireDetail(id);
    const isRetryAfterError =
      detail.status === 'needs_attention' && detail.attentionKind === 'error';
    if (detail.status !== 'backlog' && !isRetryAfterError)
      throw new AppError('TICKET_INVALID_STATE', '只有待办或运行中断的工单可以启动。', 409);

    const project = store.get('projects', detail.projectId);
    const skipPlan = input.skipPlan ?? detail.skipPlan;
    const preparedTicket: Ticket = {
      ...stripDetail(detail),
      baseBranch: input.baseBranch ?? detail.baseBranch,
      branch: input.branch ?? detail.branch,
      useWorktree: input.useWorktree ?? detail.useWorktree,
      skipPlan,
      updatedAt: now(),
    };

    let worktreeId = preparedTicket.worktreeId;
    if (!worktreeId && provisionWorkspace) {
      const provisioned = await provisionWorkspace(project, preparedTicket);
      worktreeId = provisioned.worktreeId;
    }

    const updatedTicket: Ticket = { ...preparedTicket, worktreeId };
    store.transaction(() => {
      store.tickets.saveTicket(updatedTicket);
      const plan = detail.stages.find((s) => s.kind === 'plan');
      if (plan && skipPlan && plan.status !== 'skipped') {
        store.tickets.saveStage({
          ...plan,
          status: 'skipped',
          summary: '启动时跳过 Plan，直接进入编码。',
          updatedAt: now(),
        });
      }
    });

    const refreshed = requireDetail(id);
    const firstStage = isRetryAfterError
      ? (refreshed.stages.find((s) => s.status === 'failed') ??
        refreshed.stages.find((s) => s.status === 'pending'))
      : refreshed.stages.find((s) => s.kind === (skipPlan ? 'implement' : 'plan'));
    if (!firstStage) throw new AppError('TICKET_INVALID_STATE', '缺少可执行阶段。', 500);
    return launchStage(stripDetail(refreshed), firstStage);
  }

  async function advanceFromPlan(id: string, mode: 'confirm' | 'skip'): Promise<TicketDetail> {
    const detail = requireDetail(id);
    if (detail.status === 'done' || detail.status === 'canceled')
      throw new AppError('TICKET_INVALID_STATE', '已结束的工单不能变更 Plan 阶段。', 409);

    const plan = detail.stages.find((s) => s.kind === 'plan');
    const impl = detail.stages.find((s) => s.kind === 'implement');
    if (!plan || !impl) throw new AppError('TICKET_INVALID_STATE', '工单阶段结构不完整。', 500);
    if (mode === 'confirm' && plan.status !== 'awaiting_gate')
      throw new AppError('TICKET_INVALID_STATE', 'Plan 阶段尚未到达待确认状态。', 409);
    if (mode === 'skip' && impl.status !== 'pending')
      throw new AppError('TICKET_INVALID_STATE', '编码阶段已启动，无需再跳过 Plan。', 409);

    if (
      mode === 'skip' &&
      plan.sessionId &&
      (plan.status === 'running' || plan.status === 'queued')
    ) {
      await stopSessionRun?.(plan.sessionId);
    }
    const at = now();
    store.transaction(() => {
      store.tickets.saveStage({
        ...plan,
        status: mode === 'confirm' ? 'completed' : 'skipped',
        ...(mode === 'skip' ? { summary: '用户中途跳过 Plan，直接开始编码。' } : {}),
        updatedAt: at,
      });
      store.tickets.saveTicket({
        ...stripDetail(detail),
        skipPlan: mode === 'skip' ? true : detail.skipPlan,
        updatedAt: at,
      });
    });

    const livePlanSummary =
      mode === 'confirm'
        ? ((plan.sessionId ? readStageSummary?.(plan.sessionId) : null) ?? plan.summary)
        : null;
    if (mode === 'confirm' && livePlanSummary && livePlanSummary !== plan.summary) {
      store.tickets.saveStage({
        ...plan,
        status: 'completed',
        summary: livePlanSummary,
        updatedAt: now(),
      });
    }
    const refreshed = requireDetail(id);
    return launchStage(stripDetail(refreshed), impl, {
      planSummary: livePlanSummary,
    });
  }

  async function runReview(id: string): Promise<TicketDetail> {
    const detail = requireDetail(id);
    if (detail.status !== 'in_review')
      throw new AppError('TICKET_INVALID_STATE', '只有待验收状态的工单可以触发 AI 自检。', 409);
    const review = detail.stages.find((s) => s.kind === 'review');
    if (!review) throw new AppError('TICKET_INVALID_STATE', '工单缺少 Review 阶段。', 500);
    return launchStage(stripDetail(detail), review);
  }

  async function requestFix(id: string, raw: unknown): Promise<TicketDetail> {
    const { feedback } = ticketFixInputSchema.parse(raw);
    const detail = requireDetail(id);
    if (detail.status !== 'in_review' && detail.status !== 'needs_attention')
      throw new AppError('TICKET_INVALID_STATE', '只有待验收或待介入的工单可以打回修复。', 409);

    const fixCount = detail.stages.filter((s) => s.kind === 'fix').length + 1;
    const nextSeq = Math.max(0, ...detail.stages.map((s) => s.seq)) + 1;
    const at = now();
    const fixStage: TicketStage = {
      id: randomUUID(),
      ticketId: detail.id,
      seq: nextSeq,
      kind: 'fix',
      label: `Fix #${fixCount}`,
      status: 'pending',
      permissionTier: 'auto_edits',
      summary: null,
      feedback,
      sessionId: null,
      createdAt: at,
      updatedAt: at,
    };
    store.transaction(() => {
      store.tickets.saveStage(fixStage);
    });
    return launchStage(stripDetail(detail), fixStage);
  }

  async function accept(id: string): Promise<TicketDetail> {
    const current = requireDetail(id);
    if (current.status === 'canceled')
      throw new AppError('TICKET_INVALID_STATE', '已取消的工单不能直接验收完成。', 409);
    if (stopSessionRun) {
      for (const stage of current.stages) {
        if (
          stage.sessionId &&
          (stage.status === 'running' ||
            stage.status === 'queued' ||
            stage.status === 'awaiting_permission')
        ) {
          await stopSessionRun(stage.sessionId);
        }
      }
    }
    store.transaction(() => {
      const detail = requireDetail(id);
      if (detail.status === 'canceled')
        throw new AppError('TICKET_INVALID_STATE', '已取消的工单不能直接验收完成。', 409);
      const at = now();
      for (const stage of detail.stages) {
        if (
          stage.status === 'running' ||
          stage.status === 'queued' ||
          stage.status === 'awaiting_gate' ||
          stage.status === 'awaiting_permission'
        ) {
          store.tickets.saveStage({ ...stage, status: 'completed', updatedAt: at });
        } else if (stage.kind === 'review' && stage.status === 'pending') {
          store.tickets.saveStage({
            ...stage,
            status: 'skipped',
            summary: '人工直接验收完成。',
            updatedAt: at,
          });
        }
      }
      for (const ref of detail.sessionRefs) {
        store.update('sessions', ref.sessionId, { status: 'archived', updatedAt: at });
      }
      store.tickets.saveTicket({
        ...stripDetail(detail),
        status: 'done',
        attentionKind: null,
        archivedAt: at,
        updatedAt: at,
      });
    });
    return emitChanged(id);
  }

  async function cleanupWorktree(id: string): Promise<TicketDetail> {
    const detail = requireDetail(id);
    if (detail.status !== 'done' && detail.status !== 'canceled')
      throw new AppError('TICKET_INVALID_STATE', '工单尚未结束，不能回收 Worktree。', 409);
    if (detail.worktreeId && reclaimWorkspace) {
      const project = store.get('projects', detail.projectId);
      await reclaimWorkspace(project, stripDetail(detail));
    }
    store.transaction(() => {
      const latest = requireDetail(id);
      store.tickets.saveTicket({
        ...stripDetail(latest),
        worktreeId: null,
        worktreeCleaned: true,
        updatedAt: now(),
      });
    });
    return emitChanged(id);
  }

  async function cancel(id: string): Promise<TicketDetail> {
    const current = requireDetail(id);
    if (stopSessionRun) {
      for (const stage of current.stages) {
        if (
          stage.sessionId &&
          (stage.status === 'running' ||
            stage.status === 'queued' ||
            stage.status === 'awaiting_permission')
        ) {
          await stopSessionRun(stage.sessionId);
        }
      }
    }
    store.transaction(() => {
      const detail = requireDetail(id);
      const at = now();
      for (const ref of detail.sessionRefs) {
        store.update('sessions', ref.sessionId, { status: 'archived', updatedAt: at });
      }
      store.tickets.saveTicket({
        ...stripDetail(detail),
        status: 'canceled',
        attentionKind: null,
        archivedAt: at,
        updatedAt: at,
      });
    });
    return emitChanged(id);
  }

  function restore(id: string): TicketDetail {
    store.transaction(() => {
      const detail = requireDetail(id);
      if (detail.status !== 'canceled')
        throw new AppError('TICKET_INVALID_STATE', '只有已取消的工单可以恢复到待办。', 409);
      const at = now();
      for (const stage of detail.stages) {
        if (stage.status === 'running' || stage.status === 'failed' || stage.status === 'queued') {
          store.tickets.saveStage({ ...stage, status: 'pending', updatedAt: at });
        }
      }
      store.tickets.saveTicket({
        ...stripDetail(detail),
        status: 'backlog',
        attentionKind: null,
        worktreeCleaned: detail.worktreeId ? detail.worktreeCleaned : false,
        archivedAt: null,
        updatedAt: at,
      });
    });
    return emitChanged(id);
  }

  return {
    list: (filter?: { projectId?: string }) => store.tickets.list(filter),
    get: requireDetail,
    attentionCount: () => store.tickets.countNeedsAttention(),
    create,
    update,
    start,
    confirmPlan: (id: string) => advanceFromPlan(id, 'confirm'),
    skipPlan: (id: string) => advanceFromPlan(id, 'skip'),
    runReview,
    requestFix,
    accept,
    cleanupWorktree,
    cancel,
    restore,
  };
}

export type TicketService = ReturnType<typeof createTicketService>;
