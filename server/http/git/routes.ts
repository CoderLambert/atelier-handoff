/**
 * @file 注册项目 Git HTTP 路由。
 * @implementation 按既有方法与路径范围查找项目和工作树标识，再分发查询、开发会话和工作树操作。
 * @updated 2026-12-29T03:45:00-08:00
 */
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { gitWorktreeIdParam } from '#shared/git/git-workbench.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { CommitAnalysisSessions, DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { Store } from '#server/store.js';
import type { RouteHandler } from '../types.js';
import { postCommitPlan } from './commit-plan.js';
import { postGitDevelopment } from './development.js';
import { readProjectGit } from './read.js';
import { handleGitCommitReviews } from './reviews.js';
import { postWorktreeWrite } from './worktree-writes.js';

export interface GitRouteOptions {
  store: Pick<Store, 'get' | 'directory' | 'gitCommitOperations'> & {
    readonly repos?: Pick<Store['repos'], 'gitCommitReviews'>;
  };
  worktrees: Pick<
    DevelopmentWorktrees,
    | 'preview'
    | 'create'
    | 'sessionWorkspace'
    | 'checkout'
    | 'writeCheckout'
    | 'markRebuildable'
    | 'reclaim'
    | 'remove'
    | 'resolveLocation'
    | 'overview'
  >;
  commitAnalyses: Pick<CommitAnalysisSessions, 'analyze' | 'progress'>;
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie' | 'requireMagpieEnabled'>;
  desktopPaired: boolean;
  streams: Set<ServerResponse>;
  isShuttingDown: () => boolean;
}

export function createGitRoutes(options: GitRouteOptions): RouteHandler {
  const { store, worktrees } = options;
  return (request) => {
    const { parts, method } = request;
    const [api, projects, projectId, resource, section, worktreeId, action] = parts;
    if (api !== 'api' || projects !== 'projects' || !projectId || resource !== 'git') return false;

    if (
      parts.length === 7 &&
      section === 'commits' &&
      worktreeId &&
      action === 'reviews' &&
      store.repos?.gitCommitReviews
    ) {
      return handleGitCommitReviews(
        store.repos.gitCommitReviews,
        request,
        store.get('projects', projectId),
        worktreeId,
      );
    }

    if (method === 'GET') return readProjectGit(options, request, store.get('projects', projectId));
    if (method !== 'POST') return false;
    // Look up the project (and validate the POST worktree ID) before matching the action.
    if (parts.length === 5)
      return postGitDevelopment(worktrees, request, store.get('projects', projectId));
    if (parts.length === 7 && section === 'worktrees' && worktreeId) {
      const project = store.get('projects', projectId);
      const id =
        action === 'remove' ? gitWorktreeIdParam.parse(worktreeId) : z.uuid().parse(worktreeId);
      return action?.startsWith('commit-plan')
        ? postCommitPlan(options, request, project, id)
        : postWorktreeWrite(options, request, project, id);
    }
    return false;
  };
}
