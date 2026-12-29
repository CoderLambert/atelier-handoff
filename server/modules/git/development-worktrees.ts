/**
 * @file 绑定开发会话与实际 Git 工作目录。
 * @implementation 协调工作树创建、切换、查询与写租约预留，将路径守卫和回收/恢复流程委托给独立子模块。
 * @updated 2026-12-17T23:16:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  DevelopmentCreate,
  DevelopmentPreview,
  GitDevelopmentPreview,
  GitOverview,
  GitSessionWorkspace,
  GitRestoreRequest,
  GitRemoveWorktreeRequest,
  GitRetentionReason,
} from '#shared/git/git-workbench.js';
import { emptyDraft, type Project, type Run, type Session } from '#shared/types.js';
import { AppError, now } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import type { RunScope } from '#shared/run/scope.js';
import type { Store } from '#server/store.js';
import { fileIdentity, gitError, LocalGit, type GitOpenOptions } from './git-cli.js';
import { readGitStatus } from './git-reader.js';
import {
  resolveWorkspaceTarget,
  sessionWorkspaceTarget,
  type TerminalWorkspaceReservation,
} from './session-workspace.js';
export type { TerminalWorkspaceReservation } from './session-workspace.js';
import { sideChatForWorktree } from './side-chat-worktree.js';
import { WorktreeSnapshots } from './worktree/snapshots.js';
import { directoriesOverlap, WorktreeLeaseManager } from './worktree/lease-manager.js';
import type { WorktreeOperation, WorktreeRecord } from './worktree/repository.js';
import {
  assertIdleGit,
  checkWorktreeCheckout,
  buildWorktreeRecord,
  previewWorktreePath,
  needsRestoreBranch,
  openWorktreeRepository,
  pathExists,
  retentionReason,
  scratchPath,
  worktreePath,
} from './worktree/guards.js';
import {
  createDetachedTicketWorkspace,
  reclaimWorktree,
  recoverWorktrees,
  restoreWorktree,
  type WorktreeLifecycleContext,
} from './worktree/lifecycle.js';
import { resolveManagedWorktreeRoot } from './worktree/managed-root.js';
import {
  readManagedGitOverview,
  removeWorktree,
  resolveWorktreeLocation,
} from './worktree/remove.js';

export { assertIdleGit, directoriesOverlap, pathExists };

interface WorktreeDependencies {
  inUse(path: string): boolean;
  closeDirectory(path: string): Promise<void>;
  released(): void;
}

type AsyncWork<T> = () => Promise<T>;
type GitWrite<T> = (git: LocalGit) => Promise<T>;

export class DevelopmentWorktrees {
  private readonly defaultManaged: string;
  private readonly snapshots: WorktreeSnapshots;
  readonly leaseManager = new WorktreeLeaseManager();
  constructor(
    private readonly store: Store,
    directory: string,
    private readonly dependencies: WorktreeDependencies,
  ) {
    this.defaultManaged = join(directory, 'worktrees');
    this.snapshots = new WorktreeSnapshots(directory);
  }
  get managed() {
    return resolveManagedWorktreeRoot(this.store, this.defaultManaged);
  }
  private get records() {
    return this.store.gitWorktrees;
  }
  private path(project: Project, row: WorktreeRecord) {
    return worktreePath(this.managed, project, row);
  }
  private lifecycleContext(): WorktreeLifecycleContext {
    return {
      store: this.store,
      managed: this.managed,
      snapshots: this.snapshots,
      leaseManager: this.leaseManager,
      dependencies: this.dependencies,
      runIdempotentWorktreeOp: (options) => this.runIdempotentWorktreeOp(options),
      checkManaged: (path) => this.checkManaged(path),
      owned: (project, id) => this.owned(project, id),
      allArchived: (row) => this.allArchived(row),
      state: (project, row) => this.state(project, row),
      finish: (row, operation) => this.finish(row, operation),
      fail: (row, operation, error, reason) => this.fail(row, operation, error, reason),
      completeCreate: (project, row, operation) => this.completeCreate(project, row, operation),
    };
  }
  private target(session: Session, scope?: RunScope) {
    return sessionWorkspaceTarget(this.store, this.managed, session.id, scope);
  }
  directory(session: Session, scope?: RunScope) {
    return this.target(session, scope).path;
  }

  /** Retain a directory without occupying the short-lived Git write lease. */
  reserveTerminalWorkspace(
    session: Session,
    expectedWorkspaceId: string | null,
    scope?: RunScope,
  ): TerminalWorkspaceReservation {
    const { scope: verified, project, row, path } = this.target(session, scope);
    const workspaceId = row?.id ?? null;
    if (workspaceId !== expectedWorkspaceId)
      throw gitError('WORKTREE_CHANGED', '会话工作目录已变化，请重新打开终端。');
    const reservation = this.leaseManager.reserveTerminal(path);
    let directoryIdentity: string | undefined;
    const assertSpawnAllowed = () => {
      if (!reservation.isActive() || this.directory(session, verified) !== path)
        throw gitError('WORKTREE_CHANGED', '终端的工作目录预留已失效。');
      this.assertUnlocked(path);
    };
    return {
      projectId: project.id,
      sessionId: session.id,
      workspaceId,
      path,
      assertSpawnAllowed,
      release: reservation.release,
      resolve: async () => {
        try {
          assertSpawnAllowed();
          const resolved = await this.resolveSession(session, verified);
          const identity = await fileIdentity(resolved);
          assertSpawnAllowed();
          if (resolved !== path || (directoryIdentity && directoryIdentity !== identity))
            throw gitError('WORKTREE_CHANGED', '终端的工作目录已变化。');
          directoryIdentity = identity;
          return resolved;
        } catch (error) {
          reservation.release();
          throw error;
        }
      },
    };
  }

  assertUnlocked(path: string) {
    this.leaseManager.assertUnlocked(path);
  }
  activeWriteSummary(scope?: Parameters<WorktreeLeaseManager['activeWriteSummary']>[0]) {
    return this.leaseManager.activeWriteSummary(scope);
  }
  private exclusive<T>(g: LocalGit, p: string, fn: AsyncWork<T>, pid?: string, own?: string) {
    const id = pid ?? this.store.list('projects').find((it) => directoriesOverlap(p, it.path))?.id;
    return this.leaseManager.runExclusive(
      g.repositoryId,
      p,
      fn,
      () => this.dependencies.released(),
      id,
      own,
    );
  }
  private async runIdempotentWorktreeOp<T>(options: {
    projectId: string;
    requestId: string;
    requestHash: string;
    allowFailedReplay?: boolean;
    onReplay: (prior: WorktreeOperation) => Promise<T> | T;
    prepareTarget: () => Promise<{ git: LocalGit; path: string }>;
    execute: (target: { git: LocalGit; path: string }) => Promise<T>;
  }): Promise<T> {
    const checkReplay = () => {
      const prior = this.records.operation(options.requestId);
      if (!prior) return undefined;
      if (
        !options.allowFailedReplay ||
        prior.requestHash !== options.requestHash ||
        prior.state === 'pending'
      ) {
        this.result(prior, options.requestHash);
      }
      return prior;
    };
    const initial = checkReplay();
    if (initial) return options.onReplay(initial);
    const target = await options.prepareTarget();
    return this.exclusive(
      target.git,
      target.path,
      async () => {
        const repeated = checkReplay();
        if (repeated) return options.onReplay(repeated);
        return options.execute(target);
      },
      options.projectId,
    );
  }
  private async checkManaged(path: string) {
    if (this.store.list('projects').some((project) => directoriesOverlap(path, project.path)))
      throw gitError('DIRECTORY_OVERLAP', '受管工作树位置与已授权项目目录重叠。');
    await mkdir(this.managed, { recursive: true, mode: 0o700 });
    await fileIdentity(this.managed);
  }
  private async state(project: Project, row: WorktreeRecord): Promise<GitSessionWorkspace> {
    const path = this.path(project, row);
    const common = {
      id: row.id,
      path,
      branch: row.branch,
      mode: row.mode,
      ...(row.retained ? { retained: row.retained } : {}),
    };
    if (this.leaseManager.isPathBusy(path)) return { ...common, state: 'busy' };
    if (row.retained === 'relocated' && row.snapshotId) {
      const retainedPath = scratchPath(this.managed, 'reclaim', row.snapshotId);
      if (await pathExists(retainedPath)) return { ...common, state: 'changed', retainedPath };
    }
    if (!(await pathExists(path))) {
      if (!row.snapshotId) return { ...common, state: 'missing' };
      const saved = this.records.operation(row.snapshotId);
      const needsBranch = saved
        ? await openWorktreeRepository(project, row)
            .then((git) => needsRestoreBranch(git, saved.branch, saved.oid))
            .catch(() => false)
        : false;
      return { ...common, state: 'snapshotted', ...(needsBranch ? { needsBranch } : {}) };
    }
    if (!row.directoryIdentity) return { ...common, state: 'changed' };
    try {
      await checkWorktreeCheckout(row, path);
      return { ...common, state: 'ready' };
    } catch {
      return { ...common, state: 'changed' };
    }
  }
  async sessionWorkspace(session: Session, scope?: RunScope) {
    if (!this.records.forSession(session.id)) return undefined;
    const { project, row } = this.target(session, scope);
    return row ? this.state(project, row) : undefined;
  }
  async resolveSession(session: Session, scope?: RunScope) {
    const target = this.target(session, scope);
    this.assertUnlocked(target.path);
    const path = await resolveWorkspaceTarget(target);
    if (this.directory(session, target.scope) !== target.path)
      throw gitError('WORKTREE_CHANGED', '会话工作目录已变化，请重新选择。');
    this.assertUnlocked(target.path);
    return path;
  }
  async verifyRun(run: Run) {
    if (!run.workspacePath) return;
    const session = this.store.get('sessions', run.sessionId);
    if (!run.runScope && this.target(session).scope.projectId !== run.projectId)
      throw gitError('WORKTREE_CHANGED', '本轮工作区归属已变化，请重新发送。');
    const path = await this.resolveSession(session, run.runScope);
    if (path !== run.workspacePath)
      throw gitError('WORKTREE_CHANGED', '本轮工作树已变化，请重新发送。');
  }

  overview(project: Project, git: LocalGit, signal?: AbortSignal): Promise<GitOverview> {
    return readManagedGitOverview(this.lifecycleContext(), project, git, signal);
  }
  async checkout(project: Project, id: string, signal?: AbortSignal, openOptions?: GitOpenOptions) {
    if (id === project.id)
      return { git: await LocalGit.open(project.path, signal, openOptions), rebuildable: [] };
    const row = this.records.byId(id);
    if (row?.projectId !== project.id || row.mode !== 'linked')
      throw gitError('WORKTREE_MISSING', '所选工作树不属于此项目。', 404);
    const path = this.path(project, row);
    this.assertUnlocked(path);
    if (!row.directoryIdentity || !(await pathExists(path)))
      throw gitError('WORKTREE_MISSING', '此工作树当前不可用。', 404);
    return {
      git: (await checkWorktreeCheckout(row, path, signal, openOptions)).git,
      rebuildable: row.rebuildable,
    };
  }
  async writeCheckout<T>(project: Project, id: string, write: GitWrite<T>, owner?: string) {
    const { git } = await this.checkout(project, id, undefined, { bypassCache: true });
    const run = async () => {
      if (this.dependencies.inUse(git.root))
        throw gitError('DIRECTORY_BUSY', '此工作目录有活动运行、审批或待处理消息。');
      return write(git);
    };
    return this.exclusive(git, git.root, run, project.id, owner);
  }
  private async previewFor(
    project: Project,
    git: LocalGit,
    input: DevelopmentPreview,
  ): Promise<GitDevelopmentPreview> {
    await git.checkNewBranch(input.branch);
    const source =
      input.base.kind === 'head' && input.sourceWorktreeId && input.sourceWorktreeId !== project.id
        ? (await this.checkout(project, input.sourceWorktreeId)).git
        : git;
    if (source.repositoryId !== git.repositoryId)
      throw gitError('WORKTREE_CHANGED', '来源工作树不属于当前仓库。');
    const oid = await source.startPoint(input.base);
    const path = previewWorktreePath(this.managed, project, input);
    if (input.mode === 'linked') {
      await this.checkManaged(path);
      if (await pathExists(path)) throw gitError('DESTINATION_EXISTS', '目标工作树目录已存在。');
    } else {
      if (this.dependencies.inUse(path))
        throw gitError('DIRECTORY_BUSY', '原目录有活动运行、审批或待处理消息。');
      await assertIdleGit(git);
      if ((await readGitStatus(git, undefined, false)).files.length)
        throw gitError('DIRECTORY_DIRTY', '原目录必须没有暂存、未暂存或未跟踪的文件。');
    }
    return { path, oid, branch: input.branch };
  }

  createTicketWorkspace(
    project: Project,
    input: Parameters<typeof createDetachedTicketWorkspace>[2],
  ) {
    return createDetachedTicketWorkspace(this.lifecycleContext(), project, input);
  }
  async preview(project: Project, input: DevelopmentPreview) {
    const path = previewWorktreePath(this.managed, project, input);
    this.assertUnlocked(path);
    return this.previewFor(project, await LocalGit.open(project.path), input);
  }
  private result(prior: WorktreeOperation | undefined, requestHash: string) {
    if (!prior) return undefined;
    if (prior.requestHash !== requestHash)
      throw gitError('OPERATION_CONFLICT', '请求编号已用于另一项 Git 操作。');
    if (prior.state === 'pending') throw gitError('DIRECTORY_BUSY', 'Git 操作正在处理。');
    if (prior.state === 'failed')
      throw gitError('OPERATION_FAILED', '先前的 Git 操作未完成。请检查工作树后重新发起。');
    return prior;
  }
  private finishCreate(
    project: Project,
    row: WorktreeRecord,
    operation: WorktreeOperation,
    identity: string,
    admin: string,
  ) {
    if (!operation.sessionId) throw gitError('OPERATION_FAILED', '开发会话记录缺少编号。');
    const sessionId = operation.sessionId;
    const attach = operation.requestHash.startsWith('side-chat:');
    return this.store.transaction(() => {
      const session: Session = attach
        ? sideChatForWorktree(this.store, project, sessionId, row.mode)
        : {
            id: sessionId,
            projectId: project.id,
            title: row.branch,
            status: 'active',
            sdkSessionId: null,
            createdAt: operation.createdAt,
            updatedAt: now(),
            draft: { ...emptyDraft(), mode: 'edit', executionPreference: 'project-v1' },
          };
      this.records.saveWorktree({
        ...row,
        retained: null,
        directoryIdentity: identity,
        adminIdentity: admin,
      });
      if (!attach && this.store.list('sessions').some(({ id }) => id === sessionId))
        throw gitError('OPERATION_CONFLICT', '会话编号已被占用。');
      const result = attach
        ? this.store.update('sessions', sessionId, {
            sdkSessionId: null,
            sdkConfigKey: undefined,
            sdkCostTotal: undefined,
            updatedAt: now(),
          })
        : this.store.put('sessions', session);
      if (!attach) this.store.projectSessionRefs.attach(project.id, sessionId, session.createdAt);
      this.records.bind(sessionId, row.id);
      this.records.saveOperation({ ...operation, state: 'completed', finishedAt: now() });
      this.store.event(
        'session-' + sessionId,
        sessionId,
        attach ? 'session.worktree_changed' : 'session.created',
        {
          worktreeId: row.id,
        },
      );
      return result;
    });
  }
  private async completeCreate(
    project: Project,
    row: WorktreeRecord,
    operation: WorktreeOperation,
  ) {
    const { git, entry, identity, admin } = await checkWorktreeCheckout(
      row,
      this.path(project, row),
      undefined,
      { bypassCache: true },
    );
    if (entry.head !== operation.oid || (await readGitStatus(git, undefined, false)).files.length)
      throw gitError('WORKTREE_CHANGED', '新检出与预览基线不一致。');
    return this.finishCreate(project, row, operation, identity, admin);
  }
  async create(project: Project, input: DevelopmentCreate, sideChatId?: string) {
    const requestHash = sideChatId
      ? 'side-chat:' + fingerprint(JSON.stringify([project.id, sideChatId, input]))
      : fingerprint(JSON.stringify([project.id, 'create', input]));
    return this.runIdempotentWorktreeOp({
      projectId: project.id,
      requestId: input.requestId,
      requestHash,
      onReplay: (replay) => {
        if (!replay.sessionId) throw gitError('OPERATION_FAILED', '开发会话记录缺少编号。');
        if (sideChatId)
          this.target(this.store.get('sessions', sideChatId), {
            kind: 'workspace',
            projectId: project.id,
            worktreeId: replay.worktreeId,
          });
        return this.store.get('sessions', replay.sessionId);
      },
      prepareTarget: async () => {
        if (sideChatId) sideChatForWorktree(this.store, project, sideChatId, input.mode);
        return {
          git: await LocalGit.open(project.path, undefined, { bypassCache: true }),
          path: previewWorktreePath(this.managed, project, input),
        };
      },
      execute: async ({ git }) => {
        const preview = await this.previewFor(project, git, input);
        if (preview.oid !== input.expectedOid)
          throw gitError('BASE_CHANGED', '基线已变化，请重新预览后创建。');
        const row = buildWorktreeRecord(project.id, git.repositoryId, input);
        const operation: WorktreeOperation = {
          id: row.id,
          worktreeId: row.id,
          requestHash,
          kind: 'create',
          state: 'pending',
          sessionId: sideChatId ?? randomUUID(),
          branch: row.branch,
          oid: preview.oid,
          createdAt: now(),
          finishedAt: null,
          scratchIdentity: null,
          error: null,
        };
        if (sideChatId) sideChatForWorktree(this.store, project, sideChatId, input.mode);
        this.store.transaction(() => {
          this.records.saveWorktree(row);
          this.records.saveOperation(operation);
        });
        try {
          if (input.mode === 'linked')
            await git.run(['worktree', 'add', '-b', input.branch, '--', preview.path, preview.oid]);
          else {
            await this.dependencies.closeDirectory(preview.path);
            await git.run([
              'switch',
              '--no-guess',
              '--no-overwrite-ignore',
              '-c',
              input.branch,
              preview.oid,
            ]);
          }
          return await this.completeCreate(project, row, operation);
        } catch (error) {
          // Git may already have created part of the checkout. Keep its files and branch.
          this.fail(row, operation, error);
          throw error;
        }
      },
    });
  }
  private owned(project: Project, id: string) {
    const row = this.records.byId(id);
    if (row?.projectId !== project.id || row.mode !== 'linked')
      throw gitError('WORKTREE_MISSING', '所选工作树不属于此项目。', 404);
    return row;
  }
  private allArchived(row: WorktreeRecord) {
    const ids = this.records.sessions(row.id);
    return (
      ids.length > 0 && ids.every((id) => this.store.get('sessions', id).status === 'archived')
    );
  }
  private notifySessions(worktreeId: string, except?: string | null) {
    for (const sessionId of this.records.sessions(worktreeId))
      if (sessionId !== except)
        this.store.event('session-' + sessionId, sessionId, 'session.worktree_changed', {
          worktreeId,
        });
  }
  private finish(row: WorktreeRecord, operation: WorktreeOperation) {
    this.records.saveWorktree(row);
    this.records.saveOperation({ ...operation, state: 'completed', finishedAt: now() });
    this.notifySessions(row.id, operation.sessionId);
  }
  private fail(
    row: WorktreeRecord,
    operation: WorktreeOperation,
    error: unknown,
    reason: GitRetentionReason = 'interrupted',
  ) {
    this.store.transaction(() => {
      this.records.saveWorktree({ ...row, retained: reason });
      this.records.saveOperation({
        ...operation,
        state: 'failed',
        finishedAt: now(),
        error: error instanceof AppError ? error.code : 'GIT_OPERATION_FAILED',
      });
      this.notifySessions(row.id);
    });
  }
  async archive(session: Session, scope?: RunScope) {
    const row = this.records.forSession(session.id);
    if (row?.mode !== 'linked' || !this.allArchived(row))
      return this.sessionWorkspace(session, scope);
    const { project } = this.target(session, scope);
    const workspace = await this.state(project, row);
    if (workspace.state !== 'ready') return workspace;
    try {
      return await this.reclaim(project, row.id, randomUUID());
    } catch (error) {
      // The archive is already committed. A race or filesystem error must retain the checkout.
      const current = this.records.byId(row.id);
      if (
        current?.directoryIdentity === row.directoryIdentity &&
        !current.retained &&
        !this.records.pendingOperations().some((operation) => operation.worktreeId === row.id)
      )
        this.records.saveWorktree({ ...current, retained: retentionReason(error) });
      return this.sessionWorkspace(session, scope);
    }
  }
  async markRebuildable(project: Project, id: string, path: string, mark: boolean) {
    const row = this.owned(project, id);
    const source = await openWorktreeRepository(project, row);
    const targetPath = this.path(project, row);
    const run = async () => {
      const { git } = await checkWorktreeCheckout(row, targetPath);
      if (mark && !(await readGitStatus(git)).ignored.includes(path))
        throw gitError('FILE_CHANGED', '此路径当前不在 Git 忽略文件列表中。');
      const rebuildable = mark
        ? [...new Set([...row.rebuildable, path])]
        : row.rebuildable.filter((entry) => entry !== path);
      this.records.saveWorktree({ ...row, rebuildable });
      return { rebuildable };
    };
    return this.exclusive(source, targetPath, run, project.id);
  }

  reclaim(project: Project, id: string, requestId: string) {
    return reclaimWorktree(this.lifecycleContext(), project, id, requestId);
  }
  restore(session: Session, input: GitRestoreRequest, scope?: RunScope) {
    return restoreWorktree(
      this.lifecycleContext(),
      session,
      input,
      this.target(session, scope).scope,
    );
  }
  resolveLocation(project: Project, worktreeId: string, signal?: AbortSignal) {
    return resolveWorktreeLocation(
      { managed: this.managed, owned: (p, id) => this.owned(p, id) },
      project,
      worktreeId,
      signal,
    );
  }
  remove(project: Project, worktreeId: string, input: GitRemoveWorktreeRequest) {
    return removeWorktree(
      {
        ...this.lifecycleContext(),
        exclusive: (git, path, work) => this.exclusive(git, path, work, project.id),
        reclaim: (p, id, reqId) => this.reclaim(p, id, reqId),
      },
      project,
      worktreeId,
      input,
    );
  }
  recover() {
    return recoverWorktrees(this.lifecycleContext());
  }
}
