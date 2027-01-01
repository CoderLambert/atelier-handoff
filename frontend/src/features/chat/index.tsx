/**
 * @file 组合会话消息、待处理队列、任务清单和输入界面。
 * @implementation 协调消息、队列、聚焦与外部会话输入，向工作区提供可独立挂载的时间线；仅已绑定的外部会话装载探测守卫并按统一插话规则隐藏队列插入。
 * @updated 2027-01-01T21:45:00+08:00
 */
import {
  SessionControlSlot,
  SessionGitProject,
} from '@components/session-controls/session-control-slot';
import { supportsInsertion } from './interop/selection';
import { useUiTranslation } from '@/i18n';
import { TtsMiniPlayerBar } from '@features/voice-tts';
import {
  lazy,
  Suspense,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useIsMutating } from '@tanstack/react-query';
import type { SideChatMode } from '@shared/sessions/side-chat';
import { composerTextLimit, messageQuoteLimit } from '@shared/sessions/message-quotes';
import type { Draft, Message, ReasoningEffort } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { actions, useAppDispatch, useWorkspace } from '@/app/store';
import { permissionKeys } from '@/use-query/permissions/keys';
import { useRunStopPending } from '@/use-query/runs/use-stop-run';
import { sessionKeys } from '@/use-query/sessions/keys';
import type { ChatLinkOpener } from './chat-web-link-dialog';
import { Composer, type ComposerProps, type DraftChange } from './composer/composer';
import type { ComposerEditorHandle } from './editor';
import type { SideChatToggleProps } from './side-chat-toggle';
import { appendInlineQuote, findActiveRun, isDirectoryAvailable } from './composer/policy';
import { Conversation } from './conversation';
import type { ChatFileLinkLocation } from './transcript/markdown-link-target';
export type { ChatFileLinkLocation };
import { useSessionCommands } from './hooks/use-session-commands';
import type { OpenPlanPreview } from './plan/preview-target';
import { MessageQueue } from './messages/queue';
import {
  hasMessageForkAnchor,
  ReplaceDraftDialog,
  RewindMessageDialog,
  rewindUnavailableReason,
} from './messages/actions';
import type { ComposerMode } from './run/mode';
import './chat.css';

const ExternalComposer = lazy(() => import('./interop/external-composer'));
const SessionExecutionDetails = lazy(() =>
  import('./run/session-execution-details').then((module) => ({
    default: module.SessionExecutionDetails,
  })),
);

export interface ChatProps {
  focusMessageId?: string;
  snapshot: Snapshot;
  newSession?: boolean;
  desktopCommands?: boolean;
  sideChatMode?: SideChatMode;
  sideChatToggle?: SideChatToggleProps;
  onStartSideChat?: (messageId: string) => void;
  onOpenPlan?: OpenPlanPreview;
  onQuoteToParent?: (messageId: string, text: string) => boolean;
  draft: Draft;
  getDraft: () => Draft;
  subscribeDraft?: (notify: () => void) => () => void;
  defaultModel: string;
  nativeExecution?: boolean;
  onModelChange: (model?: string) => void;
  onEffortChange: (effort?: ReasoningEffort) => void;
  onModeChange: (mode: ComposerMode) => void;
  modeNotice?: string;
  onDraftChange: DraftChange;
  onSend: (insertIntoRunId?: string) => Promise<void>;
  onStop: (runId: string) => void;
  onRetry: (runId: string) => void;
  onTrace: (runId: string) => void;
  onOpenSession?: (sessionId: string) => void;
  onOpenCodexSide?: ComposerProps['onOpenCodexSide'];
  codexSideQuestion?: ComposerProps['codexSideQuestion'];
  onOpenSchedule?: (taskId: string) => void;
  onForkMessage?: (messageId: string) => void;
  onRewindMessage?: (messageId: string, expectedHeadId: string) => Promise<void>;
  forkingMessageId?: string;
  onOpenLink?: ChatLinkOpener;
  onOpenFile?: (path: string, location?: ChatFileLinkLocation) => boolean | void;
  onBindProject?: () => void;
  onOpenVoiceSettings?: () => void;
  onOpenUiPanel?: (target: string, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: {
    title: string;
    description: string;
    priority?: 'low' | 'medium' | 'high';
  }) => boolean | void;
  submitting: boolean;
}

