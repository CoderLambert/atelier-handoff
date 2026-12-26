/**
 * @file 管理按主会话隔离的侧边标签偏好。
 * @implementation 校验本地存储并与服务端线程列表调和，存储不可用时退回内存。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { storageKeyForSideChatTabs } from '@/app/storage-keys';
import { z } from 'zod';
import type { SideChatInfo } from '@shared/sessions/side-chat';

const preferenceSchema = z.object({
  openIds: z.array(z.string()),
  selectedId: z.string().optional(),
});
export type SideChatTabs = z.infer<typeof preferenceSchema>;

export function restoreSideChatTabs(
  preference: SideChatTabs | undefined,
  threads: readonly SideChatInfo[],
): SideChatTabs {
  if (!preference) {
    const first = threads[0]?.sessionId;
    return { openIds: first ? [first] : [], selectedId: first };
  }
  const available = new Set(threads.map((thread) => thread.sessionId));
  const openIds = [...new Set(preference.openIds.filter((id) => available.has(id)))];
  return { openIds, selectedId: openIds.find((id) => id === preference.selectedId) ?? openIds[0] };
}

export function openSideChatTab(tabs: SideChatTabs, id: string): SideChatTabs {
  return {
    openIds: tabs.openIds.includes(id) ? tabs.openIds : [...tabs.openIds, id],
    selectedId: id,
  };
}

export function closeSideChatTab(tabs: SideChatTabs, id: string): SideChatTabs {
  const index = tabs.openIds.indexOf(id);
  if (index === -1) return tabs;
  const openIds = tabs.openIds.filter((item) => item !== id);
  return {
    openIds,
    selectedId: tabs.selectedId === id ? (openIds[index] ?? openIds[index - 1]) : tabs.selectedId,
  };
}

const key = storageKeyForSideChatTabs;
const changes = new EventTarget();
const fallback = new Map<string, string>();

export function sideChatTabsSnapshot(parentId: string): string | undefined {
  try {
    return fallback.get(parentId) ?? localStorage.getItem(key(parentId)) ?? undefined;
  } catch {
    return fallback.get(parentId);
  }
}

export function parseSideChatTabs(raw?: string): SideChatTabs | undefined {
  if (!raw) return;
  try {
    const stored = preferenceSchema.safeParse(JSON.parse(raw));
    return stored.success ? stored.data : undefined;
  } catch {
    return undefined;
  }
}

export function subscribeSideChatTabs(parentId: string, listen: () => void) {
  const storageKey = key(parentId);
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) listen();
  };
  changes.addEventListener(storageKey, listen);
  window.addEventListener('storage', onStorage);
  return () => {
    changes.removeEventListener(storageKey, listen);
    window.removeEventListener('storage', onStorage);
  };
}

export function writeSideChatTabs(parentId: string, tabs: SideChatTabs) {
  const raw = JSON.stringify(tabs);
  const storageKey = key(parentId);
  try {
    localStorage.setItem(storageKey, raw);
    fallback.delete(parentId);
  } catch {
    fallback.set(parentId, raw);
  }
  changes.dispatchEvent(new Event(storageKey));
}
