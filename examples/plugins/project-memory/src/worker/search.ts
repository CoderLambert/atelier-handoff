/**
 * @file examples/plugins/project-memory/src/worker/search.ts
 * @implementation 自动注入先按常驻、相关、触发词或仅手动分流；手动检索保留全量范围，自动预算只接纳完整条目。
 * @updated 2027-01-01T00:31:00+08:00
 */

import { effectiveRecall } from '../shared/recall';
import { applicableMemories } from './preferences';
import { getStore, sortItems } from './store';
import {
  CATEGORY_PRIORITY,
  CATEGORY_SET,
  MAX_PROMPT_CONTEXT_CHARS,
  STOPWORDS,
  type MemoryItem,
} from './types';

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const conversational = new Set([
  '请问',
  '帮我',
  '一下',
  '这个',
  '那个',
  '我们',
  '进行',
  '怎么',
  '如何',
  '可以',
  '需要',
  '之前',
  '现在',
  '请帮',
  '帮忙',
]);

export function tokenizeQuery(text: string): string[] {
  const words = new Set<string>();
  const chunks =
    text
      .normalize('NFC')
      .toLowerCase()
      .match(/[a-z0-9_./-]+|[^\x00-\x7f]+/gu) ?? [];
  for (const chunk of chunks) {
    if (/^[a-z0-9_./-]+$/u.test(chunk)) {
      const token = chunk.replace(/\.+$/u, '');
      if (token.length >= 2 && /[a-z0-9]/u.test(token)) words.add(token);
    } else {
      for (const word of segmenter.segment(chunk)) {
        if (word.isWordLike && word.segment.length >= 2) words.add(word.segment);
      }
    }
  }
  return [...words];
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
    return rawQuery ? [] : sortItems(pool);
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

function matchesTrigger(input: string, term: string) {
  const phrase = term.normalize('NFKC').toLowerCase();
  const word = /[a-z0-9_]/u;
  for (let pos = input.indexOf(phrase); pos !== -1; pos = input.indexOf(phrase, pos + 1)) {
    if (word.test(phrase.charAt(0)) && word.test(input.charAt(pos - 1))) continue;
    if (word.test(phrase.slice(-1)) && word.test(input.charAt(pos + phrase.length))) continue;
    return true;
  }
  return false;
}

export function buildPromptContext(inputText: string): string {
  if (!getStore().autoInject || getStore().items.length === 0) {
    return '';
  }

  const eligible = applicableMemories(getStore().items, inputText);
  const normalized = inputText.normalize('NFKC').toLowerCase();
  const contextual: MemoryItem[] = [];
  const selected = eligible
    .filter((item) => {
      const policy = effectiveRecall(item);
      if (policy.mode === 'relevant') contextual.push(item);
      if (policy.mode === 'triggers')
        return policy.terms.some((term) => matchesTrigger(normalized, term));
      return policy.mode === 'always';
    })
    .sort((a, b) => {
      const pa = CATEGORY_PRIORITY[a.category] ?? 9;
      const pb = CATEGORY_PRIORITY[b.category] ?? 9;
      if (pa !== pb) return pa - pb;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });

  const keywords = tokenizeQuery(inputText).filter(
    (token) =>
      (token.length >= 3 || /\p{Script=Han}/u.test(token)) &&
      !STOPWORDS.has(token) &&
      !conversational.has(token),
  );

  let relevant: MemoryItem[] = [];
  if (keywords.length > 0) {
    relevant = searchMemories(contextual, { query: keywords.slice(0, 12).join(' ') }).slice(0, 6);
  }

  const ordered = [...selected, ...relevant];
  if (ordered.length === 0) return '';

  const header = '[Project Memory]';
  const lines = [header];
  let totalChars = header.length;

  for (const item of ordered) {
    const line = formatPromptLine(item);
    const needed = line.length + 1;
    if (totalChars + needed > MAX_PROMPT_CONTEXT_CHARS) continue;
    lines.push(line);
    totalChars += needed;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}
