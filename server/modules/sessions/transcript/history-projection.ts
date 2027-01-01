/**
 * @file 将会话权威记录投影为可独立分页的历史条目。
 * @implementation 历史与增量复用显式字段投影，片段和控制条目单独标识，使用独立版本的正文引用。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { createHash } from 'node:crypto';
import { activeStatuses, type Run } from '#shared/run/types.js';
import type { TranscriptEntry, TranscriptText } from '#shared/sessions/performance/projection.js';
import type { Message } from '#shared/sessions/types.js';
import { livePlanTitle } from '#shared/run/live-plan-title.js';
import type { TranscriptEntryDraft, TranscriptSource } from './changes-source.js';
import { transcriptPlanKey, projectTranscriptText } from './content-projection.js';
import { transcriptEntryId, transcriptRunTasks } from './history-source-ids.js';
import { projectTranscriptTool } from './receipts-projection.js';

const provisional = { position: 1, revision: 0 };

function draft(
  entry: TranscriptEntry,
  activeControl = false,
  sourceText?: string,
): TranscriptEntryDraft {
  const text =
    entry.kind === 'message' || entry.kind === 'thinking'
      ? entry.text
      : entry.kind === 'task'
        ? entry.content
        : entry.kind === 'plan-review'
          ? entry.title
          : undefined;
  const fingerprint =
    text?.format === 'reference' && sourceText !== undefined
      ? createHash('sha256').update(sourceText, 'utf16le').digest('base64url')
      : undefined;
  return { entry, activeControl, fingerprint };
}

function revisedText(text: TranscriptText, revision: number): TranscriptText {
  return text.format === 'reference' ? { ...text, revision } : text;
}

export function materializeTranscriptEntry(
  entry: TranscriptEntry,
  position: number,
  revision: number,
): TranscriptEntry {
  const fields = { position, revision };
  switch (entry.kind) {
    case 'message':
    case 'thinking':
      return { ...entry, ...fields, text: revisedText(entry.text, revision) };
    case 'task':
      return { ...entry, ...fields, content: revisedText(entry.content, revision) };
    case 'plan-review':
      return { ...entry, ...fields, title: revisedText(entry.title, revision) };
    default:
      return { ...entry, ...fields };
  }
}

function projectMessage(message: Message): TranscriptEntryDraft[] {
  const { id, runId, role, createdAt, text, transcriptOrder } = message;
  const entries = [
    draft(
      {
        ...provisional,
        kind: 'message',
        id: transcriptEntryId('message', id),
        runId,
        messageId: id,
        role,
        createdAt,
        text: projectTranscriptText(text, { kind: 'message', id }, 0),
        transcriptOrder,
      },
      false,
      text,
    ),
  ];
  for (const part of message.transcriptParts ?? []) {
    const fields = {
      ...provisional,
      runId,
      messageId: id,
      at: part.at,
      transcriptOrder: part.order,
    };
    if (part.kind === 'thinking' && part.thinking) {
      entries.push(
        draft(
          {
            ...fields,
            id: transcriptEntryId('thinking', id, part.id),
            kind: 'thinking',
            text: projectTranscriptText(
              part.thinking,
              { kind: 'thinking', id, order: part.order },
              0,
            ),
          },
          false,
          part.thinking,
        ),
      );
    } else if (part.kind !== 'thinking' && part.end > part.start && part.end <= text.length) {
      entries.push(
        draft({
          ...fields,
          id: transcriptEntryId('text-part', id, part.id),
          kind: 'text-part',
          start: part.start,
          end: part.end,
        }),
      );
    }
  }
  return entries;
}

function projectRun(run: Run): TranscriptEntryDraft[] {
  const { id: runId, status, purpose, createdAt, startedAt, endedAt } = run;
  const fields = { ...provisional, runId };
  const entries = [
    draft(
      {
        ...fields,
        id: transcriptEntryId('run', runId),
        kind: 'run',
        status,
        purpose,
        planPhase: run.livePlan?.phase,
        createdAt,
        startedAt,
        endedAt,
      },
      activeStatuses.includes(status),
    ),
  ];
  // The ledger allocates notice orders on first observation and preserves them on finalization.
  for (const notice of run.transcript?.notices ?? []) {
    const { kind, at, order } = notice;
    const details =
      kind === 'api_retry'
        ? { attempt: notice.attempt, maxRetries: notice.maxRetries }
        : kind === 'api_error'
          ? { code: notice.code }
          : { toolCallId: notice.toolCallId, toolName: notice.toolName };
    entries.push(
      draft({
        ...fields,
        id: transcriptEntryId('notice', runId, String(order)),
        kind: 'notice',
        notice: kind,
        at,
        transcriptOrder: order,
        ...details,
      }),
    );
  }
  projectRunTasks(run, entries);
  projectRunReviews(run, entries);
  return entries;
}

function projectRunTasks(run: Run, entries: TranscriptEntryDraft[]): void {
  const fields = { ...provisional, runId: run.id };
  for (const { id: taskId, step, blockedBy } of transcriptRunTasks(run.plan ?? [])) {
    entries.push(
      draft(
        {
          ...fields,
          id: transcriptEntryId('task', run.id, taskId),
          kind: 'task',
          taskId,
          status: step.status,
          owner: step.owner?.trim() || undefined,
          content: projectTranscriptText(
            step.content,
            { kind: 'task', id: run.id, key: taskId },
            0,
          ),
        },
        false,
        step.content,
      ),
    );
    for (const blockedByTaskId of blockedBy) {
      entries.push(
        draft({
          ...fields,
          id: transcriptEntryId('task-dependency', run.id, taskId, blockedByTaskId),
          kind: 'task-dependency',
          taskId,
          blockedByTaskId,
        }),
      );
    }
  }
}

export function transcriptProposalTitle(text: string): string {
  return livePlanTitle(text) ?? text.trim().split(/\r?\n/u, 1)[0] ?? '';
}

function projectRunReviews(run: Run, entries: TranscriptEntryDraft[]): void {
  const fields = { ...provisional, runId: run.id, kind: 'plan-review' } as const;
  for (const { revision, title, state, createdAt } of run.livePlan?.revisions ?? []) {
    entries.push(
      draft(
        {
          ...fields,
          id: transcriptEntryId('plan-review', run.id, 'live', revision),
          planKind: 'live',
          planRevision: revision,
          title: projectTranscriptText(
            title,
            { kind: 'plan-review', id: run.id, key: transcriptPlanKey('live', revision) },
            0,
          ),
          state,
          createdAt,
        },
        state === 'review' || state === 'approving',
        title,
      ),
    );
  }
  const proposal = run.proposal;
  if (!proposal) return;
  const { revision, text, state } = proposal;
  const title = transcriptProposalTitle(text);
  entries.push(
    draft(
      {
        ...fields,
        id: transcriptEntryId('plan-review', run.id, 'proposal', revision),
        planKind: 'proposal',
        planRevision: revision,
        title: projectTranscriptText(
          title,
          { kind: 'plan-review', id: run.id, key: transcriptPlanKey('proposal', revision) },
          0,
        ),
        state: state === 'cancelled' ? 'dismissed' : state,
        createdAt: run.createdAt,
      },
      state === 'review',
      title,
    ),
  );
}

function projectSource(source: TranscriptSource): TranscriptEntryDraft[] {
  switch (source.table) {
    case 'sessions':
      return (source.data.inheritedMessages ?? []).map(({ id, role, createdAt, text }) =>
        draft(
          {
            ...provisional,
            id: transcriptEntryId('inherited', id),
            kind: 'message',
            runId: null,
            messageId: id,
            role,
            createdAt,
            text: projectTranscriptText(text, { kind: 'inherited', id }, 0),
          },
          false,
          text,
        ),
      );
    case 'runs':
      return projectRun(source.data);
    case 'messages':
      return projectMessage(source.data);
    case 'tools':
      return [
        draft(
          projectTranscriptTool(source.data, {
            ...provisional,
            id: transcriptEntryId('tool', source.data.id),
            transcriptOrder: source.data.transcriptOrder,
          }),
        ),
      ];
    case 'permissions': {
      const { id, runId, toolCallId, version, status, kind, createdAt, expiresAt } = source.data;
      return [
        draft(
          {
            ...provisional,
            id: transcriptEntryId('permission', id),
            kind: 'permission',
            permissionId: id,
            decisionVersion: version,
            runId,
            toolCallId,
            permissionKind: kind,
            status,
            createdAt,
            expiresAt,
          },
          status === 'pending',
        ),
      ];
    }
    case 'artifacts': {
      const { id, runId, name, mime, availability, createdAt } = source.data;
      return [
        draft({
          ...provisional,
          id: transcriptEntryId('artifact', id),
          kind: 'artifact',
          artifactId: id,
          runId,
          name,
          mime,
          availability,
          createdAt,
        }),
      ];
    }
    case 'attachments': {
      const { id, name, mime, size, removed, status } = source.data;
      if (removed && status !== 'used') return [];
      return [
        draft({
          ...provisional,
          id: transcriptEntryId('attachment', id),
          kind: 'attachment',
          attachmentId: id,
          runId: null,
          name,
          mime,
          size,
        }),
      ];
    }
    case 'subagents': {
      const { id, runId, title, status, startedAt, endedAt } = source.data;
      return [
        draft({
          ...provisional,
          id: transcriptEntryId('subagent', id),
          kind: 'subagent',
          subagentId: id,
          runId,
          title,
          status,
          startedAt,
          endedAt,
        }),
      ];
    }
  }
}

export function projectTranscriptSource(source: TranscriptSource): TranscriptEntryDraft[] {
  const drafts = projectSource(source);
  if (drafts.length > 1 && new Set(drafts.map((d) => d.entry.id)).size !== drafts.length)
    throw new AppError('INVALID_STORED_RECORD', '会话记录存在重复的条目标识。', 500);
  return drafts;
}
