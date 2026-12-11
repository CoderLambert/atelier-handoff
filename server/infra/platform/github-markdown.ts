/**
 * @file 提供公开 GitHub 仓库目录树缓存检索与单文件安全拉取底层能力。
 * @implementation 严格限制 github.com/raw.githubusercontent.com HTTPS 域名防 SSRF，10 分钟内存缓存 Git Trees，带超时与字节上限保护。
 * @updated 2026-12-11T07:25:00-08:00
 */
import { AppError } from '#shared/errors.js';

const TREE_CACHE_TTL_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_PREVIEW_BYTES = 512 * 1024;
const USER_AGENT = 'Atelier-Github-Catalog/1.0';

interface TreeCacheEntry {
  expiresAt: number;
  paths: string[];
}

const treeCache = new Map<string, TreeCacheEntry>();

export function clearGithubTreeCache() {
  treeCache.clear();
}

export function normalizeGithubBlobToRawUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i);
  if (!match) return trimmed;
  const [, owner, repo, branch, filePath] = match;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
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
    const normalized = normalizeGithubBlobToRawUrl(cleanUrl);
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

export async function fetchGithubRepoTreePaths(
  repo: { id: string; label: string; owner: string; repo: string; branch: string },
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string[]> {
  const cacheKey = `${repo.owner}/${repo.repo}@${repo.branch}`;
  const cached = treeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.paths;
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
        'User-Agent': USER_AGENT,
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
    treeCache.set(cacheKey, {
      expiresAt: Date.now() + TREE_CACHE_TTL_MS,
      paths,
    });
    return paths;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function fetchGithubRawMarkdown(
  rawUrl: string,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  let rawText: string;
  try {
    const response = await fetchFn(rawUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new AppError(
        'UPSTREAM_ERROR',
        `拉取 GitHub 文件失败 (HTTP ${response.status})，请检查链接是否公开可访问。`,
        response.status === 404 ? 404 : 502,
      );
    }
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > MAX_PREVIEW_BYTES) {
      throw new AppError('UPLOAD_TOO_LARGE', '远程文件体积超过 512KB 上限，无法预览。', 413);
    }
    rawText = await response.text();
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (signal?.aborted) {
      throw new AppError('REQUEST_ABORTED', '请求已取消。', 499);
    }
    throw new AppError(
      'UPSTREAM_ERROR',
      `无法访问 GitHub 文件：${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_PREVIEW_BYTES) {
    throw new AppError('UPLOAD_TOO_LARGE', '远程文件体积超过 512KB 上限，无法预览。', 413);
  }
  return rawText;
}
