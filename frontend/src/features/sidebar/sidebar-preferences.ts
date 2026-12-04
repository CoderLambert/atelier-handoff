/**
 * @file 管理侧栏分组、会话/项目排序、筛选条件、展示偏好、置顶会话列表与手动拖拽顺序。
 * @implementation 使用 localStorage 与 useSyncExternalStore 实现跨设置页与侧栏实时同步，提供纯函数分组排序、独立置顶区排序、自动置顶、拖放/菜单重排与渐进折叠切片逻辑。
 * @updated 2026-12-02T06:12:00-06:00
 */
import { useSyncExternalStore } from 'react';
import type { ProjectSessionGroup, SessionNode } from '@/app/session/tree';
import { findSessionPath } from '@/app/session/tree';

export const DEFAULT_SIDEBAR_VISIBLE_SESSIONS = 6;
export const MIN_SIDEBAR_VISIBLE_SESSIONS = 1;
export const MAX_SIDEBAR_VISIBLE_SESSIONS = 50;
export const VISIBLE_SESSION_PRESETS = [3, 6, 10] as const;

export type DropPosition = 'before' | 'after';
export type SidebarGroupBy = 'project' | 'status' | 'none';
export type SidebarSessionSort = 'updated' | 'created' | 'title' | 'manual';
export type SidebarProjectSort = 'custom' | 'recent' | 'name';

export interface SidebarFilterState {
  readonly running: boolean;
  readonly unread: boolean;
  readonly scheduled: boolean;
}

export interface SidebarPreferences {
  readonly defaultVisibleSessions: number;
  readonly showAllSessions: boolean;
  readonly groupBy: SidebarGroupBy;
  readonly sessionSort: SidebarSessionSort;
  readonly projectSort: SidebarProjectSort;
  readonly filters: SidebarFilterState;
  readonly showRelativeTime: boolean;
  readonly showProjectSubtitle: boolean;
  readonly autoPinActive: boolean;
  readonly archivedOnly: boolean;
  readonly pinnedSessionIds: readonly string[];
  readonly projectOrder: readonly string[];
  readonly sessionOrderByGroup: Readonly<Record<string, readonly string[]>>;
}

const STORAGE_KEY = 'atelier.sidebar.preferences.v1';

const DEFAULT_FILTERS: SidebarFilterState = {
  running: false,
  unread: false,
  scheduled: false,
};

export const DEFAULT_SIDEBAR_PREFERENCES: SidebarPreferences = {
  defaultVisibleSessions: DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  showAllSessions: false,
  groupBy: 'project',
  sessionSort: 'created',
  projectSort: 'custom',
  filters: DEFAULT_FILTERS,
  showRelativeTime: true,
  showProjectSubtitle: true,
  autoPinActive: false,
  archivedOnly: false,
  pinnedSessionIds: [],
  projectOrder: [],
  sessionOrderByGroup: {},
};

let cachedRaw: string | null | undefined;
let cachedPrefs: SidebarPreferences = DEFAULT_SIDEBAR_PREFERENCES;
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

