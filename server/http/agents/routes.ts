/**
 * @file 提供项目智能体的配置和版本操作及 GitHub 公开智能体检索预览 HTTP 接口。
 * @implementation HTTP 认证后调用共用的项目角色发布及授权服务，保留智能体 CRUD、版本与 GitHub 检索。
 * @updated 2027-01-02T14:00:00+08:00
 */
import type { Store } from '#server/store.js';
import { z } from 'zod';
import { githubAgentPreviewInputSchema } from '#shared/agents/github-import.js';
import { AppError } from '#shared/errors.js';
import { modeSchema } from '#shared/agents.js';
import { subagentOperationInputSchema } from '#shared/subagents/operations.js';
import {
  createSubagentCreationService,
  listSubagents,
  invokeSubagentOperation,
  projectRoleCreation,
  setAutoSubagentGrant,
} from '#server/modules/subagents/index.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import { previewGithubAgent, searchGithubAgents } from '#server/infra/agent/github-import.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const baseRevision = z.object({ baseRevisionId: z.string().uuid() });

export function createAgentRoutes(
  agents: Pick<AgentProfiles, 'list' | 'create' | 'card' | 'update' | 'archive' | 'duplicate'>,
  resolveProjectRoot: (projectId: string) => string | null,
  gateway?: GatewayService,
  store?: Store,
): RouteHandler {
  // Only mounted behind request-handler's origin, CSRF and desktop pairing guards.
  const host = {
    resolveProjectRoot,
    listProfiles: (id: string) => agents.list(id),
  };
  const creation = store
    ? projectRoleCreation({ ...host, store })
    : createSubagentCreationService(host);
  return async ({ req, res, parts, method, url }) => {
    if (method === 'GET' && url.pathname === '/api/agents/github/search') {
      const repoId = url.searchParams.get('repo')?.trim() || undefined;
      const query = url.searchParams.get('q')?.trim() || undefined;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const result = await searchGithubAgents({ repoId, query }, fetch, controller.signal);
        if (controller.signal.aborted) return true;
        return json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }

    if (method === 'POST' && url.pathname === '/api/agents/github/preview') {
      const input = githubAgentPreviewInputSchema.parse(await body(req));
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const result = await previewGithubAgent(input, fetch, controller.signal);
        if (controller.signal.aborted) return true;
        return json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }

    const [api, projects, projectId, resource, id, action] = parts;
    if (
      api === 'api' &&
      projects === 'projects' &&
      projectId &&
      resource === 'subagents' &&
      id === 'invoke' &&
      parts.length === 5 &&
      method === 'POST'
    ) {
      if (url.searchParams.size) throw new AppError('INVALID_INPUT', '请求字段无效。');
      const root = resolveProjectRoot(projectId);
      if (!root) throw new AppError('NOT_FOUND', '项目不存在。', 404);
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const input = subagentOperationInputSchema.parse(await body(req, 320_000));
        if (!gateway || resolveProjectRoot(projectId) !== root)
          throw new AppError('MODEL_UNAVAILABLE', '当前项目或模型不可用。', 409);
        const route = resolveEffectiveModelRoute(gateway.effectiveConfig(), {
          magpieOrigin: gateway.magpie,
        });
        if (!route.ok) throw new AppError('MODEL_UNAVAILABLE', '当前工作台未配置可用模型。', 400);
        const result = await invokeSubagentOperation(route.config, input, controller.signal);
        if (resolveProjectRoot(projectId) !== root)
          throw new AppError('NOT_FOUND', '项目已变更。', 409);
        return controller.signal.aborted || json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }
    if (
      api === 'api' &&
      projects === 'projects' &&
      projectId &&
      resource === 'subagents' &&
      ((parts.length === 4 && method === 'GET') ||
        (parts.length === 5 &&
          (id === 'preview' || id === 'apply' || id === 'manage' || id === 'auto') &&
          method === 'POST'))
    ) {
      if (url.searchParams.size > 1 || (url.searchParams.size && !url.searchParams.has('mode')))
        throw new AppError('INVALID_INPUT', '请求字段无效。', 400);
      const mode = modeSchema.parse(url.searchParams.get('mode') ?? 'readonly');
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) throw new AppError('NOT_FOUND', '项目不存在。', 404);
      const load = () =>
        listSubagents({
          projectId,
          projectRoot,
          mode,
          profiles: agents.list(projectId),
          grants: store?.get('projects', projectId).autoSubagents,
        });
      if (method === 'GET') return json(res, await load());
      if (id === 'auto') {
        if (!store || mode !== 'edit')
          throw new AppError('FORBIDDEN', '仅允许在项目管理页修改授权。', 403);
        const input = z
          .strictObject({
            id: z.string(),
            version: z.string(),
            enabled: z.boolean(),
            confirmed: z.literal(true),
          })
          .parse(await body(req));
        const controller = new AbortController();
        const cancel = () => controller.abort();
        res.once('close', cancel);
        try {
          const result = await setAutoSubagentGrant(
            store,
            { projectId, projectRoot, signal: controller.signal },
            input,
            load,
          );
          return controller.signal.aborted || json(res, result);
        } finally {
          res.off('close', cancel);
        }
      }
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const raw = await body(req, 400_000);
        const request = { projectId, mode, signal: controller.signal };
        const result =
          id === 'apply'
            ? await creation.apply(raw, request)
            : id === 'manage'
              ? await creation.manage(raw, request)
              : await creation.preview(raw, request);
        return controller.signal.aborted || json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }
    if (
      api !== 'api' ||
      projects !== 'projects' ||
      projectId === undefined ||
      resource !== 'agents'
    )
      return false;
    if (parts.length === 4 && method === 'GET') return json(res, { items: agents.list(projectId) });
    if (parts.length === 4 && method === 'POST')
      return json(res, { agent: agents.create(projectId, await body(req)) }, 201);
    if (parts.length === 5 && id && method === 'GET')
      return json(res, { agent: agents.card(projectId, id) });
    if (parts.length === 5 && id && method === 'PATCH')
      return json(res, { agent: agents.update(projectId, id, await body(req)) });
    if (
      parts.length === 6 &&
      id &&
      method === 'POST' &&
      (action === 'archive' || action === 'duplicate')
    ) {
      const { baseRevisionId } = baseRevision.parse(await body(req));
      return action === 'archive'
        ? json(res, { agent: agents.archive(projectId, id, baseRevisionId) })
        : json(res, { agent: agents.duplicate(projectId, id, baseRevisionId) }, 201);
    }
    throw new AppError('NOT_FOUND', '接口不存在。', 404);
  };
}
