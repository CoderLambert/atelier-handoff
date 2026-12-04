/**
 * @file 接入侧聊自身的聊天视图和运行状态。
 * @implementation 按子会话读取快照，选中文字只以带来源的引用写入主会话草稿。
 * @updated 2026-11-30T00:32+08:00
 */
import { lazy, Suspense, useCallback, useState } from 'react';
import { messageQuoteLimit } from '@shared/message-quotes';
import type { SideChatInfo } from '@shared/side-chat';
import type { Session } from '@shared/types';
import { readDraft, updateDraft } from '@/app/drafts';
import SessionChat from '@/app/session/chat';
import { store, useWorkspace } from '@/app/store';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { appendInlineQuote } from '@/features/chat/composer-policy';
import { translateError, useUiTranslation } from '@/i18n';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { hasSideChatActivity } from '@/use-query/side-chats/use-side-chat-activity';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { SideChatThreadSettings } from './side-chat-thread-settings';
import { useSideChatTitle } from './use-side-chat-title';
import type { SideChatPanelProps } from './types';

const RunTrace = lazy(() =>
  import('@/features/inspector').then(({ RunTrace }) => ({ default: RunTrace })),
);

export function SideChatThread({
  thread,
  parent,
  parentWorkspaceId,
  defaultModel,
  onOpenSession,
  onOpenLink,
  getDeletionFallbackFocus,
}: {
  thread: SideChatInfo;
  parent: Session;
  parentWorkspaceId?: string;
  defaultModel: string;
  onOpenSession: SideChatPanelProps['onOpenSession'];
  onOpenLink?: SideChatPanelProps['onOpenLink'];
  getDeletionFallbackFocus: () => HTMLElement | null;
}) {
  const { t } = useUiTranslation('chat');
  const titleOf = useSideChatTitle();
  const detail = useSessionSnapshot(thread.sessionId);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [traceId, setTraceId] = useState<string>();
  const [configuring, setConfiguring] = useState(false);
  const { revalidateSession } = useWorkspaceCache();
  const submitting = useWorkspace((state) => state.workspace.submitting[thread.sessionId]);
  const snapshot = detail.data;
  const busy = Boolean(submitting || (snapshot && hasSideChatActivity(snapshot)));
  const quoteToParent = useCallback(
    (messageId: string, text: string) => {
      setError('');
      setNotice('');
      if (parent.status === 'archived' || store.getState().workspace.submitting[parent.id]) {
        setError(t('sideChat.quoteUnavailable'));
        return false;
      }
      const draft = readDraft(parent.id, parent.draft);
      const quote = { id: crypto.randomUUID(), text, sourceMessageId: messageId };
      const result = appendInlineQuote(draft, quote);
      switch (result.status) {
        case 'tooLong':
          setError(t('draft.selectionTooLong'));
          return false;
        case 'limit':
          setError(t('draft.quoteLimit', { count: messageQuoteLimit }));
          return false;
        case 'added':
          updateDraft(parent.id, { ...draft, ...result.patch }, parent.draft, true);
          break;
        case 'duplicate':
          break;
      }
      setNotice(t('sideChat.quoteAdded'));
      return true;
    },
    [parent.draft, parent.id, parent.status, t],
  );

  if (!snapshot)
    return detail.isError ? (
      <div className="side-chat-feedback" role="alert">
        {translateError(detail.error, t('sideChat.loadFailed'))}{' '}
        <Button type="button" size="xs" variant="outline" onClick={() => void detail.refetch()}>
          {t('sideChat.retry')}
        </Button>
      </div>
    ) : (
      <p className="side-chat-feedback" role="status">
        {t('sideChat.loading')}
      </p>
    );

  return (
    <>
      <SideChatThreadSettings
        thread={thread}
        snapshot={snapshot}
        busy={busy}
        parentWorkspaceId={parentWorkspaceId}
        onOpenSession={onOpenSession}
        onConfiguring={setConfiguring}
        getDeletionFallbackFocus={getDeletionFallbackFocus}
      />
      {error && (
        <p className="side-chat-feedback" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="side-chat-feedback" role="status">
          {notice}
        </p>
      )}
      <SessionChat
        snapshot={snapshot}
        defaultModel={defaultModel}
        sideChatMode={thread.mode}
        configuringSideChat={configuring}
        onSent={revalidateSession}
        onError={setError}
        onTrace={setTraceId}
        onQuoteToParent={quoteToParent}
        onOpenLink={onOpenLink}
      />
      <Dialog
        open={Boolean(traceId)}
        onOpenChange={(open) => {
          if (!open) setTraceId(undefined);
        }}
      >
        <DialogContent className="side-chat-trace">
          <DialogHeader>
            <DialogTitle>{t('sideChat.trace')}</DialogTitle>
            <DialogDescription>{titleOf(thread)}</DialogDescription>
          </DialogHeader>
          {traceId && (
            <Suspense fallback={<p role="status">{t('sideChat.loading')}</p>}>
              <RunTrace snapshot={snapshot} runId={traceId} onSelect={setTraceId} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
