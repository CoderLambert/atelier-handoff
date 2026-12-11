/**
 * @file 提供已知 GitHub 开源顾问仓库检索、单文件链接预览转换与本地落盘导入能力。
 * @implementation 10 分钟内存缓存 Git Trees 索引；预览严格限制 github.com/raw.githubusercontent.com 防 SSRF；落盘校验 ID 防止路径穿越。
 * @updated 2026-12-11T06:00:00-08:00
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  convertExternalAgentMarkdown,
  KNOWN_ADVISOR_REPOS,
  matchKnownGithubRepoPaths,
  normalizeGithubRawUrl,
  parseAdvisorMarkdown,
  type AdvisorImportResponse,
  type GithubAdvisorPreviewInput,
  type GithubAdvisorPreviewResponse,
  type GithubAdvisorSearchItem,
  type GithubAdvisorSearchResponse,
  type KnownGithubAdvisorRepo,
} from '#shared/advisors/index.js';
import { AppError } from '#shared/errors.js';
import { clearAdvisorLoaderCache } from './loader.js';
import { loadAdvisorCatalog, type AdvisorDirectoryOptions } from './registry.js';

const TREE_CACHE_TTL_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_PREVIEW_BYTES = 512 * 1024;
const MAX_SEARCH_RESULTS = 80;

interface RepoCacheEntry {
  expiresAt: number;
  items: GithubAdvisorSearchItem[];
}

const repoTreeCache = new Map<string, RepoCacheEntry>();

export function clearGithubRepoCache() {
  repoTreeCache.clear();
}

export function resolveAllowedGithubRawUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('INVALID_INPUT', '请输入有效的 GitHub HTTPS 链接。', 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('INVALID_INPUT', '仅支持 HTTPS GitHub 链接。', 400);
  }
  const cleanUrl = `${parsed.origin}${parsed.pathname}`;
  if (parsed.hostname === 'github.com') {
    const normalized = normalizeGithubRawUrl(cleanUrl);
    if (normalized === cleanUrl) {
      throw new AppError(
        'INVALID_INPUT',
        '请提供具体的文件链接（例如 https://github.com/owner/repo/blob/main/file.md）。',
        400,
      );
    }
    return normalized;
  }
  if (parsed.hostname === 'raw.githubusercontent.com') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 4) {
      throw new AppError('INVALID_INPUT', 'raw.githubusercontent.com 链接路径不完整。', 400);
    }
    return cleanUrl;
  }
  throw new AppError(
    'INVALID_INPUT',
    '仅支持 github.com 或 raw.githubusercontent.com 的公开文件链接。',
    400,
  );
}

async function fetchRepoItems(
  repo: KnownGithubAdvisorRepo,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<GithubAdvisorSearchItem[]> {
  const cached = repoTreeCache.get(repo.id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }

  const treeUrl = `https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/${repo.branch}?recursive=1`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const response = await fetchFn(treeUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Atelier-Advisor-Importer/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      const rateRemaining = response.headers.get('x-ratelimit-remaining');
      if (response.status === 403 && rateRemaining === '0') {
        throw new Error(`仓库 ${repo.label} 触发 GitHub 匿名 API 限流`);
      }
      throw new Error(`仓库 ${repo.label} 索引拉取失败 (HTTP ${response.status})`);
    }
    const payload = (await response.json()) as {
      tree?: Array<{ path?: string; type?: string }>;
    };
    const paths = (payload.tree ?? [])
      .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
      .map((entry) => entry.path as string);
    const items = matchKnownGithubRepoPaths(repo, paths);
    repoTreeCache.set(repo.id, {
      expiresAt: Date.now() + TREE_CACHE_TTL_MS,
      items,
    });
    return items;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  let rawText = '';
  try {
    const response = await fetchFn(rawUrl, {
      headers: {
        'User-Agent': 'Atelier-Advisor-Importer/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new AppError(
        'GITHUB_FETCH_FAILED',
        `拉取文件失败 (HTTP ${response.status})，请确认仓库为公开且路径存在。`,
        response.status === 404 ? 404 : 502,
      );
    }
    rawText = await response.text();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('GITHUB_FETCH_FAILED', '拉取 GitHub 文件超时或网络不可达。', 502);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_PREVIEW_BYTES) {
    throw new AppError('UPLOAD_TOO_LARGE', '远程文件超过 512 KB 限制，不适合作为顾问注入。', 413);
  }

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
