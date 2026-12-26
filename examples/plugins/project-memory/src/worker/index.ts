/**
 * @file examples/plugins/project-memory/src/worker/index.ts
 * @implementation Project Memory Tier 2 Extension Host Worker: persists project conventions, ADRs,
 *   pitfalls, commands, and notes in `.atelier/project-memory.json` with in-memory fallback,
 *   exports `docs/PROJECT_MEMORY.md`, and injects pinned/relevant context via `beforePromptAssemble`.
 * @updated 2026-12-26
 */

import { createWorkerHostBridge, type HostCallResultMessage } from '@atelier/plugin-sdk/worker';

type MemoryCategory = 'rule' | 'adr' | 'pitfall' | 'command' | 'note';
type StorageMode = 'fs' | 'memory';

interface MemoryItem {
  id: string;
  title: string;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  tags: string[];
  updatedAt: string;
}

interface MemoryStore {
  version: number;
  autoInject: boolean;
  items: MemoryItem[];
}

const PLUGIN_ID = 'community.project-memory';
const STORE_DIR = '.atelier';
const STORE_PATH = '.atelier/project-memory.json';
const EXPORT_DIR = 'docs';
const EXPORT_PATH = 'docs/PROJECT_MEMORY.md';
const MAX_PROMPT_CONTEXT_CHARS = 1800;

const VALID_CATEGORIES: readonly MemoryCategory[] = ['rule', 'adr', 'pitfall', 'command', 'note'];
const CATEGORY_SET = new Set<string>(VALID_CATEGORIES);
const CATEGORY_PRIORITY: Record<MemoryCategory, number> = {
  rule: 0,
  adr: 1,
  pitfall: 2,
  command: 3,
  note: 4,
};
const CATEGORY_TITLES: Record<MemoryCategory, string> = {
  rule: 'Rules & Conventions',
  adr: 'Architecture Decision Records (ADRs)',
  pitfall: 'Pitfalls & Gotchas',
  command: 'Commands & Workflows',
  note: 'Notes',
};

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'are',
  'was',
  'were',
  'will',
  'can',
  'not',
  'but',
  'you',
  'your',
  'our',
  'all',
  'any',
  'how',
  'why',
  'what',
  'when',
  'where',
  'which',
  'into',
  'onto',
  'about',
  'after',
  'before',
  'please',
  'help',
  'make',
  'need',
  'want',
  'should',
  'could',
  'would',
]);

const bridge = createWorkerHostBridge({ idPrefix: 'pm-hc' });

