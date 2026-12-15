/**
 * @file 组合会话输入编辑器、补全、草稿上下文与发送操作。
 * @implementation 连接 Lexical 编辑器、临时规划命令与扩展补全；左侧入口复用补全面板和原生附件选择，并协调草稿、文本增强与发送锁。
 * @updated 2026-12-01T10:33:00-06:00
 */
import { useComposerAdvisorSlot } from './advisor-controls';
import { ComposerFooter } from './footer';
import { ComposerModeHelp } from './help';
import { ComposerStopButton } from './stop-button';
import { useUiTranslation } from '@/i18n';
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUp, Plus } from 'lucide-react';
import { composerTextLimit, formatMessageText } from '@shared/sessions/message-quotes';
import type { Draft, ReasoningEffort, Run } from '@shared/types';
import type { SideChatMode } from '@shared/sessions/side-chat';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { ExtensionPicker, type ExtensionPickerHandle } from '@features/extensions';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import { DraftSessionSkills, SessionSkillsControl } from '@features/extensions';
import { stagedAttachment } from '../staged-attachments';
import { useSessionSkills } from '@features/extensions';
import { ComposerContextChips, ComposerQuotes } from './context';
import { composerErrorText, type ComposerError } from './errors';
import { hasComposerInstruction, selectComposerPolicy } from './policy';
import { ContextPicker } from '../context/picker';
import { selectContextUsage } from '../context/usage-model';
import { ContextUsagePopover } from '../context/usage-popover';
import { ComposerModeSelector } from '../mode-selector';
import { ModelPicker } from '../model-picker/model-picker';
import { canLiveSwitchRunPermissionMode, type ComposerMode } from '../run/mode';
import { TaskPlan } from '../plan/task-plan';
import { useComposerKeymap } from '../use-composer-keymap';
import { useComposerAttachments, type DraftChange } from '../hooks/use-composer-attachments';
import { ComposerEditor, type ComposerEditorHandle } from '../editor';
import { TextEnhanceAction } from '@features/text-enhancement';
import { useTextEnhancement } from '@features/text-enhancement';
import { useComposerCommandInput } from '../hooks/use-composer-command-input';
import { SessionCommandOverlay, type SessionCommandsHandle } from '../commands/menu';
import { hasNonPlanInput, planCommandSpan } from '../commands/model';
import { SideChatToggle, type SideChatToggleProps } from '../side-chat-toggle';
import { VoiceInputButton } from '../voice-input-button';

export type { DraftChange } from '../hooks/use-composer-attachments';

