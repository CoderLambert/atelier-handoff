/**
 * @file 封装会话输入器的状态、引用、能力派生、附件上传、命令解析、快捷键与提交控制器。
 * @implementation 保留 Codex 草稿、排队与插话控制，本地 /agents 命令交由补全器处理。
 * @updated 2027-01-02T00:58:00+08:00
 */
import type { CodexHandle } from '../interop/codex-commands';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { channelAssistantProjectId } from '@shared/channels/channels';
import { rebasePickedRoles } from '@shared/sessions/composer-references';
import { useUiTranslation } from '@/i18n';
import {
  isAgentsCommand,
  useSessionSkills,
  type ExtensionPickerHandle,
} from '@features/extensions';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import { useTextEnhancement } from '@features/text-enhancement';
import { aggregateSessionUsage } from '../context/session-quota';
import { selectContextUsage } from '../context/usage-model';
import { useComposerCommandInput } from '../hooks/use-composer-command-input';
import { usePluginSlashCommands } from '../commands/plugin-commands';
import { useComposerAttachments } from '../hooks/use-composer-attachments';
import { useComposerKeymap } from '../use-composer-keymap';
import type { ComposerEditorHandle } from '../editor';
import { useComposerAdvisorSlot } from './advisor-controls';
import {
  computeComposerSendability,
  deriveComposerCapabilities,
  type ComposerProps,
} from './capabilities';
import { composerErrorText, type ComposerError } from './errors';
import { hasComposerInstruction } from './policy';
import { appendVoiceTranscript, useComposerDraftSync } from './use-composer-draft-sync';
import { useComposerSubmit } from './use-composer-submit';

