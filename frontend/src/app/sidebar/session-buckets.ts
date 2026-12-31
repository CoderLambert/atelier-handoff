/**
 * @file 为侧栏会话树去重并生成日期分隔标题。
 * @implementation 用置顶树中实际展示的 ID 排除重复会话，按本地自然日识别时间排序中的今日、昨日和更早会话。
 * @updated 2027-01-01T02:14:35+08:00
 */
import type { Session } from '@shared/types';
import type { SessionNode } from '../session/tree';

type DateHeadingKey = 'sidebar.today' | 'sidebar.yesterday' | 'sidebar.earlier';

export function withoutPinnedSessions(
  sessions: readonly Session[] | undefined,
  pinnedNodes: readonly SessionNode[],
): readonly Session[] {
  if (!sessions) return [];
  if (!pinnedNodes.length) return sessions;

  const pinned = new Set<string>();
  const pending = [...pinnedNodes];
  for (const node of pending) {
    pinned.add(node.session.id);
    pending.push(...node.children);
  }
  return sessions.filter(({ id }) => !pinned.has(id));
}

export function sidebarDateHeadings(
  nodes: readonly SessionNode[],
  now: Date,
  sort: 'created' | 'updated',
) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const groups = new Map<DateHeadingKey, { key: DateHeadingKey; firstId: string; count: number }>();
  for (const node of nodes) {
    const date = Date.parse(sort === 'created' ? node.session.createdAt : node.latestActivity);
    const key =
      date >= today ? 'sidebar.today' : date >= yesterday ? 'sidebar.yesterday' : 'sidebar.earlier';
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, { key, firstId: node.session.id, count: 1 });
  }
  return new Map([...groups.values()].map((group) => [group.firstId, group]));
}
