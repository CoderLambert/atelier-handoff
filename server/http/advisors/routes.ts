/**
 * @file 注册专家顾问只读目录 HTTP 路由。
 * @implementation 提供 GET /api/advisors，支持按 projectId 或 workspaceFree=1 返回当前可用专家清单与诊断提示。
 * @updated 2026-12-11T04:46:00-08:00
 */
import type { AdvisorService } from '#server/modules/advisors/index.js';
import type { Store } from '#server/store.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createAdvisorRoutes(
  store: Pick<Store, 'get'>,
  advisors: Pick<AdvisorService, 'catalog'>,
): RouteHandler {
  return ({ method, url, res }) => {
    if (method !== 'GET' || url.pathname !== '/api/advisors') return false;
    const workspaceFree = url.searchParams.get('workspaceFree') === '1';
    const projectId = url.searchParams.get('projectId')?.trim() || null;
    const projectPath = !workspaceFree && projectId ? store.get('projects', projectId).path : null;
    return json(res, advisors.catalog({ workspaceFree, projectPath }));
  };
}