export default function Chat(props: ChatProps) {
  return <SessionChat key={props.snapshot.session.id} {...props} />;
}

function SessionChat(props: ChatProps) {
  const { t } = useUiTranslation('chat');
  const dispatch = useAppDispatch();
  const {
    snapshot,
    draft,
    getDraft,
    onDraftChange,
    onRetry,
    onTrace,
    onOpenSchedule,
    onOpenLink,
    submitting,
  } = props;
  const sessionId = snapshot.session.id;
  const { onRewindMessage } = props;
  const composerFocus = useWorkspace((state) =>
    state.workspace.composerFocus?.sessionId === sessionId
      ? state.workspace.composerFocus
      : undefined,
  );
  const activeRun = findActiveRun(snapshot.runs);
  const stopPendingRunId = useRunStopPending(activeRun) ? activeRun?.id : undefined;
  const gitProjectId = useContext(SessionGitProject);
  const currentRun = activeRun ?? snapshot.runs.at(-1);
  const composerPlan = currentRun?.plan.length ? currentRun : undefined;
  const inputRef = useRef<ComposerEditorHandle>(null);
  const [replacement, setReplacement] = useState<{
    sessionId: string;
    text: string;
    trigger: HTMLButtonElement;
  }>();
  const [rewind, setRewind] = useState<{
    message: Message;
    expectedHeadId: string;
    subsequentMessageCount: number;
    trigger: HTMLButtonElement;
  }>();
  const queuePending = useIsMutating({
    mutationKey: sessionKeys.messageQueue(snapshot.session.id),
  });
  const approvalPending = useIsMutating({ mutationKey: permissionKeys.decide });
  const rewindDisabledReason =
    rewindUnavailableReason(snapshot, submitting) ||
    (queuePending ? t('rewind.queueUpdating') : undefined) ||
    (approvalPending ? t('rewind.approvalSubmitting') : undefined) ||
    (props.forkingMessageId ? t('rewind.forkCreating') : undefined);
  const rewindStaleReason =
    rewind &&
    (snapshot.messages.at(-1)?.id !== rewind.expectedHeadId ||
      !snapshot.messages.some(
        (message) => message.id === rewind.message.id && hasMessageForkAnchor(message),
      ))
      ? t('rewind.historyChanged')
      : undefined;
  const [editing, setEditing] = useState(false);
  const [scrollToBottomRequest, setScrollToBottomRequest] = useState(0);
  const [actionError, setActionError] = useState<
    | 'draft.tooLong'
    | 'draft.quoteLimit'
    | 'draft.quoteTooLong'
    | 'draft.selectionTooLong'
    | 'link.fileInvalid'
  >();
  const archived = snapshot.session.status === 'archived';
  const draftDisabled = archived || submitting;

  useEffect(() => {
    if (!draft.text) setEditing(false);
  }, [draft.text]);

  const { onSend, onOpenFile } = props;
  useLayoutEffect(() => {
    if (!composerFocus || draftDisabled) return;
    if (composerFocus.submit) {
      dispatch(actions.acknowledgeComposerFocus(composerFocus.requestId));
      void onSend();
      return;
    }
    const editor = inputRef.current;
    const input = editor?.element;
    if (!editor || !input || input.closest('[inert]')) return;
    editor.focus(composerFocus.restoreSelection ? 'restore' : composerFocus.caretToEnd);
    input.scrollIntoView({ block: 'nearest' });
    if (document.activeElement === input) {
      dispatch(actions.acknowledgeComposerFocus(composerFocus.requestId));
    }
  }, [composerFocus, dispatch, draftDisabled, onSend]);

  const focusInput = useCallback(() => {
    dispatch(actions.requestComposerFocus({ sessionId, caretToEnd: true }));
  }, [dispatch, sessionId]);

  const directoryAvailable = Boolean(props.sideChatMode) || isDirectoryAvailable(snapshot);
  const ActiveComposer =
    snapshot.session.engine && snapshot.session.engine !== 'claude' ? ExternalComposer : Composer;
  const commandsEnabled = Boolean(props.desktopCommands && !props.newSession && !archived);
  const planBlocked = Boolean(
    submitting ||
    activeRun ||
    snapshot.messageQueue?.items.length ||
    !directoryAvailable ||
    snapshot.agent?.issues.length,
  );
  const commands = useSessionCommands({
    sessionId,
    planMode: snapshot.session.planMode,
    startBlocked: planBlocked,
    modeBlocked: Boolean(
      submitting ||
      !directoryAvailable ||
      snapshot.agent?.issues.length ||
      activeRun?.livePlan?.phase === 'planning',
    ),
    getDraft,
  });

  const sendUiReply = useCallback(
    (text: string) => {
      if (draftDisabled) return false;
      if (text.length > composerTextLimit) {
        setActionError('draft.tooLong');
        return false;
      }
      onDraftChange((previous) => ({
        ...previous,
        text,
        messageQuotes: undefined,
        composerReferences: undefined,
      }));
      setActionError(undefined);
      void onSend();
      return true;
    },
    [draftDisabled, onDraftChange, onSend],
  );

  const openUiFile = useCallback(
    (path: string, location?: ChatFileLinkLocation) => {
      if (!onOpenFile) return false;
      setActionError(undefined);
      const handled = onOpenFile(path, location);
      return handled !== false;
    },
    [onOpenFile],
  );
  const handleInvalidFileLink = useCallback(() => {
    setActionError('link.fileInvalid');
  }, []);

  const replaceText = useCallback(
    (text: string) => {
      if (draftDisabled) return false;
      if (text.length > composerTextLimit) {
        setActionError('draft.tooLong');
        return false;
      }
      onDraftChange((previous) => ({ ...previous, text, composerReferences: undefined }));
      setActionError(undefined);
      setEditing(true);
      return true;
    },
    [draftDisabled, onDraftChange],
  );

  const editMessage = useCallback(
    (message: Message, trigger: HTMLButtonElement) => {
      if (draftDisabled || message.sessionId !== sessionId) return;
      setActionError(undefined);
      if (getDraft().text.length) {
        setReplacement({ sessionId, text: message.text, trigger });
      } else if (replaceText(message.text)) focusInput();
    },
    [draftDisabled, sessionId, getDraft, replaceText, focusInput],
  );

  const quoteMessage = useCallback(
    (message: Message, excerpt?: string): boolean => {
      if (draftDisabled || message.sessionId !== sessionId || message.role !== 'assistant')
        return false;
      const quote =
        excerpt === undefined
          ? { id: message.id, text: message.text }
          : { id: `quote:${crypto.randomUUID()}`, sourceMessageId: message.id, text: excerpt };
      const result = appendInlineQuote(getDraft(), quote);
      if (result.status === 'limit') {
        setActionError('draft.quoteLimit');
        return false;
      }
      if (result.status === 'tooLong') {
        setActionError(excerpt === undefined ? 'draft.quoteTooLong' : 'draft.selectionTooLong');
        return false;
      }
      if (result.status === 'added')
        onDraftChange((previous) => ({ ...previous, ...result.patch }));
      setActionError(undefined);
      focusInput();
      return true;
    },
    [draftDisabled, sessionId, getDraft, onDraftChange, focusInput],
  );

  const quoteReply = useCallback((message: Message) => quoteMessage(message), [quoteMessage]);
  const quoteSelection = useCallback(
    (id: string, text: string) => {
      const message = snapshot.messages.find((item) => item.id === id);
      return message ? quoteMessage(message, text) : false;
    },
    [snapshot.messages, quoteMessage],
  );

  const chooseRewind = useCallback(
    (message: Message, trigger: HTMLButtonElement) => {
      if (rewind || rewindDisabledReason || !onRewindMessage) return;
      const index = snapshot.messages.findIndex((item) => item.id === message.id);
      const head = snapshot.messages.at(-1);
      if (
        message.sessionId !== sessionId ||
        !hasMessageForkAnchor(message) ||
        index < 0 ||
        index === snapshot.messages.length - 1 ||
        !head
      )
        return;
      setRewind({
        message,
        trigger,
        expectedHeadId: head.id,
        subsequentMessageCount: snapshot.messages.length - index - 1,
      });
    },
    [rewind, rewindDisabledReason, onRewindMessage, snapshot.messages, sessionId],
  );

  async function confirmRewind() {
    if (!rewind || !props.onRewindMessage) throw new Error(t('rewind.unavailable'));
    const reason = rewindStaleReason || rewindDisabledReason;
    if (reason) throw new Error(reason);
    await props.onRewindMessage(rewind.message.id, rewind.expectedHeadId);
  }

  const handleSelectPrompt = useCallback(
    (text: string) => {
      const current = getDraft().text;
      const next = current.trim().length > 0 ? `${current.trimEnd()}\n${text}` : text;
      if (replaceText(next)) focusInput();
    },
    [focusInput, getDraft, replaceText],
  );

  const handleSend = useCallback(
    (insertIntoRunId?: string) => {
      setScrollToBottomRequest((count) => count + 1);
      return onSend(insertIntoRunId);
    },
    [onSend],
  );

  return (
    <>
      {!props.sideChatMode && !props.newSession && currentRun && (
        <SessionControlSlot name="activity">
          <Suspense fallback={null}>
            <SessionExecutionDetails
              snapshot={snapshot}
              onTrace={onTrace}
              gitEnabled={Boolean(gitProjectId && gitProjectId === snapshot.project?.id)}
            />
          </Suspense>
        </SessionControlSlot>
      )}
      <Conversation
        key={`conversation:${snapshot.session.id}`}
        focusMessageId={props.focusMessageId}
        snapshot={snapshot}
        composerPlanRunId={props.sideChatMode ? undefined : composerPlan?.id}
        stopPendingRunId={stopPendingRunId}
        onRetry={onRetry}
        onTrace={onTrace}
        onOpenSchedule={onOpenSchedule}
        onOpenLink={onOpenLink}
        onSendUiReply={sendUiReply}
        onOpenUiFile={props.onOpenFile ? openUiFile : undefined}
        onInvalidFileLink={handleInvalidFileLink}
        onOpenUiPanel={props.onOpenUiPanel}
        onCreateTicketDraft={
          props.onCreateTicketDraft ??
          (directoryAvailable
            ? (ticketDraft) =>
                sendUiReply(
                  `请为以下事项创建 Ticket 草案并等待我确认：\n标题：${ticketDraft.title}${ticketDraft.priority ? `\n优先级：${ticketDraft.priority}` : ''}\n说明：${ticketDraft.description}`,
                )
            : undefined)
        }
        canOpenUiFile={directoryAvailable}
        onEditMessage={editMessage}
        onQuoteMessage={quoteReply}
        onQuoteSelection={props.sideChatMode ? props.onQuoteToParent : quoteSelection}
        onStartSideChat={props.onStartSideChat}
        onOpenPlan={props.onOpenPlan}
        onSelectPrompt={
          !props.sideChatMode && !draftDisabled && Boolean(snapshot.project)
            ? handleSelectPrompt
            : undefined
        }
        onBindProject={!props.sideChatMode && !snapshot.project ? props.onBindProject : undefined}
        sideChat={Boolean(props.sideChatMode)}
        onForkMessage={props.onForkMessage}
        onRewindMessage={props.onRewindMessage ? chooseRewind : undefined}
        rewindDisabledReason={rewindDisabledReason}
        forkingMessageId={props.forkingMessageId}
        submitting={submitting}
        desktopCommands={commandsEnabled}
        planBlocked={planBlocked}
        scrollToBottomRequest={scrollToBottomRequest}
      />
      {snapshot.messageQueue ? (
        <MessageQueue
          key={`queue:${snapshot.session.id}`}
          sessionId={snapshot.session.id}
          queue={snapshot.messageQueue}
          activeRun={findActiveRun(snapshot.runs, { includeQueued: false })}
          archived={archived}
          available={directoryAvailable}
          allowInsertion={!props.sideChatMode && supportsInsertion(snapshot.session.engine)}
        />
      ) : null}
      {!props.sideChatMode ? (
        <TtsMiniPlayerBar onOpenVoiceSettings={props.onOpenVoiceSettings} />
      ) : null}
      <Suspense fallback={null}>
        <ActiveComposer
          key={`composer:${snapshot.session.id}`}
          snapshot={snapshot}
          sideChatMode={props.sideChatMode}
          sideChatToggle={props.sideChatToggle}
          newSession={props.newSession}
          onOpenSession={props.onOpenSession}
          onOpenCodexSide={props.onOpenCodexSide}
          codexSideQuestion={props.codexSideQuestion}
          draft={draft}
          commands={commandsEnabled ? commands : undefined}
          inputRef={inputRef}
          editingMessage={editing}
          draftActionError={actionError ? t(actionError, { count: messageQuoteLimit }) : ''}
          onRemoveQuote={(id) => {
            if (draftDisabled) return;
            onDraftChange((previous) => ({
              ...previous,
              messageQuotes: previous.messageQuotes?.filter((item) => item.id !== id),
            }));
            setActionError(undefined);
            focusInput();
          }}
          defaultModel={props.defaultModel}
          nativeExecution={props.nativeExecution}
          onModelChange={props.onModelChange}
          onEffortChange={props.onEffortChange}
          onModeChange={props.onModeChange}
          getDraft={getDraft}
          subscribeDraft={props.subscribeDraft}
          onDraftChange={props.onDraftChange}
          onSend={handleSend}
          onStop={props.onStop}
          stopPendingRunId={stopPendingRunId}
          modeNotice={props.modeNotice}
          submitting={submitting}
        />
      </Suspense>
      {rewind ? (
        <RewindMessageDialog
          message={rewind.message}
          subsequentMessageCount={rewind.subsequentMessageCount}
          projectPath={snapshot.project?.path ?? ''}
          trigger={rewind.trigger}
          disabledReason={rewindStaleReason || rewindDisabledReason}
          onConfirm={confirmRewind}
          onClose={() => setRewind(undefined)}
          onConfirmedFocus={focusInput}
        />
      ) : null}
      {replacement ? (
        <ReplaceDraftDialog
          trigger={replacement.trigger}
          disabled={draftDisabled}
          onConfirm={() =>
            replacement.sessionId === snapshot.session.id && replaceText(replacement.text)
          }
          onClose={() => setReplacement(undefined)}
          onConfirmedFocus={focusInput}
        />
      ) : null}
    </>
  );
}

export { Conversation };
export { ModelPicker } from './model-picker/model-picker';
export {
  appendDraftQuote,
  appendInlineQuote,
  findActiveRun,
  findInsertableRunId,
  hasComposerInstruction,
  hasUnsupportedImageAttachments,
  isDirectoryAvailable,
  isNativeAvailable,
  selectComposerPolicy,
} from './composer/policy';
export { commandError } from './commands/errors';
export {
  hasNonPlanInput,
  isCurrentProposal,
  isTransientCommandText,
  parseComposerCommand,
  parsePlanCommand,
  planCommandIntent,
  planCommandSpan,
  targetPlanMode,
} from './commands/model';
export { useStartDraftSession } from './hooks/use-start-draft-session';
export { Markdown } from './markdown';
export {
  planPreviewIdentity,
  type OpenPlanPreview,
  type PlanPreviewTarget,
} from './plan/preview-target';
export {
  canLiveSwitchRunPermissionMode,
  composerMode,
  isLiveApprovalMode,
  parseSearchChargeLimit,
  runModeLabel,
  withComposerMode,
  type ComposerMode,
} from './run/mode';
export {
  clearStagedAttachments,
  removeStagedAttachment,
  stageAttachment,
  stagedAttachment,
} from './staged-attachments';
