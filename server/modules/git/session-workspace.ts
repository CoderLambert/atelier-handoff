/**
 * @file 解析会话的工作树和终端目标。
 * @implementation 核对现行项目引用、精确工作树绑定和检出身份后返回目录，不回退到其他工作区。
 * @updated 2026-11-30T18:22:00+08:00
 */
import type { RunScope } from '../../../shared/run-scope.js';
import { AppError } from '../../../shared/errors.js';
import { resolveProjectPath } from '../../infra/attachments/files.js';
import type { Store } from '../../store.js';
import { requireConsumerWorkspace } from '../runs/consumer-scope.js';
import { gitError } from './git-cli.js';
import { checkWorktreeCheckout, pathExists, worktreePath } from './worktree/guards.js';

export interface TerminalWorkspaceReservation {
  readonly projectId: string;
  readonly sessionId: string;
  readonly workspaceId: string | null;
  readonly path: string;
  resolve(): Promise<string>;
  assertSpawnAllowed(): void;
  release(): void;
}

export function sessionWorkspaceTarget(
  store: Store,
  managed: string,
  sessionId: string,
  expected?: RunScope,
) {
  if (
    !expected &&
    !store.sideChats.isHidden(sessionId) &&
    store.projectSessionRefs.listProjectIdsBySession(sessionId).length > 1
  )
    throw new AppError('RUN_SCOPE_MISMATCH', '会话不再关联所选工作区，请重新选择。', 409);
  if (expected?.kind === 'workspace_free')
    throw gitError('WORKTREE_MISSING', '无项目会话没有工作目录。', 404);
  const scope = requireConsumerWorkspace(store, sessionId, expected?.projectId);
  const side = store.sideChats.get(sessionId);
  if (side && !side.promoted)
    requireConsumerWorkspace(store, side.parentSessionId, scope.projectId);
  const row = store.gitWorktrees.forSession(sessionId);
  if (
    (expected && (expected.worktreeId ?? null) !== (scope.worktreeId ?? null)) ||
    (row?.id ?? null) !== (scope.worktreeId ?? null) ||
    (row && row.projectId !== scope.projectId)
  )
    throw gitError('WORKTREE_CHANGED', '会话工作目录已变化，请重新选择。');
  const project = store.get('projects', scope.projectId);
  return { scope, project, row, path: row ? worktreePath(managed, project, row) : project.path };
}

export async function resolveWorkspaceTarget({
  row,
  path,
}: ReturnType<typeof sessionWorkspaceTarget>) {
  if (!row) return resolveProjectPath(path, '', { directory: true });
  if (!(await pathExists(path)))
    throw gitError('WORKTREE_MISSING', '工作树缺失。请先恢复，或在系统 Git 中检查目录。');
  if (!row.directoryIdentity) throw gitError('WORKTREE_CHANGED', '工作树尚未核对。');
  try {
    await checkWorktreeCheckout(row, path);
  } catch (error) {
    if (error instanceof AppError && error.code === 'GIT_UNAVAILABLE') throw error;
    throw gitError('WORKTREE_CHANGED', '工作树位置、仓库身份或分支已变化。');
  }
  return path;
}
