/**
 * @file 管理有界会话历史窗口与增量回放。
 * @implementation 保留分页边界，按修订合并条目，在移动窗口时整页回收。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { transcriptJsonBytes, transcriptLimits } from '@shared/sessions/performance/bounds';
import {
  applyTranscriptTextChange,
  type TranscriptChange,
  type TranscriptChanges,
} from '@shared/sessions/performance/change-feed';
import { isSameTranscriptScope, type TranscriptScope } from '@shared/sessions/performance/identity';
import type { TranscriptEntry } from '@shared/sessions/performance/projection';
import type { TranscriptPage } from '@shared/sessions/performance/reads';

const maxEntries = transcriptLimits.page.entries * 6;
const maxBytes = 4 * 1024 * 1024;
const entrySizes = new WeakMap<TranscriptEntry, number>();

type Segment = {
  first: number;
  last: number;
  watermark: number;
  nextBefore: string | null;
  nextAfter: string | null;
};

export type TranscriptWindow = {
  scope: TranscriptScope;
  entries: TranscriptEntry[];
  watermark: number;
  segments: Segment[];
};

function segmentOf(page: TranscriptPage): Segment {
  return {
    first: page.entries[0]?.position ?? 0,
    last: page.entries.at(-1)?.position ?? 0,
    watermark: page.watermark,
    nextBefore: page.nextBefore,
    nextAfter: page.nextAfter,
  };
}

export function transcriptWindow(
  page: TranscriptPage,
  previous?: TranscriptWindow,
): TranscriptWindow {
  const reusable =
    previous && isSameTranscriptScope(page.scope, previous.scope) ? previous : undefined;
  const priorEntries = reusable && new Map(reusable.entries.map((entry) => [entry.id, entry]));
  const entries = priorEntries
    ? page.entries.map((entry) => {
        const prior = priorEntries.get(entry.id);
        return prior?.revision === entry.revision ? prior : entry;
      })
    : page.entries;
  return {
    scope: reusable?.scope ?? page.scope,
    entries:
      reusable?.entries.length === entries.length &&
      reusable.entries.every((entry, index) => entry === entries[index])
        ? reusable.entries
        : entries,
    watermark: page.watermark,
    segments: [segmentOf(page)],
  };
}

function entrySize(entry: TranscriptEntry): number {
  const remembered = entrySizes.get(entry);
  if (remembered !== undefined) return remembered;
  const size = transcriptJsonBytes(entry) + 1;
  entrySizes.set(entry, size);
  return size;
}

function fitWindow(
  window: TranscriptWindow,
  preserve: 'older' | 'newer',
): TranscriptWindow | undefined {
  let { entries, segments } = window;
  let bytes = entries.reduce((total, entry) => total + entrySize(entry), 0);
  while (entries.length > maxEntries || bytes > maxBytes || segments.length > 6) {
    if (segments.length <= 1) return undefined;
    if (preserve === 'older') {
      segments = segments.slice(0, -1);
      const boundary = segments.at(-1)?.last ?? 0;
      entries = entries.filter((entry) => entry.position <= boundary);
    } else {
      segments = segments.slice(1);
      const boundary = segments[0]?.first ?? 0;
      entries = entries.filter((entry) => entry.position >= boundary);
    }
    bytes = entries.reduce((total, entry) => total + entrySize(entry), 0);
  }
  return entries === window.entries ? window : { ...window, entries, segments };
}

export function extendTranscriptWindow(
  window: TranscriptWindow,
  page: TranscriptPage,
  direction: 'older' | 'newer',
): TranscriptWindow | undefined {
  const edge = direction === 'older' ? window.segments[0] : window.segments.at(-1);
  if (!edge || page.watermark < window.watermark) return undefined;
  const added = segmentOf(page);
  if (page.entries.length === 0) {
    const updated =
      direction === 'older' ? { ...edge, nextBefore: null } : { ...edge, nextAfter: null };
    const segments =
      direction === 'older'
        ? [updated, ...window.segments.slice(1)]
        : [...window.segments.slice(0, -1), updated];
    return { ...window, segments };
  }

  const ids = new Set(window.entries.map(({ id }) => id));
  if (
    (direction === 'older' ? added.last >= edge.first : added.first <= edge.last) ||
    page.entries.some(({ id }) => ids.has(id))
  ) {
    return undefined;
  }
  const segments =
    direction === 'older' ? [added, ...window.segments] : [...window.segments, added];
  const entries =
    direction === 'older'
      ? [...page.entries, ...window.entries]
      : [...window.entries, ...page.entries];
  return fitWindow({ ...window, segments, entries }, direction);
}

function changeEntry(
  entries: Map<string, TranscriptEntry>,
  segments: Segment[],
  change: TranscriptChange,
): boolean {
  if (change.type === 'upsert') {
    const { entry } = change;
    const existing = entries.get(entry.id);
    if (existing && existing.position !== entry.position) return false;
    if (existing && existing.revision >= change.seq) return true;
    const first = segments[0];
    const last = segments.at(-1);
    if (!first || !last) return false;
    if (first.nextBefore && entry.position < first.first) return true;
    if (entry.position > last.last && last.nextAfter) return true;
    // A newer history page already includes all writes through its own watermark.
    // Absence there also reflects removals, even before replay reaches the remove.
    const segment = segments.find((part) => entry.position <= part.last) ?? last;
    if (!existing && segment.watermark >= change.seq) return true;
    if (entry.position > last.last) {
      segments[segments.length - 1] = {
        ...last,
        first: last.first || entry.position,
        last: entry.position,
      };
    }
    entries.set(entry.id, entry);
    return true;
  }

  const entry = entries.get(change.entryId);
  if (!entry || entry.revision >= change.seq) return true;
  if (change.type === 'remove') {
    entries.delete(change.entryId);
    return true;
  }

  const next = applyTranscriptTextChange(entry, change);
  if (next.status === 'rebuild') return false;
  if (next.status === 'apply') entries.set(entry.id, next.entry);
  return true;
}

export function replayTranscriptWindow(
  window: TranscriptWindow,
  page: TranscriptChanges,
): TranscriptWindow | undefined {
  if (page.changes.length === 0) return window;
  const entries = new Map(window.entries.map((entry) => [entry.id, entry]));
  const segments = [...window.segments];
  for (const change of page.changes) {
    if (!changeEntry(entries, segments, change)) return undefined;
  }
  const unchanged =
    entries.size === window.entries.length &&
    window.entries.every((entry) => entries.get(entry.id) === entry);
  const nextEntries = unchanged
    ? window.entries
    : Array.from(entries.values()).sort((left, right) => left.position - right.position);
  return fitWindow(
    { ...window, segments, entries: nextEntries, watermark: page.through },
    window.segments.at(-1)?.nextAfter ? 'older' : 'newer',
  );
}
