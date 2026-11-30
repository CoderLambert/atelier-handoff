/**
 * @file 区分通道路由的实时会话与删除后的占位。
 * @implementation 沿用现有路由字段保存占位，投递和切换仍需校验会话可用性。
 * @updated 2026-11-30T00:00:00+08:00
 */
import { channelAssistantProjectId } from '../../../shared/channels.js';
import { AppError, type Session } from '../../../shared/types.js';
import type { Store } from '../../store.js';

export type ChannelRouteTarget =
  { targetKind: 'assistant'; projectId: null } | { targetKind: 'project'; projectId: string };
type RouteStore = Pick<Store, 'get' | 'repos' | 'sideChats' | 'gitWorktrees'>;

// An unavailable target is not the same as an unconfigured route. Preserve the
// project and a fresh revision so settings can show it and explicitly replace it.
export function detachedChannelTarget(routeRevision: string): string {
  return `deleted-route:${routeRevision}`;
}

export function isDetachedChannelTarget(id: string): boolean {
  return id.startsWith('deleted-route:');
}

export function activeChannelSession(
  store: Pick<Store, 'get' | 'sideChats'>,
  id: string,
): Session | undefined {
  if (isDetachedChannelTarget(id) || store.sideChats.isHidden(id)) return undefined;
  try {
    const session = store.get('sessions', id);
    return session.status === 'active' && !session.creatingFork ? session : undefined;
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
    return undefined;
  }
}

export function channelProject(store: Pick<Store, 'get'>, id: string) {
  if (id === channelAssistantProjectId) return undefined;
  try {
    return store.get('projects', id);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
    return undefined;
  }
}

export function isChannelSessionInTarget(
  store: RouteStore,
  session: Session,
  target: ChannelRouteTarget,
) {
  const { projectSessionRefs } = store.repos;
  const worktree = store.gitWorktrees.forSession(session.id);
  if (target.targetKind === 'assistant') {
    return (
      session.projectId === null &&
      !session.agentRevisionId &&
      !worktree &&
      projectSessionRefs.listProjectIdsBySession(session.id).length === 0
    );
  }
  return (
    (!worktree || worktree.projectId === target.projectId) &&
    projectSessionRefs.has(target.projectId, session.id) &&
    Boolean(channelProject(store, target.projectId))
  );
}

export function currentChannelRouteSession(
  store: RouteStore,
  route: ChannelRouteTarget & { atelierSessionId: string },
): Session | undefined {
  const session = activeChannelSession(store, route.atelierSessionId);
  return session && isChannelSessionInTarget(store, session, route) ? session : undefined;
}
