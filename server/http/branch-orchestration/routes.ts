/**
 * @file 注册并行分支编排工作台的运行时 HTTP 路由。
 * @implementation 提供波次 CRUD、Git Preflight 校验、本地 worktree/云端批量发射、Dry-Run 预合并、Checkpoint 安全合并与回滚及设计文档增量规划接口，并将单任务路由委托至 task-routes.ts。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  createBranchTaskInputSchema,
  createWaveRequestSchema,
  dispatchDesignDocDeltaRequestSchema,
  dryRunMergeWaveRequestSchema,
  launchWaveCloudTasksRequestSchema,
  launchWaveLocalTasksRequestSchema,
  mergeWaveRequestSchema,
  planDesignDocDiffRequestSchema,
  pollWaveCloudSessionsRequestSchema,
  rollbackWaveMergeRequestSchema,
  updateWaveStatusRequestSchema,
} from '#shared/branch-orchestration/index.js';
import type {
  BranchOrchestrationService,
  BranchWaveScheduler,
} from '#server/modules/branch-orchestration/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';
import { handleBranchTaskRoute } from './task-routes.js';

function requireProjectId(url: URL): string {
  const projectId = url.searchParams.get('projectId')?.trim();
  if (!projectId) {
    throw new AppError('PROJECT_ID_REQUIRED', '缺少必需的 projectId 查询参数。', 400);
  }
  return projectId;
}

export function createBranchOrchestrationRoutes(
  service: BranchOrchestrationService,
  options?: {
    scheduler?: Pick<BranchWaveScheduler, 'getActiveSummary' | 'getActionableEvents'>;
  },
): RouteHandler {
  return ({ req, res, method, parts, url }) => {
    if (parts[0] !== 'api' || parts[1] !== 'branch-orchestration') {
      return false;
    }

    if (method === 'GET' && parts.length === 3 && parts[2] === 'active-summary') {
      const projectId = requireProjectId(url);
      if (options?.scheduler) {
        return json(res, options.scheduler.getActiveSummary(projectId));
      }
      return json(res, {
        projectId,
        autoScheduled: false,
        nextPollInSec: null,
        unacknowledgedEventCount: 0,
        waves: [],
        tasksByTabId: {},
      });
    }

    if (method === 'GET' && parts.length === 3 && parts[2] === 'actionable-events') {
      const projectId = requireProjectId(url);
      return json(res, {
        projectId,
        events: options?.scheduler ? options.scheduler.getActionableEvents(projectId) : [],
      });
    }

    if (parts[2] !== 'waves') {
      return false;
    }

    if (method === 'GET' && parts.length === 3) {
      const projectId = requireProjectId(url);
      return json(res, { waves: service.listWaves(projectId) });
    }

    if (method === 'POST' && parts.length === 3) {
      return withClientDisconnect(res, async () => {
        const input = createWaveRequestSchema.parse(await body(req, 512 * 1024));
        return json(res, await service.createWave(input));
      });
    }

    const waveId = parts[3];
    if (!waveId) return false;

    if (method === 'GET' && parts.length === 4) {
      return json(res, service.getWaveDetail(requireProjectId(url), waveId));
    }

    if (method === 'DELETE' && parts.length === 4) {
      return json(res, { deleted: service.deleteWave(requireProjectId(url), waveId) });
    }

    if (method === 'PATCH' && parts.length === 5 && parts[4] === 'status') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = updateWaveStatusRequestSchema.parse(await body(req, 64 * 1024));
        return json(
          res,
          service.updateWaveStatus(projectId, waveId, input.status, input.checkpointCommit),
        );
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'preflight') {
      return withClientDisconnect(res, async () => {
        return json(res, await service.preflightWave(requireProjectId(url), waveId));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'sync-local-parent') {
      return withClientDisconnect(res, async (signal) => {
        return json(
          res,
          await service.syncLocalParentBranch(requireProjectId(url), waveId, signal),
        );
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'tasks') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = createBranchTaskInputSchema.parse(await body(req, 256 * 1024));
        return json(res, service.upsertTask(projectId, waveId, input));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'launch-cloud') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = launchWaveCloudTasksRequestSchema.parse(await body(req, 128 * 1024));
        return json(res, await service.launchCloudTasks(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'launch-local') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = launchWaveLocalTasksRequestSchema.parse(await body(req, 128 * 1024));
        return json(res, await service.launchLocalTasks(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'dry-run-merge') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = dryRunMergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.dryRunMergeWave(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'dry-run-merge-start') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = dryRunMergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, service.startDryRunMergeWave(projectId, waveId, input));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'merge') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = mergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.mergeWave(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'rollback') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = rollbackWaveMergeRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.rollbackWaveMerge(projectId, waveId, input));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'poll-cloud') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = pollWaveCloudSessionsRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.pollCloudTasks(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'design-doc-diff') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = planDesignDocDiffRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.planDesignDocDiff(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'dispatch-doc-delta') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = dispatchDesignDocDeltaRequestSchema.parse(await body(req, 512 * 1024));
        return json(res, await service.dispatchDesignDocDelta(projectId, waveId, input, signal));
      });
    }

    if (method === 'POST' && parts.length === 5 && parts[4] === 'cleanup-merged') {
      return json(res, service.cleanupMergedTasks(requireProjectId(url), waveId));
    }

    return handleBranchTaskRoute({
      service,
      requireProjectId,
      req,
      res,
      method,
      parts,
      url,
      waveId,
    });
  };
}
