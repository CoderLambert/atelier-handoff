/**
 * @file 承接开发工作树的预览校验、创建执行与落库收尾流程。
 * @implementation 从 DevelopmentWorktrees 拆分出独立的创建与预览管线，保持工作树幂等操作、基线校验与事务绑定语义不变。
 * @updated 2026-12-29T01:40:00-08:00
 */
import { randomUUID } from 'node:crypto';
import type {
  DevelopmentCreate,
  DevelopmentPreview,
  GitDevelopmentPreview,
  GitRetentionReason,
} from '#shared/git/git-workbench.js';
import { emptyDraft, type Project, type Session } from '#shared/types.js';
import { now } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import type { RunScope } from '#shared/run/scope.js';
import type { Store } from '#server/store.js';
import { gitError, LocalGit, type GitOpenOptions } from '../git-cli.js';
import { readGitStatus } from '../git-reader.js';
import { sideChatForWorktree } from '../side-chat-worktree.js';
import type { WorktreeOperation, WorktreeRecord } from './repository.js';
import {
  assertIdleGit,
  buildWorktreeRecord,
  checkWorktreeCheckout,
  pathExists,
  previewWorktreePath,
  worktreePath,
} from './guards.js';

export interface WorktreeCreateContext {
  store: Store;
  managed: string;
  dependencies: {
    inUse(path: string): boolean;
    closeDirectory(path: string): Promise<void>;
  };
  checkout(
    project: Project,
    id: string,
    signal?: AbortSignal,
    openOptions?: GitOpenOptions,
  ): Promise<{ git: LocalGit; rebuildable: string[] }>;
  checkManaged(path: string): Promise<void>;
  target(session: Session, scope?: RunScope): unknown;
  fail(
    row: WorktreeRecord,
    operation: WorktreeOperation,
    error: unknown,
    reason?: GitRetentionReason,
  ): void;
  runIdempotentWorktreeOp<T>(options: {
    projectId: string;
    requestId: string;
    requestHash: string;
    allowFailedReplay?: boolean;
    onReplay: (prior: WorktreeOperation) => Promise<T> | T;
    prepareTarget: () => Promise<{ git: LocalGit; path: string }>;
    execute: (target: { git: LocalGit; path: string }) => Promise<T>;
  }): Promise<T>;
}

export async function previewDevelopmentWorktree(
  ctx: WorktreeCreateContext,
  project: Project,
  git: LocalGit,
  input: DevelopmentPreview,
): Promise<GitDevelopmentPreview> {
  await git.checkNewBranch(input.branch);
  const source =
    input.base.kind === 'head' && input.sourceWorktreeId && input.sourceWorktreeId !== project.id
      ? (await ctx.checkout(project, input.sourceWorktreeId)).git
      : git;
  if (source.repositoryId !== git.repositoryId)
    throw gitError('WORKTREE_CHANGED', '来源工作树不属于当前仓库。');
  const oid = await source.startPoint(input.base);
  const path = previewWorktreePath(ctx.managed, project, input);
  if (input.mode === 'linked') {
    await ctx.checkManaged(path);
    if (await pathExists(path)) throw gitError('DESTINATION_EXISTS', '目标工作树目录已存在。');
  } else {
    if (ctx.dependencies.inUse(path))
      throw gitError('DIRECTORY_BUSY', '原目录有活动运行、审批或待处理消息。');
    await assertIdleGit(git);
    if ((await readGitStatus(git, undefined, false)).files.length)
      throw gitError('DIRECTORY_DIRTY', '原目录必须没有暂存、未暂存或未跟踪的文件。');
  }
  return { path, oid, branch: input.branch };
}

