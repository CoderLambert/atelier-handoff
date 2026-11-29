/**
 * @file 组合会话输入编辑器、补全、草稿上下文与发送操作。
 * @implementation 连接 Lexical 编辑器、命令临时输入和扩展选择，提交前同步读取输入，并协调附件、文本增强和发送锁。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { ComposerStopButton } from './composer-stop-button';
import { useUiTranslation } from '@/i18n';
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUp, Paperclip, Plus } from 'lucide-react';
import { composerTextLimit, formatMessageText } from '@shared/message-quotes';
import type { Draft, ReasoningEffort, Run } from '@shared/types';
import type { SideChatMode } from '@shared/side-chat';
import type { Snapshot } from '@/api/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { ExtensionPicker, type ExtensionPickerHandle } from '@/features/extensions/picker';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import { DraftSessionSkills, SessionSkillsControl } from '@/features/extensions/session-skills';
import { stagedAttachment } from './staged-attachments';
import { useSessionSkills } from '@/features/extensions/use-session-skills';
import { ComposerContextChips, ComposerQuotes } from './composer-context';
import { composerErrorText, type ComposerError } from './composer-errors';
import { hasComposerInstruction, selectComposerPolicy } from './composer-policy';
import { ContextPicker } from './context-picker';
import { selectContextUsage } from './context-usage-model';
import { ContextUsagePopover } from './context-usage-popover';
import { ComposerModeSelector } from './mode-selector';
import { ModelPicker } from './model-picker';
import type { ComposerMode } from './run-mode';
import { TaskPlan } from './task-plan';
import { useComposerKeymap } from './use-composer-keymap';
import { useComposerAttachments, type DraftChange } from './hooks/use-composer-attachments';
import { ComposerEditor, type ComposerEditorHandle } from './editor';
import { TextEnhanceAction } from '@/features/text-enhancement/text-enhance-action';
import { useTextEnhancement } from '@/features/text-enhancement/use-text-enhancement';
import { useComposerCommandInput } from './hooks/use-composer-command-input';
import {
  SessionCommandButtons,
  SessionCommandOverlay,
  type SessionCommandsHandle,
} from './session-command-menu';
import { ComposerInputHelp, ComposerModeHelp } from './composer-help';
import { SideChatToggle, type SideChatToggleProps } from './side-chat-toggle';

export type { DraftChange } from './hooks/use-composer-attachments';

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
  submitting: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const inputId = useId();
  const scopedId = (id: string) => sideChatMode ? `${id}-${inputId}` : id;
  const discussion = sideChatMode === 'discussion';
  const readonlySideChat = Boolean(sideChatMode && (discussion || snapshot.workspace?.mode !== 'linked' || snapshot.workspace.state !== 'ready'));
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
  const sendLock = useRef(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [error, setError] = useState<ComposerError>();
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
  const mode = readonlySideChat ? 'readonly' : sideChatMode && defaultModePolicy === 'automatic' ? 'edit' : defaultModePolicy;
  const contextAllowed = !discussion && contextCapability;
  const attachmentsAllowed = discussion || attachmentCapability;
  const directoryAvailable = discussion || directoryReady;
  const insertRunId = sideChatMode ? undefined : insertableRunId;
  const skillsDisabled = discussion || archived || submitting;
  const skillMode = mode === 'native' || mode === 'automatic' ? mode : 'controlled';
  const skillScope: SessionSkillScope = newSession
    ? { type: 'draft', projectId: snapshot.project.id, mode: skillMode }
    : { type: 'session', projectId: snapshot.project.id, sessionId, mode: skillMode };
  const sessionSkills = useSessionSkills({
    scope: skillScope,
    selections: draft.extensionSelections,
    disabled: skillsDisabled,
    onDraftChange,
  });
  const stopping = run !== undefined && (run.status === 'stopping' || run.id === stopPendingRunId);
  const sendLabel = queueing ? t('composer.queue') : t('composer.sendTask');
  const quoteTooLong = Boolean(draft.messageQuotes?.length) && formatMessageText(draft.text, draft.messageQuotes).length > composerTextLimit;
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
    onNotice: (key) => setError({ type: 'notice', key }),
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
    commands?.activeCommand ?? null,
    (text) => {
      const references = input?.getReferences();
      onDraftChange((previous) => ({ ...previous, text,
        composerReferences: references?.length ? references.slice(0, 128) : undefined,
      }), 'typing');
    },
  );
  const visibleCommand = commandInput.activeCommand ?? (commandInput.slashQuery === null ? commandInput.command?.name ?? null : null);
  const commandStatusId = scopedId('chat-composer-command-status');
  const planPending = commands?.planPending === true;
  const uploadDisabled = !attachmentsAllowed || archived || submitting || busy || draft.attachmentIds.length >= 20;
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
    !hasUnsupportedImageAttachment;
  const canSendCommand = commandInput.command && !planPending && !commands?.planBlocked;
  const canSend = commandInput.transient || commandInput.command
    ? Boolean(canSendCommand) : canSendMessage && hasComposerInstruction(draft);
  const exitCommandMode = () => {
    if (planPending) return;
    commandInput.clear();
    commands?.deactivate();
  };
  const keymap = useComposerKeymap({
    insertRunId,
    disabled: editorDisabled,
    consumeCompletion: (event) => {
      if (commandInput.inMode && event.key === 'Backspace' && !commandInput.text) {
        event.preventDefault();
        exitCommandMode();
        return true;
      }
      return !commandInput.inMode && (pickerKeyHandlerRef.current?.handleKeyDown(event) ?? false);
    },
    onEscape: commandInput.transient ? exitCommandMode : undefined,
    onSubmit: (runId) => void submit(runId),
  });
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
    const command = commandInput.resolve(text);
    if (command || commandInput.inMode || text !== getDraft().text) {
      if (command && commands && !planPending && !commands.planBlocked) {
        enhancement.cancel();
        if (await commands.submit(command.name, command.argument)) commandInput.clear();
      }
      return;
    }
    if (!canSendMessage || !hasComposerInstruction(getDraft()) || pendingOperations.current || sendLock.current) return;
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
                onDraftChange((previous) => ({ ...previous, text: starter, composerReferences: undefined }));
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
      <div className="composer-box">
        <SessionCommandOverlay
          commands={commands}
          visibleCommand={visibleCommand}
          statusId={commandStatusId}
          onExit={exitCommandMode}
        />
        {!discussion && <ComposerModeHelp id={scopedId('composer-mode-help')} mode={mode} readonlyProfile={readonlyProfile} />}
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
          disabled={editorDisabled}
          aria-invalid={
            Boolean(visibleCommand ? commands?.commandError : quoteTooLong) || undefined
          }
          aria-keyshortcuts={insertRunId ? 'Control+Enter Alt+Enter' : undefined}
          aria-describedby={cn(
            scopedId('input-help'),
            scopedId('chat-composer-error'),
            editingMessage && scopedId('composer-edit-help'),
            visibleCommand && commandStatusId,
          )}
          placeholder={t(
            commandInput.activeCommand === 'plan'
              ? 'commands.planPlaceholder'
              : discussion ? 'sideChat.inputPlaceholder' : 'composer.placeholder',
          )}
          title={t('composer.inputHint')}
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
            enhancement.invalidate();
            commands?.clearError();
            commandInput.change(event.text);
          }}
        />
        {!commandInput.inMode ? (
          <fieldset className="chat-extension-fieldset" disabled={archived || submitting}>
            <legend className="sr-only">{t('composer.extensions')}</legend>
            {!discussion && <DraftSessionSkills skills={sessionSkills} disabled={skillsDisabled} />}
            <ExtensionPicker
              projectId={archived ? undefined : snapshot.project.id}
              agent={agent}
              sessionId={snapshot.workspace ? sessionId : undefined}
              skillScope={skillScope}
              sessionSkillIds={sessionSkills.draftSkillIds}
              contextAllowed={contextAllowed && directoryAvailable}
              draft={draft}
              selectionMode={mode === 'readonly' ? 'readonly' : 'edit'}
              onChange={(patch) => {
                if (!skillsDisabled) onDraftChange((previous) => ({ ...previous, ...patch }));
              }}
              editor={input}
              slashOnly={discussion}
              skillsAllowed={!discussion}
              onUpload={uploadDisabled ? undefined : () => fileInput.current?.click()}
              onSkills={skillsDisabled ? undefined : () => sessionSkills.setOpen(true)}
              onPlan={commands ? () => { commandInput.clear(); commands.activate('plan'); input?.focus(); } : undefined}
              onDismissPlan={commandInput.transient ? exitCommandMode : undefined}
              planDisabled={planPending}
              composing={keymap.composing}
              keyHandlerRef={pickerKeyHandlerRef}
            />
          </fieldset>
        ) : null}
        {!discussion && <SessionSkillsControl
          canChangePolicy={!newSession}
          skills={sessionSkills}
          activeRun={run?.startedAt ? run : undefined}
          disabled={skillsDisabled}
          onCloseFocus={() => input?.focus()}
        />}
        <div className="composer-toolbar">
          <div className="composer-toolbar-left">
            {!discussion && <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="composer-action-btn"
              aria-label={t('composer.context')}
              title={t('context.title')}
              disabled={!contextAllowed || archived || submitting || !directoryAvailable}
              onClick={() => setContextOpen(true)}
            >
              <Plus aria-hidden="true" />
            </Button>}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="composer-action-btn attach-button"
              disabled={
                !attachmentsAllowed ||
                archived ||
                submitting ||
                busy ||
                draft.attachmentIds.length >= 20
              }
              aria-label={t('composer.upload')}
              title={t('composer.uploadHint')}
              onClick={() => fileInput.current?.click()}
            >
              <Paperclip data-icon="inline-start" aria-hidden="true" />
            </Button>
            {commands ? <SessionCommandButtons {...commands} /> : null}
            {!sideChatMode && !commandInput.transient ? <TextEnhanceAction action={enhancement} compact /> : null}
            {sideChatToggle ? <SideChatToggle {...sideChatToggle} /> : null}
            {!discussion && <ComposerModeSelector
              mode={mode}
              nativeExecution={nativeAvailable}
              readonlyProfile={readonlyProfile}
              controlledOnly={Boolean(sideChatMode)}
              editUnavailable={readonlySideChat}
              helpId={scopedId('composer-mode-help')}
              disabled={archived || submitting}
              onModeChange={onModeChange}
            />}
          </div>
          <div className="composer-toolbar-right">
            <span
              className="composer-run-status"
              data-status={stopping ? 'stopping' : run?.status}
              role="status"
            >
              {dragging ? (
                dropAllowed ? (
                  t('composer.dropToAdd')
                ) : (
                  t('composer.cannotAdd')
                )
              ) : submitting ? (
                t('composer.sending')
              ) : busy ? (
                t('composer.processingAttachments')
              ) : stopping ? (
                t('composer.stoppingStatus')
              ) : run ? (
                run.status === 'running' ? (
                  <span className="sr-only">{t('composer.running')}</span>
                ) : (
                  (
                    {
                      queued: t('composer.queued'),
                      awaiting_permission: t('composer.awaitingPermission'),
                    } as Record<string, string>
                  )[run.status]
                )
              ) : (
                ''
              )}
            </span>
            {run && <ComposerStopButton run={run} stopping={stopping} hasQueuedMessages={hasQueuedMessages} onStop={onStop} />}
            <ContextUsagePopover
              sample={selectContextUsage(
                snapshot.runs,
                snapshot.session.sdkSessionId,
                run?.id,
                draft.model ?? defaultModel,
              )}
              running={Boolean(run)}
              hasRuns={snapshot.runs.length > 0}
            />
            <ModelPicker
              compact
              model={draft.model}
              effort={draft.effort}
              defaultModel={defaultModel}
              disabled={archived || submitting}
              onModelChange={onModelChange}
              onEffortChange={onEffortChange}
            />
            <Button
              type="submit"
              size="icon"
              className="composer-send-button shrink-0"
              disabled={!canSend}
              aria-label={sendLabel}
              title={t('composer.sendTask') + (insertRunId ? t('composer.insertShortcut') : '')}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      <ComposerInputHelp id={scopedId('input-help')} discussion={discussion} mode={mode} queueing={queueing} insertRunId={insertRunId} />
      <p id={scopedId('chat-composer-error')} className="chat-composer-error" role="alert">
        {draftActionError ||
          (hasUnsupportedImageAttachment ? t('composer.imageInputUnsupported') : '') ||
          (quoteTooLong ? t('composer.quoteTooLong') : '') ||
          errorText ||
          (archived
            ? t('composer.archivedError')
            : !snapshot.workspace && !directoryAvailable
              ? t('composer.projectUnavailable')
              : '')}
      </p>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={fileAccept}
        hidden
        onChange={(event) => {
          queueUpload(event.target.files);
          event.target.value = '';
        }}
      />
      {!discussion && contextOpen && !archived && !submitting && directoryAvailable ? (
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
