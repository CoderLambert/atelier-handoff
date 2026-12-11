/**
 * @file 提供已知 GitHub 开源顾问仓库检索、单文件链接预览转换与本地落盘导入能力。
 * @implementation 复用 platform/github-markdown 的目录树缓存与安全拉取能力，防 SSRF 与路径穿越。
 * @updated 2026-12-11T07:25:00-08:00
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  convertExternalAgentMarkdown,
  KNOWN_ADVISOR_REPOS,
  matchKnownGithubRepoPaths,
  parseAdvisorMarkdown,
  type AdvisorImportResponse,
  type GithubAdvisorPreviewInput,
  type GithubAdvisorPreviewResponse,
  type GithubAdvisorSearchItem,
  type GithubAdvisorSearchResponse,
  type KnownGithubAdvisorRepo,
} from '#shared/advisors/index.js';
import { AppError } from '#shared/errors.js';
import {
  clearGithubTreeCache,
  fetchGithubRawMarkdown,
  fetchGithubRepoTreePaths,
  resolveAllowedGithubRawUrl,
} from '#server/infra/platform/github-markdown.js';
import { clearAdvisorLoaderCache } from './loader.js';
import { loadAdvisorCatalog, type AdvisorDirectoryOptions } from './registry.js';

const MAX_SEARCH_RESULTS = 80;

export { resolveAllowedGithubRawUrl };

export function clearGithubRepoCache() {
  clearGithubTreeCache();
}

async function fetchRepoItems(
  repo: KnownGithubAdvisorRepo,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<GithubAdvisorSearchItem[]> {
  const paths = await fetchGithubRepoTreePaths(repo, fetchFn, signal);
  return matchKnownGithubRepoPaths(repo, paths);
}

export async function searchGithubAdvisors(
  params: { repoId?: string; query?: string },
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GithubAdvisorSearchResponse> {
  const repoId = params.repoId?.trim();
  const targetRepos =
    repoId && repoId !== 'all'
      ? KNOWN_ADVISOR_REPOS.filter((repo) => repo.id === repoId)
      : KNOWN_ADVISOR_REPOS;

  if (targetRepos.length === 0) {
    throw new AppError('INVALID_INPUT', `未知仓库标识：${repoId}`, 400);
  }

  const warnings: string[] = [];
  const results = await Promise.allSettled(
    targetRepos.map((repo) => fetchRepoItems(repo, fetchFn, signal)),
  );

  const combined: GithubAdvisorSearchItem[] = [];
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    if (!result) continue;
    if (result.status === 'fulfilled') {
      combined.push(...result.value);
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
      warnings.push(reason);
    }
  }

  if (combined.length === 0 && warnings.length > 0) {
    throw new AppError(
      'GITHUB_SEARCH_FAILED',
      `${warnings[0]}。你仍可直接粘贴 GitHub 文件链接进行导入。`,
      502,
    );
  }

  const keyword = params.query?.trim().toLowerCase() ?? '';
  const terms = keyword ? keyword.split(/\s+/).filter(Boolean) : [];
  const filtered = terms.length
    ? combined.filter((item) => {
        const haystack =
          `${item.title} ${item.path} ${item.category} ${item.repoLabel} ${item.suggestedDomain}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
    : combined;

  return {
    repos: KNOWN_ADVISOR_REPOS,
    items: filtered.slice(0, MAX_SEARCH_RESULTS),
    totalMatched: filtered.length,
    warnings,
  };
}

export async function previewGithubAdvisor(
  input: GithubAdvisorPreviewInput,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GithubAdvisorPreviewResponse> {
  const rawUrl = resolveAllowedGithubRawUrl(input.url);
  const rawText = await fetchGithubRawMarkdown(rawUrl, fetchFn, signal);

  const markdown = convertExternalAgentMarkdown(rawText, {
    sourceName: rawUrl,
    id: input.id,
    domain: input.domain,
    mode: input.mode,
  });
  const parsed = parseAdvisorMarkdown(markdown);

  return {
    rawUrl,
    markdown,
    estimatedTokens: parsed.estimatedTokens,
    frontmatter: {
      id: parsed.frontmatter.id,
      name: parsed.frontmatter.name,
      domain: parsed.frontmatter.domain,
      mode: parsed.frontmatter.mode,
      summary: parsed.frontmatter.summary,
      triggers: parsed.frontmatter.triggers,
    },
    sections: {
      mission: parsed.sections.mission,
      criticalRules: parsed.sections.criticalRules,
      checklist: parsed.sections.checklist,
    },
  };
}

export function importAdvisorMarkdown(
  params: {
    markdown: string;
    target: 'user' | 'project';
    projectPath: string | null;
    overwrite?: boolean;
  },
  options: AdvisorDirectoryOptions = {},
): AdvisorImportResponse {
  let parsed: ReturnType<typeof parseAdvisorMarkdown>;
  try {
    parsed = parseAdvisorMarkdown(params.markdown);
  } catch (error) {
    const message = error instanceof Error ? error.message : '顾问 Markdown 格式校验失败';
    throw new AppError('INVALID_INPUT', message, 400);
  }

  if (params.target === 'project' && !params.projectPath) {
    throw new AppError('INVALID_INPUT', '当前会话未绑定项目工作区，无法保存到项目目录。', 400);
  }

  const userDir = options.userDir ?? join(homedir(), '.atelier', 'advisors');
  const targetDir =
    params.target === 'project'
      ? join(params.projectPath as string, '.atelier', 'advisors')
      : userDir;

  const fileName = `${parsed.frontmatter.id}.md`;
  const targetPath = resolve(targetDir, fileName);
  const resolvedBase = resolve(targetDir);
  if (!targetPath.startsWith(`${resolvedBase}/`) && !targetPath.startsWith(`${resolvedBase}\\`)) {
    throw new AppError('INVALID_INPUT', '非法的顾问文件标识。', 400);
  }

  if (existsSync(targetPath) && !params.overwrite) {
    throw new AppError(
      'ADVISOR_EXISTS',
      `已存在 ID 为 "${parsed.frontmatter.id}" 的顾问文件，是否覆盖？`,
      409,
    );
  }

  mkdirSync(targetDir, { recursive: true });
  const normalizedContent = params.markdown.endsWith('\n')
    ? params.markdown
    : `${params.markdown}\n`;
  writeFileSync(targetPath, normalizedContent, 'utf8');
  clearAdvisorLoaderCache();

  const catalog = loadAdvisorCatalog(
    {
      workspaceFree: false,
      projectPath: params.target === 'project' ? params.projectPath : null,
    },
    options,
  );
  const item = catalog.items.find((entry) => entry.id === parsed.frontmatter.id);
  if (!item) {
    throw new AppError('INTERNAL_ERROR', '顾问已保存但重新加载失败，请检查文件内容。', 500);
  }

  return { item, savedPath: targetPath };
}
