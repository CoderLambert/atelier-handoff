/**
 * @file 提供项目 Git 概览、工作树读取、历史、快速提交汇总和变更订阅接口。
 * @implementation 先校验工作树归属，再按来源返回文本或受限图片字节。查询传递断开信号，SSE 响应纳入运行时关闭管理，提交文件差异支持可选的忽略空白参数。
 * @updated 2027-01-01T01:00:00+08:00
 */
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { multiCommitProgressRequest } from '#shared/git/git-multi-commit.js';
import {
  gitCommitFileSource,
  gitDiffLayer,
  gitOid,
  gitPath,
  gitWorkingFileSource,
  gitWorktreeIdParam,
} from '#shared/git/git-workbench.js';
import { AppError, type Project } from '#shared/types.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  type CommitAnalysisSessions,
  listPendingCommitPlans,
  type CommitPlanStore,
  type DevelopmentWorktrees,
  gitError,
  LocalGit,
  readGitFileContent,
  readGitFileImage,
  readCommitDetailSummary,
  readCommitDiff,
  readCommitFileDiff,
  readFileDiff,
  readGitHistory,
  readGitStatus,
  readCommitSummary,
  readGitLineBlame,
} from '#server/modules/git/index.js';
import { json } from '../response.js';
import type { RouteRequest } from '../types.js';
import { streamGitChanges } from './changes.js';
import { readGitCompareRoute } from './compare.js';
import { readGitFileHistoryRoute } from './file-history.js';
import { readGitPrRoute } from './pr.js';
import { readGitTagsRoute } from './tags.js';
import { withClientDisconnect } from '../disconnect.js';

interface GitReadOptions {
  store: CommitPlanStore;
  worktrees: Pick<DevelopmentWorktrees, 'checkout' | 'overview' | 'resolveLocation'>;
  commitAnalyses: Pick<CommitAnalysisSessions, 'progress'>;
  desktopPaired: boolean;
  streams: Set<ServerResponse>;
  isShuttingDown: () => boolean;
}

async function openProjectGitIfRepository(
  projectPath: string,
  signal: AbortSignal,
): Promise<LocalGit | null> {
  try {
    return await LocalGit.open(projectPath, signal);
  } catch (error) {
    if (error instanceof AppError && error.code === 'GIT_NOT_REPOSITORY') {
      return null;
    }
    throw error;
  }
}

