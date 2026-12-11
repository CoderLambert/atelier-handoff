/**
 * @file 专家顾问服务端领域的唯一对外出口。
 * @implementation 暴露 AdvisorService 工厂函数，封装目录读取、运行期解析与 GitHub 检索/预览/导入。
 * @updated 2026-12-11T06:00:00-08:00
 */
import type {
  AdvisorCatalogResponse,
  AdvisorImportResponse,
  GithubAdvisorPreviewInput,
  GithubAdvisorPreviewResponse,
  GithubAdvisorSearchResponse,
} from '#shared/advisors/index.js';
import type { Mode } from '#shared/types.js';
import {
  importAdvisorMarkdown,
  previewGithubAdvisor,
  searchGithubAdvisors,
} from './github-import.js';
import {
  loadAdvisorCatalog,
  type AdvisorCatalogScope,
  type AdvisorDirectoryOptions,
} from './registry.js';
import { resolveRunAdvisor, type ResolvedRunAdvisor } from './resolver.js';

export type { AdvisorCatalogScope, AdvisorDirectoryOptions, ResolvedRunAdvisor };
export { clearAdvisorLoaderCache } from './loader.js';
export { clearGithubRepoCache } from './github-import.js';

export interface AdvisorServiceOptions extends AdvisorDirectoryOptions {
  fetch?: typeof fetch;
}

export interface AdvisorService {
  catalog(scope: AdvisorCatalogScope): AdvisorCatalogResponse;
  resolveForRun(params: {
    advisorId: string;
    workspaceFree: boolean;
    projectPath: string | null;
    agentRevisionId?: string;
    requestedMode: Mode;
  }): ResolvedRunAdvisor;
  searchGithub(
    params: { repoId?: string; query?: string },
    signal?: AbortSignal,
  ): Promise<GithubAdvisorSearchResponse>;
  previewGithub(
    input: GithubAdvisorPreviewInput,
    signal?: AbortSignal,
  ): Promise<GithubAdvisorPreviewResponse>;
  importMarkdown(params: {
    markdown: string;
    target: 'user' | 'project';
    projectPath: string | null;
    overwrite?: boolean;
  }): AdvisorImportResponse;
}

export function createAdvisorService(options: AdvisorServiceOptions = {}): AdvisorService {
  return {
    catalog: (scope) => loadAdvisorCatalog(scope, options),
    resolveForRun: (params) => resolveRunAdvisor(params, options),
    searchGithub: (params, signal) => searchGithubAdvisors(params, options.fetch, signal),
    previewGithub: (input, signal) => previewGithubAdvisor(input, options.fetch, signal),
    importMarkdown: (params) => importAdvisorMarkdown(params, options),
  };
}
