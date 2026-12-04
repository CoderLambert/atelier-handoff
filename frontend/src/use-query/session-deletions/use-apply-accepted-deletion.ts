import { useQueryClient } from '@tanstack/react-query';
import type { SessionDeletionStatus } from '@shared/sessions/session-deletion';
import { applyAcceptedDeletion } from './apply-accepted-deletion';

export function useApplyAcceptedDeletion() {
  const client = useQueryClient();
  return (receipt: SessionDeletionStatus, parentId?: string) =>
    applyAcceptedDeletion(client, receipt.sessionIds, parentId, receipt);
}