export function sortProjectGroups(
  groups: readonly ProjectSessionGroup[],
  {
    projectSort,
    projectOrder,
    locale,
  }: {
    projectSort: SidebarProjectSort;
    projectOrder: readonly string[];
    locale?: string;
  },
): ProjectSessionGroup[] {
  if (groups.length <= 1) return [...groups];
  if (projectSort === 'recent') {
    return [...groups].sort(
      (a, b) =>
        b.latestActivity.localeCompare(a.latestActivity) || a.projectId.localeCompare(b.projectId),
    );
  }
  if (projectSort === 'name') {
    return [...groups].sort((a, b) => {
      const nameA = a.project?.name ?? a.projectId;
      const nameB = b.project?.name ?? b.projectId;
      return (
        nameA.localeCompare(nameB, locale, { sensitivity: 'base' }) ||
        a.projectId.localeCompare(b.projectId)
      );
    });
  }
  return applyProjectOrder(groups, projectOrder);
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

function subtreeHasActiveSession(node: SessionNode, activeIds: ReadonlySet<string>): boolean {
  if (activeIds.has(node.session.id)) return true;
  return node.children.some((child) => subtreeHasActiveSession(child, activeIds));
}

function subtreeContainsSession(node: SessionNode, targetId: string | undefined): boolean {
  if (!targetId) return false;
  if (node.session.id === targetId) return true;
  return node.children.some((child) => subtreeContainsSession(child, targetId));
}

export function sortSessionNodes(
  nodes: readonly SessionNode[],
  {
    sortBy,
    manualOrder,
    autoPinActive = false,
    activeSessionIds,
    selected,
    locale,
  }: {
    sortBy: SidebarSessionSort;
    manualOrder?: readonly string[];
    autoPinActive?: boolean;
    activeSessionIds?: ReadonlySet<string>;
    selected?: string;
    locale?: string;
  },
): SessionNode[] {
  if (nodes.length <= 1) return [...nodes];
  let sorted: SessionNode[];
  if (sortBy === 'created') {
    sorted = [...nodes].sort(
      (a, b) =>
        b.session.createdAt.localeCompare(a.session.createdAt) ||
        a.session.id.localeCompare(b.session.id),
    );
  } else if (sortBy === 'title') {
    sorted = [...nodes].sort(
      (a, b) =>
        a.session.title.localeCompare(b.session.title, locale, { sensitivity: 'base' }) ||
        a.session.id.localeCompare(b.session.id),
    );
  } else if (sortBy === 'manual') {
    const byUpdated = [...nodes].sort(
      (a, b) =>
        b.latestActivity.localeCompare(a.latestActivity) ||
        a.session.id.localeCompare(b.session.id),
    );
    sorted = applySessionOrder(byUpdated, manualOrder);
  } else {
    sorted = [...nodes].sort(
      (a, b) =>
        b.latestActivity.localeCompare(a.latestActivity) ||
        a.session.id.localeCompare(b.session.id),
    );
  }

  if (!autoPinActive || (!activeSessionIds?.size && !selected)) return sorted;

  const promoted: SessionNode[] = [];
  const rest: SessionNode[] = [];
  for (const node of sorted) {
    const isActive = activeSessionIds ? subtreeHasActiveSession(node, activeSessionIds) : false;
    const isSelected = subtreeContainsSession(node, selected);
    if (isActive || isSelected) promoted.push(node);
    else rest.push(node);
  }
  return [...promoted, ...rest];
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
  writePreferences({ ...current, projectSort: 'custom', projectOrder: nextOrder });
}

export function moveSidebarProject(
  visibleProjectIds: readonly string[],
  projectId: string,
  direction: 'up' | 'down',
): void {
  const current = readPreferencesSnapshot();
  const nextOrder = moveIdByStep(visibleProjectIds, projectId, direction);
  writePreferences({ ...current, projectSort: 'custom', projectOrder: nextOrder });
}

export function pinSidebarSession(sessionId: string): void {
  const current = readPreferencesSnapshot();
  const nextPinned = [sessionId, ...current.pinnedSessionIds.filter((id) => id !== sessionId)];
  writePreferences({ ...current, pinnedSessionIds: nextPinned });
}

export function unpinSidebarSession(sessionId: string): void {
  const current = readPreferencesSnapshot();
  if (!current.pinnedSessionIds.includes(sessionId)) return;
  writePreferences({
    ...current,
    pinnedSessionIds: current.pinnedSessionIds.filter((id) => id !== sessionId),
  });
}

export function updateSidebarPinnedOrder(
  visiblePinnedIds: readonly string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): void {
  const current = readPreferencesSnapshot();
  const reorderedVisible = reorderIdList(visiblePinnedIds, draggedId, targetId, position);
  const visibleSet = new Set(reorderedVisible);
  const trailingHidden = current.pinnedSessionIds.filter((id) => !visibleSet.has(id));
  writePreferences({ ...current, pinnedSessionIds: [...reorderedVisible, ...trailingHidden] });
}

export function moveSidebarPinnedSession(
  visiblePinnedIds: readonly string[],
  sessionId: string,
  direction: 'up' | 'down',
): void {
  const current = readPreferencesSnapshot();
  const movedVisible = moveIdByStep(visiblePinnedIds, sessionId, direction);
  const visibleSet = new Set(movedVisible);
  const trailingHidden = current.pinnedSessionIds.filter((id) => !visibleSet.has(id));
  writePreferences({ ...current, pinnedSessionIds: [...movedVisible, ...trailingHidden] });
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
    sessionSort: 'manual',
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
      sessionSort: 'manual',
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
    sessionSort: 'manual',
    sessionOrderByGroup: {
      ...current.sessionOrderByGroup,
      [groupId]: nextGroupOrder,
    },
  });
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
  writePreferences(DEFAULT_SIDEBAR_PREFERENCES);
}

export function sliceVisibleSessionNodes(
  nodes: readonly SessionNode[],
  {
    limit,
    showAll = false,
    expanded,
    filter,
    selected,
    activeSessionIds,
    manualOrder,
  }: {
    limit: number;
    showAll?: boolean;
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
  if (showAll || filter || expanded || nodes.length <= safeLimit) {
    return {
      visibleNodes: [...nodes],
      hiddenCount: 0,
      selectedPath,
      canCollapse: !showAll && !filter && expanded && nodes.length > safeLimit,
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