export function readProjectGit(
  { store, worktrees, commitAnalyses, desktopPaired, streams, isShuttingDown }: GitReadOptions,
  { res, url, parts }: RouteRequest,
  project: Project,
) {
  const [, , , , section, id, action] = parts;
  if (
    parts.length === 7 &&
    section === 'worktrees' &&
    id &&
    action === 'commit-analysis-progress'
  ) {
    // Progress is an in-memory, version-scoped read; it does not reopen Git.
    const worktreeId = z.uuid().parse(id);
    const { analysisId, version } = multiCommitProgressRequest.parse({
      analysisId: url.searchParams.get('analysisId'),
      version: url.searchParams.get('version'),
    });
    return json(res, {
      progress: commitAnalyses.progress({ projectId: project.id, worktreeId, version }, analysisId),
    });
  }

  return withClientDisconnect(res, async (signal) => {
    if (parts.length === 7 && section === 'worktrees' && id) {
      if (action === 'location' && desktopPaired) {
        const worktreeId = gitWorktreeIdParam.parse(id);
        return json(res, {
          location: await worktrees.resolveLocation(project, worktreeId, signal),
        });
      }
      // All other worktree reads check out first, even an unknown or desktop-only action.
      const { git, rebuildable } = await worktrees.checkout(project, id, signal);
      if (action === 'commit-plan-pending')
        return json(res, { items: await listPendingCommitPlans(store, project.id, git) });
      if (action === 'commit-summary') return json(res, await readCommitSummary(git, signal));
      if (action === 'status')
        return json(res, { ...(await readGitStatus(git, signal)), rebuildable });
      if (action === 'changes') {
        await streamGitChanges(git, res, streams, signal);
        if (isShuttingDown()) res.end();
        return true;
      }
      if (action === 'file-image') {
        const path = gitPath.parse(url.searchParams.get('path'));
        const source = gitWorkingFileSource.parse(url.searchParams.get('source'));
        const { bytes, mime } = await readGitFileImage(git, path, source, signal);
        signal.throwIfAborted();
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': bytes.length,
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(bytes);
        return true;
      }
      if (action === 'file-content') {
        const path = gitPath.parse(url.searchParams.get('path'));
        const source = gitWorkingFileSource.parse(url.searchParams.get('source'));
        return json(res, await readGitFileContent(git, path, source, signal));
      }
      if (action === 'file-location' && desktopPaired) {
        const path = gitPath.parse(url.searchParams.get('path'));
        return json(res, { location: await resolveProjectPath(git.root, path) });
      }
      if (action === 'diff') {
        const path = gitPath.parse(url.searchParams.get('path'));
        const layer = gitDiffLayer.parse(url.searchParams.get('layer'));
        const rawPreviousPath = url.searchParams.get('previousPath');
        const previousPath = rawPreviousPath ? gitPath.parse(rawPreviousPath) : undefined;
        return json(res, await readFileDiff(git, path, layer, signal, previousPath));
      }
    }
    if (parts.length === 4) {
      const git = await openProjectGitIfRepository(project.path, signal);
      if (!git) {
        return json(res, { worktrees: [], branches: [], isRepository: false });
      }
      return json(res, { ...(await worktrees.overview(project, git, signal)), isRepository: true });
    }
    if (parts.length === 5 && section === 'blame') {
      const path = gitPath.parse(url.searchParams.get('path'));
      const line = z.coerce
        .number()
        .int()
        .min(1)
        .max(1_000_000)
        .parse(url.searchParams.get('line'));
      const git = await openProjectGitIfRepository(project.path, signal);
      if (!git) {
        return json(res, { blame: null, isRepository: false });
      }
      return json(res, {
        blame: await readGitLineBlame(git, path, line, signal),
        isRepository: true,
      });
    }
    if (
      parts.length === 5 &&
      (section === 'compare-summary' ||
        section === 'compare-file-pair' ||
        section === 'compare-commits' ||
        section === 'file-blame' ||
        section === 'file-history' ||
        section === 'pr-status' ||
        section === 'tags' ||
        section === 'graph-history')
    ) {
      const worktreeIdParam = url.searchParams.get('worktreeId');
      const targetGit = worktreeIdParam
        ? (await worktrees.checkout(project, gitWorktreeIdParam.parse(worktreeIdParam), signal)).git
        : await LocalGit.open(project.path, signal);
      if (
        section === 'compare-summary' ||
        section === 'compare-file-pair' ||
        section === 'compare-commits'
      ) {
        return readGitCompareRoute(targetGit, section, url, res, signal);
      }
      if (section === 'file-blame' || section === 'file-history') {
        return readGitFileHistoryRoute(targetGit, section, url, res, signal);
      }
      if (section === 'pr-status') {
        return readGitPrRoute(targetGit, url, res, signal);
      }
      return readGitTagsRoute(targetGit, section, url, res, signal);
    }
    // Fallback also probes the project repository before reporting an unknown Git path.
    const git = await LocalGit.open(project.path, signal);
    if (parts.length === 5 && section === 'history') {
      const oid = gitOid.parse(url.searchParams.get('oid'));
      const offset = z.coerce
        .number()
        .int()
        .min(0)
        .max(100_000)
        .parse(url.searchParams.get('offset') ?? '0');
      const query = url.searchParams.get('query')?.trim() || undefined;
      const author = url.searchParams.get('author')?.trim() || undefined;
      const since = url.searchParams.get('since')?.trim() || undefined;
      return json(res, await readGitHistory(git, oid, offset, { query, author, since }, signal));
    }
    if (parts.length === 7 && section === 'commits' && action === 'summary') {
      const oid = gitOid.parse(id);
      return json(res, await readCommitDetailSummary(git, oid, signal));
    }
    if (parts.length === 8 && section === 'commits' && action === 'files' && parts[7] === 'diff') {
      const oid = gitOid.parse(id);
      const filePath = gitPath.parse(url.searchParams.get('path'));
      const rawPrev = url.searchParams.get('previousPath');
      const previousPath = rawPrev ? gitPath.parse(rawPrev) : undefined;
      const ignoreWhitespace =
        z.enum(['true', 'false']).nullable().parse(url.searchParams.get('ignoreWhitespace')) ===
        'true';
      return json(
        res,
        await readCommitFileDiff(git, oid, filePath, previousPath, signal, ignoreWhitespace),
      );
    }
    if (parts.length === 7 && section === 'commits' && action === 'file-content') {
      const oid = gitOid.parse(id);
      const path = gitPath.parse(url.searchParams.get('path'));
      const source = gitCommitFileSource.parse(url.searchParams.get('source'));
      return json(
        res,
        await readGitFileContent(git, path, { oid, parent: source === 'parent' }, signal),
      );
    }
    if (parts.length === 6 && section === 'commits')
      return json(res, await readCommitDiff(git, gitOid.parse(id), signal));
    throw gitError('WORKTREE_MISSING', '所选工作树不属于此项目。', 404);
  });
}
