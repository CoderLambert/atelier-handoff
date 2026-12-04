/**
 * @file 从当前业务关系解析会话运行范围。
 * @implementation 核对项目引用、侧聊父子归属与工作树绑定，兼容旧数据但不沿旧归属授权。
 * @updated 2026-11-30T18:22:00+08:00
 */
import { channelAssistantProjectId } from '../../../shared/channels.js';
import { AppError } from '../../../shared/errors.js';
import type { RunScope } from '../../../shared/run/scope.js';
import type { Store } from '../../store.js';

export type WorkspaceRunScope = Extract<RunScope, { kind: 'workspace' }>;
export type ConsumerScopeStore = Pick<Store, 'get' | 'repos' | 'sideChats' | 'gitWorktrees'>;

export function resolveConsumerRunScope(
  store: ConsumerScopeStore,
  sessionId: string,
  projectId?: string | null,
): RunScope {
  const session = store.get('sessions', sessionId);
  const side = store.sideChats.get(sessionId);
  const binding = store.gitWorktrees.forSession(sessionId);
  const refs = store.repos.projectSessionRefs.listProjectIdsBySession(sessionId);
  const denied = () =>
    new AppError('RUN_SCOPE_MISMATCH', '会话不再关联所选工作区，请重新选择。', 409);
  if (session.creatingFork) throw denied();
  if (side && !side.promoted) {
    const parent = store.get('sessions', side.parentSessionId);
    if (
      parent.creatingFork ||
      store.sideChats.get(parent.id)?.promoted === false ||
      !store.repos.projectSessionRefs.has(side.projectId, parent.id)
    )
      throw denied();
  }
  const memberships = side && !side.promoted ? [side.projectId] : refs;
  if (projectId === null || (projectId === undefined && !memberships.length)) {
    if (session.projectId !== null || refs.length || binding || (side && !side.promoted))
      throw denied();
    return { kind: 'workspace_free' };
  }
  const project =
    projectId ?? binding?.projectId ?? (memberships.length === 1 ? memberships[0] : undefined);
  if (
    !project ||
    project === channelAssistantProjectId ||
    !memberships.includes(project) ||
    (binding && binding.projectId !== project)
  )
    throw denied();
  store.get('projects', project);
  return { kind: 'workspace', projectId: project, worktreeId: binding?.id ?? null };
}

export function requireConsumerWorkspace(
  store: ConsumerScopeStore,
  sessionId: string,
  projectId?: string,
): WorkspaceRunScope {
  const result = resolveConsumerRunScope(store, sessionId, projectId);
  if (result.kind === 'workspace_free')
    throw new AppError('WORKTREE_UNAVAILABLE', '此会话没有获准的工作区。', 409);
  return result;
}
