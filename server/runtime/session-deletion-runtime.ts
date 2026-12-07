/**
 * @file 装配会话删除参与方及执行约束。
 * @implementation 从实时父子关系及当前作用域检查删除影响，清理限于会话自有资源。
 * @updated 2026-11-30T18:22:00+08:00
 */
import { createChannelDeletionParticipant } from '../modules/channels/deletion-participant.js';
import { createTicketDeletionParticipant } from '../modules/tickets/index.js';
import { AppError } from '#shared/errors.js';
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import { workspaceSessionId } from '#shared/workspace/workspace-location.js';
import type { FileRecords } from '../infra/attachments/artifacts.js';
import type { SessionForks } from '../modules/sessions/forks.js';
import type { Store } from '../store.js';
import type { TerminalManager } from '../modules/terminal/manager.js';
import { createSessionDeletion } from '../modules/sessions/deletion.js';
import type {
  DeletionImpact,
  SessionDeletionParticipant,
} from '../modules/sessions/deletion-types.js';
import type { SessionOperations } from '../modules/sessions/operations.js';
import { requireConsumerWorkspace } from '#server/infra/store/consumer-scope.js';

export function createSessionDeletionRuntime({
  store,
  operations,
  files,
  terminals,
  forks,
  participants,
}: {
  store: Store;
  operations: SessionOperations;
  files: FileRecords;
  terminals: TerminalManager;
  forks: SessionForks;
  participants: readonly SessionDeletionParticipant[];
}) {
  const local: SessionDeletionParticipant = {
    inspect(sessionId) {
      const result: DeletionImpact[] = [];
      const block = (code: string) => result.push({ kind: 'blocker', code, sessionId });
      const { runs, messageQueue, permissions } = store.repos;
      if (runs.hasActiveBySession(sessionId)) block('active_run');
      if (messageQueue.hasPending(sessionId)) block('pending_queue');
      if (permissions.hasPendingBySession(sessionId)) block('pending_permission');
      if (operations.isUploading(sessionId)) block('active_upload');
      if (operations.isConfiguring(sessionId)) block('session_configuring');
      if (forks.usingSource(sessionId)) block('active_fork');
      try {
        terminals.assertSessionIdle(sessionId);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'TERMINAL_ACTIVE') throw error;
        block('active_terminal');
      }
      const binding = store.gitWorktrees.forSession(sessionId);
      if (
        store.gitWorktrees
          .pendingOperations()
          .some((op) => op.sessionId === sessionId || (binding && binding.id === op.worktreeId))
      )
        block('active_worktree');
      if (binding)
        result.push({
          kind: 'detach',
          code: 'worktree_binding',
          sessionId,
          referenceId: binding.id,
          label: binding.branch,
        });
      for (const projectId of store.projectSessionRefs.listProjectIdsBySession(sessionId)) {
        result.push({
          kind: 'detach',
          code: 'project_ref',
          sessionId,
          referenceId: projectId,
          label: store.get('projects', projectId).name,
        });
      }
      const path = store.workspaceLayout.readLocation();
      const current = path && workspaceSessionId(path) === sessionId ? path : null;
      const last = store.workspaceLayout.readLastSession() === sessionId;
      if (current || last)
        result.push({
          kind: 'detach',
          code: 'workspace_location',
          sessionId,
          revision: JSON.stringify([current, last]),
        });
      const promoted = store.sideChats.countPromotedChildren(sessionId);
      if (promoted)
        result.push({ kind: 'retain', code: 'side_chat_provenance', sessionId, count: promoted });
      const forkCount = store
        .list('sessions')
        .filter((s) => !s.creatingFork && s.fork?.sourceSessionId === sessionId).length;
      if (forkCount)
        result.push({ kind: 'retain', code: 'fork_provenance', sessionId, count: forkCount });
      return result;
    },
    detach(sessionId) {
      for (const projectId of store.projectSessionRefs.listProjectIdsBySession(sessionId))
        store.projectSessionRefs.detach(projectId, sessionId);
      store.workspaceLayout.clearSessionLocation(sessionId);
      store.gitWorktrees.unbind(sessionId);
    },
  };
  return createSessionDeletion({
    store,
    participants: [
      local,
      ...participants,
      createChannelDeletionParticipant(store),
      createTicketDeletionParticipant(store),
    ],
    children: store.sideChats.listChildSessionIds,
    validateRoot(id, parentId) {
      if (getPlatformCapabilities().os === 'other')
        throw new AppError('SESSION_DELETE_UNAVAILABLE', '当前平台尚不支持安全清理会话。', 409);
      const session = store.get('sessions', id);
      if (session.creatingFork)
        throw new AppError('FORK_NOT_READY', '分支仍在创建，请稍后重试。', 409, true);
      const side = store.sideChats.get(id);
      if (parentId) {
        const source = store.get('sessions', parentId);
        if (
          !side ||
          side.promoted ||
          side.parentSessionId !== parentId ||
          source.creatingFork ||
          store.sideChats.isHidden(parentId)
        )
          throw new AppError('NOT_FOUND', '侧聊或来源会话不存在。', 404);
        requireConsumerWorkspace(store, parentId, side.projectId);
        requireConsumerWorkspace(store, id, side.projectId);
      } else if (side && !side.promoted) {
        throw new AppError('SIDE_CHAT_DELETE_UNAVAILABLE', '请通过来源会话删除侧聊。', 409);
      }
    },
    async clean(id) {
      await terminals.disposeSession(id);
      await files.deleteSessionFiles(id);
    },
  });
}
