/**
 * @file examples/plugins/project-memory/src/worker/store.ts
 * @implementation Project Memory 持久化存储读写、条目归一化、排序与增量更新。
 * @updated 2026-12-26
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';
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
let storageMode: StorageMode = 'fs';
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

export async function ensureLoaded(): Promise<MemoryStore> {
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

export async function persistStore(): Promise<void> {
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

export function upsertMemory(input: Record<string, unknown>): {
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
