/**
 * @file 组合会话对话、历史轮次和审批与输出弹窗。
 * @implementation 分派记忆化轮次并管理滚动与消息操作，在所属运行尾部接入方案评审和预览。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { Fragment, memo, useCallback, useMemo, useState, type MouseEvent } from 'react';
import { Sparkles } from 'lucide-react';
import type { Permission, ToolCall } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { RunInspectorDialogs } from '@features/inspector';
import { useUiTranslation } from '@/i18n';
import { ChatWebLinkDialog, type ChatLinkOpener } from './chat-web-link-dialog';
import { formatMessageTime } from './transcript/turn-parts';
import { buildConversationTurns, isActive, recoverable, type TurnState } from './transcript/turns';
import { LegacyMessageTurn } from './transcript/legacy-message-turn';
import { Markdown } from './markdown';
import type { MessageDraftAction } from './messages/actions';
import { OrderedRun } from './transcript/ordered-run';
import { useTurnActions } from './transcript/use-turn-actions';
import { ScrollToBottomButton, TurnNavigator } from './transcript/turn-navigator';
import type { OpenPlanPreview } from './plan/preview-target';
import { RunPlanReviews } from './run/plan-reviews';
import { SelectionQuote, type QuoteSelectionAction } from './selection-quote';
import { useAutoFollowScroll } from './use-auto-follow-scroll';

interface ConversationProps {
  snapshot: Snapshot;
  composerPlanRunId?: string;
  stopPendingRunId?: string;
  onRetry: (id: string) => void;
  onTrace: (id: string) => void;
  onOpenSchedule?: (taskId: string) => void;
  onOpenLink?: ChatLinkOpener;
  onSendUiReply?: (text: string) => boolean | void;
  onOpenUiFile?: (path: string) => boolean | void;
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
    composerPlanRunId,
    stopPendingRunId,
    onOpenLink,
    onQuoteSelection,
    rewindDisabledReason,
    forkingMessageId,
    submitting,
  } = props;
  const { t, locale } = useUiTranslation('chat');
  const messageTime = useMemo(
    () => ({
      full: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }),
      short: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }),
    }),
    [locale],
  );
  const scroll = useAutoFollowScroll({
    ...snapshot,
    positionKey: `${props.sideChat ? 'side' : 'main'}:${snapshot.session.id}`,
    scrollToBottomRequest: props.scrollToBottomRequest,
  });
  const [permissionId, setPermissionId] = useState<string>();
  const [outputToolId, setOutputToolId] = useState<string>();
  const [webLink, setWebLink] = useState<{ url: string; trigger?: HTMLAnchorElement }>();
  const onPermission = useCallback((permission: Permission) => setPermissionId(permission.id), []);
  const onOutput = useCallback((tool: ToolCall) => setOutputToolId(tool.id), []);
  const chooseWebLink = useCallback((url: string, event: MouseEvent<HTMLAnchorElement>) => {
    setWebLink({ url, trigger: event.currentTarget });
  }, []);
  const openUiUrl = useCallback((url: string) => {
    setWebLink({ url });
  }, []);
  const actions = useTurnActions(props, onPermission, onOutput, chooseWebLink, openUiUrl);
  const {
    session,
    inheritedMessages,
    messages,
    runs,
    tools,
    events,
    artifacts,
    permissions,
    subagents,
    attachments,
  } = snapshot;
  const turns = useMemo(
    () =>
      buildConversationTurns({
        messages,
        runs,
        tools,
        events,
        artifacts,
        permissions,
        subagents,
        attachments,
      }),
    [messages, runs, tools, events, artifacts, permissions, subagents, attachments],
  );
  const outputTool = outputToolId
    ? tools.find((tool) => tool.sessionId === session.id && tool.id === outputToolId)
    : undefined;
  const permission = permissionId
    ? permissions.find((item) => item.id === permissionId)
    : undefined;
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

  return (
    <div
      ref={scroll.viewport}
      id={props.sideChat ? `side-conversation-${session.id}` : 'conversation-content'}
      className="conversation-content chat-conversation"
      role="region"
      aria-label={t('conversation.label')}
      tabIndex={0}
      onClickCapture={scroll.handleClickCapture}
      onScroll={scroll.handleScroll}
    >
      <TurnNavigator
        messages={messages}
        viewport={scroll.viewport}
        timeFormat={messageTime.short}
        sideChat={props.sideChat}
        onBeforeJump={scroll.pauseFollow}
      />
      <div ref={scroll.thread} className="message-thread" data-session-id={session.id}>
        {inheritedMessages?.length ? (
          <section className="inherited-messages" aria-label={t('conversation.inheritedLabel')}>
            <header>
              <h3>{t('conversation.inheritedTitle')}</h3>
              <p>
                {t('conversation.inheritedDescription', {
                  title: session.fork?.sourceTitle ?? t('conversation.sourceSession'),
                })}
              </p>
            </header>
            {inheritedMessages.map((message) => (
              <article key={message.id} className="inherited-message">
                <div className="message-meta">
                  <strong>
                    {message.role === 'assistant' ? 'atelier' : t('conversation.you')}
                  </strong>
                  <time dateTime={message.createdAt}>
                    {formatMessageTime(message.createdAt, messageTime.full)}
                  </time>
                </div>
                {message.role === 'assistant' ? (
                  <Markdown text={message.text} onLinkClick={actions.onLinkClick} />
                ) : (
                  <div className="message-text">{message.text}</div>
                )}
              </article>
            ))}
          </section>
        ) : null}
        {turns.length ? (
          turns.map((turn) => {
            const { run } = turn.slice;
            const ownsRunStatus = turn.kind === 'ordered' || turn.isFooterOwner;
            const state: TurnState = {
              ...turnState,
              isComposerPlanOwner: ownsRunStatus && Boolean(run && run.id === composerPlanRunId),
              stopPending: ownsRunStatus && Boolean(run && run.id === stopPendingRunId),
              retryDisabled: retryDisabled && ownsRunStatus && Boolean(run && recoverable(run)),
            };
            const key = turn.kind === 'ordered' ? `ordered:${turn.slice.run.id}` : turn.message.id;
            return (
              <Fragment key={key}>
                {turn.kind === 'ordered' ? (
                  <OrderedRun turn={turn} {...state} />
                ) : (
                  <LegacyMessageTurn turn={turn} {...state} />
                )}
                {ownsRunStatus && run && (run.livePlan || run.proposal) ? (
                  <RunPlanReviews
                    run={run}
                    latestRunId={runs.at(-1)?.id}
                    agentRevisionId={session.agentRevisionId}
                    actionable={Boolean(!archived && props.desktopCommands)}
                    onOpen={props.onOpenPlan}
                    readonlyProfile={snapshot.agent?.mode === 'readonly'}
                    busy={Boolean(props.planBlocked)}
                  />
                ) : null}
              </Fragment>
            );
          })
        ) : !inheritedMessages?.length ? (
          <div className="welcome">
            <div className="welcome-badge" aria-hidden="true">
              <Sparkles />
            </div>
            <h2>{t(props.sideChat ? 'sideChat.welcomeTitle' : 'conversation.welcomeTitle')}</h2>
            <p>{t(props.sideChat ? 'sideChat.welcomeHelp' : 'conversation.welcomeHelp')}</p>
            {!props.sideChat && props.onSelectPrompt ? (
              <div
                className="welcome-prompts"
                role="group"
                aria-label={t('conversation.quickPrompts')}
              >
                {(
                  [
                    'conversation.promptExplore',
                    'conversation.promptReview',
                    'conversation.promptPlan',
                    'conversation.promptDebug',
                  ] as const
                ).map((key) => {
                  const promptText = t(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className="welcome-prompt-chip"
                      onClick={() => props.onSelectPrompt?.(promptText)}
                    >
                      {promptText}
                    </button>
                  );
                })}
              </div>
            ) : !props.sideChat && !snapshot.project && props.onBindProject ? (
              <div
                className="welcome-prompts"
                role="group"
                aria-label={t('conversation.quickPrompts')}
              >
                <button type="button" className="welcome-prompt-chip" onClick={props.onBindProject}>
                  {t('conversation.bindProjectChip')}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {onQuoteSelection && !submitting && !archived && !webLink && !outputTool && !permission ? (
        <SelectionQuote
          viewport={scroll.viewport}
          onQuote={onQuoteSelection}
          quoteToParent={props.sideChat}
        />
      ) : null}
      <ScrollToBottomButton
        unseen={scroll.unseen}
        awayFromBottom={scroll.awayFromBottom}
        permissions={permissions}
        onClick={scroll.scrollToBottom}
      />
      {webLink && onOpenLink ? (
        <ChatWebLinkDialog
          key={webLink.url}
          url={webLink.url}
          trigger={webLink.trigger}
          onOpenLink={onOpenLink}
          onClose={() => setWebLink(undefined)}
        />
      ) : null}
      <RunInspectorDialogs
        source={snapshot}
        outputTool={outputTool}
        permission={permission}
        outputFallback={<p role="status">{t('conversation.openingOutput')}</p>}
        approvalFallback={<p role="status">{t('conversation.openingApproval')}</p>}
        onCloseOutput={() => setOutputToolId(undefined)}
        onCloseApproval={() => setPermissionId(undefined)}
        outputFirst
      />
    </div>
  );
});