function finishWorktreeCreate(
  ctx: WorktreeCreateContext,
  project: Project,
  row: WorktreeRecord,
  operation: WorktreeOperation,
  identity: string,
  admin: string,
) {
  if (!operation.sessionId) throw gitError('OPERATION_FAILED', '开发会话记录缺少编号。');
  const sessionId = operation.sessionId;
  const attach = operation.requestHash.startsWith('side-chat:');
  const records = ctx.store.gitWorktrees;
  return ctx.store.transaction(() => {
    const session: Session = attach
      ? sideChatForWorktree(ctx.store, project, sessionId, row.mode)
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
    records.saveWorktree({
      ...row,
      retained: null,
      directoryIdentity: identity,
      adminIdentity: admin,
    });
    if (!attach && ctx.store.list('sessions').some(({ id }) => id === sessionId))
      throw gitError('OPERATION_CONFLICT', '会话编号已被占用。');
    const result = attach
      ? ctx.store.update('sessions', sessionId, {
          sdkSessionId: null,
          sdkConfigKey: undefined,
          sdkCostTotal: undefined,
          updatedAt: now(),
        })
      : ctx.store.put('sessions', session);
    if (!attach) ctx.store.projectSessionRefs.attach(project.id, sessionId, session.createdAt);
    records.bind(sessionId, row.id);
    records.saveOperation({ ...operation, state: 'completed', finishedAt: now() });
    ctx.store.event(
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

export async function completeWorktreeCreate(
  ctx: WorktreeCreateContext,
  project: Project,
  row: WorktreeRecord,
  operation: WorktreeOperation,
) {
  const { git, entry, identity, admin } = await checkWorktreeCheckout(
    row,
    worktreePath(ctx.managed, project, row),
    undefined,
    { bypassCache: true },
  );
  if (entry.head !== operation.oid || (await readGitStatus(git, undefined, false)).files.length)
    throw gitError('WORKTREE_CHANGED', '新检出与预览基线不一致。');
  return finishWorktreeCreate(ctx, project, row, operation, identity, admin);
}

export async function createDevelopmentWorktree(
  ctx: WorktreeCreateContext,
  project: Project,
  input: DevelopmentCreate,
  sideChatId?: string,
) {
  const requestHash = sideChatId
    ? 'side-chat:' + fingerprint(JSON.stringify([project.id, sideChatId, input]))
    : fingerprint(JSON.stringify([project.id, 'create', input]));
  const records = ctx.store.gitWorktrees;
  return ctx.runIdempotentWorktreeOp({
    projectId: project.id,
    requestId: input.requestId,
    requestHash,
    onReplay: (replay) => {
      if (!replay.sessionId) throw gitError('OPERATION_FAILED', '开发会话记录缺少编号。');
      if (sideChatId)
        ctx.target(ctx.store.get('sessions', sideChatId), {
          kind: 'workspace',
          projectId: project.id,
          worktreeId: replay.worktreeId,
        });
      return ctx.store.get('sessions', replay.sessionId);
    },
    prepareTarget: async () => {
      if (sideChatId) sideChatForWorktree(ctx.store, project, sideChatId, input.mode);
      return {
        git: await LocalGit.open(project.path, undefined, { bypassCache: true }),
        path: previewWorktreePath(ctx.managed, project, input),
      };
    },
    execute: async ({ git }) => {
      const preview = await previewDevelopmentWorktree(ctx, project, git, input);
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
      if (sideChatId) sideChatForWorktree(ctx.store, project, sideChatId, input.mode);
      ctx.store.transaction(() => {
        records.saveWorktree(row);
        records.saveOperation(operation);
      });
      try {
        if (input.mode === 'linked')
          await git.run(['worktree', 'add', '-b', input.branch, '--', preview.path, preview.oid]);
        else {
          await ctx.dependencies.closeDirectory(preview.path);
          await git.run([
            'switch',
            '--no-guess',
            '--no-overwrite-ignore',
            '-c',
            input.branch,
            preview.oid,
          ]);
        }
        return await completeWorktreeCreate(ctx, project, row, operation);
      } catch (error) {
        // Git may already have created part of the checkout. Keep its files and branch.
        ctx.fail(row, operation, error);
        throw error;
      }
    },
  });
}
