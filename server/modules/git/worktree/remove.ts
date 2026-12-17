/**
 * @file 编排工作树目录定位与安全删除（含会话解绑与分支联动）。
 * @implementation 严守租约互斥与崩溃安全顺序：先校验占用与脏状态，再原子解绑并清理记录，随后移除物理工作树与快照，分支删除固定使用安全 -d。
 * @updated 2026-12-16T17:10:00-08:00
 */
import {
  gitRemoveWorktreeRequest,
  type GitOverview,
  type GitRemoveWorktreeRequest,
  type GitRemoveWorktreeResponse,
  type GitSessionWorkspace,
} from '#shared/git/git-workbench.js';
import type { Project } from '#shared/types.js';
import { AppError, now } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import type { Store } from '#server/store.js';
import { gitError, LocalGit } from '../git-cli.js';
import {
  applyMergedBranchFlags,
  listGitWorktrees,
  readGitOverview,
  readGitStatus,
  readMergedLocalBranchInfo,
} from '../git-reader.js';
import { rm } from 'node:fs/promises';
import { openWorktreeRepository, pathExists, scratchPath, worktreePath } from './guards.js';
import type { WorktreeLeaseManager } from './lease-manager.js';
import type { WorktreeRecord } from './repository.js';
import type { WorktreeSnapshots } from './snapshots.js';

export interface WorktreeRemoveContext {
  readonly store: Store;
  readonly managed: string;
  readonly snapshots: WorktreeSnapshots;
  readonly leaseManager: WorktreeLeaseManager;
  readonly dependencies: {
    inUse(path: string): boolean;
    closeDirectory(path: string): Promise<void>;
  };
  exclusive<T>(git: LocalGit, path: string, work: () => Promise<T>): Promise<T>;
  owned(project: Project, id: string): WorktreeRecord;
  allArchived(row: WorktreeRecord): boolean;
  state(project: Project, row: WorktreeRecord): Promise<GitSessionWorkspace>;
  reclaim(project: Project, id: string, requestId: string): Promise<GitSessionWorkspace>;
}

async function mainWorktreeBranch(git: LocalGit): Promise<string | null> {
  const entries = await listGitWorktrees(git);
  return entries.find((entry) => entry.path === git.root)?.branch ?? null;
}

async function tryDeleteLocalBranch(
  source: LocalGit,
  branch: string,
): Promise<{ deletedBranch: string | null; branchDeleteError?: string }> {
  const mainBranch = await mainWorktreeBranch(source);
  if (mainBranch === branch) {
    return {
      deletedBranch: null,
      branchDeleteError: '该分支是项目主目录当前 HEAD，无法删除。',
    };
  }
  try {
    // 始终使用安全删除 -d，禁止因工作树 --force 自动升级为 -D 误删未合并提交。
    await source.run(['branch', '-d', '--', branch]);
    return { deletedBranch: branch };
  } catch (error) {
    const message =
      error instanceof AppError
        ? error.message
        : error instanceof Error
          ? error.message
          : '分支尚未合并或无法删除。';
    return { deletedBranch: null, branchDeleteError: message };
  }
}

async function isWorkingTreeDirty(path: string): Promise<boolean> {
  if (!(await pathExists(path))) return false;
  const git = await LocalGit.open(path).catch(() => undefined);
  if (!git) return false;
  const status = await readGitStatus(git, undefined, false);
  return status.files.length > 0;
}

export async function resolveWorktreeLocation(
  ctx: Pick<WorktreeRemoveContext, 'managed' | 'owned'>,
  project: Project,
  worktreeId: string,
  signal?: AbortSignal,
): Promise<string> {
  if (worktreeId === project.id) return project.path;
  if (worktreeId.startsWith('external-')) {
    const git = await LocalGit.open(project.path, signal);
    const entries = await listGitWorktrees(git, signal);
    const entry = entries.find(
      (item) => item.path !== git.root && 'external-' + fingerprint(item.path) === worktreeId,
    );
    if (!entry || entry.missing || !(await pathExists(entry.path)))
      throw gitError('WORKTREE_MISSING', '所选外部工作树不存在或已移除。', 404);
    return entry.path;
  }
  const row = ctx.owned(project, worktreeId);
  const target = worktreePath(ctx.managed, project, row);
  if (!(await pathExists(target)))
    throw gitError('WORKTREE_MISSING', '此工作树目录不存在或已回收。', 404);
  return target;
}

