/**
 * @file 派生会话输入器的权限模式、上下文/附件能力、可发送状态与 ComposerProps 类型。
 * @implementation 根据工作区和引擎模式裁剪输入能力，阻止跨模式实时插话。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { supportsInsertion } from '../interop/selection';
import type { RefObject } from 'react';
import { composerTextLimit, formatMessageText } from '@shared/sessions/message-quotes';
import type { Draft, ReasoningEffort } from '@shared/types';
import type { InteropEngine } from '@shared/sessions/interop/http';
import type { SideChatMode } from '@shared/sessions/side-chat';
import type { Snapshot } from '@/api/types';
import type { SessionCommandsHandle } from '../commands/menu';
import { hasNonPlanInput } from '../commands/model';
import type { ComposerEditorHandle } from '../editor';
import type { DraftChange } from '../hooks/use-composer-attachments';
import type { ComposerMode } from '../run/mode';
import type { SideChatToggleProps } from '../side-chat-toggle';
import { selectComposerPolicy } from './policy';

export interface ComposerProps {
  snapshot: Snapshot;
  newSession?: boolean;
  externalAllowed?: boolean;
  quickEntry?: InteropEngine;
  onOpenSession?: (sessionId: string) => void;
  onOpenCodexSide?: (sessionId: string, draft: Draft, question?: string) => boolean;
  codexSideQuestion?: { text: string; consume: () => boolean };
  sideChatMode?: SideChatMode;
  sideChatToggle?: SideChatToggleProps;
  draft: Draft;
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
}

export function deriveComposerCapabilities({
  snapshot,
  draft,
  nativeExecution,
  sideChatMode,
  commands,
  submitting,
  stopPendingRunId,
}: {
  snapshot: Snapshot;
  draft: Draft;
  nativeExecution: boolean;
  sideChatMode?: SideChatMode;
  commands?: SessionCommandsHandle;
  submitting: boolean;
  stopPendingRunId?: string;
}) {
  const external = Boolean(snapshot.session.engine && snapshot.session.engine !== 'claude');
  const discussion = sideChatMode === 'discussion';
  const readonlySideChat = Boolean(
    sideChatMode &&
    (discussion || snapshot.workspace?.mode !== 'linked' || snapshot.workspace.state !== 'ready'),
  );
  const policy = selectComposerPolicy(snapshot, draft, nativeExecution);
  const workspaceFree = snapshot.project === null;
  const mode =
    workspaceFree || readonlySideChat
      ? 'readonly'
      : sideChatMode && policy.mode === 'automatic'
        ? 'edit'
        : policy.mode;
  const planningNext = commands?.target === 'on';
  const planningNow = policy.run?.livePlan?.phase === 'planning';
  const planBlockedRun = planningNext && policy.queueing;
  const planBlockedInput = planningNext && hasNonPlanInput(draft);
  const contextAllowed =
    !external && !workspaceFree && !discussion && policy.contextAllowed && !planningNext;
  const attachmentsAllowed =
    !external && !workspaceFree && !planningNext && (discussion || policy.attachmentsAllowed);
  const planAttachmentHint:
    | 'composer.uploadPlanRunning'
    | 'composer.uploadPlanUnavailable'
    | undefined =
    planningNext && policy.attachmentsAllowed
      ? planningNow
        ? 'composer.uploadPlanRunning'
        : 'composer.uploadPlanUnavailable'
      : undefined;
  const directoryAvailable = discussion || policy.directoryAvailable;
  const canPickContext = contextAllowed && directoryAvailable && !policy.archived && !submitting;
  const insertRunId =
    !supportsInsertion(snapshot.session.engine) ||
    (snapshot.session.engine === 'codex' && policy.run?.config.codexMode !== draft.codexMode) ||
    sideChatMode ||
    planningNow ||
    planningNext
      ? undefined
      : policy.insertRunId;
  const skillsDisabled = external || workspaceFree || discussion || policy.archived || submitting;
  const skillMode: 'native' | 'automatic' | 'controlled' =
    mode === 'native' || mode === 'automatic' ? mode : 'controlled';
  const stopping =
    policy.run !== undefined &&
    (policy.run.status === 'stopping' || policy.run.id === stopPendingRunId);
  const quoteTooLong =
    Boolean(draft.messageQuotes?.length) &&
    formatMessageText(draft.text, draft.messageQuotes).length > composerTextLimit;
  const planPending = commands?.planPending === true;

  return {
    ...policy,
    external,
    discussion,
    readonlySideChat,
    workspaceFree,
    mode,
    planningNext,
    planningNow,
    planBlockedRun,
    planBlockedInput,
    attachmentsAllowed,
    planAttachmentHint,
    directoryAvailable,
    canPickContext,
    insertRunId,
    skillsDisabled,
    skillMode,
    stopping,
    quoteTooLong,
    planPending,
  };
}

export function computeComposerSendability({
  archived,
  directoryAvailable,
  submitting,
  planPending,
  busy,
  discussion,
  hasAgentIssues,
  quoteTooLong,
  hasUnsupportedImageAttachment,
  planningNow,
  planBlockedRun,
  planBlockedInput,
  transient,
  command,
  commands,
  hasInstruction,
}: {
  archived: boolean;
  directoryAvailable: boolean;
  submitting: boolean;
  planPending: boolean;
  busy: boolean;
  discussion: boolean;
  hasAgentIssues: boolean;
  quoteTooLong: boolean;
  hasUnsupportedImageAttachment: boolean;
  planningNow: boolean;
  planBlockedRun: boolean;
  planBlockedInput: boolean;
  transient: boolean;
  command: { name: 'plan' | 'compact'; argument: string } | null;
  commands?: SessionCommandsHandle;
  hasInstruction: boolean;
}) {
  const canSendMessage =
    !archived &&
    directoryAvailable &&
    !submitting &&
    !planPending &&
    !busy &&
    (discussion || !hasAgentIssues) &&
    !quoteTooLong &&
    !hasUnsupportedImageAttachment &&
    !planningNow &&
    !planBlockedRun &&
    !planBlockedInput;
  const canSend =
    transient || command
      ? Boolean(command && !planPending && commands?.canSubmit(command.argument, command.name))
      : canSendMessage && hasInstruction;
  return { canSendMessage, canSend };
}
