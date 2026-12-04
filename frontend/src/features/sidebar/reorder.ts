/**
 * @file 提供侧栏项目、置顶会话与分组内会话的拖拽重排、步进移动及置顶管理逻辑。
 * @implementation 分离纯列表重排算法与持久化更新入口，统一管理手动排序与顺序重置。
 * @updated 2026-12-04T06:42:00Z
 */
import { readPreferencesSnapshot, writePreferences } from './storage';
import type { DropPosition } from './types';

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
