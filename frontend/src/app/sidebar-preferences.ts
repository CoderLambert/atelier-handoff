/**
 * @file 管理侧栏每组默认显示条数、项目分组拖动顺序与分组内会话手动排序偏好。
 * @implementation 使用 localStorage 与 useSyncExternalStore 实现跨设置页与侧栏实时同步，提供纯函数排序、拖放重排与渐进折叠切片逻辑。
 * @updated 2026-12-02T02:55:00-06:00
 */
import { useSyncExternalStore } from 'react';
import type { ProjectSessionGroup, SessionNode } from './session-tree';
import { findSessionPath } from './session-tree';

export const DEFAULT_SIDEBAR_VISIBLE_SESSIONS = 6;
export const MIN_SIDEBAR_VISIBLE_SESSIONS = 1;
export const MAX_SIDEBAR_VISIBLE_SESSIONS = 50;

export type DropPosition = 'before' | 'after';

export interface SidebarPreferences {
  readonly defaultVisibleSessions: number;
  readonly projectOrder: readonly string[];
  readonly sessionOrderByGroup: Readonly<Record<string, readonly string[]>>;
}

const STORAGE_KEY = 'atelier.sidebar.preferences.v1';

const DEFAULT_PREFERENCES: SidebarPreferences = {
  defaultVisibleSessions: DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  projectOrder: [],
  sessionOrderByGroup: {},
};

let cachedRaw: string | null | undefined;
let cachedPrefs: SidebarPreferences = DEFAULT_PREFERENCES;
const listeners = new Set<() => void>();

export function clampVisibleSessionLimit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SIDEBAR_VISIBLE_SESSIONS;
  return Math.max(
    MIN_SIDEBAR_VISIBLE_SESSIONS,
    Math.min(MAX_SIDEBAR_VISIBLE_SESSIONS, Math.round(value)),
  );
}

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

