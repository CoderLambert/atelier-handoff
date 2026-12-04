/**
 * @file 校验工作树能否绑定到原有的侧边会话。
 * @implementation 创建前和 SQLite 绑定事务中共用同一套项目、权限及忙碌守卫。
 * @updated 2026-11-30T00:12:00+08:00
 */
import type { DevelopmentCreate } from '#shared/git/git-workbench.js';
import type { Project } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { requireConsumerWorkspace } from '#server/infra/store/consumer-scope.js';
import { gitError } from './git-cli.js';

export function sideChatForWorktree(
  store: Store,
  project: Project,
  sessionId: string,
  mode: DevelopmentCreate['mode'],
) {
  const side = store.sideChats.get(sessionId);
  if (
    mode !== 'linked' ||
    side?.mode !== 'project' ||
    side.promoted ||
    side.projectId !== project.id
  )
    throw gitError('SIDE_CHAT_WORKTREE_DENIED', '仅项目执行侧聊可创建独立工作树。', 403);
  requireConsumerWorkspace(store, side.parentSessionId, project.id);
  requireConsumerWorkspace(store, sessionId, project.id);
  const session = store.get('sessions', sessionId);
  if (session.status !== 'active' || store.gitWorktrees.forSession(sessionId))
    throw gitError('SIDE_CHAT_WORKTREE_DENIED', '无法替换侧聊的现有工作目录。', 409);
  if (
    store.repos.runs.hasActiveBySession(sessionId) ||
    store.repos.messageQueue.hasPending(sessionId) ||
    store.repos.permissions.hasPendingBySession(sessionId)
  )
    throw gitError('SESSION_BUSY', '请先完成侧聊的运行和待发消息。', 409);
  return session;
}
