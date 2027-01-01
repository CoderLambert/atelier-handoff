/**
 * @file 验证有界历史窗口的方向、修订合并与引用稳定。
 * @implementation 用有序分页、旧写入与迟到页组合覆盖跨窗口增量回放。
 * @updated 2027-01-01T13:00:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { TranscriptChanges } from '@shared/sessions/performance/change-feed';
import type { TranscriptEntry } from '@shared/sessions/performance/projection';
import type { TranscriptPage } from '@shared/sessions/performance/reads';
import {
  extendTranscriptWindow,
  replayTranscriptWindow,
  transcriptWindow,
} from '../transcript-window';

const scope = {
  sessionId: 'session',
  projectId: 'project',
  generation: 'g',
  instanceId: 'runtime',
};

function entry(position: number, revision = 0, text = 'text'): TranscriptEntry {
  return {
    id: 'entry-' + position,
    messageId: 'message-' + position,
    runId: 'single-run',
    position,
    revision,
    kind: 'message',
    role: 'assistant',
    createdAt: '2027-01-01T00:00:00Z',
    text: { format: 'inline', text },
  };
}

function page(
  first: number,
  last: number,
  watermark = 0,
  nextAfter: string | null = 'after-' + last,
): TranscriptPage {
  return {
    version: 1,
    scope,
    watermark,
    entries: Array.from({ length: last - first + 1 }, (_, index) =>
      entry(first + index, watermark),
    ),
    nextBefore: first === 1 ? null : 'before-' + first,
    nextAfter,
  };
}

function changes(after: number, changes: TranscriptChanges['changes']): TranscriptChanges {
  return { version: 1, scope, after, changes, through: after + changes.length, hasMore: false };
}

test('paging one long run keeps both directions and evicts from the opposite edge', () => {
  let window = transcriptWindow(page(673, 768, 0, null));
  for (let first = 577; first >= 1; first -= 96) {
    const merged = extendTranscriptWindow(window, page(first, first + 95), 'older');
    assert.ok(merged);
    window = merged;
  }
  assert.equal(window.entries.length, 576);
  assert.equal(window.entries[0]?.position, 1);
  assert.equal(window.entries.at(-1)?.position, 576);
  assert.equal(window.segments.at(-1)?.nextAfter, 'after-576');
  const newer = extendTranscriptWindow(window, page(577, 672), 'newer');
  assert.equal(newer?.entries.length, 576);
  assert.equal(newer?.entries[0]?.position, 97);
  assert.equal(newer?.segments[0]?.nextBefore, 'before-97');
});

test('history merges ahead of replay without mutating future revisions or restoring absent history', () => {
  const tail = transcriptWindow(page(5, 6, 1, null));
  const older = page(1, 3, 3);
  older.entries = older.entries.filter((row) => row.position !== 2);
  const loaded = extendTranscriptWindow(tail, older, 'older');
  assert.ok(loaded);
  assert.equal(loaded.watermark, 1);
  const advanced = replayTranscriptWindow(
    loaded,
    changes(1, [
      { type: 'upsert', seq: 2, entry: entry(2, 2) },
      { type: 'remove', seq: 3, entryId: 'entry-2' },
      { type: 'upsert', seq: 4, entry: entry(7, 4) },
      {
        type: 'text.append',
        seq: 5,
        entryId: 'entry-6',
        target: 'message',
        start: 4,
        baseRevision: 1,
        text: '!',
      },
    ]),
  );
  assert.ok(advanced);
  assert.deepEqual(
    advanced.entries.map((row) => row.position),
    [1, 3, 5, 6, 7],
  );
  assert.equal(advanced.entries[3]?.revision, 5);
  assert.equal(advanced.entries[2], tail.entries[0]);
  assert.equal(advanced.watermark, 5);
  assert.equal(replayTranscriptWindow(advanced, changes(5, [])), advanced);
  assert.equal(extendTranscriptWindow(advanced, page(0, 0, 4), 'older'), undefined);
});

test('a detached anchor preserves unseen continuation and rejects a mismatched append', () => {
  const anchor = transcriptWindow(page(95, 100, 5));
  const replayed = replayTranscriptWindow(
    anchor,
    changes(5, [
      { type: 'upsert', seq: 6, entry: entry(200, 6) },
      { type: 'remove', seq: 7, entryId: 'entry-95' },
    ]),
  );
  assert.deepEqual(
    replayed?.entries.map((row) => row.position),
    [96, 97, 98, 99, 100],
  );
  assert.equal(replayed?.segments[0]?.nextAfter, 'after-100');
  assert.ok(replayed);
  assert.equal(
    replayTranscriptWindow(
      replayed,
      changes(7, [
        {
          type: 'text.append',
          seq: 8,
          entryId: 'entry-98',
          target: 'message',
          start: 4,
          baseRevision: 1,
          text: '!',
        },
      ]),
    ),
    undefined,
  );
  assert.equal(replayed.entries[2]?.revision, 5);
});
