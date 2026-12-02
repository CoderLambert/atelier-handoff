/**
 * @file 管理侧栏每组默认显示条数、项目分组拖动顺序与分组内会话手动排序偏好。
 * @implementation 使用 localStorage 与 useSyncExternalStore 实现跨设置页与侧栏实时同步，提供纯函数排序、拖放/菜单重排与渐进折叠切片逻辑。
 * @updated 2026-12-02T03:40:00-06:00
 */
import { useSyncExternalStore } from 'react';
import type { ProjectSessionGroup, SessionNode } from '@/app/session-tree';
import { findSessionPath } from '@/app/session-tree';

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

export function moveIdByStep(
  orderedIds: readonly string[],
  id: string,
  direction: 'up' | 'down',
): string[] {
  const index = orderedIds.indexOf(id);
  if (index < 0) return [...orderedIds];
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= orderedIds.length) return [...orderedIds];
  const next = [...orderedIds];
  const currentItem = next[index];
  const targetItem = next[targetIndex];
  if (currentItem === undefined || targetItem === undefined) return next;
  next[index] = targetItem;
  next[targetIndex] = currentItem;
  return next;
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
 * 仅将被拖拽会话纳入手动排序区（不锁死无关的未固定会话）：
 * - 落点在已有手动项上时，直接相对该手动项插入；
 * - 落点在列表首项之前时，置顶到手动区第一位；
 * - 其他情况追加到手动区末尾（保持已固定项顺序，其余仍按最新消息时间排序）。
 */
export function computeNextGroupSessionOrder(
  visibleRootIds: readonly string[],
  currentManualOrder: readonly string[] | undefined,
  draggedId: string,
  targetId: string,
  position: DropPosition,
): string[] {
  if (draggedId === targetId) return [...(currentManualOrder ?? [])];
  const existing = (currentManualOrder ?? []).filter((id) => visibleRootIds.includes(id));
  const withoutDragged = existing.filter((id) => id !== draggedId);
  const manualTargetIndex = withoutDragged.indexOf(targetId);
  if (manualTargetIndex >= 0) {
    const insertAt = position === 'before' ? manualTargetIndex : manualTargetIndex + 1;
    withoutDragged.splice(insertAt, 0, draggedId);
    return withoutDragged;
  }
  if (visibleRootIds[0] === targetId && position === 'before') {
    return [draggedId, ...withoutDragged];
  }
  return [...withoutDragged, draggedId];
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

export function moveSidebarProject(
  visibleProjectIds: readonly string[],
  projectId: string,
  direction: 'up' | 'down',
): void {
  const current = readPreferencesSnapshot();
  const nextOrder = moveIdByStep(visibleProjectIds, projectId, direction);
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

export function pinSidebarSession(groupId: string, sessionId: string): void {
  const current = readPreferencesSnapshot();
  const existing = current.sessionOrderByGroup[groupId] ?? [];
  const nextGroupOrder = [sessionId, ...existing.filter((id) => id !== sessionId)];
  writePreferences({
    ...current,
    sessionOrderByGroup: {
      ...current.sessionOrderByGroup,
      [groupId]: nextGroupOrder,
    },
  });
}

export function moveSidebarSession(
  groupId: string,
  visibleRootIds: readonly string[],
  sessionId: string,
  direction: 'up' | 'down',
): void {
  const current = readPreferencesSnapshot();
  const existing = (current.sessionOrderByGroup[groupId] ?? []).filter((id) =>
    visibleRootIds.includes(id),
  );
  if (existing.includes(sessionId)) {
    const nextGroupOrder = moveIdByStep(existing, sessionId, direction);
    writePreferences({
      ...current,
      sessionOrderByGroup: {
        ...current.sessionOrderByGroup,
        [groupId]: nextGroupOrder,
      },
    });
    return;
  }
  const nextGroupOrder = direction === 'up' ? [sessionId, ...existing] : [...existing, sessionId];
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

export function resetSidebarPreferences(): void {
  writePreferences(DEFAULT_PREFERENCES);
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
  for (const [index, node] of nodes.entries()) {
    const inTopOrManual = index < safeLimit || manualSet.has(node.session.id);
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
