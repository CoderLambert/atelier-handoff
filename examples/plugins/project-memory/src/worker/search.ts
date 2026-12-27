/**
 * @file examples/plugins/project-memory/src/worker/search.ts
 * @implementation Project Memory 关键词分词、相关性检索与系统提示词上下文组装。
 * @updated 2026-12-26
 */

import { getStore, sortItems } from './store';
import {
  CATEGORY_PRIORITY,
  CATEGORY_SET,
  CATEGORY_TITLES,
  MAX_PROMPT_CONTEXT_CHARS,
  STOPWORDS,
  type MemoryItem,
} from './types';

export function tokenizeQuery(text: unknown): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function searchMemories(
  items: readonly MemoryItem[],
  options: { query?: unknown; category?: unknown } = {},
): MemoryItem[] {
  const categoryFilter =
    typeof options.category === 'string' && CATEGORY_SET.has(options.category.trim().toLowerCase())
      ? options.category.trim().toLowerCase()
      : '';
  const rawQuery = typeof options.query === 'string' ? options.query.trim() : '';
  const terms = tokenizeQuery(rawQuery);

  const pool = categoryFilter
    ? items.filter((item) => item.category === categoryFilter)
    : [...items];

  if (terms.length === 0) {
    return sortItems(pool);
  }

  const scored: Array<{ item: MemoryItem; score: number }> = [];
  for (const item of pool) {
    const titleLower = item.title.toLowerCase();
    const contentLower = item.content.toLowerCase();
    const tagsLower = item.tags.map((t) => t.toLowerCase());
    let score = 0;

    for (const term of terms) {
      if (titleLower.includes(term)) score += 5;
      if (tagsLower.includes(term)) score += 4;
      else if (tagsLower.some((t) => t.includes(term))) score += 2;
      if (contentLower.includes(term)) score += 2;
      if (item.category === term) score += 2;
    }

    if (score > 0) {
      if (item.pinned) score += 1;
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.item.updatedAt || '').localeCompare(String(a.item.updatedAt || ''));
  });
  return scored.map((entry) => entry.item);
}

export function formatPromptLine(item: MemoryItem): string {
  const compactContent = item.content.replace(/\s+/gu, ' ').trim();
  const tagSuffix = item.tags.length > 0 ? ` [${item.tags.join(', ')}]` : '';
  return `- [${item.category.toUpperCase()}] ${item.title}: ${compactContent}${tagSuffix}`;
}

export function buildPromptContext(inputText: string): string {
  if (!getStore().autoInject || getStore().items.length === 0) {
    return '';
  }

  const pinned = getStore()
    .items.filter((item) => item.pinned)
    .sort((a, b) => {
      const pa = CATEGORY_PRIORITY[a.category] ?? 9;
      const pb = CATEGORY_PRIORITY[b.category] ?? 9;
      if (pa !== pb) return pa - pb;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });

  const pinnedIds = new Set(pinned.map((item) => item.id));
  const keywords = tokenizeQuery(inputText).filter(
    (token) => token.length >= 3 && !STOPWORDS.has(token),
  );

  let relevant: MemoryItem[] = [];
  if (keywords.length > 0) {
    const unpinned = getStore().items.filter((item) => !pinnedIds.has(item.id));
    relevant = searchMemories(unpinned, { query: keywords.slice(0, 12).join(' ') }).slice(0, 6);
  }

  const ordered = [...pinned, ...relevant];
  if (ordered.length === 0) return '';

  const header = '[Project Memory]';
  const lines = [header];
  let totalChars = header.length;

  for (const item of ordered) {
    const line = formatPromptLine(item);
    const needed = line.length + 1;
    if (totalChars + needed > MAX_PROMPT_CONTEXT_CHARS) {
      const remaining = MAX_PROMPT_CONTEXT_CHARS - totalChars - 1;
      if (remaining > 48) {
        lines.push(`${line.slice(0, remaining - 3).trimEnd()}...`);
      }
      break;
    }
    lines.push(line);
    totalChars += needed;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}
