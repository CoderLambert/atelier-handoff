/**
 * @file 派生输入区和队列的使用条件，校验草稿引用。
 * @implementation 从快照派生目录、模式和插话目标；草稿与运行的记忆策略不同时只允许独立排队。
 * @updated 2027-01-01T01:07:00+08:00
 */
import type { Snapshot } from '@/api/types';
import {
  composerTextLimit,
  formatMessageText,
  messageQuoteLimit,
  messageQuotesSchema,
  type MessageQuote,
} from '@shared/sessions/message-quotes';
import {
  activeStatuses,
  attachmentImageMime,
  type AgentSessionInfo,
  type Attachment,
  type Draft,
  type Run,
} from '@shared/types';
import { composerMode } from '../run/mode';

type NativeScope = {
  agent?: Pick<AgentSessionInfo, 'mode'>;
  session: Pick<Snapshot['session'], 'id' | 'agentRevisionId'> & { projectId?: string | null };
};
type DirectoryScope = {
  workspace?: Pick<NonNullable<Snapshot['workspace']>, 'state'>;
  project: Pick<NonNullable<Snapshot['project']>, 'available'> | null;
};
type ComposerRun = Pick<Run, 'id' | 'sessionId' | 'status' | 'memoryDisabled'>;
type ComposerSnapshot<T extends ComposerRun> = NativeScope &
  DirectoryScope & {
    agent?: {
      mode: AgentSessionInfo['mode'];
      capabilities: ReadonlyArray<AgentSessionInfo['capabilities'][number]>;
    };
    session: Pick<Snapshot['session'], 'agentRevisionId' | 'id' | 'status' | 'memoryDisabled'>;
    runs: readonly T[];
    messageQueue?: { items: readonly unknown[]; paused: boolean };
  };

export function isNativeAvailable({ agent, session }: NativeScope, nativeExecution: boolean) {
  return nativeExecution && session.projectId !== null && !agent && !session.agentRevisionId;
}

export function isDirectoryAvailable({ workspace, project }: DirectoryScope) {
  return workspace ? workspace.state === 'ready' : (project?.available ?? true);
}

export function findActiveRun<T extends Pick<Run, 'status'>>(
  runs: readonly T[],
  { includeQueued = true } = {},
) {
  return runs.find(
    ({ status }) => activeStatuses.includes(status) && (includeQueued || status !== 'queued'),
  );
}

export function findInsertableRunId(run: ComposerRun | undefined, sessionId: string) {
  return run?.sessionId === sessionId &&
    (run.status === 'running' || run.status === 'awaiting_permission')
    ? run.id
    : undefined;
}

export function selectComposerPolicy<T extends ComposerRun>(
  snapshot: ComposerSnapshot<T>,
  draft: Draft,
  nativeExecution = false,
) {
  const { agent, session, runs, messageQueue } = snapshot;
  const archived = session.status === 'archived';
  const nativeAvailable = isNativeAvailable(snapshot, nativeExecution);
  const readonlyProfile = agent?.mode === 'readonly';
  const run = findActiveRun(runs);
  const memoryDisabled = Boolean(session.memoryDisabled || draft.memoryPause);
  const hasQueuedMessages = Boolean(messageQueue?.items.length);
  return {
    archived,
    nativeAvailable,
    readonlyProfile,
    mode: composerMode(draft, readonlyProfile, nativeAvailable),
    contextAllowed: !agent || agent.capabilities.includes('context'),
    attachmentsAllowed: !agent || agent.capabilities.includes('attachments'),
    directoryAvailable: isDirectoryAvailable(snapshot),
    run,
    hasQueuedMessages,
    queueing: Boolean(run || hasQueuedMessages || messageQueue?.paused),
    insertRunId:
      archived || Boolean(run?.memoryDisabled) !== memoryDisabled
        ? undefined
        : findInsertableRunId(run, session.id),
  };
}

type AppendQuoteResult =
  | { status: 'added'; messageQuotes: MessageQuote[] }
  | { status: 'duplicate' | 'limit' | 'tooLong' };

export function appendDraftQuote(
  draft: Pick<Draft, 'text' | 'messageQuotes'>,
  quote: MessageQuote,
): AppendQuoteResult {
  const existing = draft.messageQuotes ?? [];
  const duplicate = existing.some((item) => {
    if (quote.file)
      return item.text === quote.text && JSON.stringify(item.file) === JSON.stringify(quote.file);
    if (quote.sourceMessageId !== undefined)
      return item.sourceMessageId === quote.sourceMessageId && item.text === quote.text;
    return item.id === quote.id;
  });
  if (duplicate) return { status: 'duplicate' };
  if (existing.length >= messageQuoteLimit) return { status: 'limit' };
  const messageQuotes = [...existing, quote];
  if (
    formatMessageText(draft.text, messageQuotes).length > composerTextLimit ||
    (quote.file && !messageQuotesSchema.safeParse(messageQuotes).success)
  )
    return { status: 'tooLong' };
  return { status: 'added', messageQuotes };
}

export function appendInlineQuote(
  draft: Draft,
  quote: MessageQuote,
):
  | { status: 'added'; patch: Pick<Draft, 'text' | 'composerReferences'> }
  | { status: 'duplicate' | 'limit' | 'tooLong' } {
  const check = appendDraftQuote(draft, quote);
  if (check.status !== 'added') return check;
  const references = draft.composerReferences ?? [];
  const existing = references.filter(({ kind }) => kind === 'quote');
  const text = formatMessageText('', [quote]);
  const id = quote.sourceMessageId ?? (quote.file ? undefined : quote.id);
  if (existing.some((item) => item.text === text && item.id === id)) return { status: 'duplicate' };
  if (
    existing.length + (draft.messageQuotes?.length ?? 0) >= messageQuoteLimit ||
    references.length >= 128
  )
    return { status: 'limit' };
  const prefix = draft.text ? `${draft.text.replace(/\n{0,2}$/u, '')}\n\n` : '';
  const next = `${prefix}${text}\n\n`;
  if (formatMessageText(next, draft.messageQuotes).length > composerTextLimit)
    return { status: 'tooLong' };
  return {
    status: 'added',
    patch: {
      text: next,
      composerReferences: [
        ...references,
        {
          kind: 'quote',
          start: prefix.length,
          end: prefix.length + text.length,
          text,
          ...(id ? { id } : {}),
        },
      ],
    },
  };
}

export function hasComposerInstruction({
  text,
  composerReferences,
}: Pick<Draft, 'text' | 'composerReferences'>) {
  let start = 0;
  for (const reference of composerReferences ?? []) {
    if (reference.kind !== 'quote') continue;
    if (text.slice(start, reference.start).trim()) return true;
    start = reference.end;
  }
  return Boolean(text.slice(start).trim());
}

export function hasUnsupportedImageAttachments(
  imageInputAllowed: boolean,
  attachmentIds: readonly string[],
  attachments: readonly Pick<Attachment, 'id' | 'mime'>[],
  stagedName?: (id: string) => string | undefined,
): boolean {
  if (imageInputAllowed) return false;
  return attachmentIds.some((id) => {
    const name = stagedName?.(id);
    if (name) return Boolean(attachmentImageMime(name));
    const existing = attachments.find((item) => item.id === id);
    return existing?.mime === 'image/png' || existing?.mime === 'image/jpeg';
  });
}
