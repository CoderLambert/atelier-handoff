/**
 * @file 组合会话对话、历史轮次和审批与输出弹窗。
 * @implementation 选择虚拟时间线或旧轮次，协调尾部首挂载、目标跳转及审批弹窗。非焦点分屏使用只读简明行与独立滚动位置。
 * @updated 2027-01-01T22:16:00+08:00
 */
import { memo, useId, useMemo, useState } from 'react';
import {
  useTranscriptQuestions,
  useTranscriptWindow,
} from '@/use-query/sessions/transcript-context';
import type { Snapshot } from '@/api/types';
import { RunInspectorDialogs } from '@features/inspector';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { ChatWebLinkDialog, type ChatLinkOpener } from './chat-web-link-dialog';
import type { ChatFileLinkLocation } from './transcript/markdown-link-target';
import { buildConversationTurns, isActive } from './transcript/turns';
import { ConversationTurn } from './transcript/conversation-turn';
import { ConversationWelcome } from './transcript/conversation-welcome';
import { InheritedTranscript, InheritedTranscriptMessage } from './transcript/inherited-transcript';
import type { MessageDraftAction } from './messages/actions';
import type { OrderedRunWindow } from './transcript/ordered-run';
import { useTurnActions } from './transcript/use-turn-actions';
import { ScrollToBottomButton, TurnNavigator } from './transcript/turn-navigator';
import type { OpenPlanPreview } from './plan/preview-target';
import { SelectionQuote, type QuoteSelectionAction } from './selection-quote';
import { useAutoFollowScroll } from './use-auto-follow-scroll';
import { VirtualThread } from './transcript/virtual-thread';
import { useFocusTranscriptMessage, useTranscriptJump } from './transcript/use-transcript-jump';
import { buildVirtualTranscriptRows } from './transcript/virtual-rows';
import { useConversationDialogs } from './hooks/use-conversation-dialogs';
import { ConversationPreviewBoundary, PreviewTurn } from './transcript/preview-turn';

interface ConversationProps {
  snapshot: Snapshot;
  preview?: boolean;
  focusMessageId?: string;
  composerPlanRunId?: string;
  stopPendingRunId?: string;
  onRetry: (id: string) => void;
  onTrace: (id: string) => void;
  onOpenSchedule?: (taskId: string) => void;
  onOpenLink?: ChatLinkOpener;
  onSendUiReply?: (text: string) => boolean | void;
  onOpenUiFile?: (path: string, location?: ChatFileLinkLocation) => boolean | void;
  onInvalidFileLink?: (rawHref: string) => void;
  onOpenUiPanel?: (target: string, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: {
    title: string;
    description: string;
    priority?: 'low' | 'medium' | 'high';
  }) => boolean | void;
  canOpenUiFile?: boolean;
  onEditMessage?: MessageDraftAction;
  onQuoteMessage?: MessageDraftAction;
  onQuoteSelection?: QuoteSelectionAction;
  onForkMessage?: (messageId: string) => void;
  onStartSideChat?: (messageId: string) => void;
  sideChat?: boolean;
  onRewindMessage?: MessageDraftAction;
  rewindDisabledReason?: string;
  forkingMessageId?: string;
  submitting: boolean;
  desktopCommands?: boolean;
  planBlocked?: boolean;
  onOpenPlan?: OpenPlanPreview;
  onSelectPrompt?: (text: string) => void;
  onBindProject?: () => void;
  scrollToBottomRequest?: number;
}

