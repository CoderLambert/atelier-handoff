/**
 * @file 装配首页、双向历史与消息定位窗口。
 * @implementation 在短 SQLite 读事务内读取水位、条目与边界，并按完整 UTF-8 响应大小截页。
 * @updated 2027-01-01T12:00:00+08:00
 */
import type { z } from 'zod';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { TranscriptEntry } from '#shared/sessions/performance/projection.js';
import type {
  TranscriptPage,
  transcriptPageQuerySchema,
} from '#shared/sessions/performance/reads.js';
import type { Store } from '#server/store.js';
import { transcriptError } from './access.js';
import { parseHistoryCursor, signHistoryCursor } from './cursor.js';

type PageQuery = z.infer<typeof transcriptPageQuerySchema>;
const maxEntries = transcriptLimits.page.entries;

export function readTranscriptPage(
  store: Store,
  scope: TranscriptScope,
  query: PageQuery,
): TranscriptPage {
  return store.readTransaction(() => {
    const state = store.repos.transcriptChanges.getState(scope.sessionId);
    if ((state?.generation ?? 'unmaterialized') !== scope.generation) {
      throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
    }

    const repository = store.repos.transcriptHistory;
    const filter = {
      sessionId: scope.sessionId,
      runId: query.runId,
      view: query.view ?? 'timeline',
    };
    const page: TranscriptPage = {
      version: 1,
      scope,
      watermark: state?.watermark ?? 0,
      entries: [],
      nextBefore: null,
      nextAfter: null,
    };
    const envelopeBytes = transcriptJsonBytes(page);
    // JSON quotes around a base64url cursor use exactly two bytes. Reserve room
    // for both cursors before accepting a row, including for anchored windows.
    const cursorReserve = 2 * (transcriptLimits.cursorCharacters + 2 - transcriptJsonBytes(null));
    let occupiedBytes = envelopeBytes + cursorReserve;
    function accept(candidate: { bytes: number; readEntry: () => TranscriptEntry }) {
      if (page.entries.length >= maxEntries) return false;
      const entryBytes = candidate.bytes + (page.entries.length ? 1 : 0);
      if (occupiedBytes + entryBytes > transcriptLimits.page.bytes) return false;
      occupiedBytes += entryBytes;
      page.entries.push(candidate.readEntry());
      return true;
    }

    if (query.messageId !== undefined) {
      const anchor = repository.anchor(filter, query.messageId);
      if (!anchor) throw transcriptError('SESSION_TRANSCRIPT_TARGET_UNAVAILABLE');
      accept(anchor);
      const before = repository.read(filter, 'before', anchor.position, maxEntries - 1);
      const after = repository.read(filter, 'after', anchor.position, maxEntries - 1);
      acceptNeighbors(before, after, accept);
      page.entries.sort((left, right) => left.position - right.position);
    } else {
      const cursor = query.before ?? query.after;
      const position = cursor ? parseHistoryCursor(cursor, scope, query) : undefined;
      const direction = query.after === undefined ? 'before' : 'after';
      for (const entry of repository.read(filter, direction, position, maxEntries)) {
        if (!accept(entry)) break;
      }
      if (direction === 'before') page.entries.reverse();
    }
    const first = page.entries[0];
    const last = page.entries.at(-1);
    if (first && repository.hasMore(filter, 'before', first.position))
      page.nextBefore = signHistoryCursor(scope, query, first.position);
    if (last && repository.hasMore(filter, 'after', last.position))
      page.nextAfter = signHistoryCursor(scope, query, last.position);
    return page;
  });
}

function acceptNeighbors<T>(
  before: readonly T[],
  after: readonly T[],
  accept: (entry: T) => boolean,
) {
  let beforeOpen = before.length !== 0;
  let afterOpen = after.length !== 0;
  for (let index = 0; beforeOpen || afterOpen; index++) {
    const previous = before[index];
    const next = after[index];
    beforeOpen = beforeOpen && previous !== undefined && accept(previous);
    afterOpen = afterOpen && next !== undefined && accept(next);
  }
}
