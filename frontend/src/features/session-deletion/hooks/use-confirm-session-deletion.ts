import { useRef, useState } from 'react';
import { useApplyAcceptedDeletion } from '@/use-query/session-deletions/use-apply-accepted-deletion';
import { useDeleteSession } from '@/use-query/sessions/use-delete-session';
import { useSessionDeletionPreview } from '@/use-query/sessions/use-session-deletion-preview';
import { useDeleteSideChat } from '@/use-query/side-chats/use-delete-side-chat';
import { useSideChatDeletionPreview } from '@/use-query/side-chats/use-side-chat-deletion-preview';
import { publishSessionDeletion } from '../acceptance';

export function useConfirmSessionDeletion(id: string, parentId?: string) {
  const applyDeletion = useApplyAcceptedDeletion();
  const sessionPreview = useSessionDeletionPreview(parentId ? undefined : id);
  const sideChatPreview = useSideChatDeletionPreview(parentId, parentId ? id : undefined);
  const preview = parentId ? sideChatPreview : sessionPreview;
  const removeSession = useDeleteSession();
  const removeSideChat = useDeleteSideChat();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Error>();
  const version = preview.data?.version;
  const canConfirm = Boolean(
    version &&
    preview.isFetchedAfterMount &&
    preview.isSuccess &&
    !preview.isFetching &&
    !preview.isPaused &&
    !pending &&
    !preview.data?.impacts.some(({ kind }) => kind === 'blocker'),
  );

  async function confirm(onPendingChange?: (pending: boolean) => void) {
    if (!canConfirm || !version || lock.current) return;
    lock.current = true;
    setPending(true);
    onPendingChange?.(true);
    setFailure(undefined);
    try {
      const receipt = parentId
        ? await removeSideChat.mutateAsync({ parentId, childId: id, version })
        : await removeSession.mutateAsync({ id, version });
      publishSessionDeletion(receipt.sessionIds, parentId, receipt.operationId);
      applyDeletion(receipt, parentId);
    } catch (error) {
      setFailure(error instanceof Error ? error : new Error());
      // Recheck, but always wait for a new explicit confirmation of the displayed preview.
      void preview.refetch();
    } finally {
      lock.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return { preview, pending, failure, canConfirm, confirm, isConfirming: () => lock.current };
}
