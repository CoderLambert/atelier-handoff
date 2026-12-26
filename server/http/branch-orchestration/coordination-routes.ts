/**
 * @file 注册并行分支编排工作台 v2.2 波次时间线、主分支协调会话与父分支流式同步 HTTP 路由。
 * @implementation 独立拆分于 routes.ts（保持单文件 <= 350 行架构门禁），提供时间线分页查询与备注写入、主工作区协调会话创建/复用、以及父分支向活跃子分支一键同步接口。
 * @updated 2026-12-26T15:30:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  createWaveTimelineNoteRequestSchema,
  openCoordinatorSessionRequestSchema,
  startSyncParentRequestSchema,
  waveTimelineCategorySchema,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationService } from '#server/modules/branch-orchestration/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

function requireProjectId(url: URL): string {
  const projectId = url.searchParams.get('projectId')?.trim();
  if (!projectId) {
    throw new AppError('PROJECT_ID_REQUIRED', '缺少必需的 projectId 查询参数。', 400);
  }
  return projectId;
}

export function createBranchCoordinationRoutes(service: BranchOrchestrationService): RouteHandler {
  return ({ req, res, method, parts, url }) => {
    if (parts[0] !== 'api' || parts[1] !== 'branch-orchestration' || parts[2] !== 'waves') {
      return false;
    }

    const waveId = parts[3];
    if (!waveId) return false;

    // GET /api/branch-orchestration/waves/:waveId/timeline?projectId=&taskId=&category=&beforeId=&limit=
    if (method === 'GET' && parts.length === 5 && parts[4] === 'timeline') {
      const projectId = requireProjectId(url);
      const taskId = url.searchParams.get('taskId')?.trim() || undefined;
      const categoryRaw = url.searchParams.get('category')?.trim() || undefined;
      const category = categoryRaw ? waveTimelineCategorySchema.parse(categoryRaw) : undefined;
      const beforeIdRaw = url.searchParams.get('beforeId')?.trim();
      const beforeId = beforeIdRaw ? Number(beforeIdRaw) : undefined;
      if (beforeId !== undefined && (!Number.isInteger(beforeId) || beforeId <= 0)) {
        throw new AppError('INVALID_BEFORE_ID', 'beforeId 必须为正整数。', 400);
      }
      const limitRaw = url.searchParams.get('limit')?.trim();
      const limit = limitRaw ? Number(limitRaw) : undefined;
      if (limit !== undefined && (!Number.isInteger(limit) || limit <= 0 || limit > 200)) {
        throw new AppError('INVALID_LIMIT', 'limit 必须为 1 到 200 之间的整数。', 400);
      }
      return json(
        res,
        service.listWaveTimeline(projectId, waveId, {
          taskId,
          category,
          beforeId,
          limit,
        }),
      );
    }

    // POST /api/branch-orchestration/waves/:waveId/timeline/notes?projectId=...
    if (
      method === 'POST' &&
      parts.length === 6 &&
      parts[4] === 'timeline' &&
      parts[5] === 'notes'
    ) {
      const projectId = requireProjectId(url);
      return (async () => {
        const input = createWaveTimelineNoteRequestSchema.parse(await body(req));
        json(res, service.addWaveTimelineNote(projectId, waveId, input), 201);
        return true;
      })();
    }

    // POST /api/branch-orchestration/waves/:waveId/coordinator-session?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'coordinator-session') {
      const projectId = requireProjectId(url);
      return (async () => {
        const raw = await body(req);
        const input = openCoordinatorSessionRequestSchema.parse(raw ?? {});
        json(res, await service.openCoordinatorSession(projectId, waveId, input));
        return true;
      })();
    }

    // POST /api/branch-orchestration/waves/:waveId/sync-parent-start?projectId=...
    if (method === 'POST' && parts.length === 5 && parts[4] === 'sync-parent-start') {
      const projectId = requireProjectId(url);
      return (async () => {
        const raw = await body(req);
        const input = startSyncParentRequestSchema.parse(raw ?? {});
        json(res, service.startSyncParentToSubBranches(projectId, waveId, input), 202);
        return true;
      })();
    }

    return false;
  };
}