export async function removeWorktree(
  ctx: WorktreeRemoveContext,
  project: Project,
  worktreeId: string,
  rawInput: GitRemoveWorktreeRequest,
): Promise<GitRemoveWorktreeResponse> {
  const input = gitRemoveWorktreeRequest.parse(rawInput);
  if (worktreeId === project.id)
    throw gitError('WORKTREE_PROTECTED', '不能删除项目主工作树。', 400);

  if (worktreeId.startsWith('external-')) {
    const source = await LocalGit.open(project.path);
    const initialEntries = await listGitWorktrees(source);
    const initial = initialEntries.find(
      (item) => item.path !== source.root && 'external-' + fingerprint(item.path) === worktreeId,
    );
    if (!initial) throw gitError('WORKTREE_MISSING', '所选外部工作树不属于此项目。', 404);

    return ctx.exclusive(source, initial.path, async () => {
      const entries = await listGitWorktrees(source);
      const entry = entries.find(
        (item) => item.path !== source.root && 'external-' + fingerprint(item.path) === worktreeId,
      );
      if (!entry) throw gitError('WORKTREE_MISSING', '所选外部工作树不属于此项目。', 404);
      if (entry.locked)
        throw gitError('WORKTREE_LOCKED', '工作树已在 Git 中锁定，请先解锁后再删除。', 409);
      if (ctx.leaseManager.hasTerminalReservation(entry.path) || ctx.dependencies.inUse(entry.path))
        throw gitError('DIRECTORY_BUSY', '此工作目录有活动运行、审批或待处理消息。', 409);

      const branch = entry.branch;
      if (!input.force && !entry.missing && (await isWorkingTreeDirty(entry.path)))
        throw gitError(
          'WORKTREE_DIRTY',
          '工作树存在未提交改动或未跟踪文件，需要强制删除确认。',
          409,
        );

      await ctx.dependencies.closeDirectory(entry.path);
      if (!entry.missing && (await pathExists(entry.path))) {
        await source.run([
          'worktree',
          'remove',
          ...(input.force ? ['--force'] : []),
          '--',
          entry.path,
        ]);
      }
      await source.run(['worktree', 'prune']);

      const branchResult =
        input.deleteBranch && branch
          ? await tryDeleteLocalBranch(source, branch)
          : { deletedBranch: null };
      return {
        removedWorktreeId: worktreeId,
        action: 'removed',
        unboundSessionIds: [],
        ...branchResult,
      };
    });
  }

  if (!input.mode) throw gitError('INVALID_MODE', '托管工作树清理必须显式指定清理方式。', 400);

  const row = ctx.owned(project, worktreeId);
  if (input.mode === 'reclaim') {
    if (input.deleteBranch)
      throw gitError('INVALID_MODE', '快照回收模式不支持同时删除本地分支。', 400);
    const currentState = await ctx.state(project, row);
    if (currentState.state === 'snapshotted') {
      return {
        removedWorktreeId: row.id,
        action: 'reclaimed',
        unboundSessionIds: [],
        deletedBranch: null,
      };
    }
    if (!ctx.allArchived(row))
      throw gitError(
        'WORKTREE_SESSIONS_UNARCHIVED',
        '存在未归档的关联会话，请先归档会话或改用解除关联并删除。',
        409,
      );
    const reclaimSource = await openWorktreeRepository(project, row);
    const reclaimPath = worktreePath(ctx.managed, project, row);
    const reclaimEntry = (await listGitWorktrees(reclaimSource)).find(
      (item) => item.path === reclaimPath,
    );
    if (reclaimEntry?.locked)
      throw gitError('WORKTREE_LOCKED', '工作树已在 Git 中锁定，请先解锁后再回收。', 409);
    if (ctx.leaseManager.hasTerminalReservation(reclaimPath) || ctx.dependencies.inUse(reclaimPath))
      throw gitError('DIRECTORY_BUSY', '此工作目录有活动运行、审批或待处理消息。', 409);
    const workspace = await ctx.reclaim(project, row.id, input.requestId);
    if (workspace.state !== 'snapshotted') {
      switch (workspace.retained) {
        case 'ignored':
          throw gitError(
            'IGNORED_FILES',
            '工作树包含未标记为可重建的忽略文件，无法快照回收。',
            409,
          );
        case 'inUse':
          throw gitError('DIRECTORY_BUSY', '此工作目录有活动运行、审批或待处理消息。', 409);
        case 'changed':
          throw gitError('WORKTREE_CHANGED', '工作树在快照期间发生变更，请重试。', 409);
        default:
          throw gitError('SNAPSHOT_FAILED', '快照回收失败，工作目录已保留。', 409);
      }
    }
    return {
      removedWorktreeId: row.id,
      action: 'reclaimed',
      unboundSessionIds: [],
      deletedBranch: null,
    };
  }

  const source = await openWorktreeRepository(project, row);
  const targetPath = worktreePath(ctx.managed, project, row);

  return ctx.exclusive(source, targetPath, async () => {
    const current = ctx.owned(project, worktreeId);
    const entries = await listGitWorktrees(source);
    const listed = entries.find((item) => item.path === targetPath);
    if (listed?.locked)
      throw gitError('WORKTREE_LOCKED', '工作树已在 Git 中锁定，请先解锁后再删除。', 409);
    if (ctx.leaseManager.hasTerminalReservation(targetPath) || ctx.dependencies.inUse(targetPath))
      throw gitError('DIRECTORY_BUSY', '此工作目录有活动运行、审批或待处理消息。', 409);

    const existsOnDisk = await pathExists(targetPath);
    if (!input.force && existsOnDisk && (await isWorkingTreeDirty(targetPath)))
      throw gitError('WORKTREE_DIRTY', '工作树存在未提交改动或未跟踪文件，需要强制删除确认。', 409);

    const branch = listed ? listed.branch : current.branch;
    const snapshotId = current.snapshotId;
    const relocatedQuarantine =
      current.retained === 'relocated' && snapshotId
        ? scratchPath(ctx.managed, 'reclaim', snapshotId)
        : null;

    // 崩溃安全顺序：在单次 DB 事务内原子解绑会话并删除受管工作树记录，随后再清理物理目录与快照。
    const unboundSessionIds = ctx.store.transaction(() => {
      const sessionIds = ctx.store.gitWorktrees.sessions(current.id);
      for (const sessionId of sessionIds) {
        ctx.store.gitWorktrees.unbind(sessionId);
        ctx.store.update('sessions', sessionId, {
          sdkSessionId: null,
          sdkConfigKey: undefined,
          sdkCostTotal: undefined,
          updatedAt: now(),
        });
        ctx.store.event('session-' + sessionId, sessionId, 'session.worktree_changed', {
          worktreeId: null,
          previousWorktreeId: current.id,
          reason: 'worktree_removed',
        });
      }
      ctx.store.gitWorktrees.deleteWorktree(current.id);
      return sessionIds;
    });

    await ctx.dependencies.closeDirectory(targetPath);
    if (existsOnDisk) {
      await source.run([
        'worktree',
        'remove',
        ...(input.force ? ['--force'] : []),
        '--',
        targetPath,
      ]);
    }
    if (relocatedQuarantine && (await pathExists(relocatedQuarantine))) {
      await source
        .run(['worktree', 'remove', '--force', '--', relocatedQuarantine])
        .catch(async () => {
          await rm(relocatedQuarantine, { recursive: true, force: true }).catch(() => {});
        });
    }
    await source.run(['worktree', 'prune']);
    if (snapshotId) {
      await ctx.snapshots.remove(snapshotId).catch(() => {});
      await source
        .run(['update-ref', '-d', 'refs/atelier/snapshots/' + snapshotId])
        .catch(() => {});
    }

    const branchResult =
      input.deleteBranch && branch
        ? await tryDeleteLocalBranch(source, branch)
        : { deletedBranch: null };

    return {
      removedWorktreeId: current.id,
      action: 'removed',
      unboundSessionIds,
      ...branchResult,
    };
  });
}

