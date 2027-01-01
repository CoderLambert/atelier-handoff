/**
 * @file 连接会话输入、运行偏好、消息发送与会话级运行动作。
 * @implementation 同步远端 Codex 模式、权限与强度，保留当前本地编辑与会话隔离。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { useUiTranslation, translateError } from '@/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { channelAssistantProjectId } from '@shared/channels/channels';
import type { SideChatMode } from '@shared/sessions/side-chat';
import type { Draft, ReasoningEffort } from '@shared/types';
import {
  composerTextLimit,
  formatMessageText,
  type MessageQuote,
} from '@shared/sessions/message-quotes';
import { shallowEqual } from 'react-redux';
import type { Snapshot } from '@/api/types';
import Chat, {
  type ChatProps,
  canLiveSwitchRunPermissionMode,
  findActiveRun,
  hasComposerInstruction,
  isLiveApprovalMode,
  isNativeAvailable,
  parseSearchChargeLimit,
  withComposerMode,
  type ComposerMode,
  commandError,
  targetPlanMode,
} from '@features/chat';
import { stopVoiceTtsPlayback, useAutoTts } from '@features/voice-tts';
import { useChangeRunPermissionMode } from '@/use-query/runs/use-change-run-permission-mode';
import { useSyncQueuePermissionMode } from '@/use-query/sessions/use-sync-queue-permission-mode';
import { useRetryRun } from '@/use-query/runs/use-retry-run';
import { useStopRun } from '@/use-query/runs/use-stop-run';
import { useForkSession } from '@/use-query/sessions/use-fork-session';
import { useInsertQueuedMessage } from '@/use-query/sessions/use-insert-queued-message';
import {
  useSendSessionMessage,
  type SendSessionMessage,
} from '@/use-query/sessions/use-send-session-message';
import { readDraft, submitDraft, syncServerDraftControls, updateDraft } from '../drafts';
import { actions, store, useWorkspace } from '../store';
import { useChatOpenWorkspaceFile } from './open-workspace-file';

const ignoreTrace = () => {};
const quoteLengths = new WeakMap<readonly MessageQuote[], number>();

function draftOverflows({ text, messageQuotes }: Draft) {
  if (!messageQuotes?.length) return false;
  let length = quoteLengths.get(messageQuotes);
  if (length === undefined) {
    length = formatMessageText('', messageQuotes).length;
    quoteLengths.set(messageQuotes, length);
  }
  return text.length + (text ? 2 : 0) + length > composerTextLimit;
}

// Text and token positions go straight to the editor. The chat only observes UI boundaries.
function sameDraftShell(a?: Draft, b?: Draft) {
  if (a === b) return true;
  if (!a || !b) return false;
  const { text: left, composerReferences: _leftReferences, ...leftShell } = a;
  const { text: right, composerReferences: _rightReferences, ...rightShell } = b;
  return (
    shallowEqual(leftShell, rightShell) &&
    Boolean(left) === Boolean(right) &&
    hasComposerInstruction(a) === hasComposerInstruction(b) &&
    draftOverflows(a) === draftOverflows(b)
  );
}

export default function SessionChat({
  snapshot,
  defaultModel,
  nativeExecution = false,
  planCapability = false,
  onOpenLink,
  sendDraft,
  onSent,
  onError,
  onTrace = ignoreTrace,
  onOpenSchedule,
  onOpenSession,
  codexSide,
  getLocationPath,
  onStop,
  onRetry,
  onForkMessage,
  onRewindMessage,
  forkingMessageId,
  focusMessageId,
  sideChatMode,
  configuringSideChat = false,
  sideChatToggle,
  onStartSideChat,
  onOpenPlan,
  onQuoteToParent,
  onBindProject,
  onOpenVoiceSettings,
}: {
  snapshot: Snapshot;
  defaultModel: string;
  nativeExecution?: boolean;
  planCapability?: boolean;
  onOpenLink?: (url: string, destination: 'internal' | 'external') => Promise<void>;
  sendDraft?: SendSessionMessage;
  onSent: (id: string) => Promise<void>;
  onError: (message: string) => void;
  onTrace?: (id: string) => void;
  onOpenSchedule?: (taskId: string) => void;
  onOpenSession?: (sessionId: string) => void;
  codexSide?: Pick<ChatProps, 'onOpenCodexSide' | 'codexSideQuestion'>;
  getLocationPath?: () => string;
  onStop?: (runId: string) => void;
  onRetry?: (runId: string) => void;
  onForkMessage?: (messageId: string) => void;
  onRewindMessage?: (messageId: string, expectedHeadId: string) => Promise<void>;
  forkingMessageId?: string;
  focusMessageId?: string;
  sideChatMode?: SideChatMode;
  configuringSideChat?: boolean;
  sideChatToggle?: ChatProps['sideChatToggle'];
  onStartSideChat?: (messageId: string) => void;
  onOpenPlan?: ChatProps['onOpenPlan'];
  onQuoteToParent?: (messageId: string, text: string) => boolean;
  onBindProject?: () => void;
  onOpenVoiceSettings?: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const { t: tWorkbench } = useUiTranslation('workbench');
  const { id, draft: serverDraft } = snapshot.session;
  const workspaceFree = snapshot.project === null;
  useAutoTts({
    sessionId: id,
    sessionOrigin: snapshot.session.origin,
    messages: snapshot.messages,
    isSideChat: Boolean(sideChatMode),
  });
  const hasWorkspace = Boolean(snapshot.workspace);

  const savedDraft = useWorkspace((state) => state.workspace.drafts[id], sameDraftShell);
  const submitting = useWorkspace((state) => state.workspace.submitting[id] === true);
  const { mutateAsync: sendSessionMessage } = useSendSessionMessage();
  const { mutateAsync: insertQueuedMessage } = useInsertQueuedMessage(id);
  const { mutateAsync: stopRunAsync } = useStopRun();
  const { mutateAsync: retryRunAsync } = useRetryRun();
  const { mutateAsync: changeRunPermissionModeAsync } = useChangeRunPermissionMode();
  const { mutateAsync: syncQueuePermissionModeAsync } = useSyncQueuePermissionMode(id);
  const [modeNotice, setModeNotice] = useState<string>();
  const modeSwitchSeq = useRef(0);
  const forkSession = useForkSession();
  const { mutateAsync: forkSessionAsync } = forkSession;
  const retryKeys = useRef(new Map<string, string>());
  const forkKeys = useRef(new Map<string, string>());
  const forking = useRef(false);

  const serverControlsRef = useRef<{ id: string; sig: string } | null>(null);
  useEffect(() => {
    const sig = JSON.stringify([
      serverDraft.model ?? null,
      serverDraft.effort ?? null,
      serverDraft.codexMode,
      serverDraft.codexAccess,
      serverDraft.codexEffort,
      serverDraft.mode,
      serverDraft.executionPreference ?? null,
      serverDraft.approvalMode ?? null,
    ]);
    const prev = serverControlsRef.current;
    serverControlsRef.current = { id, sig };
    if (prev && prev.id === id && prev.sig !== sig) {
      syncServerDraftControls(id, serverDraft);
    }
  }, [id, serverDraft]);

  const getDraft = useCallback(() => readDraft(id, serverDraft), [id, serverDraft]);
  const fallback = useMemo(() => getDraft(), [getDraft]);
  const subscribeDraft = useCallback(
    (notify: () => void) => {
      let previous = store.getState().workspace.drafts[id];
      return store.subscribe(() => {
        const current = store.getState().workspace.drafts[id];
        if (current === previous) return;
        previous = current;
        notify();
      });
    },
    [id],
  );
  const external = Boolean(snapshot.session.engine && snapshot.session.engine !== 'claude');
  const nativeAvailable =
    !external && !sideChatMode && isNativeAvailable(snapshot, nativeExecution);
  const sideChatWritable =
    snapshot.workspace?.mode === 'linked' && snapshot.workspace.state === 'ready';
  const forceReadonly =
    sideChatMode === 'discussion' || (sideChatMode === 'project' && !sideChatWritable);
  const readonlyProfile = forceReadonly || snapshot.agent?.mode === 'readonly';

  const changeDraft = useCallback(
    (next: Draft | ((previous: Draft) => Draft), immediate: boolean | 'typing' = false) => {
      updateDraft(
        id,
        (previous) => {
          const draft = typeof next === 'function' ? next(previous) : next;
          return draft.executionPreference === 'native-v1' && !nativeAvailable
            ? { ...draft, executionPreference: 'project-v1' }
            : draft;
        },
        serverDraft,
        immediate,
      );
    },
    [id, serverDraft, nativeAvailable],
  );

  const handleModelChange = useCallback(
    (model?: string) => {
      if (store.getState().workspace.submitting[id]) return;
      changeDraft(
        (previous) => ({
          ...previous,
          model,
          effort: previous.model === model ? previous.effort : undefined,
        }),
        true,
      );
    },
    [changeDraft, id],
  );

  const handleEffortChange = useCallback(
    (effort?: ReasoningEffort) => {
      if (store.getState().workspace.submitting[id]) return;
      changeDraft((previous) => ({ ...previous, effort }), true);
    },
    [changeDraft, id],
  );

  const activeRun = findActiveRun(snapshot.runs);
  const activeRunId = activeRun?.id;
  useEffect(() => {
    modeSwitchSeq.current += 1;
    setModeNotice(undefined);
  }, [activeRunId, id]);

  const messageQueueItems = snapshot.messageQueue?.items;
  const changeMode = useCallback(
    (mode: ComposerMode) => {
      if (store.getState().workspace.submitting[id]) return;
      if (readonlyProfile && mode !== 'readonly') return;
      if (workspaceFree) return;
      if (sideChatMode && mode !== 'readonly' && mode !== 'edit') return;
      if (mode === 'native' && !nativeAvailable) return;

      const seq = ++modeSwitchSeq.current;
      const previousDraft = readDraft(id, serverDraft);
      const previousSearchChargeLimit = store.getState().workspace.searchChargeLimits[id];
      const liveSwitchable = canLiveSwitchRunPermissionMode(activeRun, id, sideChatMode);

      if (liveSwitchable && activeRun && isLiveApprovalMode(mode)) {
        let maxSearchChargeFen: number | undefined;
        if (mode === 'automatic') {
          try {
            maxSearchChargeFen = parseSearchChargeLimit(previousSearchChargeLimit ?? '0');
          } catch (error) {
            onError(translateError(error, t('composer.modeSwitchFailed')));
            return;
          }
        }
        if (mode !== 'automatic') store.dispatch(actions.setSearchChargeLimit({ id }));
        updateDraft(id, (previous) => withComposerMode(previous, mode), serverDraft, true);
        const approvalMode =
          mode === 'automatic' ? 'automatic' : mode === 'auto_edits' ? 'auto_edits' : null;
        void changeRunPermissionModeAsync({
          runId: activeRun.id,
          approvalMode,
          ...(maxSearchChargeFen !== undefined ? { maxSearchChargeFen } : {}),
        })
          .then(() => {
            if (modeSwitchSeq.current !== seq) return;
            const hasPendingApproval = snapshot.permissions.some(
              (permission) => permission.runId === activeRun.id && permission.status === 'pending',
            );
            setModeNotice(
              hasPendingApproval
                ? t('composer.modePendingUnaffected')
                : t('composer.modeLiveUpdated'),
            );
          })
          .catch((error: unknown) => {
            if (modeSwitchSeq.current !== seq) return;
            updateDraft(
              id,
              (current) => ({
                ...current,
                mode: previousDraft.mode,
                approvalMode: previousDraft.approvalMode,
                executionPreference: previousDraft.executionPreference,
              }),
              serverDraft,
              true,
            );
            store.dispatch(actions.setSearchChargeLimit({ id, value: previousSearchChargeLimit }));
            setModeNotice(undefined);
            onError(translateError(error, t('composer.modeSwitchFailed')));
          });
        return;
      }

      const hasPendingQueue = Boolean(messageQueueItems?.some((item) => !item.delivery));
      if (hasPendingQueue && !sideChatMode && isLiveApprovalMode(mode)) {
        let maxSearchChargeFen: number | undefined;
        if (mode === 'automatic') {
          try {
            maxSearchChargeFen = parseSearchChargeLimit(previousSearchChargeLimit ?? '0');
          } catch (error) {
            onError(translateError(error, t('composer.modeSwitchFailed')));
            return;
          }
        }
        const approvalMode =
          mode === 'automatic' ? 'automatic' : mode === 'auto_edits' ? 'auto_edits' : null;
        void syncQueuePermissionModeAsync({
          approvalMode,
          ...(maxSearchChargeFen !== undefined ? { maxSearchChargeFen } : {}),
        }).catch((error: unknown) => {
          if (modeSwitchSeq.current !== seq) return;
          updateDraft(
            id,
            (current) => ({
              ...current,
              mode: previousDraft.mode,
              approvalMode: previousDraft.approvalMode,
              executionPreference: previousDraft.executionPreference,
            }),
            serverDraft,
            true,
          );
          store.dispatch(actions.setSearchChargeLimit({ id, value: previousSearchChargeLimit }));
          setModeNotice(undefined);
          onError(translateError(error, t('composer.modeSwitchFailed')));
        });
      }

      if (mode !== 'automatic') store.dispatch(actions.setSearchChargeLimit({ id }));
      updateDraft(id, (previous) => withComposerMode(previous, mode), serverDraft, true);
      setModeNotice(activeRun ? t('composer.modeNextRunNotice') : undefined);
    },
    [
      activeRun,
      changeRunPermissionModeAsync,
      id,
      nativeAvailable,
      onError,
      readonlyProfile,
      serverDraft,
      sideChatMode,
      messageQueueItems,
      snapshot.permissions,
      syncQueuePermissionModeAsync,
      t,
      workspaceFree,
    ],
  );

  const desktopCommands = Boolean(
    planCapability &&
    !external &&
    !sideChatMode &&
    !sendDraft &&
    snapshot.canFork !== false &&
    !snapshot.session.origin &&
    !snapshot.session.creatingFork &&
    snapshot.project !== null &&
    snapshot.project.id !== channelAssistantProjectId,
  );
  const expectedPlanModeVersion = desktopCommands
    ? (snapshot.session.planMode?.version ?? null)
    : undefined;
  const planning = desktopCommands && targetPlanMode(snapshot.session.planMode) === 'on';
  const send = useCallback(
    async (insertIntoRunId?: string) => {
      if (configuringSideChat) return;
      stopVoiceTtsPlayback();
      let result;
      try {
        result = await submitDraft(
          id,
          serverDraft,
          sendDraft ?? sendSessionMessage,
          readonlyProfile,
          defaultModel || undefined,
          nativeAvailable,
          sideChatMode,
          expectedPlanModeVersion === undefined
            ? undefined
            : { expectedVersion: expectedPlanModeVersion, planning },
          workspaceFree,
          snapshot.session.engine === 'codex',
        );
      } catch (error) {
        if (hasWorkspace || sideChatMode || expectedPlanModeVersion !== undefined)
          void onSent(id).catch(() => {});
        onError(commandError(error, t('session.sendUnconfirmed'), t));
        return;
      }
      if (!result) return;
      if (insertIntoRunId && result.queuedMessage?.insertion === 'priority') {
        onError(t('session.insertRequiresStop'));
      } else if (
        insertIntoRunId &&
        result.queuedMessage?.insertion === 'live' &&
        (snapshot.session.engine !== 'codex' ||
          (activeRun?.id === insertIntoRunId &&
            result.queuedMessage.codexMode === activeRun.config.codexMode))
      ) {
        try {
          await insertQueuedMessage({
            itemId: result.queuedMessage.id,
            runId: insertIntoRunId,
            mode: 'live',
          });
        } catch {
          onError(t('session.insertUnconfirmed'));
        }
      }
      try {
        await onSent(id);
      } catch (error) {
        onError(translateError(error, t('session.refreshFailed')));
      }
    },
    [
      configuringSideChat,
      activeRun,
      defaultModel,
      expectedPlanModeVersion,
      planning,
      hasWorkspace,
      id,
      insertQueuedMessage,
      nativeAvailable,
      onError,
      onSent,
      readonlyProfile,
      sendDraft,
      sendSessionMessage,
      serverDraft,
      sideChatMode,
      snapshot.session.engine,
      t,
      workspaceFree,
    ],
  );

  const handleStop = useCallback(
    (runId: string) => {
      if (onStop) return onStop(runId);
      void stopRunAsync({ id: runId, sessionId: id }).catch((error: unknown) => {
        onError(translateError(error, tWorkbench('session.actionFailed')));
      });
    },
    [id, onError, onStop, stopRunAsync, tWorkbench],
  );

  const handleRetry = useCallback(
    (runId: string) => {
      if (onRetry) return onRetry(runId);
      const idempotencyKey = retryKeys.current.get(runId) ?? crypto.randomUUID();
      retryKeys.current.set(runId, idempotencyKey);
      void retryRunAsync({ id: runId, sessionId: id, idempotencyKey }).then(
        () => {
          if (retryKeys.current.get(runId) === idempotencyKey) retryKeys.current.delete(runId);
        },
        (error: unknown) => {
          onError(translateError(error, tWorkbench('session.actionFailed')));
        },
      );
    },
    [id, onError, onRetry, retryRunAsync, tWorkbench],
  );

  const continueFromMessage = useCallback(
    async (messageId: string, rewindFromHead?: string) => {
      if (forking.current) throw new Error(tWorkbench('session.actionBusy'));
      const sourcePath = getLocationPath?.();
      const key = JSON.stringify([id, snapshot.project?.id, messageId, rewindFromHead]);
      const idempotencyKey = forkKeys.current.get(key) ?? crypto.randomUUID();
      forkKeys.current.set(key, idempotencyKey);
      forking.current = true;
      try {
        const { session: child } = await forkSessionAsync({
          sessionId: id,
          projectId: snapshot.project?.id,
          messageId,
          idempotencyKey,
          rewindFromHead,
        });
        forkKeys.current.delete(key);
        if (!sourcePath || getLocationPath?.() === sourcePath) {
          onOpenSession?.(child.id);
        } else {
          onError(
            rewindFromHead
              ? tWorkbench('session.rewindCreated', { title: child.title })
              : tWorkbench('session.branchCreated', { title: child.title }),
          );
        }
      } finally {
        forking.current = false;
      }
    },
    [
      forkSessionAsync,
      getLocationPath,
      id,
      onError,
      onOpenSession,
      snapshot.project?.id,
      tWorkbench,
    ],
  );

  const handleForkMessage = useCallback(
    (messageId: string) => {
      if (onForkMessage) return onForkMessage(messageId);
      void continueFromMessage(messageId).catch((error: unknown) => {
        onError(translateError(error, tWorkbench('session.createBranchFailed')));
      });
    },
    [continueFromMessage, onError, onForkMessage, tWorkbench],
  );

  const handleRewindMessage = useCallback(
    (messageId: string, expectedHeadId: string) => {
      if (onRewindMessage) return onRewindMessage(messageId, expectedHeadId);
      return continueFromMessage(messageId, expectedHeadId);
    },
    [continueFromMessage, onRewindMessage],
  );

  const activeForkingMessageId =
    forkingMessageId ??
    (forkSession.isPending &&
    !forkSession.variables?.rewindFromHead &&
    forkSession.variables?.sessionId === id
      ? forkSession.variables.messageId
      : undefined);

  const handleOpenFile = useChatOpenWorkspaceFile(Boolean(snapshot.project), onError, t);

  return (
    <Chat
      snapshot={snapshot}
      focusMessageId={focusMessageId}
      newSession={Boolean(sendDraft && !sideChatMode)}
      desktopCommands={desktopCommands}
      onOpenPlan={desktopCommands ? onOpenPlan : undefined}
      draft={savedDraft ?? fallback}
      getDraft={getDraft}
      subscribeDraft={subscribeDraft}
      defaultModel={defaultModel}
      nativeExecution={nativeAvailable}
      onOpenLink={onOpenLink}
      onOpenFile={handleOpenFile}
      onOpenSession={onOpenSession}
      {...codexSide}
      onModelChange={handleModelChange}
      onEffortChange={handleEffortChange}
      onModeChange={changeMode}
      modeNotice={modeNotice}
      onDraftChange={changeDraft}
      onSend={send}
      onStop={handleStop}
      onRetry={handleRetry}
      onTrace={onTrace}
      onOpenSchedule={onOpenSchedule}
      onForkMessage={
        sideChatMode || external || snapshot.canFork === false ? undefined : handleForkMessage
      }
      onRewindMessage={
        sideChatMode || external || snapshot.canFork === false ? undefined : handleRewindMessage
      }
      sideChatMode={sideChatMode}
      sideChatToggle={sideChatToggle}
      onStartSideChat={onStartSideChat}
      onQuoteToParent={onQuoteToParent}
      onBindProject={onBindProject}
      onOpenVoiceSettings={onOpenVoiceSettings}
      forkingMessageId={activeForkingMessageId}
      submitting={submitting || configuringSideChat}
    />
  );
}
