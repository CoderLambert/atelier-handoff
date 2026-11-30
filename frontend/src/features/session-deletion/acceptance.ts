import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { discardDraft, lastSession, rememberSession } from '@/app/drafts';
import { actions, store } from '@/app/store';
import { applyAcceptedDeletion } from '@/use-query/session-deletions/apply-accepted-deletion';
import { trackSessionDeletion } from './operations';

const acceptedPayload = z.object({
  sessionId: z.uuid(),
  parentSessionId: z.uuid().optional(),
  operationId: z.unknown().optional(),
});

const listeners = new Set<(sessionIds: readonly string[], parentId?: string) => void>();

export function observeSessionDeletion(
  listener: (sessionIds: readonly string[], parentId?: string) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishSessionDeletion(
  sessionIds: readonly string[],
  parentId?: string,
  operationId?: string,
) {
  // Navigation needs the old bootstrap list to select a replacement in the same project.
  for (const listener of listeners) listener(sessionIds, parentId);
  if (sessionIds.includes(lastSession() ?? '')) rememberSession();
  for (const id of sessionIds) {
    discardDraft(id);
    store.dispatch(actions.acknowledgeRunOutcome(id));
  }
  if (operationId) trackSessionDeletion(operationId);
}

export function acceptSessionDeletionEvent(client: QueryClient, payload: unknown) {
  const result = acceptedPayload.safeParse(payload);
  if (!result.success) return;
  const { sessionId, parentSessionId, operationId } = result.data;
  publishSessionDeletion([sessionId], parentSessionId, z.uuid().safeParse(operationId).data);
  applyAcceptedDeletion(client, [sessionId], parentSessionId);
}
