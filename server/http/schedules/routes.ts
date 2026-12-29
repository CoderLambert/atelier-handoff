/**
 * @file 提供定时任务的 REST HTTP 路由。
 * @implementation 支持按执行类型与项目筛选列表、创建、查看、乐观锁更新、删除、立即触发、AI 脚本草稿生成、远程令牌管理及历史记录读取。
 * @updated 2026-12-29T03:58:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  generateScriptDraftInputSchema,
  scheduleExecutorKindSchema,
  scheduleStatusSchema,
  type GenerateScriptDraftInput,
  type ScriptDraft,
} from '#shared/schedules.js';
import type { ScheduleScheduler, ScheduleService } from '#server/modules/schedules/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';
import { extractIdempotencyKeyHeader, readOptionalTriggerBody } from './trigger-routes.js';

export function createScheduleRoutes(
  service: Pick<
    ScheduleService,
    | 'list'
    | 'get'
    | 'create'
    | 'update'
    | 'remove'
    | 'listRuns'
    | 'issueTriggerToken'
    | 'revokeTriggerToken'
  >,
  scheduler: Pick<ScheduleScheduler, 'trigger'> &
    Partial<Pick<ScheduleScheduler, 'getLiveRunOutput'>>,
  options?: {
    generateScriptDraft?: (
      input: GenerateScriptDraftInput,
      signal: AbortSignal,
    ) => Promise<ScriptDraft>;
  },
): RouteHandler {
  return async ({ req, res, url, parts, method }) => {
    const [api, resource, id, action] = parts;
    if (api !== 'api' || resource !== 'schedules') return false;

    if (parts.length === 2 && method === 'GET') {
      const projectId = url.searchParams.get('projectId') || undefined;
      const rawStatus = url.searchParams.get('status');
      const status = rawStatus ? scheduleStatusSchema.parse(rawStatus) : undefined;
      const rawKind = url.searchParams.get('executorKind');
      const executorKind = rawKind ? scheduleExecutorKindSchema.parse(rawKind) : undefined;
      return json(res, { items: service.list({ projectId, status, executorKind }) });
    }

    if (parts.length === 2 && method === 'POST') {
      const task = service.create(await body(req), { createdBy: 'user' });
      return json(res, { task }, 201);
    }

    if (parts.length === 3 && id === 'script-draft' && method === 'POST') {
      if (!options?.generateScriptDraft) {
        throw new AppError('SCRIPT_DRAFT_UNAVAILABLE', '当前环境未启用 AI 脚本草稿生成。', 503);
      }
      const input = generateScriptDraftInputSchema.parse(await body(req));
      const controller = new AbortController();
      req.once('close', () => controller.abort());
      const draft = await options.generateScriptDraft(input, controller.signal);
      return json(res, { draft });
    }

    if (parts.length === 3 && id && method === 'GET') {
      return json(res, { task: service.get(id) });
    }

    if (parts.length === 3 && id && method === 'PATCH') {
      return json(res, { task: service.update(id, await body(req)) });
    }

    if (parts.length === 3 && id && method === 'DELETE') {
      service.remove(id);
      return json(res, { deleted: true });
    }

    if (parts.length === 4 && id && action === 'run' && method === 'POST') {
      const parsed = await readOptionalTriggerBody(req);
      const idempotencyKey = parsed.idempotencyKey ?? extractIdempotencyKeyHeader(req);
      const result = await scheduler.trigger(id, {
        triggerKind: 'manual',
        input: parsed.input,
        idempotencyKey,
        allowPaused: parsed.allowPaused ?? true,
        triggerSource: 'api',
      });
      return json(res, result, result.deduplicated ? 200 : 201);
    }

    if (parts.length === 4 && id && action === 'trigger-token' && method === 'POST') {
      const issued = service.issueTriggerToken(id);
      return json(res, issued, 201);
    }

    if (parts.length === 4 && id && action === 'trigger-token' && method === 'DELETE') {
      const task = service.revokeTriggerToken(id);
      return json(res, { task });
    }

    if (parts.length === 4 && id && action === 'runs' && method === 'GET') {
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit ? Number(rawLimit) : 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new AppError('INVALID_INPUT', 'limit 需为 1 到 200 的整数。', 400);
      }
      return json(res, { items: service.listRuns(id, limit) });
    }

    if (
      parts.length === 6 &&
      id &&
      action === 'runs' &&
      parts[4] &&
      parts[5] === 'live' &&
      method === 'GET'
    ) {
      const task = service.get(id);
      const live = scheduler.getLiveRunOutput?.(task.id, parts[4]) ?? null;
      return json(res, live ? { active: true, ...live } : { active: false });
    }

    throw new AppError('NOT_FOUND', '接口不存在。', 404);
  };
}