export const Conversation = memo(function Conversation(props: ConversationProps) {
  const {
    snapshot,
    preview,
    composerPlanRunId,
    stopPendingRunId,
    onOpenLink,
    onQuoteSelection,
    rewindDisabledReason,
    forkingMessageId,
    submitting,
  } = props;
  const { t, locale } = useUiTranslation('chat');
  const previewId = useId();
  const messageTime = useMemo(
    () => ({
      full: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }),
      short: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }),
    }),
    [locale],
  );
  const transcript = useTranscriptWindow(snapshot);
  const windowed = transcript !== undefined;
  const hasNewer = transcript?.hasNewer ?? false;
  const [requestQuestions, setRequestQuestions] = useState(false);
  const questions = useTranscriptQuestions(snapshot, windowed && requestQuestions);
  const scroll = useAutoFollowScroll({
    ...snapshot,
    positionKey: JSON.stringify([
      preview ? 'preview' : props.sideChat ? 'side' : 'main',
      snapshot.session.projectId,
      snapshot.session.id,
    ]),
    scrollToBottomRequest: props.scrollToBottomRequest,
    windowed,
    refreshTail: transcript?.hasNewer ? transcript.refreshTail : undefined,
  });
  const dialogs = useConversationDialogs(snapshot, preview);
  const { outputTool, permission, webLink } = dialogs;
  const actions = useTurnActions(
    { ...props, projectPath: snapshot.project?.path },
    dialogs.onPermission,
    dialogs.onOutput,
    dialogs.chooseWebLink,
    dialogs.openUiUrl,
  );
  const { session, inheritedMessages, messages, runs, permissions } = snapshot;
  const viewportId = props.sideChat ? `side-conversation-${session.id}` : 'conversation-content';
  const turns = useMemo(
    () => buildConversationTurns(snapshot, hasNewer, windowed),
    [snapshot, hasNewer, windowed],
  );
  const archived = session.status === 'archived';
  const retryDisabled = submitting || archived || runs.some(isActive);
  const turnState = {
    sessionId: session.id,
    hasFork: Boolean(session.fork),
    submitting,
    archived,
    forkingMessageId,
    rewindDisabledReason,
    canOpenUiFile: props.canOpenUiFile ?? true,
    actions,
    messageTime,
  };

  const projection = useMemo(
    () => (windowed ? buildVirtualTranscriptRows(turns, inheritedMessages) : undefined),
    [windowed, turns, inheritedMessages],
  );
  const { jump, jumpToMessage, clearJump } = useTranscriptJump(transcript, projection?.messages);
  useFocusTranscriptMessage(props.focusMessageId, windowed, scroll, jumpToMessage);
  const renderTurn = (turn: (typeof turns)[number], window?: OrderedRunWindow) =>
    preview ? (
      <PreviewTurn
        key={turn.kind === 'ordered' ? turn.slice.run.id : turn.message.id}
        turn={turn}
        window={window}
      />
    ) : (
      <ConversationTurn
        key={turn.kind === 'ordered' ? turn.slice.run.id : turn.message.id}
        turn={turn}
        window={window}
        turnState={turnState}
        composerPlanRunId={composerPlanRunId}
        stopPendingRunId={stopPendingRunId}
        retryDisabled={retryDisabled}
        latestRunId={runs.at(-1)?.id}
        agentRevisionId={session.agentRevisionId}
        desktopCommands={props.desktopCommands}
        onOpenPlan={props.onOpenPlan}
        readonlyProfile={snapshot.agent?.mode === 'readonly'}
        planBlocked={props.planBlocked}
      />
    );

  return (
    <div
      ref={scroll.viewport}
      data-transcript-viewport
      id={preview ? previewId : viewportId}
      className="conversation-content chat-conversation"
      role="region"
      aria-label={t('conversation.label')}
      tabIndex={0}
      onClickCapture={scroll.handleClickCapture}
      onScroll={scroll.handleScroll}
    >
      {!preview ? (
        <TurnNavigator
          messages={messages}
          viewport={scroll.viewport}
          timeFormat={messageTime.short}
          sideChat={props.sideChat}
          onBeforeJump={scroll.pauseFollow}
          onJump={windowed ? jumpToMessage : undefined}
          questions={questions}
          historyAvailable={transcript?.hasOlder}
          onRequestQuestions={() => setRequestQuestions(true)}
        />
      ) : null}
      <ConversationPreviewBoundary preview={preview}>
        <div
          ref={scroll.thread}
          className={cn('message-thread', windowed && 'windowed-message-thread')}
          data-session-id={session.id}
        >
          {transcript && projection?.rows.length ? (
            <VirtualThread
              viewport={scroll.viewport}
              projection={projection}
              jump={jump}
              startAtEnd={!hasNewer && !props.focusMessageId}
              hasOlder={transcript.hasOlder}
              hasNewer={transcript.hasNewer}
              isFetching={transcript.isFetching}
              onLoadOlder={() => void transcript.loadOlder()}
              onLoadNewer={() => void transcript.loadNewer()}
              render={(row) => {
                switch (row.kind) {
                  case 'inherited-head':
                    return <InheritedTranscript sourceTitle={session.fork?.sourceTitle} />;
                  case 'inherited-message':
                    return (
                      <div className="virtual-thread-inherited">
                        <InheritedTranscriptMessage
                          message={row.message}
                          timeFormat={messageTime.full}
                          onLinkClick={actions.onLinkClick}
                        />
                      </div>
                    );
                  case 'inherited-tail':
                    return <div className="virtual-thread-inherited-end" aria-hidden="true" />;
                  case 'legacy':
                    return renderTurn(row.turn);
                  case 'ordered':
                    return (
                      <div
                        className={cn(
                          'virtual-thread-run-row',
                          row.firstInTurn && 'virtual-thread-run-first',
                        )}
                      >
                        {renderTurn(row.turn, row.window)}
                      </div>
                    );
                }
              }}
            />
          ) : (
            <>
              {inheritedMessages?.length ? (
                <InheritedTranscript sourceTitle={session.fork?.sourceTitle}>
                  {inheritedMessages.map((message) => (
                    <InheritedTranscriptMessage
                      key={message.id}
                      message={message}
                      timeFormat={messageTime.full}
                      onLinkClick={actions.onLinkClick}
                    />
                  ))}
                </InheritedTranscript>
              ) : null}
              {turns.map((turn) => renderTurn(turn))}
            </>
          )}
          {!snapshot.session.draft.codexOrigin?.pane &&
          !turns.length &&
          !inheritedMessages?.length ? (
            <ConversationWelcome
              sideChat={props.sideChat}
              hasProject={Boolean(snapshot.project)}
              onSelectPrompt={props.onSelectPrompt}
              onBindProject={props.onBindProject}
            />
          ) : null}
        </div>
      </ConversationPreviewBoundary>
      {onQuoteSelection && !submitting && !archived && !webLink && !outputTool && !permission ? (
        <SelectionQuote
          viewport={scroll.viewport}
          onQuote={onQuoteSelection}
          quoteToParent={props.sideChat}
        />
      ) : null}
      <ScrollToBottomButton
        unseen={scroll.unseen}
        awayFromBottom={scroll.awayFromBottom || Boolean(transcript?.hasNewer)}
        permissions={permissions}
        onClick={() => {
          clearJump();
          scroll.scrollToBottom();
        }}
      />
      {webLink && onOpenLink ? (
        <ChatWebLinkDialog
          key={webLink.url}
          url={webLink.url}
          trigger={webLink.trigger}
          onOpenLink={onOpenLink}
          onClose={dialogs.closeLink}
        />
      ) : null}
      <RunInspectorDialogs
        source={snapshot}
        outputTool={outputTool}
        permission={permission}
        outputFallback={<p role="status">{t('conversation.openingOutput')}</p>}
        approvalFallback={<p role="status">{t('conversation.openingApproval')}</p>}
        onCloseOutput={dialogs.closeOutput}
        onCloseApproval={dialogs.closePermission}
        outputFirst
      />
    </div>
  );
});
