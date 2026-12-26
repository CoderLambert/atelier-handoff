/**
 * @file 注册并行分支编排工作台的运行时 HTTP 路由。
 * @implementation 提供波次 CRUD、Git Preflight 校验、任务卡编辑/状态流转、云端批量发射，以及 M3 单分支隔离验证、Dry-Run 预合并、Checkpoint 安全合并与回滚接口，全部经共享 Zod schema 严格校验。
 * @updated 2026-12-26T12:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  createBranchTaskInputSchema,
  createWaveRequestSchema,
  dispatchDesignDocDeltaRequestSchema,
  dryRunMergeWaveRequestSchema,
  feedbackTaskFailureRequestSchema,
  launchWaveCloudTasksRequestSchema,
  mergeWaveRequestSchema,
  planDesignDocDiffRequestSchema,
  pollWaveCloudSessionsRequestSchema,
  resolveCloudTaskApprovalRequestSchema,
  rollbackWaveMergeRequestSchema,
  sendCloudTaskFollowUpRequestSchema,
  syncCloudSessionRequestSchema,
  updateTaskStatusRequestSchema,
  updateWaveStatusRequestSchema,
  verifyBranchTaskRequestSchema,
} from '#shared/branch-orchestration/index.js';
import type {
  BranchOrchestrationService,
  BranchWaveScheduler,
} from '#server/modules/branch-orchestration/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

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

    // GET /api/branch-orchestration/active-summary?projectId=...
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

    // GET /api/branch-orchestration/actionable-events?projectId=...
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

    // GET /api/branch-orchestration/waves?projectId=...
    if (method === 'GET' && parts.length === 3) {
      const projectId = requireProjectId(url);
      return json(res, { waves: service.listWaves(projectId) });
    }

    // POST /api/branch-orchestration/waves
    if (method === 'POST' && parts.length === 3) {
      return withClientDisconnect(res, async () => {
        const input = createWaveRequestSchema.parse(await body(req, 512 * 1024));
        const detail = await service.createWave(input);
        return json(res, detail);
      });
    }

    const waveId = parts[3];
    if (!waveId) return false;

    // GET /api/branch-orchestration/waves/:waveId?projectId=...
    if (method === 'GET' && parts.length === 4) {
      const projectId = requireProjectId(url);
      return json(res, service.getWaveDetail(projectId, waveId));
    }

    // DELETE /api/branch-orchestration/waves/:waveId?projectId=...
    if (method === 'DELETE' && parts.length === 4) {
      const projectId = requireProjectId(url);
      const deleted = service.deleteWave(projectId, waveId);
      return json(res, { deleted });
    }

    // PATCH /api/branch-orchestration/waves/:waveId/status?projectId=...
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

    // POST /api/branch-orchestration/waves/:waveId/preflight?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'preflight') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const result = await service.preflightWave(projectId, waveId);
        return json(res, result);
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'tasks') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = createBranchTaskInputSchema.parse(await body(req, 256 * 1024));
        return json(res, service.upsertTask(projectId, waveId, input));
      });
    }

    // PATCH /api/branch-orchestration/waves/:waveId/tasks/:taskId/status?projectId=...
    if (method === 'PATCH' && parts.length === 7 && parts[4] === 'tasks' && parts[6] === 'status') {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = updateTaskStatusRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, service.updateTaskStatus(projectId, waveId, taskId, input.status));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/verify?projectId=...
    if (method === 'POST' && parts.length === 7 && parts[4] === 'tasks' && parts[6] === 'verify') {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = verifyBranchTaskRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.verifyTask(projectId, waveId, taskId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/verify-start?projectId=...
    if (
      method === 'POST' &&
      parts.length === 7 &&
      parts[4] === 'tasks' &&
      parts[6] === 'verify-start'
    ) {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = verifyBranchTaskRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, service.startVerifyTask(projectId, waveId, taskId, input));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/launch-cloud?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'launch-cloud') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = launchWaveCloudTasksRequestSchema.parse(await body(req, 128 * 1024));
        const response = await service.launchCloudTasks(projectId, waveId, input, signal);
        return json(res, response);
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/dry-run-merge?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'dry-run-merge') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = dryRunMergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.dryRunMergeWave(projectId, waveId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/dry-run-merge-start?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'dry-run-merge-start') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = dryRunMergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, service.startDryRunMergeWave(projectId, waveId, input));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/merge?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'merge') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = mergeWaveRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.mergeWave(projectId, waveId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/rollback?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'rollback') {
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = rollbackWaveMergeRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.rollbackWaveMerge(projectId, waveId, input));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/poll-cloud?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'poll-cloud') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = pollWaveCloudSessionsRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.pollCloudTasks(projectId, waveId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/follow-up?projectId=...
    if (
      method === 'POST' &&
      parts.length === 7 &&
      parts[4] === 'tasks' &&
      parts[6] === 'follow-up'
    ) {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = sendCloudTaskFollowUpRequestSchema.parse(await body(req, 128 * 1024));
        return json(res, await service.sendTaskFollowUp(projectId, waveId, taskId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/feedback-failure?projectId=...
    if (
      method === 'POST' &&
      parts.length === 7 &&
      parts[4] === 'tasks' &&
      parts[6] === 'feedback-failure'
    ) {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = feedbackTaskFailureRequestSchema.parse(await body(req, 256 * 1024));
        return json(
          res,
          await service.feedbackTaskFailure(projectId, waveId, taskId, input, signal),
        );
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/approval?projectId=...
    if (
      method === 'POST' &&
      parts.length === 7 &&
      parts[4] === 'tasks' &&
      parts[6] === 'approval'
    ) {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = resolveCloudTaskApprovalRequestSchema.parse(await body(req, 64 * 1024));
        return json(
          res,
          await service.resolveTaskApproval(projectId, waveId, taskId, input, signal),
        );
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/design-doc-diff?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'design-doc-diff') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = planDesignDocDiffRequestSchema.parse(await body(req, 64 * 1024));
        return json(res, await service.planDesignDocDiff(projectId, waveId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/dispatch-doc-delta?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'dispatch-doc-delta') {
      return withClientDisconnect(res, async (signal) => {
        const projectId = requireProjectId(url);
        const input = dispatchDesignDocDeltaRequestSchema.parse(await body(req, 512 * 1024));
        return json(res, await service.dispatchDesignDocDelta(projectId, waveId, input, signal));
      });
    }

    // POST /api/branch-orchestration/waves/:waveId/cleanup-merged?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'cleanup-merged') {
      const projectId = requireProjectId(url);
      return json(res, service.cleanupMergedTasks(projectId, waveId));
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/close?projectId=...
    if (method === 'POST' && parts.length === 7 && parts[4] === 'tasks' && parts[6] === 'close') {
      const taskId = parts[5];
      if (!taskId) return false;
      const projectId = requireProjectId(url);
      return json(res, service.closeTask(projectId, waveId, taskId));
    }

    // POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/reopen?projectId=...
    if (method === 'POST' && parts.length === 7 && parts[4] === 'tasks' && parts[6] === 'reopen') {
      const taskId = parts[5];
      if (!taskId) return false;
      const projectId = requireProjectId(url);
      return json(res, service.reopenTask(projectId, waveId, taskId));
    }

    // PATCH /api/branch-orchestration/waves/:waveId/tasks/:taskId/cloud-session?projectId=...
    if (
      method === 'PATCH' &&
      parts.length === 7 &&
      parts[4] === 'tasks' &&
      parts[6] === 'cloud-session'
    ) {
      const taskId = parts[5];
      if (!taskId) return false;
      return withClientDisconnect(res, async () => {
        const projectId = requireProjectId(url);
        const input = syncCloudSessionRequestSchema.parse(await body(req, 16 * 1024));
        return json(res, service.syncTaskCloudSession(projectId, waveId, taskId, input));
      });
    }

    return false;
  };
}
