/**
 * @file 生成可重放的正文和思考改动。
 * @implementation 使用现有契约校验完整候选条目，元数据同步变化时发送完整投影。
 * @updated 2027-01-01T15:00:00+08:00
 */
import {
  applyTranscriptTextChange,
  type TranscriptChange,
} from '#shared/sessions/performance/change-feed.js';
import type { TranscriptEntry } from '#shared/sessions/performance/projection.js';

export function buildTranscriptChange(
  entry: TranscriptEntry,
  previous?: TranscriptEntry,
): TranscriptChange {
  const upsert = { type: 'upsert', entry, seq: entry.revision } as const;
  if ((entry.kind !== 'message' && entry.kind !== 'thinking') || previous?.kind !== entry.kind) {
    return upsert;
  }
  const { id: entryId, revision: seq, kind: target, text } = entry;
  const previousText = previous.text;
  let change: Extract<TranscriptChange, { type: 'text.append' | 'text.replace' }>;
  if (
    text.format === 'inline' &&
    previousText.format === 'inline' &&
    text.text.length > previousText.text.length &&
    text.text.startsWith(previousText.text)
  ) {
    change = {
      type: 'text.append',
      seq,
      target,
      entryId,
      baseRevision: previous.revision,
      start: previousText.text.length,
      text: text.text.slice(previousText.text.length),
    };
  } else {
    change = { type: 'text.replace', seq, target, entryId, text };
  }

  const candidate = applyTranscriptTextChange(previous, change);
  return candidate.status === 'apply' && JSON.stringify(candidate.entry) === JSON.stringify(entry)
    ? change
    : upsert;
}