export async function readManagedGitOverview(
  ctx: Pick<WorktreeRemoveContext, 'store' | 'leaseManager' | 'allArchived' | 'state'>,
  project: Project,
  git: LocalGit,
  signal?: AbortSignal,
): Promise<GitOverview> {
  const [overview, mergedInfo] = await Promise.all([
    readGitOverview(git, project.id, signal),
    readMergedLocalBranchInfo(git, signal),
  ]);
  applyMergedBranchFlags(overview.branches, mergedInfo);
  const mergedBranches = mergedInfo.merged;
  for (const row of ctx.store.gitWorktrees.byProject(project.id)) {
    if (row.mode !== 'linked') continue;
    const state = await ctx.state(project, row);
    const listed = overview.worktrees.find((entry) => entry.path === state.path);
    const sessionIds = ctx.store.gitWorktrees.sessions(row.id);
    const unarchivedSessionCount = sessionIds.filter(
      (id) => ctx.store.get('sessions', id).status !== 'archived',
    ).length;
    const allSessionsArchived = sessionIds.length > 0 && unarchivedSessionCount === 0;
    const branch = listed ? listed.branch : state.branch;
    overview.worktrees = overview.worktrees.filter((entry) => entry.path !== state.path);
    overview.worktrees.push({
      ...state,
      branch,
      head: listed?.head ?? null,
      locked: listed?.locked ?? false,
      scope: 'managed',
      canReclaim:
        state.state === 'ready' &&
        !listed?.locked &&
        allSessionsArchived &&
        !ctx.leaseManager.hasTerminalReservation(state.path),
      sessionCount: sessionIds.length,
      unarchivedSessionCount,
      allSessionsArchived,
      branchMerged: branch ? mergedBranches.has(branch) : false,
    });
    if (listed)
      for (const item of overview.branches)
        if (item.worktreeId === listed.id) item.worktreeId = row.id;
  }
  return overview;
}
