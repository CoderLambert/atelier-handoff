/**
 * @file 注册并行分支编排工作台的单任务级 HTTP 路由（/waves/:waveId/tasks/:taskId/*）。
 * @implementation 从 routes.ts 拆分出任务状态流转、隔离验收、云端追问、失败反馈、审批处理、关闭/重开与会话绑定接口，保持路由文件职责清晰且低于 350 行边界。
 * @updated 2026-12-26T18:15:00-08:00
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  feedbackTaskFailureRequestSchema,
  resolveCloudTaskApprovalRequestSchema,
  sendCloudTaskFollowUpRequestSchema,
  syncCloudSessionRequestSchema,
  updateTaskStatusRequestSchema,
  verifyBranchTaskRequestSchema,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationService } from '#server/modules/branch-orchestration/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';

export function handleBranchTaskRoute(options: {
  readonly service: BranchOrchestrationService;
  readonly requireProjectId: (url: URL) => string;
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly method: string;
  readonly parts: readonly string[];
  readonly url: URL;
  readonly waveId: string;
}): boolean | Promise<boolean> {
  const { service, requireProjectId, req, res, method, parts, url, waveId } = options;
  if (parts.length !== 7 || parts[4] !== 'tasks') {
    return false;
  }

  const taskId = parts[5];
  const action = parts[6];
  if (!taskId || !action) {
    return false;
  }

  if (method === 'PATCH' && action === 'status') {
    return withClientDisconnect(res, async () => {
      const projectId = requireProjectId(url);
      const input = updateTaskStatusRequestSchema.parse(await body(req, 64 * 1024));
      return json(res, service.updateTaskStatus(projectId, waveId, taskId, input.status));
    });
  }

  if (method === 'POST' && action === 'verify') {
    return withClientDisconnect(res, async (signal) => {
      const projectId = requireProjectId(url);
      const input = verifyBranchTaskRequestSchema.parse(await body(req, 64 * 1024));
      return json(res, await service.verifyTask(projectId, waveId, taskId, input, signal));
    });
  }

  if (method === 'POST' && action === 'verify-start') {
    return withClientDisconnect(res, async () => {
      const projectId = requireProjectId(url);
      const input = verifyBranchTaskRequestSchema.parse(await body(req, 64 * 1024));
      return json(res, service.startVerifyTask(projectId, waveId, taskId, input));
    });
  }

  if (method === 'POST' && action === 'follow-up') {
    return withClientDisconnect(res, async (signal) => {
      const projectId = requireProjectId(url);
      const input = sendCloudTaskFollowUpRequestSchema.parse(await body(req, 128 * 1024));
      return json(res, await service.sendTaskFollowUp(projectId, waveId, taskId, input, signal));
    });
  }

  if (method === 'POST' && action === 'feedback-failure') {
    return withClientDisconnect(res, async (signal) => {
      const projectId = requireProjectId(url);
      const input = feedbackTaskFailureRequestSchema.parse(await body(req, 256 * 1024));
      return json(res, await service.feedbackTaskFailure(projectId, waveId, taskId, input, signal));
    });
  }

  if (method === 'POST' && action === 'approval') {
    return withClientDisconnect(res, async (signal) => {
      const projectId = requireProjectId(url);
      const input = resolveCloudTaskApprovalRequestSchema.parse(await body(req, 64 * 1024));
      return json(res, await service.resolveTaskApproval(projectId, waveId, taskId, input, signal));
    });
  }

  if (method === 'POST' && action === 'close') {
    const projectId = requireProjectId(url);
    return json(res, service.closeTask(projectId, waveId, taskId));
  }

  if (method === 'POST' && action === 'reopen') {
    const projectId = requireProjectId(url);
    return json(res, service.reopenTask(projectId, waveId, taskId));
  }

  if (method === 'PATCH' && action === 'cloud-session') {
    return withClientDisconnect(res, async () => {
      const projectId = requireProjectId(url);
      const input = syncCloudSessionRequestSchema.parse(await body(req, 16 * 1024));
      return json(res, service.syncTaskCloudSession(projectId, waveId, taskId, input));
    });
  }

  return false;
}
