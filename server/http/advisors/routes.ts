/**
 * @file 注册专家顾问目录与 GitHub 检索/预览/导入 HTTP 路由。
 * @implementation 提供 GET /api/advisors、GET /api/advisors/github/search、POST /api/advisors/github/preview 与 POST /api/advisors/import。
 * @updated 2026-12-11T06:00:00-08:00
 */
import {
  advisorImportInputSchema,
  githubAdvisorPreviewInputSchema,
} from '#shared/advisors/index.js';
import type { AdvisorService } from '#server/modules/advisors/index.js';
import type { Store } from '#server/store.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createAdvisorRoutes(
  store: Pick<Store, 'get'>,
  advisors: Pick<AdvisorService, 'catalog' | 'searchGithub' | 'previewGithub' | 'importMarkdown'>,
): RouteHandler {
  return async ({ method, url, req, res }) => {
    if (method === 'GET' && url.pathname === '/api/advisors') {
      const workspaceFree = url.searchParams.get('workspaceFree') === '1';
      const projectId = url.searchParams.get('projectId')?.trim() || null;
      const projectPath =
        !workspaceFree && projectId ? store.get('projects', projectId).path : null;
      return json(res, advisors.catalog({ workspaceFree, projectPath }));
    }

    if (method === 'GET' && url.pathname === '/api/advisors/github/search') {
      const repoId = url.searchParams.get('repo')?.trim() || undefined;
      const query = url.searchParams.get('q')?.trim() || undefined;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const result = await advisors.searchGithub({ repoId, query }, controller.signal);
        if (controller.signal.aborted) return true;
        return json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }

    if (method === 'POST' && url.pathname === '/api/advisors/github/preview') {
      const input = githubAdvisorPreviewInputSchema.parse(await body(req));
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const result = await advisors.previewGithub(input, controller.signal);
        if (controller.signal.aborted) return true;
        return json(res, result);
      } finally {
        res.off('close', cancel);
      }
    }

    if (method === 'POST' && url.pathname === '/api/advisors/import') {
      const input = advisorImportInputSchema.parse(await body(req));
      const projectPath =
        input.target === 'project' && input.projectId
          ? store.get('projects', input.projectId).path
          : null;
      const saved = advisors.importMarkdown({
        markdown: input.markdown,
        target: input.target,
        projectPath,
        overwrite: input.overwrite,
      });
      return json(res, saved, 201);
    }

    return false;
  };
}
