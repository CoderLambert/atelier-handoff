/**
 * @file 提供已知 GitHub 智能体/Subagent 仓库检索与单文件预览解析能力。
 * @implementation 复用底层 GitHub 目录树缓存与 SSRF 安全拉取，按关键词打分排序并将 Markdown 解析为 AgentConfig 草稿。
 * @updated 2026-12-11T07:16:00-08:00
 */
import {
  KNOWN_AGENT_REPOS,
  matchKnownGithubAgentPaths,
  parseGithubAgentMarkdown,
  type GithubAgentPreviewInput,
  type GithubAgentPreviewResponse,
  type GithubAgentSearchItem,
  type GithubAgentSearchResponse,
} from '#shared/agents/github-import.js';
import { AppError } from '#shared/errors.js';
import {
  fetchGithubRawMarkdown,
  fetchGithubRepoTreePaths,
  resolveAllowedGithubRawUrl,
} from '../platform/github-markdown.js';

const MAX_SEARCH_RESULTS = 80;

export async function searchGithubAgents(
  params: { repoId?: string; query?: string },
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GithubAgentSearchResponse> {
  const targetRepos = params.repoId
    ? KNOWN_AGENT_REPOS.filter((repo) => repo.id === params.repoId)
    : KNOWN_AGENT_REPOS;
  if (params.repoId && targetRepos.length === 0) {
    throw new AppError('INVALID_INPUT', `未知的智能体仓库标识：${params.repoId}`, 400);
  }

  const warnings: string[] = [];
  const settled = await Promise.allSettled(
    targetRepos.map(async (repo) => {
      const paths = await fetchGithubRepoTreePaths(repo, fetchFn, signal);
      return matchKnownGithubAgentPaths(repo, paths);
    }),
  );

  const allItems: GithubAgentSearchItem[] = [];
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      allItems.push(...outcome.value);
    } else if (outcome.reason instanceof Error) {
      warnings.push(outcome.reason.message);
    } else {
      warnings.push(String(outcome.reason));
    }
  }

  const normalizedQuery = (params.query ?? '').trim().toLowerCase();
  const terms = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

  const filtered =
    terms.length === 0
      ? allItems
      : allItems.filter((item) => {
          const haystack =
            `${item.title} ${item.path} ${item.category} ${item.repoLabel}`.toLowerCase();
          return terms.every((term) => haystack.includes(term));
        });

  filtered.sort((a, b) => {
    if (normalizedQuery) {
      const aExact = a.title.toLowerCase().includes(normalizedQuery) ? 0 : 1;
      const bExact = b.title.toLowerCase().includes(normalizedQuery) ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
    }
    return a.title.localeCompare(b.title);
  });

  return {
    repos: KNOWN_AGENT_REPOS,
    items: filtered.slice(0, MAX_SEARCH_RESULTS),
    totalMatched: filtered.length,
    warnings,
  };
}

export async function previewGithubAgent(
  input: GithubAgentPreviewInput,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GithubAgentPreviewResponse> {
  const rawUrl = resolveAllowedGithubRawUrl(input.url);
  const rawText = await fetchGithubRawMarkdown(rawUrl, fetchFn, signal);
  const pathname = new URL(rawUrl).pathname;
  const parsed = parseGithubAgentMarkdown(rawText, pathname);
  return {
    rawUrl,
    ...parsed,
  };
}
