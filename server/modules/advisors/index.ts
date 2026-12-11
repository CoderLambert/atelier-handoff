/**
 * @file 专家顾问服务端领域的唯一对外出口。
 * @implementation 暴露 AdvisorService 工厂函数，封装目录读取与运行期专家解析，满足依赖边界规则。
 * @updated 2026-12-11T04:42:00-08:00
 */
import type { AdvisorCatalogResponse } from '#shared/advisors/index.js';
import type { Mode } from '#shared/types.js';
import {
  loadAdvisorCatalog,
  type AdvisorCatalogScope,
  type AdvisorDirectoryOptions,
} from './registry.js';
import { resolveRunAdvisor, type ResolvedRunAdvisor } from './resolver.js';

export type { AdvisorCatalogScope, AdvisorDirectoryOptions, ResolvedRunAdvisor };
export { clearAdvisorLoaderCache } from './loader.js';

export interface AdvisorService {
  catalog(scope: AdvisorCatalogScope): AdvisorCatalogResponse;
  resolveForRun(params: {
    advisorId: string;
    workspaceFree: boolean;
    projectPath: string | null;
    agentRevisionId?: string;
    requestedMode: Mode;
  }): ResolvedRunAdvisor;
}

export function createAdvisorService(options: AdvisorDirectoryOptions = {}): AdvisorService {
  return {
    catalog: (scope) => loadAdvisorCatalog(scope, options),
    resolveForRun: (params) => resolveRunAdvisor(params, options),
  };
}
