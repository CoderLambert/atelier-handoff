/**
 * @file 派生会话输入器的权限模式、上下文/附件能力、可发送状态与 ComposerProps 类型。
 * @implementation 从 composer.tsx 抽离纯状态派生逻辑与属性契约，复用 selectComposerPolicy 与 message-quotes 限制。
 * @updated 2026-12-27T04:07:00-06:00
 */
import type { RefObject } from 'react';
import { composerTextLimit, formatMessageText } from '@shared/sessions/message-quotes';
import type { Draft, ReasoningEffort, Run } from '@shared/types';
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
  const contextAllowed = !workspaceFree && !discussion && policy.contextAllowed && !planningNext;
  const attachmentsAllowed =
    !workspaceFree && !planningNext && (discussion || policy.attachmentsAllowed);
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
  const insertRunId = sideChatMode || planningNow || planningNext ? undefined : policy.insertRunId;
  const skillsDisabled = workspaceFree || discussion || policy.archived || submitting;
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
