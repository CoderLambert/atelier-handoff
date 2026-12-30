/**
 * @file 提供工作树文件、暂存、单提交和回收写接口。
 * @implementation 解析共享请求并调用工作树用例，仅提交草稿随客户端断开取消。
 * @updated 2026-12-16T05:50:00-08:00
 */
import {
  gitCacheRequest,
  gitCommitDraftRequest,
  gitCommitRequest,
  gitFileDiscardRequest,
  gitFileIndexRequest,
  gitConflictWriteRequest,
  gitHunkApplyRequest,
  gitReclaimRequest,
  gitRemoveWorktreeRequest,
} from '#shared/git/git-workbench.js';
import type { Project } from '#shared/types.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import {
  commitWorktreeIndex,
  discardWorktreeFiles,
  draftWorktreeCommit,
  applyWorktreeHunk,
  resolveWorktreeConflict,
  updateWorktreeIndex,
} from '#server/modules/git/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteRequest } from '../types.js';
import { withClientDisconnect } from '../disconnect.js';
import { createGitPrRoute } from './pr.js';

interface WorktreeWriteOptions {
  worktrees: Pick<
    DevelopmentWorktrees,
    'checkout' | 'writeCheckout' | 'markRebuildable' | 'reclaim' | 'remove'
  >;
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie'>;
}

export async function postWorktreeWrite(
  { worktrees, gateway }: WorktreeWriteOptions,
  { req, res, parts }: RouteRequest,
  project: Project,
  id: string,
) {
  switch (parts[6]) {
    case 'file-discard': {
      const input = gitFileDiscardRequest.parse(await body(req));
      return json(res, await discardWorktreeFiles(worktrees, project, id, input));
    }
    case 'file-index': {
      const input = gitFileIndexRequest.parse(await body(req));
      return json(res, await updateWorktreeIndex(worktrees, project, id, input));
    }
    case 'hunk-apply': {
      const input = gitHunkApplyRequest.parse(await body(req));
      return json(res, await applyWorktreeHunk(worktrees, project, id, input));
    }
    case 'conflict-resolve': {
      const input = gitConflictWriteRequest.parse(await body(req));
      return json(res, await resolveWorktreeConflict(worktrees, project, id, input));
    }
    case 'pr-create': {
      const payload = await body(req);
      return withClientDisconnect(res, async (signal) => {
        const { git } = await worktrees.checkout(project, id, signal);
        return createGitPrRoute(git, payload, res, signal);
      });
    }
    case 'commit-draft': {
      const input = gitCommitDraftRequest.parse(await body(req));
      return withClientDisconnect(res, async (signal) =>
        json(res, await draftWorktreeCommit(worktrees, gateway, project, id, input, signal)),
      );
    }
    case 'commit': {
      const input = gitCommitRequest.parse(await body(req));
      return json(res, await commitWorktreeIndex(worktrees, project, id, input), 201);
    }
    case 'cache': {
      const { path, rebuildable } = gitCacheRequest.parse(await body(req));
      return json(res, await worktrees.markRebuildable(project, id, path, rebuildable));
    }
    case 'reclaim': {
      const { requestId } = gitReclaimRequest.parse(await body(req));
      return json(res, { workspace: await worktrees.reclaim(project, id, requestId) });
    }
    case 'remove': {
      const input = gitRemoveWorktreeRequest.parse(await body(req));
      return json(res, await worktrees.remove(project, id, input));
    }
    default:
      return false;
  }
}