let storeLoaded = false;
let storageMode: StorageMode = 'fs';
let store: MemoryStore = {
  version: 1,
  autoInject: true,
  items: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function createId(): string {
  return `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeCategory(raw: unknown): MemoryCategory {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return CATEGORY_SET.has(value) ? (value as MemoryCategory) : 'note';
}

function normalizeTags(raw: unknown): string[] {
  let parts: string[] = [];
  if (Array.isArray(raw)) {
    parts = raw.map((x) => String(x ?? ''));
  } else if (typeof raw === 'string') {
    parts = raw.split(/[,\n]+/u);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const cleaned = part.trim().replace(/^#+/u, '').toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned.slice(0, 40));
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeItem(raw: unknown): MemoryItem | null {
  if (!isRecord(raw)) return null;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  if (!title && !content) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : createId();
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? raw.updatedAt.trim()
      : new Date().toISOString();
  return {
    id,
    title: (title || content.slice(0, 64)).slice(0, 140),
    content: content || title,
    category: normalizeCategory(raw.category),
    pinned: Boolean(raw.pinned),
    tags: normalizeTags(raw.tags),
    updatedAt,
  };
}

function sortItems(items: readonly MemoryItem[]): MemoryItem[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

async function ensureLoaded(): Promise<MemoryStore> {
  if (storeLoaded) return store;
  try {
    const raw = await bridge.hostCall('fs', 'readFile', { path: STORE_PATH });
    const text = typeof raw === 'string' ? raw : String(raw ?? '');
    if (text.trim()) {
      const parsed: unknown = JSON.parse(text);
      const parsedObj = isRecord(parsed) ? parsed : {};
      const rawItems = Array.isArray(parsedObj.items) ? parsedObj.items : [];
      const items: MemoryItem[] = [];
      for (const entry of rawItems) {
        const normalized = normalizeItem(entry);
        if (normalized) items.push(normalized);
      }
      store = {
        version: 1,
        autoInject: parsedObj.autoInject !== false,
        items: sortItems(items),
      };
    }
    storageMode = 'fs';
  } catch {
    // Missing store file on first run or read-only/unavailable workspace FS.
  }
  storeLoaded = true;
  return store;
}

async function persistStore(): Promise<void> {
  store.items = sortItems(store.items);
  const serialized = `${JSON.stringify(store, null, 2)}\n`;
  try {
    try {
      await bridge.hostCall('fs', 'mkdir', { path: STORE_DIR });
    } catch {
      // Directory may already exist; proceed to writeFile.
    }
    await bridge.hostCall('fs', 'writeFile', { path: STORE_PATH, content: serialized });
    storageMode = 'fs';
  } catch {
    storageMode = 'memory';
  }
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  bridge.emitEvent('memory.updated', {
    autoInject: store.autoInject,
    count: store.items.length,
    pinnedCount,
    storageMode,
    updatedAt: new Date().toISOString(),
  });
}

function buildStateSummary(items: MemoryItem[] = store.items) {
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  return {
    autoInject: store.autoInject,
    items,
    total: store.items.length,
    pinnedCount,
    storageMode,
  };
}

function upsertMemory(input: Record<string, unknown>): { item: MemoryItem; updated: boolean } {
  const now = new Date().toISOString();
  const requestedId = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : '';
  const rawTitle = typeof input.title === 'string' ? input.title.trim() : '';
  const rawContent = typeof input.content === 'string' ? input.content.trim() : '';

  if (!rawTitle && !rawContent) {
    throw new Error('Either "title" or "content" must be provided.');
  }

  let existingIndex = -1;
  if (requestedId) {
    existingIndex = store.items.findIndex((item) => item.id === requestedId);
  } else if (rawTitle) {
    const titleLower = rawTitle.toLowerCase();
    existingIndex = store.items.findIndex((item) => item.title.toLowerCase() === titleLower);
  }

  const existing = existingIndex >= 0 ? (store.items[existingIndex] ?? null) : null;
  const nextItem: MemoryItem = {
    id: existing ? existing.id : requestedId || createId(),
    title: (rawTitle || existing?.title || rawContent.slice(0, 64)).slice(0, 140),
    content: rawContent || existing?.content || rawTitle,
    category:
      input.category !== undefined
        ? normalizeCategory(input.category)
        : existing
          ? existing.category
          : 'note',
    pinned: input.pinned !== undefined ? Boolean(input.pinned) : existing ? existing.pinned : false,
    tags: input.tags !== undefined ? normalizeTags(input.tags) : existing ? existing.tags : [],
    updatedAt: now,
  };

  if (existingIndex >= 0) {
    store.items[existingIndex] = nextItem;
  } else {
    store.items.unshift(nextItem);
  }
  store.items = sortItems(store.items);
  return { item: nextItem, updated: existingIndex >= 0 };
}

function tokenizeQuery(text: unknown): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function searchMemories(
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

function formatPromptLine(item: MemoryItem): string {
  const compactContent = item.content.replace(/\s+/gu, ' ').trim();
  const tagSuffix = item.tags.length > 0 ? ` [${item.tags.join(', ')}]` : '';
  return `- [${item.category.toUpperCase()}] ${item.title}: ${compactContent}${tagSuffix}`;
}

function buildPromptContext(inputText: string): string {
  if (!store.autoInject || store.items.length === 0) {
    return '';
  }

  const pinned = store.items
    .filter((item) => item.pinned)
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
    const unpinned = store.items.filter((item) => !pinnedIds.has(item.id));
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

function renderMarkdownDocument(): string {
  const lines = [
    '# Project Memory',
    '',
    `> Auto-generated by Atelier Project Memory on ${new Date().toISOString()}.`,
    `> Total entries: ${store.items.length} · Pinned: ${store.items.filter((i) => i.pinned).length} · Auto-Inject: ${store.autoInject ? 'Enabled' : 'Disabled'}`,
    '',
  ];

  if (store.items.length === 0) {
    lines.push('_No project memories recorded yet._', '');
    return lines.join('\n');
  }

  for (const category of VALID_CATEGORIES) {
    const group = store.items.filter((item) => item.category === category);
    if (group.length === 0) continue;
    lines.push(`## ${CATEGORY_TITLES[category]}`, '');
    for (const item of group) {
      const pinBadge = item.pinned ? ' *(pinned)*' : '';
      const tagText =
        item.tags.length > 0 ? ` — ${item.tags.map((t) => `\`#${t}\``).join(' ')}` : '';
      lines.push(`### ${item.title}${pinBadge}`, '');
      if (category === 'command') {
        lines.push('```bash', item.content, '```', '');
      } else {
        lines.push(item.content, '');
      }
      lines.push(`- **ID:** \`${item.id}\` · **Updated:** ${item.updatedAt}${tagText}`, '');
    }
  }

  return lines.join('\n');
}