export function parseSidebarPreferences(raw: string | null): SidebarPreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_PREFERENCES;
    }
    const defaultVisibleSessions =
      typeof parsed.defaultVisibleSessions === 'number'
        ? clampVisibleSessionLimit(parsed.defaultVisibleSessions)
        : DEFAULT_SIDEBAR_VISIBLE_SESSIONS;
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
    return { defaultVisibleSessions, projectOrder, sessionOrderByGroup };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function readPreferencesSnapshot(): SidebarPreferences {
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

function writePreferences(next: SidebarPreferences): void {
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
  return useSyncExternalStore(subscribe, readPreferencesSnapshot, () => DEFAULT_PREFERENCES);
}

export function setSidebarVisibleSessionLimit(limit: number): void {
  const current = readPreferencesSnapshot();
  const nextLimit = clampVisibleSessionLimit(limit);
  if (nextLimit === current.defaultVisibleSessions) return;
  writePreferences({ ...current, defaultVisibleSessions: nextLimit });
}

export function reorderIdList(
  orderedIds: readonly string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): string[] {
  if (draggedId === targetId) return [...orderedIds];
  const withoutDragged = orderedIds.filter((id) => id !== draggedId);
  const targetIndex = withoutDragged.indexOf(targetId);
  if (targetIndex < 0) return [...orderedIds];
  const insertAt = position === 'before' ? targetIndex : targetIndex + 1;
  withoutDragged.splice(insertAt, 0, draggedId);
  return withoutDragged;
}

export function applyProjectOrder(
  groups: readonly ProjectSessionGroup[],
  projectOrder: readonly string[],
): ProjectSessionGroup[] {
  if (!projectOrder.length || groups.length <= 1) return [...groups];
  const rank = new Map(projectOrder.map((id, index) => [id, index]));
  return [...groups].sort((a, b) => {
    const rankA = rank.get(a.projectId);
    const rankB = rank.get(b.projectId);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return 0;
  });
}

export function applySessionOrder(
  nodes: readonly SessionNode[],
  manualOrder: readonly string[] | undefined,
): SessionNode[] {
  if (!manualOrder?.length || nodes.length <= 1) return [...nodes];
  const rank = new Map(manualOrder.map((id, index) => [id, index]));
  return [...nodes].sort((a, b) => {
    const rankA = rank.get(a.session.id);
    const rankB = rank.get(b.session.id);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return 0;
  });
}

/**
 * 将同组根会话拖放结果写入该组的手动置顶顺序：
 * - 拖动后的位置之前（含目标位置）的所有会话均保持相对顺序，保证视觉落点 100% 稳定；
 * - 未进入手动区的后续会话继续按最新消息时间倒序排列。
 */
export function computeNextGroupSessionOrder(
  visibleRootIds: readonly string[],
  currentManualOrder: readonly string[] | undefined,
  draggedId: string,
  targetId: string,
  position: DropPosition,
): string[] {
  const nextVisual = reorderIdList(visibleRootIds, draggedId, targetId, position);
  const draggedIndex = nextVisual.indexOf(draggedId);
  if (draggedIndex < 0) return [...(currentManualOrder ?? [])];
  const manualSet = new Set(currentManualOrder ?? []);
  manualSet.add(draggedId);
  let lastManualIndex = draggedIndex;
  for (let i = 0; i < nextVisual.length; i += 1) {
    if (manualSet.has(nextVisual[i]!)) {
      lastManualIndex = Math.max(lastManualIndex, i);
    }
  }
  return nextVisual.slice(0, lastManualIndex + 1);
}

export function updateSidebarProjectOrder(
  visibleProjectIds: readonly string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): void {
  const current = readPreferencesSnapshot();
  const nextOrder = reorderIdList(visibleProjectIds, draggedId, targetId, position);
  writePreferences({ ...current, projectOrder: nextOrder });
}

export function updateSidebarSessionOrder(
  groupId: string,
  visibleRootIds: readonly string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): void {
  const current = readPreferencesSnapshot();
  const nextGroupOrder = computeNextGroupSessionOrder(
    visibleRootIds,
    current.sessionOrderByGroup[groupId],
    draggedId,
    targetId,
    position,
  );
  writePreferences({
    ...current,
    sessionOrderByGroup: {
      ...current.sessionOrderByGroup,
      [groupId]: nextGroupOrder,
    },
  });
}

export function unpinSidebarSession(groupId: string, sessionId: string): void {
  const current = readPreferencesSnapshot();
  const existing = current.sessionOrderByGroup[groupId];
  if (!existing?.includes(sessionId)) return;
  const remaining = existing.filter((id) => id !== sessionId);
  const nextMap = { ...current.sessionOrderByGroup };
  if (remaining.length > 0) nextMap[groupId] = remaining;
  else delete nextMap[groupId];
  writePreferences({ ...current, sessionOrderByGroup: nextMap });
}

export function resetSidebarGroupOrder(groupId: string): void {
  const current = readPreferencesSnapshot();
  if (!(groupId in current.sessionOrderByGroup)) return;
  const nextMap = { ...current.sessionOrderByGroup };
  delete nextMap[groupId];
  writePreferences({ ...current, sessionOrderByGroup: nextMap });
}

export function resetAllSidebarOrders(): void {
  const current = readPreferencesSnapshot();
  if (!current.projectOrder.length && !Object.keys(current.sessionOrderByGroup).length) return;
  writePreferences({
    ...current,
    projectOrder: [],
    sessionOrderByGroup: {},
  });
}

function subtreeHasActiveSession(node: SessionNode, activeIds: ReadonlySet<string>): boolean {
  if (activeIds.has(node.session.id)) return true;
  return node.children.some((child) => subtreeHasActiveSession(child, activeIds));
}

export function sliceVisibleSessionNodes(
  nodes: readonly SessionNode[],
  {
    limit,
    expanded,
    filter,
    selected,
    activeSessionIds,
    manualOrder,
  }: {
    limit: number;
    expanded: boolean;
    filter: string;
    selected: string | undefined;
    activeSessionIds: ReadonlySet<string>;
    manualOrder: readonly string[] | undefined;
  },
): {
  visibleNodes: SessionNode[];
  hiddenCount: number;
  selectedPath: string[];
  canCollapse: boolean;
  overflowSelectedId?: string;
} {
  const selectedPath = findSessionPath([...nodes], selected);
  const safeLimit = clampVisibleSessionLimit(limit);
  if (filter || expanded || nodes.length <= safeLimit) {
    return {
      visibleNodes: [...nodes],
      hiddenCount: 0,
      selectedPath,
      canCollapse: !filter && expanded && nodes.length > safeLimit,
    };
  }
  const manualSet = new Set(manualOrder ?? []);
  const selectedRootId = selectedPath[0];
  const visibleNodes: SessionNode[] = [];
  let overflowSelectedId: string | undefined;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    const inTopOrManual = i < safeLimit || manualSet.has(node.session.id);
    const isSelectedRoot = selectedRootId !== undefined && node.session.id === selectedRootId;
    const isActiveSubtree = subtreeHasActiveSession(node, activeSessionIds);
    if (inTopOrManual || isSelectedRoot || isActiveSubtree) {
      visibleNodes.push(node);
      if (!inTopOrManual && isSelectedRoot) {
        overflowSelectedId = node.session.id;
      }
    }
  }
  const hiddenCount = Math.max(0, nodes.length - visibleNodes.length);
  return {
    visibleNodes,
    hiddenCount,
    selectedPath,
    canCollapse: false,
    ...(overflowSelectedId ? { overflowSelectedId } : {}),
  };
}
