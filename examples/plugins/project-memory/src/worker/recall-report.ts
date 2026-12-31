/**
 * @file 项目记忆召回明细及当前版本回查。
 * @implementation 由同一次完整条目选择生成旧版文本和有界明细，按规范化条目指纹复查，不缓存原文。
 * @updated 2027-01-01T01:03:00+08:00
 */
import { createHash } from 'node:crypto';
import * as z from 'zod/mini';
import { effectiveRecall } from '../shared/recall';
import { MAX_PROMPT_CONTEXT_CHARS, type MemoryItem } from './types';

const maxEntries = 64;
const revisions = z
  .array(z.string().check(z.regex(/^[a-f0-9]{64}$/u)))
  .check(z.maxLength(maxEntries));
const inspectRequest = z.strictObject({ revisions, include: z.optional(revisions) });

function revisionOf(item: MemoryItem) {
  // A freshly saved item and one reloaded from disk have different property order.
  const { id, updatedAt, category, title, content, tags, pinned, recall } = item;
  const fields = [
    1,
    id,
    updatedAt,
    category,
    title,
    content,
    tags,
    pinned,
    recall?.mode,
    recall?.mode === 'triggers' ? recall.terms : null,
  ];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function formatPromptLine(item: MemoryItem): string {
  const compactContent = item.content.replace(/\s+/gu, ' ').trim();
  const tagSuffix = item.tags.length > 0 ? ` [${item.tags.join(', ')}]` : '';
  return `- [${item.category.toUpperCase()}] ${item.title}: ${compactContent}${tagSuffix}`;
}

export function renderRecall(
  items: readonly MemoryItem[],
  eligible: readonly MemoryItem[],
  candidates: readonly MemoryItem[],
  paused: boolean,
) {
  const header = '[Project Memory]';
  const lines = [header];
  let size = header.length;
  const selected = new Map<MemoryItem, string>();
  let relevant = 0;
  if (!paused) {
    for (const item of candidates) {
      if (selected.size >= maxEntries) break;
      if (effectiveRecall(item).mode === 'relevant' && ++relevant > 6) continue;
      if (item.content.length > MAX_PROMPT_CONTEXT_CHARS) continue;
      const line = formatPromptLine(item);
      if (size + line.length + 1 > MAX_PROMPT_CONTEXT_CHARS) continue;
      selected.set(item, line);
      lines.push(line);
      size += line.length + 1;
    }
  }
  const included = Array.from(selected, ([item, line]) => ({
    revision: revisionOf(item),
    reason: effectiveRecall(item).mode,
    line,
    content: item.content,
  }));
  const allowed = new Set(eligible);
  const matched = new Set(candidates);
  const excluded = [];
  for (const item of items) {
    if (included.length + excluded.length >= maxEntries) break;
    if (selected.has(item)) continue;
    const reason = paused
      ? 'paused'
      : !allowed.has(item)
        ? 'exception'
        : matched.has(item)
          ? 'budget'
          : effectiveRecall(item).mode === 'manual'
            ? 'manual'
            : 'unmatched';
    excluded.push({ revision: revisionOf(item), reason });
  }
  const entries = [...included, ...excluded];
  return {
    context: selected.size ? lines.join('\n') : '',
    memory: { version: 1, paused, omitted: items.length - entries.length, entries },
  };
}

export function inspectRevisions(current: readonly MemoryItem[], input: unknown) {
  const request = inspectRequest.parse(input);
  const pending = new Set(request.revisions);
  const include = new Set(request.include);
  const items = [];
  for (const item of current) {
    if (!pending.size) break;
    const revision = revisionOf(item);
    if (!pending.delete(revision)) continue;
    const { id, title, updatedAt, content } = item;
    const line =
      include.has(revision) && content.length <= MAX_PROMPT_CONTEXT_CHARS
        ? formatPromptLine(item)
        : '';
    const detail = line && line.length <= MAX_PROMPT_CONTEXT_CHARS ? { line, content } : {};
    items.push({ revision, id, title, updatedAt, ...detail });
  }
  return { items };
}
