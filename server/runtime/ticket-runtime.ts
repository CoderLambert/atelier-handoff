/**
 * @file 装配项目工单运行时、ScopeProvider 注册与事件流同步。
 * @implementation 将工单领域服务接入主应用的 Run 调度、Worktree 回收、会话删除保护与 SSE 事件广播，保持 app.ts 精简。
 * @updated 2026-12-07T07:15:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { permissionTierToExecutionFields } from '#shared/run/permission-tier.js';
import type { RunEvent } from '#shared/types.js';
import { registerSessionScopeProvider } from '#server/infra/store/scope-providers.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { RunControls } from '#server/modules/runs/index.js';
import type { TicketToolService } from '#server/modules/runs/mcp-tools/types.js';
import {
  createTicketDeletionParticipant,
  createTicketService,
  syncTicketFromRun,
  ticketScopeProvider,
} from '#server/modules/tickets/index.js';
import { createTicketRoutes } from '#server/http/tickets/routes.js';
import type { Store } from '#server/store.js';

export function createTicketRuntime({
  store,
  worktrees,
  createRun,
  runControls,
  runner,
}: {
  store: Store;
  worktrees: Pick<DevelopmentWorktrees, 'reclaim' | 'createTicketWorkspace'>;
  createRun: (
    sessionId: string,
    raw: unknown,
    retryOf?: string | null,
    pending?: undefined,
    options?: { targetProjectId?: string | null },
  ) => Promise<unknown>;
  runControls: Pick<RunControls, 'stop'>;
  runner?: { tickets?: TicketToolService };
}) {
  const unregisterProvider = registerSessionScopeProvider(ticketScopeProvider);

  const emitTicketUpdated = (ticketId: string, status: string, attentionKind: string | null) => {
    try {
      store.event(`ticket-${ticketId}`, '', 'ticket.updated', {
        ticketId,
        status,
        attentionKind,
        needsAttentionCount: store.tickets.countNeedsAttention(),
      });
    } catch {
      /* Ignore event broadcast during shutdown. */
    }
  };

  const readLatestAssistantSummary = (sessionId: string): string | null => {
    try {
      const snap = store.sessionSnapshots.read(sessionId);
      const lastAssistant = [...snap.messages]
        .reverse()
        .find((msg) => msg.role === 'assistant' && msg.text.trim().length > 0);
      if (!lastAssistant) return null;
      const text = lastAssistant.text.trim();
      return text.length > 6000
        ? `${text.slice(0, 6000)}
…（内容已截断）`
        : text;
    } catch {
      return null;
    }
  };

  const service = createTicketService({
    store,
    provisionWorkspace: (project, ticket) =>
      worktrees.createTicketWorkspace(project, {
        requestId: randomUUID(),
        mode: ticket.useWorktree ? 'linked' : 'in_place',
        branch: ticket.branch,
        baseBranch: ticket.baseBranch,
        directoryLabel: `${project.name}-${ticket.code}`,
      }),
    dispatchStageRun: async ({ sessionId, projectId, prompt, permissionTier }) => {
      const fields = permissionTierToExecutionFields(permissionTier);
      await createRun(
        sessionId,
        {
          idempotencyKey: randomUUID(),
          text: prompt,
          mode: fields.mode,
          executionPreference: fields.executionPreference,
          ...(fields.approvalMode ? { approvalMode: fields.approvalMode } : {}),
        },
        null,
        undefined,
        { targetProjectId: projectId },
      );
    },
    stopSessionRun: async (sessionId) => {
      const active = store.repos.runs.listActive().find((run) => run.sessionId === sessionId);
      if (active) {
        await runControls.stop(active);
      }
    },
    reclaimWorkspace: async (project, ticket) => {
      if (!ticket.worktreeId) return;
      await worktrees.reclaim(project, ticket.worktreeId, randomUUID());
    },
    readStageSummary: readLatestAssistantSummary,
    onTicketChanged: (ticket) => {
      emitTicketUpdated(ticket.id, ticket.status, ticket.attentionKind);
    },
  });

  const onStoreEvent = (event: RunEvent) => {
    if (!event.sessionId || !event.runId) return;
    if (
      event.type !== 'run.status_changed' &&
      event.type !== 'run.finished' &&
      event.type !== 'permission.requested' &&
      event.type !== 'permission.resolved'
    ) {
      return;
    }
    if (!store.tickets.findSessionRef(event.sessionId)) return;
    try {
      const run = store.get('runs', event.runId);
      const summary =
        run.status === 'completed' ? readLatestAssistantSummary(event.sessionId) : undefined;
      const updated = syncTicketFromRun(store, {
        sessionId: event.sessionId,
        status: run.status,
        ...(summary !== undefined ? { summary } : {}),
      });
      if (updated) {
        emitTicketUpdated(updated.id, updated.status, updated.attentionKind);
      }
    } catch {
      /* Ignore transient lookup races. */
    }
  };

  store.events.on('event', onStoreEvent);

  const mcpHost: TicketToolService = {
    isTicketSession: (sessionId) => Boolean(store.tickets.findSessionRef(sessionId)),
    list: ({ projectId, includeCanceled }) => {
      const items = service.list({ projectId });
      return includeCanceled ? items : items.filter((item) => item.status !== 'canceled');
    },
    create: (input) => service.create(input),
  };
  if (runner) runner.tickets = mcpHost;

  return {
    service,
    mcpHost,
    route: createTicketRoutes(service),
    deletionParticipant: createTicketDeletionParticipant(store),
    close() {
      if (runner && runner.tickets === mcpHost) runner.tickets = undefined;
      store.events.off('event', onStoreEvent);
      unregisterProvider();
    },
  };
}