function parseRememberCommandArgs(rawArgs: unknown): {
  title: string;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  tags: string[];
} | null {
  let text = String(rawArgs || '').trim();
  if (!text) return null;

  let category: MemoryCategory = 'rule';
  const pinned = true;

  const bracketMatch = text.match(/^\[(rule|adr|pitfall|command|note)\]\s*/iu);
  if (bracketMatch && bracketMatch[1]) {
    category = normalizeCategory(bracketMatch[1]);
    text = text.slice(bracketMatch[0].length).trim();
  } else {
    const colonMatch = text.match(/^(rule|adr|pitfall|command|note):\s*/iu);
    if (colonMatch && colonMatch[1]) {
      category = normalizeCategory(colonMatch[1]);
      text = text.slice(colonMatch[0].length).trim();
    }
  }

  const tags: string[] = [];
  text = text
    .replace(/(?:^|\s)#([a-zA-Z0-9_-]{1,32})\b/gu, (_m: string, tag: string) => {
      tags.push(tag.toLowerCase());
      return '';
    })
    .trim();

  if (!text) return null;

  let title = '';
  let content = text;
  const sepIdx = text.indexOf('::');
  if (sepIdx > 0) {
    title = text.slice(0, sepIdx).trim();
    content = text.slice(sepIdx + 2).trim() || title;
  } else {
    const firstLine = (text.split('\n')[0] ?? '').trim();
    title = firstLine.length > 64 ? `${firstLine.slice(0, 61).trimEnd()}...` : firstLine;
  }

  return { title, content, category, pinned, tags };
}