export function Composer({
  snapshot,
  newSession = false,
  sideChatMode,
  sideChatToggle,
  draft,
  taskPlanRun,
  commands,
  inputRef: externalInputRef,
  editingMessage = false,
  draftActionError = '',
  onRemoveQuote,
  defaultModel,
  nativeExecution = false,
  onModelChange,
  onEffortChange,
  onModeChange,
  onDraftChange,
  getDraft,
  subscribeDraft,
  onSend,
  onStop,
  stopPendingRunId,
  modeNotice,
  submitting,
}: {
  snapshot: Snapshot;
  newSession?: boolean;
  sideChatMode?: SideChatMode;
  sideChatToggle?: SideChatToggleProps;
  draft: Draft;
  taskPlanRun?: Run;
  commands?: SessionCommandsHandle;
  inputRef?: RefObject<ComposerEditorHandle | null>;
  editingMessage?: boolean;
  draftActionError?: string;
  onRemoveQuote: (id: string) => void;
  defaultModel: string;
  nativeExecution?: boolean;
  onModelChange: (model?: string) => void;
  onEffortChange: (effort?: ReasoningEffort) => void;
  onModeChange: (mode: ComposerMode) => void;
  onDraftChange: DraftChange;
  getDraft: () => Draft;
  subscribeDraft?: (notify: () => void) => () => void;
  onSend: (insertIntoRunId?: string) => Promise<void>;
  onStop: (runId: string) => void;
  stopPendingRunId?: string;
  modeNotice?: string;
  submitting: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const inputId = useId();
  const scopedId = (id: string) => (sideChatMode ? `${id}-${inputId}` : id);
  const discussion = sideChatMode === 'discussion';
  const readonlySideChat = Boolean(
    sideChatMode &&
    (discussion || snapshot.workspace?.mode !== 'linked' || snapshot.workspace.state !== 'ready'),
  );
  const [input, setInput] = useState<ComposerEditorHandle | null>(null);
  const bindInput = useCallback(
    (element: ComposerEditorHandle | null) => {
      if (externalInputRef) externalInputRef.current = element;
      setInput(element);
    },
    [externalInputRef],
  );
  const pickerKeyHandlerRef = useRef<ExtensionPickerHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const commandLauncher = useRef<HTMLButtonElement>(null);
  const commandMenuId = useId();
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const closeCommandMenu = useCallback(() => setCommandMenuOpen(false), []);
  const sendLock = useRef(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [error, setError] = useState<ComposerError>();
  const [voiceError, setVoiceError] = useState('');
  const errorText = composerErrorText(error, t);
  const sessionId = snapshot.session.id;
  const agent = snapshot.agent;
  const {
    archived,
    nativeAvailable,
    readonlyProfile,
    mode: defaultModePolicy,
    contextAllowed: contextCapability,
    attachmentsAllowed: attachmentCapability,
    directoryAvailable: directoryReady,
    run,
    hasQueuedMessages,
    queueing,
    insertRunId: insertableRunId,
  } = selectComposerPolicy(snapshot, draft, nativeExecution);
  const workspaceFree = snapshot.project === null;
  const mode =
    workspaceFree || readonlySideChat
      ? 'readonly'
      : sideChatMode && defaultModePolicy === 'automatic'
        ? 'edit'
        : defaultModePolicy;
  const planningNext = commands?.target === 'on';
  const planningNow = run?.livePlan?.phase === 'planning';
  const planBlockedRun = planningNext && queueing;
  const planBlockedInput = planningNext && hasNonPlanInput(draft);
  const contextAllowed = !workspaceFree && !discussion && contextCapability && !planningNext;
  const attachmentsAllowed =
    !workspaceFree && !planningNext && (discussion || attachmentCapability);
  const planAttachmentHint =
    planningNext && attachmentCapability
      ? planningNow
        ? 'composer.uploadPlanRunning'
        : 'composer.uploadPlanUnavailable'
      : undefined;
  const directoryAvailable = discussion || directoryReady;
  const canPickContext = contextAllowed && directoryAvailable && !archived && !submitting;
  const insertRunId = sideChatMode || planningNow || planningNext ? undefined : insertableRunId;
  const skillsDisabled = workspaceFree || discussion || archived || submitting;
  const skillMode = mode === 'native' || mode === 'automatic' ? mode : 'controlled';
  const projectId = snapshot.project?.id ?? '';
  const advisorSlot = useComposerAdvisorSlot({
    projectId,
    workspaceFree,
    archived,
    submitting,
    boundAgent: Boolean(snapshot.session.agentRevisionId),
    mode,
    advisorId: draft.advisorId,
    onAdvisorChange: (advisorId) => onDraftChange((previous) => ({ ...previous, advisorId })),
    onSwitchControlled: () => onModeChange('edit'),
    onClearText: () =>
      onDraftChange((previous) => ({ ...previous, text: '', composerReferences: undefined })),
  });
  const skillScope: SessionSkillScope = newSession
    ? { type: 'draft', projectId, mode: skillMode }
    : { type: 'session', projectId, sessionId, mode: skillMode };
  const sessionSkills = useSessionSkills({
    scope: skillScope,
    selections: draft.extensionSelections,
    disabled: skillsDisabled,
    onDraftChange,
  });
  const stopping = run !== undefined && (run.status === 'stopping' || run.id === stopPendingRunId);
  const sendLabel = planningNext
    ? t('commands.startPlan')
    : queueing
      ? t('composer.queue')
      : t('composer.sendTask');
  const quoteTooLong =
    Boolean(draft.messageQuotes?.length) &&
    formatMessageText(draft.text, draft.messageQuotes).length > composerTextLimit;
  const {
    uploads,
    removing,
    pendingOperations,
    busy,
    fileAccept,
    hasUnsupportedImageAttachment,
    dragging,
    dragHandlers,
    handlePaste,
    queueUpload,
    removeAttachment,
    dismissUpload,
  } = useComposerAttachments({
    sessionId,
    newSession,
    draft,
    attachments: snapshot.attachments,
    activeModel: draft.model ?? defaultModel,
    onDraftChange,
    attachmentsAllowed,
    imageOnly: discussion,
    archived,
    submitting,
    onNotice: (key) =>
      setError({
        type: 'notice',
        key: key === 'composer.attachmentsDisabled' ? (planAttachmentHint ?? key) : key,
      }),
    onError: (error) => setError({ type: 'attachment', error }),
  });
  const enhancement = useTextEnhancement({
    target: sessionId,
    kind: 'instruction',
    getText: () => getDraft().text,
    disabled: archived || submitting,
    onReplace(expected, text) {
      if (sendLock.current || getDraft().text !== expected) return false;
      onDraftChange((previous) => ({ ...previous, text, composerReferences: undefined }));
      return true;
    },
  });
  const commandInput = useComposerCommandInput(
    () => getDraft().text,
    Boolean(commands),
    (text) => {
      const references = input?.getReferences();
      onDraftChange(
        (previous) => ({
          ...previous,
          text,
          composerReferences: references?.length ? references.slice(0, 128) : undefined,
        }),
        'typing',
      );
    },
  );
  const commandStatusId = scopedId('chat-composer-command-status');
  const planPending = commands?.planPending === true;
  const uploadDisabled =
    !attachmentsAllowed || archived || submitting || busy || draft.attachmentIds.length >= 20;
  const editorDisabled = archived || planPending || (newSession && submitting);
  const { dropAllowed, ...dragProps } = dragHandlers(commandInput.transient);
  const canSendMessage =
    !archived &&
    directoryAvailable &&
    !submitting &&
    !planPending &&
    !busy &&
    (discussion || !agent?.issues.length) &&
    !quoteTooLong &&
    !hasUnsupportedImageAttachment &&
    !planningNow &&
    !planBlockedRun &&
    !planBlockedInput;
  const cmd = commandInput.command;
  const canSendCommand = cmd && !planPending && commands?.canSubmit(cmd.argument, cmd.name);
  const canSend =
    commandInput.transient || commandInput.command
      ? Boolean(canSendCommand)
      : canSendMessage && hasComposerInstruction(draft);
  const exitCommandMode = () => {
    if (planPending) return;
    commandInput.clear();
    commands?.clearError();
    input?.focus();
  };
  const keymap = useComposerKeymap({
    insertRunId,
    disabled: editorDisabled,
    consumeCompletion: (event) => {
      // An exact bare /plan is a mode command, not a request to expand its completion.
      if (event.key === 'Enter' && commandInput.command && !commandMenuOpen) return false;
      return pickerKeyHandlerRef.current?.handleKeyDown(event) ?? false;
    },
    onEscape: commandInput.transient && !commandMenuOpen ? exitCommandMode : undefined,
    onSubmit: (runId) => void submit(runId),
  });
  const launcherDisabled = !input || editorDisabled || submitting || keymap.composing;
  function leaveTemporaryCommand() {
    if (!commandInput.transient) return;
    commandInput.clear();
    commands?.clearError();
  }
  const openUpload = uploadDisabled
    ? undefined
    : () => {
        leaveTemporaryCommand();
        fileInput.current?.click();
      };
  const temporaryText = commandInput.transient ? commandInput.text : null;
  const controlledText = subscribeDraft ? null : draft.text;
  const controlledReferences = subscribeDraft ? undefined : draft.composerReferences;
  useLayoutEffect(() => {
    if (!input) return;
    if (temporaryText !== null) {
      if (input.getSnapshot().text !== temporaryText) input.setText(temporaryText, undefined, []);
      return;
    }
    const sync = () => {
      const current = getDraft();
      input.setText(current.text, undefined, current.composerReferences ?? []);
    };
    sync();
    return subscribeDraft?.(sync);
  }, [temporaryText, controlledText, controlledReferences, getDraft, input, subscribeDraft]);
  async function submit(insertIntoRunId?: string) {
    const text = input?.getSnapshot().text ?? commandInput.text;
    if (advisorSlot.handleSlashSubmit(text)) return;
    const command = commandInput.resolve(text);
    if (commandInput.transient || command || text !== getDraft().text) {
      if (command && commands && !planPending && !sendLock.current && !submitting) {
        enhancement.cancel();
        if (await commands.submit(command.argument, command.name)) commandInput.clear();
      }
      return;
    }
    const latest = getDraft();
    if (
      !canSendMessage ||
      advisorSlot.nativeConflict ||
      !hasComposerInstruction(latest) ||
      (planningNext && hasNonPlanInput(latest)) ||
      pendingOperations.current ||
      sendLock.current
    )
      return;
    sendLock.current = true;
    enhancement.cancel();
    setError(undefined);
    try {
      await onSend(insertIntoRunId);
    } catch (failure) {
      setError({ type: 'send', cause: failure });
    } finally {
      sendLock.current = false;
    }
  }

  const contextSample = selectContextUsage(
    snapshot.runs,
    snapshot.session.sdkSessionId,
    run?.id,
    draft.model ?? defaultModel,
  );

  return (
    <form
      className="composer chat-composer"
      aria-label={t('composer.writeTask')}
      data-file-drag={dragging}
      {...dragProps}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {agent?.issues.length ? (
        <p className="text-sm text-destructive" role="status">
          {t('composer.agentIssues', {
            issues: agent.issues.join(t('composer.issueSeparator')),
          })}
          {agent.canUpgrade ? t('composer.upgradeAgent') : t('composer.checkAgent')}
        </p>
      ) : null}
      {agent?.starters.length && !snapshot.messages.length && !archived ? (
        <div className="composer-starters" aria-label={t('composer.starters')}>
          {agent.starters.map((starter) => (
            <Button
              key={starter}
              size="sm"
              variant="outline"
              className="composer-starter-btn"
              onClick={() => {
                enhancement.cancel();
                onDraftChange((previous) => ({
                  ...previous,
                  text: starter,
                  composerReferences: undefined,
                }));
                input?.focus();
              }}
            >
              {starter}
            </Button>
          ))}
        </div>
      ) : null}
      {taskPlanRun ? (
        <TaskPlan
          key={taskPlanRun.id}
          steps={taskPlanRun.plan}
          defaultOpen={
            taskPlanRun.plan.length <= 3 &&
            taskPlanRun.plan.some((step) => step.status !== 'completed')
          }
        />
      ) : null}
      {advisorSlot.banner}
      <div className="composer-box">
        {advisorSlot.chip}
        <SessionCommandOverlay
          commands={commands}
          command={commandInput.command}
          pickedPlan={commandInput.pickedPlan}
          transient={commandInput.transient}
          blockedInput={planBlockedInput}
          blockedRun={planBlockedRun}
          statusId={commandStatusId}
          onExit={exitCommandMode}
        />
        {!discussion && (
          <ComposerModeHelp
            id={scopedId('composer-mode-help')}
            mode={mode}
            readonlyProfile={readonlyProfile}
          />
        )}
        <ComposerContextChips
          contextPaths={discussion ? [] : draft.contextPaths}
          attachmentIds={draft.attachmentIds}
          stagedAttachments={
            newSession
              ? new Map(
                  draft.attachmentIds.map((id) => [
                    id,
                    stagedAttachment(sessionId, id)?.file.name ?? id,
                  ]),
                )
              : undefined
          }
          attachments={snapshot.attachments}
          uploads={uploads}
          removing={removing}
          disabled={archived || submitting}
          onRemoveContext={(path) =>
            onDraftChange((previous) => ({
              ...previous,
              contextPaths: previous.contextPaths.filter((value) => value !== path),
            }))
          }
          onRemoveAttachment={removeAttachment}
          onDismissUpload={dismissUpload}
        />
        <div
          className={cn('composer-label', !archived && !editingMessage && 'sr-only')}
          id={scopedId('prompt-label')}
        >
          {archived
            ? t('composer.archivedLabel')
            : editingMessage
              ? t('composer.editingLabel')
              : t('composer.continue')}
        </div>
        {editingMessage ? (
          <p id={scopedId('composer-edit-help')} className="composer-edit-help">
            {t('composer.editHelp')}
          </p>
        ) : null}
        <ComposerQuotes
          quotes={draft.messageQuotes}
          disabled={archived || submitting}
          onRemoveQuote={onRemoveQuote}
        />
        <ComposerEditor
          ref={bindInput}
          id={scopedId('prompt-input')}
          className="composer-editor"
          aria-labelledby={scopedId('prompt-label')}
          maxLength={composerTextLimit}
          initialText={commandInput.text}
          initialReferences={draft.composerReferences}
          highlightRange={commands ? planCommandSpan : undefined}
          disabled={editorDisabled}
          aria-invalid={
            Boolean(commands?.commandError || (!commandInput.command && quoteTooLong)) || undefined
          }
          aria-keyshortcuts={insertRunId ? 'Control+Enter Alt+Enter' : undefined}
          aria-describedby={cn(
            scopedId('input-help'),
            scopedId('chat-composer-error'),
            editingMessage && scopedId('composer-edit-help'),
            commands && commandStatusId,
          )}
          placeholder={t(
            planningNext
              ? 'commands.planPlaceholder'
              : discussion
                ? 'sideChat.inputPlaceholder'
                : 'composer.placeholder',
          )}
          onCompositionStart={keymap.onCompositionStart}
          onCompositionEnd={keymap.onCompositionEnd}
          onKeyDownCapture={keymap.onKeyDown}
          onPasteCapture={(event) =>
            handlePaste(
              event,
              commandInput.blocksAttachments(event.clipboardData.getData('text/plain')),
            )
          }
          onChange={(event) => {
            if (commandMenuOpen) setCommandMenuOpen(false);
            enhancement.invalidate();
            commands?.clearError();
            commandInput.change(event.text);
          }}
        />
        <fieldset className="chat-extension-fieldset" disabled={archived || submitting}>
          <legend className="sr-only">{t('composer.extensions')}</legend>
          {!workspaceFree && !discussion && (
            <DraftSessionSkills skills={sessionSkills} disabled={skillsDisabled} />
          )}
          {!workspaceFree && (
            <ExtensionPicker
              projectId={archived ? undefined : projectId}
              agent={agent}
              sessionId={snapshot.workspace ? sessionId : undefined}
              skillScope={skillScope}
              sessionSkillIds={sessionSkills.draftSkillIds}
              contextAllowed={canPickContext}
              draft={draft}
              selectionMode={mode === 'readonly' ? 'readonly' : 'edit'}
              onChange={(patch) => {
                if (!skillsDisabled) onDraftChange((previous) => ({ ...previous, ...patch }));
              }}
              editor={input}
              slashOnly={discussion}
              skillsAllowed={!discussion && !planningNext}
              launcher={{
                ref: commandLauncher,
                listId: commandMenuId,
                open: commandMenuOpen,
                disabled: launcherDisabled,
                close: closeCommandMenu,
              }}
              planArgument={Boolean(commandInput.command) || commandInput.pickedPlan}
              onUpload={openUpload}
              uploadUnavailableHint={planAttachmentHint ? t(planAttachmentHint) : undefined}
              onContext={
                canPickContext ? () => (leaveTemporaryCommand(), setContextOpen(true)) : undefined
              }
              onSkills={
                skillsDisabled || planningNext
                  ? undefined
                  : () => (leaveTemporaryCommand(), sessionSkills.setOpen(true))
              }
              onPlan={commands ? commandInput.pickPlan : undefined}
              onCompact={commands ? commandInput.pickCompact : undefined}
              onDismissPlan={commandInput.transient ? exitCommandMode : undefined}
              planDisabled={planPending}
              composing={keymap.composing}
              keyHandlerRef={pickerKeyHandlerRef}
            />
          )}
        </fieldset>
        {!workspaceFree && !discussion && (
          <SessionSkillsControl
            canChangePolicy={!newSession}
            skills={sessionSkills}
            activeRun={run?.startedAt ? run : undefined}
            disabled={skillsDisabled}
            onCloseFocus={() => input?.focus()}
          />
        )}
        <div className="composer-toolbar">
          <div className="composer-toolbar-left">
            {!workspaceFree ? (
              <Button
                ref={commandLauncher}
                variant="ghost"
                size="icon-sm"
                className="composer-command-launcher"
                aria-label={t('composer.openCommands')}
                title={t('composer.openCommands')}
                aria-haspopup="listbox"
                aria-expanded={commandMenuOpen}
                aria-controls={commandMenuOpen ? `${commandMenuId}-list` : undefined}
                disabled={launcherDisabled}
                onMouseDown={(event) => {
                  if (event.button === 0) event.preventDefault();
                }}
                onClick={() => {
                  input?.focus();
                  setCommandMenuOpen(!commandMenuOpen);
                }}
              >
                <Plus aria-hidden="true" />
              </Button>
            ) : (
              <span className="px-2 text-xs text-muted-foreground">
                {t('composer.workspaceFreeReadonly')}
              </span>
            )}
            {!sideChatMode && !commandInput.transient ? (
              <TextEnhanceAction action={enhancement} compact />
            ) : null}
            {sideChatToggle ? <SideChatToggle {...sideChatToggle} /> : null}
            {advisorSlot.trigger}
          </div>
          <div className="composer-toolbar-right">
            <div className="flex min-w-0 items-center gap-1.5">
              {!workspaceFree && !discussion && (
                <ComposerModeSelector
                  mode={mode}
                  nativeExecution={nativeAvailable}
                  readonlyProfile={readonlyProfile}
                  controlledOnly={Boolean(sideChatMode)}
                  editUnavailable={readonlySideChat}
                  advisoryLocked={advisorSlot.advisoryLocked}
                  liveSwitchable={canLiveSwitchRunPermissionMode(run, sessionId, sideChatMode)}
                  helpId={scopedId('composer-mode-help')}
                  disabled={archived || submitting || planningNext}
                  onModeChange={onModeChange}
                />
              )}
              {contextSample && (
                <ContextUsagePopover
                  sample={contextSample}
                  sessionId={snapshot.session.id}
                  compactDisabled={archived || submitting || Boolean(run) || hasQueuedMessages}
                />
              )}
              <ModelPicker
                compact
                model={draft.model}
                effort={draft.effort}
                defaultModel={defaultModel}
                disabled={archived || submitting}
                onModelChange={onModelChange}
                onEffortChange={onEffortChange}
              />
            </div>
            {run && (
              <ComposerStopButton
                run={run}
                stopping={stopping}
                hasQueuedMessages={hasQueuedMessages}
                onStop={onStop}
              />
            )}
            <VoiceInputButton
              disabled={editorDisabled || submitting}
              onError={setVoiceError}
              onTranscript={(transcript) => {
                setVoiceError('');
                enhancement.cancel();
                leaveTemporaryCommand();
                onDraftChange((prev) => ({
                  ...prev,
                  text:
                    prev.text && !/\s$/.test(prev.text)
                      ? `${prev.text} ${transcript}`
                      : `${prev.text}${transcript}`,
                }));
                input?.focus();
              }}
            />
            <Button
              type="submit"
              size="icon"
              className="composer-send-button shrink-0"
              disabled={!canSend || advisorSlot.nativeConflict}
              aria-label={sendLabel}
              title={sendLabel + (insertRunId ? t('composer.insertShortcut') : '')}
            >
              <ArrowUp aria-hidden="true" className="size-[17px]" />
            </Button>
          </div>
        </div>
      </div>
      <ComposerFooter
        scopedId={scopedId}
        dragging={dragging}
        dropAllowed={dropAllowed}
        submitting={submitting}
        busy={busy}
        stopping={stopping}
        runStatus={run?.status}
        discussion={discussion}
        mode={mode}
        queueing={queueing}
        insertRunId={insertRunId}
        draftActionError={draftActionError}
        hasUnsupportedImageAttachment={hasUnsupportedImageAttachment}
        quoteTooLong={quoteTooLong}
        voiceError={voiceError}
        modeNotice={modeNotice}
        errorText={errorText}
        archived={archived}
        projectUnavailable={!snapshot.workspace && !directoryAvailable}
        fileInput={fileInput}
        fileAccept={fileAccept}
        onFilesSelected={queueUpload}
      />
      {contextOpen && canPickContext && snapshot.project ? (
        <ContextPicker
          projectId={snapshot.project.id}
          sessionId={snapshot.workspace ? sessionId : undefined}
          selectedPaths={draft.contextPaths}
          onSelect={(path) =>
            onDraftChange((previous) => ({
              ...previous,
              contextPaths: [...new Set([...previous.contextPaths, path])],
            }))
          }
          onClose={() => {
            setContextOpen(false);
            input?.focus();
          }}
        />
      ) : null}
    </form>
  );
}
