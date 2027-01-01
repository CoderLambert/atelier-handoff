/**
 * @file 定位会话正文、思考与计划文本的权威来源。
 * @implementation 验证持久投影仍公开同一内容引用；大字段从单条原记录读取。
 * @updated 2027-01-01T13:00:00+08:00
 */
import type { Run } from '#shared/run/types.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import {
  transcriptEntrySchema,
  type TranscriptText,
} from '#shared/sessions/performance/projection.js';
import type { Store } from '#server/store.js';
import {
  transcriptPlanKey,
  transcriptTaskContentKey,
  type TranscriptTextSource,
} from './content-projection.js';
import { transcriptEntryId, transcriptRunTasks } from './history-source-ids.js';
import { transcriptProposalTitle } from './history-projection.js';
import {
  findTranscriptRecord,
  requireTranscriptRun,
  transcriptContentChanged,
  transcriptTargetUnavailable,
} from './receipts-access.js';

type ProjectedSource = Exclude<TranscriptTextSource, { kind: 'tool' | 'permission' }>;
type LocatedText = { entryId: string; text: string };

function runTaskText(run: Run, key: string): LocatedText | undefined {
  const task = transcriptRunTasks(run.plan ?? []).find(
    ({ id }) => transcriptTaskContentKey(id) === key,
  );
  if (task) return { entryId: transcriptEntryId('task', run.id, task.id), text: task.step.content };
}

function locateText(
  store: Store,
  scope: TranscriptScope,
  source: ProjectedSource,
): LocatedText | undefined {
  const { kind, id } = source;
  if (kind === 'inherited') {
    const session = store.get('sessions', scope.sessionId);
    const message = session.inheritedMessages?.find((item) => item.id === id);
    if (message) return { entryId: transcriptEntryId('inherited', id), text: message.text };
    return;
  }
  if (kind === 'message' || kind === 'thinking') {
    const message = findTranscriptRecord(store, 'messages', id);
    if (!message || message.sessionId !== scope.sessionId) return;
    requireTranscriptRun(store, scope, message.runId);
    if (source.kind !== 'thinking')
      return { entryId: transcriptEntryId('message', id), text: message.text };
    const part = message.transcriptParts?.find(
      (item) => item.kind === 'thinking' && item.order === source.order,
    );
    if (part?.thinking !== undefined)
      return { entryId: transcriptEntryId('thinking', id, part.id), text: part.thinking };
    return;
  }

  if (!('key' in source)) return;
  const run = requireTranscriptRun(store, scope, id);
  if (kind === 'task') return runTaskText(run, source.key);
  const live = run.livePlan?.revisions.find(
    ({ revision }) => transcriptPlanKey('live', revision) === source.key,
  );
  if (live)
    return {
      entryId: transcriptEntryId('plan-review', run.id, 'live', live.revision),
      text: live.title,
    };
  if (run.proposal && transcriptPlanKey('proposal', run.proposal.revision) === source.key)
    return {
      entryId: transcriptEntryId('plan-review', run.id, 'proposal', run.proposal.revision),
      text: transcriptProposalTitle(run.proposal.text),
    };
}

export function readTranscriptProjectedText(
  store: Store,
  scope: TranscriptScope,
  source: ProjectedSource,
  contentId: string,
  revision: number,
): string {
  const located = locateText(store, scope, source);
  if (!located) throw transcriptTargetUnavailable();
  const row = store.repos.transcriptChanges.getEntry(scope.sessionId, located.entryId);
  if (!row) throw transcriptTargetUnavailable();
  if (row.revision !== revision) throw transcriptContentChanged();
  const entry = transcriptEntrySchema.parse(JSON.parse(row.payload));
  let text: TranscriptText | undefined;
  if (entry.kind === 'message' || entry.kind === 'thinking') text = entry.text;
  else if (entry.kind === 'task') text = entry.content;
  else if (entry.kind === 'plan-review') text = entry.title;
  if (text?.format !== 'reference' || text.contentId !== contentId)
    throw transcriptTargetUnavailable();
  if (text.utf16Length !== located.text.length || text.revision !== revision)
    throw transcriptContentChanged();
  return located.text;
}
