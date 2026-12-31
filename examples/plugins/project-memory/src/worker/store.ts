/**
 * @file examples/plugins/project-memory/src/worker/store.ts
 * @implementation 读写均校验显式召回策略并在工作台切换旧条目置顶时固定原策略；复核版本和标题，原子落盘成功后发布变更。
 * @updated 2027-01-01T00:55:00+08:00
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';
import { effectiveRecall, recallSchema } from '../shared/recall';
import { clearPreferences, guardPreferenceWrite } from './preferences';
import {
  CATEGORY_SET,
  isRecord,
  STORE_DIR,
  STORE_PATH,
  type MemoryCategory,
  type MemoryItem,
  type MemoryStore,
  type StorageMode,
} from './types';

export const bridge = createWorkerHostBridge({ idPrefix: 'pm-hc' });

let storeLoaded = false;
const storageMode: StorageMode = 'fs';
let store: MemoryStore = {
  version: 1,
  autoInject: true,
  items: [],
};

export function getStore(): MemoryStore {
  return store;
}

export function getStorageMode(): StorageMode {
  return storageMode;
}

export function createId(): string {
  return `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeCategory(raw: unknown): MemoryCategory {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return CATEGORY_SET.has(value) ? (value as MemoryCategory) : 'note';
}

export function normalizeTags(raw: unknown): string[] {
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

export function normalizeItem(raw: unknown): MemoryItem | null {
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
    recall: raw.recall === undefined ? undefined : recallSchema.parse(raw.recall),
    tags: normalizeTags(raw.tags),
    updatedAt,
  };
}

export function sortItems(items: readonly MemoryItem[]): MemoryItem[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

// FILE_UNAVAILABLE also covers permission failures. Only a successful directory
// listing can establish the absence of the file on first use.
async function readSource(): Promise<string | null> {
  try {
    const raw = await bridge.hostCall('fs', 'readFile', { path: STORE_PATH });
    if (typeof raw !== 'string') throw new Error('Invalid project memory response');
    return raw;
  } catch (error) {
    if (!isRecord(error) || error.code !== 'FILE_UNAVAILABLE') throw error;
    const absent = async (path: string, name: string) => {
      const entries = await bridge.hostCall('fs', 'readdir', { path });
      return (
        Array.isArray(entries) &&
        entries.every(
          (entry) => isRecord(entry) && typeof entry.name === 'string' && entry.name !== name,
        )
      );
    };
    if ((await absent('', STORE_DIR)) || (await absent(STORE_DIR, 'project-memory.json')))
      return null;
    throw error;
  }
}

let source: string | null = null;
let committed = store;
export async function ensureLoaded(): Promise<MemoryStore> {
  const next = await readSource();
  if (storeLoaded && next === source) return store;
  storeLoaded = false;
  clearPreferences();
  source = next;
  if (source !== null) {
    const parsed: unknown = JSON.parse(source);
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.items) ||
      typeof parsed.autoInject !== 'boolean'
    )
      throw new Error('Invalid project memory file. / 项目记忆文件格式错误。');
    const items = parsed.items.map((entry: unknown) => {
      const item = normalizeItem(entry);
      if (!item) throw new Error('Invalid memory entry. / 记忆条目格式错误。');
      return item;
    });
    store = { version: 1, autoInject: parsed.autoInject, items: sortItems(items) };
  } else store = { version: 1, autoInject: true, items: [] };
  committed = { ...store, items: [...store.items] };
  storeLoaded = true;
  return store;
}

export async function persistStore(): Promise<void> {
  store.items = sortItems(store.items);
  const serialized = `${JSON.stringify(store, null, 2)}\n`;
  try {
    if ((await readSource()) !== source) {
      storeLoaded = false;
      throw new Error(
        'Memory file changed. Refresh before saving. / 记忆文件已变更，请刷新后保存。',
      );
    }
    if (source === null) await bridge.hostCall('fs', 'mkdir', { path: STORE_DIR });
    await bridge.hostCall('fs', 'writeFile', { path: STORE_PATH, content: serialized });
  } catch (error) {
    store = { ...committed, items: [...committed.items] };
    throw error;
  }
  source = serialized;
  committed = { ...store, items: [...store.items] };
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  bridge.emitEvent('memory.updated', {
    autoInject: store.autoInject,
    count: store.items.length,
    pinnedCount,
    storageMode,
    updatedAt: new Date().toISOString(),
  });
}

export function buildStateSummary(items: MemoryItem[] = store.items) {
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  return {
    autoInject: store.autoInject,
    items,
    total: store.items.length,
    pinnedCount,
    storageMode,
  };
}

export function upsertMemory(
  input: Record<string, unknown>,
  origin: 'manual' | 'confirmation' | 'studio' = 'manual',
): {
  item: MemoryItem;
  updated: boolean;
} {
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
  if (
    origin === 'studio' &&
    input.expectedUpdatedAt !== undefined &&
    existing?.updatedAt !== input.expectedUpdatedAt
  ) {
    throw new Error(
      'This memory changed. Copy your draft and reopen the entry. / 记忆已变化，请复制草稿后重新打开条目。',
    );
  }
  if (
    origin === 'studio' &&
    input.category === 'rule' &&
    store.items.some(
      (item) =>
        item.id !== requestedId &&
        item.title.toLowerCase() === (rawTitle || rawContent).slice(0, 140).toLowerCase(),
    )
  ) {
    throw new Error('A memory with this title exists. / 已有同名记忆，请更换标题或编辑原条目。');
  }
  if (origin === 'studio' && requestedId && !existing)
    throw new Error('Entry removed. Refresh the list. / 条目已删除，请刷新。');
  if (origin === 'manual' || (origin === 'studio' && !requestedId))
    guardPreferenceWrite(store.items, requestedId, rawTitle);
  const preservePolicy =
    existing &&
    origin === 'studio' &&
    input.pinned !== undefined &&
    Boolean(input.pinned) !== existing.pinned;
  const recall =
    input.recall !== undefined
      ? recallSchema.safeParse(input.recall).data
      : preservePolicy
        ? effectiveRecall(existing)
        : existing?.recall;
  if (input.recall !== undefined && !recall)
    throw new Error('Invalid recall policy. / 召回策略无效。');
  const nextItem: MemoryItem = {
    recall,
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
    updatedAt:
      existing &&
      Date.parse(existing.updatedAt) >= Date.parse(now) &&
      Date.parse(existing.updatedAt) < 8640000000000000
        ? new Date(Date.parse(existing.updatedAt) + 1).toISOString()
        : now,
  };

  if (existingIndex >= 0) {
    store.items[existingIndex] = nextItem;
  } else {
    store.items.unshift(nextItem);
  }
  store.items = sortItems(store.items);
  return { item: nextItem, updated: existingIndex >= 0 };
}