export function useComposerController(props: ComposerProps) {
  const {
    snapshot,
    newSession = false,
    sideChatMode,
    draft,
    commands,
    inputRef: externalInputRef,
    defaultModel,
    nativeExecution = false,
    onModeChange,
    onDraftChange,
    getDraft,
    subscribeDraft,
    onSend,
    stopPendingRunId,
    submitting,
  } = props;
  const { t } = useUiTranslation('chat');
  const inputId = useId();
  const scopedId = (id: string) => (sideChatMode ? `${id}-${inputId}` : id);
  const [input, setInput] = useState<ComposerEditorHandle | null>(null);
  const bindInput = useCallback(
    (element: ComposerEditorHandle | null) => {
      if (externalInputRef) externalInputRef.current = element;
      setInput(element);
    },
    [externalInputRef],
  );
  const codexRef = useRef<CodexHandle>(null);
  const codex = snapshot.session.engine === 'codex';
  const pickerKeyHandlerRef = useRef<ExtensionPickerHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const commandLauncher = useRef<HTMLButtonElement>(null);
  const commandMenuId = useId();
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const closeCommandMenu = useCallback(() => setCommandMenuOpen(false), [setCommandMenuOpen]);
  const sendLock = useRef(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [error, setError] = useState<ComposerError>();
  const [voiceError, setVoiceError] = useState('');
  const errorText = composerErrorText(error, t);
  const sessionId = snapshot.session.id;
  const agent = snapshot.agent;
  const caps = deriveComposerCapabilities({
    snapshot,
    draft,
    nativeExecution,
    sideChatMode,
    commands,
    submitting,
    stopPendingRunId,
  });
  const projectId = snapshot.project?.id ?? '';
  const { t: ti } = useUiTranslation('interop');
  const allowed = !caps.external || props.externalAllowed === true;
  const advisorSlot = useComposerAdvisorSlot({
    projectId,
    workspaceFree: caps.workspaceFree,
    archived: caps.archived,
    submitting,
    boundAgent: caps.external || Boolean(snapshot.session.agentRevisionId),
    mode: caps.mode,
    advisorId: draft.advisorId,
    onAdvisorChange: (advisorId) => onDraftChange((previous) => ({ ...previous, advisorId })),
    onSwitchControlled: () => onModeChange('edit'),
    onClearText: () =>
      onDraftChange((previous) => ({ ...previous, text: '', composerReferences: undefined })),
  });
  const skillScope: SessionSkillScope = newSession
    ? { type: 'draft', projectId, mode: caps.skillMode }
    : { type: 'session', projectId, sessionId, mode: caps.skillMode };
  const sessionSkills = useSessionSkills({
    scope: skillScope,
    selections: draft.extensionSelections,
    disabled: caps.skillsDisabled,
    onDraftChange,
  });
  const sendLabel = caps.planningNext
    ? t('commands.startPlan')
    : caps.queueing
      ? t('composer.queue')
      : t('composer.sendTask');
  const attachments = useComposerAttachments({
    sessionId,
    newSession,
    draft,
    attachments: snapshot.attachments,
    activeModel: draft.model ?? defaultModel,
    onDraftChange,
    attachmentsAllowed: caps.attachmentsAllowed,
    imageOnly: caps.discussion,
    archived: caps.archived,
    submitting,
    onNotice: (key) =>
      setError({
        type: 'notice',
        key: key === 'composer.attachmentsDisabled' ? (caps.planAttachmentHint ?? key) : key,
      }),
    onError: (err) => setError({ type: 'attachment', error: err }),
  });
  const enhancement = useTextEnhancement({
    target: sessionId,
    kind: 'instruction',
    getText: () => getDraft().text,
    subscribeText: subscribeDraft,
    disabled: caps.archived || submitting,
    onReplace(expected, text) {
      if (sendLock.current || getDraft().text !== expected) return false;
      onDraftChange((previous) => ({
        ...previous,
        text,
        composerReferences: rebasePickedRoles(text, previous.composerReferences),
      }));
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
    subscribeDraft,
  );
  const commandStatusId = scopedId('chat-composer-command-status');
  const pluginCommands = usePluginSlashCommands({
    projectId: snapshot.session.projectId,
    sessionId,
    disabled: caps.external || caps.archived || submitting || caps.discussion || caps.workspaceFree,
    input,
    onDraftChange,
    onCancelEnhancement: enhancement.cancel,
  });
  const uploadDisabled =
    !caps.attachmentsAllowed ||
    caps.archived ||
    submitting ||
    attachments.busy ||
    draft.attachmentIds.length >= 20;
  const editorDisabled = caps.archived || caps.planPending || (newSession && submitting);
  const { dropAllowed, ...dragProps } = attachments.dragHandlers(commandInput.transient);
  const { canSendMessage, canSend } = computeComposerSendability({
    archived: caps.archived,
    directoryAvailable: caps.directoryAvailable,
    submitting,
    planPending: caps.planPending,
    busy: attachments.busy,
    discussion: caps.discussion,
    hasAgentIssues: Boolean(agent?.issues.length),
    quoteTooLong: caps.quoteTooLong,
    hasUnsupportedImageAttachment: attachments.hasUnsupportedImageAttachment,
    planningNow: caps.planningNow,
    planBlockedRun: caps.planBlockedRun,
    planBlockedInput: caps.planBlockedInput,
    transient: commandInput.transient,
    command: commandInput.command,
    commands,
    hasInstruction: hasComposerInstruction(draft),
  });
  const { codexSideQuestion } = props;
  const readyToSend = allowed && canSend && Boolean(input);
  useEffect(() => {
    if (!codexSideQuestion || !readyToSend) return;
    const current = getDraft();
    if (!codexSideQuestion.consume()) return;
    if (
      current.text === codexSideQuestion.text &&
      current.codexAccess === 'read-only' &&
      current.mode === 'readonly' &&
      !current.messageQuotes?.length
    )
      void onSend();
  }, [codexSideQuestion, getDraft, onSend, readyToSend]);
  const exitCommandMode = () => {
    if (caps.planPending) return;
    commandInput.clear();
    commands?.clearError();
    input?.focus();
  };
  const submitMessage = useComposerSubmit({
    input,
    commandInput,
    commands,
    canSendMessage: allowed && canSendMessage,
    nativeConflict: advisorSlot.nativeConflict,
    pendingOperations: attachments.pendingOperations,
    sendLock,
    planPending: caps.planPending,
    planningNext: caps.planningNext,
    submitting,
    getDraft,
    cancelEnhancement: enhancement.cancel,
    setError,
    onSend,
    handleAdvisorSlashSubmit: caps.external ? () => false : advisorSlot.handleSlashSubmit,
    handlePluginSlashSubmit: codex
      ? async (text, ready) => codexRef.current?.submit(text, ready) ?? true
      : pluginCommands.handleSubmit,
  });
  function submit(runId?: string) {
    if (isAgentsCommand(input?.getSnapshot().text ?? '') && caps.canPickContext && !agent) {
      pickerKeyHandlerRef.current?.browseRoles();
      return;
    }
    return submitMessage(runId);
  }
  const keymap = useComposerKeymap({
    insertRunId: caps.insertRunId,
    disabled: editorDisabled,
    consumeCompletion: (event) => {
      if (codex) return codexRef.current?.key(event) ?? false;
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
  useComposerDraftSync({
    input,
    temporaryText: commandInput.transient ? commandInput.text : null,
    draft,
    getDraft,
    subscribeDraft,
  });
  const contextSample = selectContextUsage(
    snapshot.runs,
    snapshot.session.sdkSessionId,
    caps.run?.id,
    draft.model ?? defaultModel,
  );
  const sessionUsage = aggregateSessionUsage(snapshot.runs);
  const handleVoiceTranscript = (transcript: string) => {
    setVoiceError('');
    enhancement.cancel();
    leaveTemporaryCommand();
    onDraftChange((prev) => ({ ...prev, text: appendVoiceTranscript(prev.text, transcript) }));
    input?.focus();
  };

  return {
    t,
    scopedId,
    input,
    bindInput,
    codexProps: codex
      ? {
          ref: codexRef,
          props,
          input,
          disabled: editorDisabled || submitting || !allowed,
          composing: keymap.composing,
        }
      : undefined,
    pickerKeyHandlerRef,
    fileInput,
    commandLauncher,
    commandMenuId,
    commandMenuOpen,
    setCommandMenuOpen,
    closeCommandMenu,
    contextOpen,
    setContextOpen,
    voiceError,
    setVoiceError,
    errorText,
    placeholder: codex
      ? ti('codexPlaceholder')
      : caps.external
        ? ti('placeholder')
        : t(
            caps.planningNext
              ? 'commands.planPlaceholder'
              : caps.discussion
                ? 'sideChat.inputPlaceholder'
                : 'composer.placeholder',
          ),
    toggleCommandMenu: () => {
      input?.focus();
      setCommandMenuOpen(!commandMenuOpen);
    },
    engineControls: {
      external: caps.external,
      enginePicker:
        !sideChatMode &&
        !caps.workspaceFree &&
        projectId !== channelAssistantProjectId &&
        props.onOpenSession
          ? {
              snapshot,
              newSession,
              getDraft,
              draft,
              defaultModel,
              quickEntry: props.quickEntry,
              onOpenSession: props.onOpenSession,
              run: caps.run,
              busy: caps.archived || submitting || caps.queueing || caps.planningNext,
              onDraftChange,
              preferencesDisabled: caps.archived || submitting || caps.readonlyProfile,
              onModelChange: props.onModelChange,
              onModeChange,
            }
          : undefined,
    },
    sessionId,
    projectId,
    caps,
    advisorSlot,
    skillScope,
    sessionSkills,
    sendLabel,
    attachments,
    enhancement,
    commandInput,
    commandStatusId,
    pluginCommands,
    editorDisabled,
    dropAllowed,
    dragProps,
    canSend: allowed && canSend,
    exitCommandMode,
    submit,
    keymap,
    launcherDisabled,
    leaveTemporaryCommand,
    openUpload,
    contextSample,
    sessionUsage,
    handleVoiceTranscript,
  };
}
