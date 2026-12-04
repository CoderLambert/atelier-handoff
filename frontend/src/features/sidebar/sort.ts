/**
 * @file 提供侧栏项目分组排序、会话节点排序、自动置顶与渐进折叠切片纯函数。
 * @implementation 无副作用地按用户偏好对项目组与会话树节点排序，并计算折叠状态下的可见窗口。
 * @updated 2026-12-04T06:42:00Z
 */
import type { ProjectSessionGroup, SessionNode } from '@/app/session/tree';
import { findSessionPath } from '@/app/session/tree';
import {
  clampVisibleSessionLimit,
  type SidebarProjectSort,
  type SidebarSessionSort,
} from './types';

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