async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      await ensureLoaded();
      return { ok: true, pluginId: PLUGIN_ID, ...buildStateSummary() };

    case 'memory.list': {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? store.items.filter((item) => item.pinned) : store.items;
      return buildStateSummary(items);
    }

    case 'memory.upsert': {
      await ensureLoaded();
      const { item, updated } = upsertMemory(input);
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        ...buildStateSummary(),
      };
    }

    case 'memory.delete': {
      await ensureLoaded();
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) throw new Error('Parameter "id" is required.');
      const before = store.items.length;
      store.items = store.items.filter((item) => item.id !== id);
      const deleted = store.items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        ...buildStateSummary(),
      };
    }

    case 'memory.setAutoInject': {
      await ensureLoaded();
      store.autoInject = Boolean(input.enabled ?? input.autoInject);
      await persistStore();
      return {
        ok: true,
        ...buildStateSummary(),
      };
    }

    case 'memory.exportMarkdown': {
      await ensureLoaded();
      const markdown = renderMarkdownDocument();
      const bytes = Buffer.byteLength(markdown, 'utf8');
      try {
        try {
          await bridge.hostCall('fs', 'mkdir', { path: EXPORT_DIR });
        } catch {
          // docs/ may already exist.
        }
        await bridge.hostCall('fs', 'writeFile', { path: EXPORT_PATH, content: markdown });
        return {
          ok: true,
          written: true,
          path: EXPORT_PATH,
          count: store.items.length,
          bytes,
        };
      } catch (err) {
        return {
          ok: false,
          written: false,
          path: EXPORT_PATH,
          count: store.items.length,
          bytes,
          error: getErrorMessage(err),
          markdown,
        };
      }
    }

    case 'commands.remember': {
      await ensureLoaded();
      const parsed = parseRememberCommandArgs(input.args);
      if (!parsed) {
        return {
          message: 'Usage: /remember [rule|adr|pitfall|command|note] Title :: Details #tag',
          detail:
            'Examples:\n  /remember [rule] Strict ESM :: Always use .js extensions in relative TypeScript imports #typescript\n  /remember [command] Run tests :: pnpm test -- --run #testing',
        };
      }
      const { item, updated } = upsertMemory(parsed);
      await persistStore();
      return {
        message: `${updated ? 'Updated' : 'Saved'} [${item.category.toUpperCase()}] ${item.title}`,
        detail: `${item.content}${item.tags.length ? `\nTags: ${item.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
        item,
      };
    }

    case 'commands.recall': {
      await ensureLoaded();
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      let category = '';
      const cleanedQuery = rawArgs
        .replace(/\bcategory:(rule|adr|pitfall|command|note)\b/giu, (_m: string, cat: string) => {
          category = cat.toLowerCase();
          return '';
        })
        .trim();
      const matches = searchMemories(store.items, {
        query: cleanedQuery,
        category,
      });
      return {
        message: `Project Memory · ${matches.length} match(es)${cleanedQuery ? ` for "${cleanedQuery}"` : ''}`,
        detail: matches.length
          ? matches
              .slice(0, 15)
              .map(
                (m) =>
                  `${m.pinned ? '★ ' : '  '}[${m.category.toUpperCase()}] ${m.title} (${m.id})\n    ${m.content.replace(/\s+/gu, ' ').slice(0, 180)}`,
              )
              .join('\n')
          : 'No matching project memories found.',
        items: matches,
      };
    }

    case 'tools.remember': {
      await ensureLoaded();
      const { item, updated } = upsertMemory({
        id: input.id,
        title: input.title,
        content: input.content,
        category: input.category ?? 'rule',
        pinned: input.pinned !== undefined ? Boolean(input.pinned) : true,
        tags: input.tags,
      });
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        total: store.items.length,
        storageMode,
      };
    }

    case 'tools.recall': {
      await ensureLoaded();
      const query = typeof input.query === 'string' ? input.query.trim() : '';
      const category =
        typeof input.category === 'string' ? input.category.trim().toLowerCase() : '';
      const matches = searchMemories(store.items, { query, category });
      return {
        query,
        category: category || null,
        matches,
        total: store.items.length,
      };
    }

    case 'tools.list': {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? store.items.filter((item) => item.pinned) : store.items;
      return buildStateSummary(items);
    }

    case 'tools.forget': {
      await ensureLoaded();
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) throw new Error('Parameter "id" is required.');
      const before = store.items.length;
      store.items = store.items.filter((item) => item.id !== id);
      const deleted = store.items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        remaining: store.items.length,
      };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        await ensureLoaded();
        const inputText = typeof input.inputText === 'string' ? input.inputText : '';
        const context = buildPromptContext(inputText);
        return { context };
      } catch {
        return { context: '' };
      }
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

process.on('message', async (msg: unknown) => {
  if (!isRecord(msg)) return;
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    bridge.handleHostResult(msg as unknown as HostCallResultMessage);
    return;
  }
  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: { code: 'WORKER_ERROR', message: getErrorMessage(error) },
      });
    }
  }
});
