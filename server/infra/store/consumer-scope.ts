/**
 * @file 从当前业务关系解析会话运行范围。
 * @implementation 通过可注册 ScopeProvider 核对项目引用、侧聊父子归属、工单授权与工作树绑定，按需读取轻量授权字段，兼容旧数据但不沿旧归属授权。
 * @updated 2027-01-01T13:07:00+08:00
 */
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { AppError } from '#shared/errors.js';
import type { RunScope } from '#shared/run/scope.js';
import {
  resolveAuthorizedMemberships,
  type ConsumerScopeStore,
  type SessionScopeProvider,
} from './scope-providers.js';

export type { ConsumerScopeStore, SessionScopeProvider } from './scope-providers.js';
export {
  activeSessionScopeProviders,
  listHiddenSessionIds,
  projectSessionRefsScopeProvider,
  registerSessionScopeProvider,
  resolveAuthorizedMemberships,
  sideChatScopeProvider,
} from './scope-providers.js';

export type WorkspaceRunScope = Extract<RunScope, { kind: 'workspace' }>;

export function resolveConsumerRunScope(
  store: ConsumerScopeStore,
  sessionId: string,
  projectId?: string | null,
  providers?: readonly SessionScopeProvider[],
): RunScope {
  const session = store.scopeSession?.(sessionId) ?? store.get('sessions', sessionId);
  const side = store.sideChats.get(sessionId);
  const binding = store.gitWorktrees.forSession(sessionId);
  const denied = () =>
    new AppError('RUN_SCOPE_MISMATCH', '会话不再关联所选工作区，请重新选择。', 409);
  if (session.creatingFork) throw denied();
  const memberships = resolveAuthorizedMemberships(store, sessionId, providers);
  if (side && !side.promoted && !memberships.length) throw denied();
  if (projectId === null || (projectId === undefined && !memberships.length)) {
    if (session.projectId !== null || memberships.length || binding || (side && !side.promoted))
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
  providers?: readonly SessionScopeProvider[],
): WorkspaceRunScope {
  const result = resolveConsumerRunScope(store, sessionId, projectId, providers);
  if (result.kind === 'workspace_free')
    throw new AppError('WORKTREE_UNAVAILABLE', '此会话没有获准的工作区。', 409);
  return result;
}
