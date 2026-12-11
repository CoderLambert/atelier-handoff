/**
 * @file 提供项目智能体的配置和版本操作及 GitHub 公开智能体检索预览 HTTP 接口。
 * @implementation 按路径匹配项目智能体 CRUD/版本操作及 /api/agents/github/search、/api/agents/github/preview，复用领域服务校验配置。
 * @updated 2026-12-11T07:16:00-08:00
 */
import { z } from 'zod';
import { githubAgentPreviewInputSchema } from '#shared/agents/github-import.js';
import { AppError } from '#shared/errors.js';
import { previewGithubAgent, searchGithubAgents } from '#server/infra/agent/github-import.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const baseRevision = z.object({ baseRevisionId: z.string().uuid() });

export function createAgentRoutes(
  agents: Pick<AgentProfiles, 'list' | 'create' | 'card' | 'update' | 'archive' | 'duplicate'>,
): RouteHandler {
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
