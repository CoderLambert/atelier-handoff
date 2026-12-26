/**
 * @file 提供侧栏偏好的本地持久化、反序列化校验、跨页同步 Hook 与基础配置写入。
 * @implementation 通过 localStorage 与 useSyncExternalStore 维护响应式快照，并封装展示、筛选与分组偏好的读写操作。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useSyncExternalStore } from 'react';
import {
  DEFAULT_FILTERS,
  DEFAULT_SIDEBAR_PREFERENCES,
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  clampVisibleSessionLimit,
  type SidebarFilterState,
  type SidebarGroupBy,
  type SidebarPreferences,
  type SidebarProjectSort,
  type SidebarSessionSort,
} from './types';

const STORAGE_KEY = STORAGE_KEYS.sidebarPreferences;

let cachedRaw: string | null | undefined;
let cachedPrefs: SidebarPreferences = DEFAULT_SIDEBAR_PREFERENCES;
const listeners = new Set<() => void>();

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

function parseGroupBy(raw: unknown): SidebarGroupBy {
  return raw === 'project' || raw === 'status' || raw === 'none' ? raw : 'project';
}

function parseSessionSort(raw: unknown): SidebarSessionSort {
  return raw === 'updated' || raw === 'created' || raw === 'title' || raw === 'manual'
    ? raw
    : 'created';
}

function parseProjectSort(raw: unknown): SidebarProjectSort {
  return raw === 'custom' || raw === 'recent' || raw === 'name' ? raw : 'custom';
}

function parseFilters(raw: unknown): SidebarFilterState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_FILTERS;
  const obj = raw as Record<string, unknown>;
  return {
    running: obj.running === true,
    unread: obj.unread === true,
    scheduled: obj.scheduled === true,
  };
}

export function parseSidebarPreferences(raw: string | null): SidebarPreferences {
  if (!raw) return DEFAULT_SIDEBAR_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_SIDEBAR_PREFERENCES;
    }
    const defaultVisibleSessions =
      typeof parsed.defaultVisibleSessions === 'number'
        ? clampVisibleSessionLimit(parsed.defaultVisibleSessions)
        : DEFAULT_SIDEBAR_VISIBLE_SESSIONS;
    const showAllSessions = parsed.showAllSessions === true;
    const groupBy = parseGroupBy(parsed.groupBy);
    const sessionSort = parseSessionSort(parsed.sessionSort);
    const projectSort = parseProjectSort(parsed.projectSort);
    const filters = parseFilters(parsed.filters);
    const showRelativeTime =
      typeof parsed.showRelativeTime === 'boolean' ? parsed.showRelativeTime : true;
    const showProjectSubtitle =
      typeof parsed.showProjectSubtitle === 'boolean' ? parsed.showProjectSubtitle : true;
    const autoPinActive = parsed.autoPinActive === true;
    const archivedOnly = parsed.archivedOnly === true;
    const pinnedSessionIds = normalizeStringArray(parsed.pinnedSessionIds);
    const projectOrder = normalizeStringArray(parsed.projectOrder);
    const sessionOrderByGroup: Record<string, readonly string[]> = {};
    if (
      parsed.sessionOrderByGroup &&
      typeof parsed.sessionOrderByGroup === 'object' &&
      !Array.isArray(parsed.sessionOrderByGroup)
    ) {
      for (const [groupId, value] of Object.entries(
        parsed.sessionOrderByGroup as Record<string, unknown>,
      )) {
        const list = normalizeStringArray(value);
        if (list.length > 0) sessionOrderByGroup[groupId] = list;
      }
    }
    return {
      defaultVisibleSessions,
      showAllSessions,
      groupBy,
      sessionSort,
      projectSort,
      filters,
      showRelativeTime,
      showProjectSubtitle,
      autoPinActive,
      archivedOnly,
      pinnedSessionIds,
      projectOrder,
      sessionOrderByGroup,
    };
  } catch {
    return DEFAULT_SIDEBAR_PREFERENCES;
  }
}

export function readPreferencesSnapshot(): SidebarPreferences {
  if (typeof globalThis.localStorage === 'undefined') return cachedPrefs;
  try {
    const raw = globalThis.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedPrefs;
    cachedRaw = raw;
    cachedPrefs = parseSidebarPreferences(raw);
    return cachedPrefs;
  } catch {
    return cachedPrefs;
  }
}

export function writePreferences(next: SidebarPreferences): void {
  cachedPrefs = next;
  const serialized = JSON.stringify(next);
  cachedRaw = serialized;
  if (typeof globalThis.localStorage !== 'undefined') {
    try {
      globalThis.localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore quota/storage errors in restricted environments.
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof globalThis.removeEventListener === 'function') {
      globalThis.removeEventListener('storage', onStorage);
    }
  };
}

export function useSidebarPreferences(): SidebarPreferences {
  return useSyncExternalStore(
    subscribe,
    readPreferencesSnapshot,
    () => DEFAULT_SIDEBAR_PREFERENCES,
  );
}

export function hasActiveSidebarFilters(prefs: SidebarPreferences): boolean {
  return (
    prefs.filters.running || prefs.filters.unread || prefs.filters.scheduled || prefs.archivedOnly
  );
}

export function hasCustomSidebarPreferences(prefs: SidebarPreferences): boolean {
  return (
    prefs.defaultVisibleSessions !== DEFAULT_SIDEBAR_VISIBLE_SESSIONS ||
    prefs.showAllSessions ||
    prefs.groupBy !== DEFAULT_SIDEBAR_PREFERENCES.groupBy ||
    prefs.sessionSort !== DEFAULT_SIDEBAR_PREFERENCES.sessionSort ||
    prefs.projectSort !== DEFAULT_SIDEBAR_PREFERENCES.projectSort ||
    hasActiveSidebarFilters(prefs) ||
    !prefs.showRelativeTime ||
    !prefs.showProjectSubtitle ||
    prefs.autoPinActive ||
    prefs.pinnedSessionIds.length > 0 ||
    prefs.projectOrder.length > 0 ||
    Object.keys(prefs.sessionOrderByGroup).length > 0
  );
}

export function setSidebarVisibleSessionLimit(limit: number): void {
  const current = readPreferencesSnapshot();
  const nextLimit = clampVisibleSessionLimit(limit);
  if (nextLimit === current.defaultVisibleSessions && !current.showAllSessions) return;
  writePreferences({ ...current, defaultVisibleSessions: nextLimit, showAllSessions: false });
}

export function setSidebarShowAllSessions(showAllSessions: boolean): void {
  const current = readPreferencesSnapshot();
  if (current.showAllSessions === showAllSessions) return;
  writePreferences({ ...current, showAllSessions });
}

export function setSidebarGroupBy(groupBy: SidebarGroupBy): void {
  const current = readPreferencesSnapshot();
  if (current.groupBy === groupBy) return;
  writePreferences({ ...current, groupBy });
}

export function setSidebarSessionSort(sessionSort: SidebarSessionSort): void {
  const current = readPreferencesSnapshot();
  if (current.sessionSort === sessionSort) return;
  writePreferences({ ...current, sessionSort });
}

export function setSidebarProjectSort(projectSort: SidebarProjectSort): void {
  const current = readPreferencesSnapshot();
  if (current.projectSort === projectSort) return;
  writePreferences({ ...current, projectSort });
}

export function toggleSidebarFilter(key: keyof SidebarFilterState): void {
  const current = readPreferencesSnapshot();
  writePreferences({
    ...current,
    filters: { ...current.filters, [key]: !current.filters[key] },
  });
}

export function clearSidebarFilters(): void {
  const current = readPreferencesSnapshot();
  if (!hasActiveSidebarFilters(current)) return;
  writePreferences({
    ...current,
    filters: DEFAULT_FILTERS,
    archivedOnly: false,
  });
}

export function setSidebarShowRelativeTime(showRelativeTime: boolean): void {
  const current = readPreferencesSnapshot();
  if (current.showRelativeTime === showRelativeTime) return;
  writePreferences({ ...current, showRelativeTime });
}

export function setSidebarShowProjectSubtitle(showProjectSubtitle: boolean): void {
  const current = readPreferencesSnapshot();
  if (current.showProjectSubtitle === showProjectSubtitle) return;
  writePreferences({ ...current, showProjectSubtitle });
}

export function setSidebarAutoPinActive(autoPinActive: boolean): void {
  const current = readPreferencesSnapshot();
  if (current.autoPinActive === autoPinActive) return;
  writePreferences({ ...current, autoPinActive });
}

export function setSidebarArchivedOnly(archivedOnly: boolean): void {
  const current = readPreferencesSnapshot();
  if (current.archivedOnly === archivedOnly) return;
  writePreferences({ ...current, archivedOnly });
}

export function resetSidebarPreferences(): void {
  writePreferences(DEFAULT_SIDEBAR_PREFERENCES);
}
