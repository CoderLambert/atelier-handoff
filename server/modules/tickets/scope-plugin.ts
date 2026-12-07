/**
 * @file 为项目工单注册工作区授权、列表隐藏与会话删除保护插件。
 * @implementation 复用 ScopeProvider 与 SessionDeletionParticipant 契约，使工单会话可挂载项目工作区且默认不污染项目会话树。
 * @updated 2026-12-07T06:58:00-06:00
 */
import type { SessionScopeProvider } from '#server/infra/store/scope-providers.js';
import type { SessionDeletionParticipant } from '#server/modules/sessions/index.js';
import type { Store } from '#server/store.js';

export const ticketScopeProvider: SessionScopeProvider = {
  name: 'project_tickets',
  listAuthorizedProjects(store, sessionId) {
    const ref = store.repos.tickets.findSessionRef(sessionId);
    return ref ? [ref.projectId] : [];
  },
  listHiddenSessionIds(store) {
    return store.repos.tickets.listAllSessionIds();
  },
};

export function createTicketDeletionParticipant(
  store: Pick<Store, 'repos'>,
): SessionDeletionParticipant {
  return {
    inspect(sessionId) {
      const ref = store.repos.tickets.findSessionRef(sessionId);
      if (!ref) return [];
      const ticket = store.repos.tickets.get(ref.ticketId);
      if (ticket && (ticket.status === 'in_progress' || ticket.status === 'needs_attention')) {
        return [
          {
            kind: 'blocker',
            code: 'ticket_active',
            sessionId,
            referenceId: ticket.id,
            label: `${ticket.code} ${ticket.title}`,
          },
        ];
      }
      return [
        {
          kind: 'detach',
          code: 'ticket_session',
          sessionId,
          referenceId: ref.ticketId,
          label: ticket ? `${ticket.code} ${ticket.title}` : ref.ticketId,
        },
      ];
    },
    detach(sessionId) {
      store.repos.tickets.detachSession(sessionId);
    },
  };
}
