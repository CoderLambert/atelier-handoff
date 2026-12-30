/**
 * @file 实现外部插件的 GitHub 链接解析、Tree 校验、40 位 Commit SHA 锁定与逐文件 Blob 哈希下载。
 * @implementation 复用与 github-skill.ts 一致的分支路径消歧策略，拒绝符号链接、子模块、路径穿越、大小写冲突与任意 Blob 篡改。
 * @updated 2026-12-17T16:20:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { ExternalPluginManifestFile, ExternalPluginSource } from '#shared/plugins/index.js';
import {
  assertUniqueCaseInsensitivePaths,
  computePackageDigest,
  EXTERNAL_PLUGIN_LIMITS,
  EXTERNAL_PLUGIN_MANIFEST_FILE,
  gitBlobSha1,
  parseAndValidatePluginManifest,
  validatePluginSnippetPackFiles,
  type ExternalPackageFileContent,
  type ExternalPackageFileEntry,
} from './package-validator.js';

const oidSchema = z.string().regex(/^[a-f0-9]{40}$/u);
const treeEntrySchema = z.object({
  path: z.string().min(1),
  mode: z.string(),
  type: z.enum(['blob', 'tree', 'commit']),
  sha: oidSchema,
  size: z.number().int().nonnegative().optional(),
});
const gitTreeSchema = z.object({
  sha: oidSchema,
  truncated: z.boolean(),
  tree: z.array(treeEntrySchema),
});
const gitCommitSchema = z.object({
  sha: oidSchema,
  commit: z.object({ tree: z.object({ sha: oidSchema }) }),
});

type TreeEntry = z.infer<typeof treeEntrySchema>;

export interface ParsedGithubPluginUrl {
  owner: string;
  repo: string;
  parts: string[];
}

export interface GithubPluginPreviewResult {
  manifest: ExternalPluginManifestFile;
  source: Extract<ExternalPluginSource, { kind: 'github' }>;
  files: ExternalPackageFileEntry[];
  totalBytes: number;
  packageDigest: string;
  manifestBytes: Buffer;
}

const invalidUrl = () =>
  new AppError(
    'PLUGIN_SOURCE_INVALID',
    '请输入公开 GitHub 仓库或子目录的 HTTPS 链接（例如 https://github.com/owner/repo 或 .../tree/main/subdir）。',
    400,
  );
const notFound = () =>
  new AppError(
    'GITHUB_PLUGIN_NOT_FOUND',
    '找不到链接指向的 GitHub 分支、目录或 atelier-plugin.json。',
    404,
  );
const sourceChanged = () =>
  new AppError('PLUGIN_SOURCE_CHANGED', '远端插件版本或文件校验哈希已变化，请重新预览。', 409);
const tooLarge = () =>
  new AppError('PLUGIN_PACKAGE_TOO_LARGE', '外部插件包文件数量或体积超过安全上限。', 413);
const truncatedError = () =>
  new AppError('GITHUB_PLUGIN_TRUNCATED', 'GitHub 目录树被截断，请指定更精确的子目录链接。', 422);

function encodeUrlPath(filePath: string): string {
  return filePath.split('/').map(encodeURIComponent).join('/');
}

export function parseGithubPluginUrl(value: string): ParsedGithubPluginUrl {
  let url: URL;
  let segments: string[];
  try {
    url = new URL(value);
    segments = url.pathname
      .replace(/^\/|\/$/gu, '')
      .split('/')
      .map(decodeURIComponent);
  } catch {
    throw invalidUrl();
  }
  const [owner, rawRepo, page, ...tail] = segments;
  const repo = rawRepo?.replace(/\.git$/iu, '');
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hostname !== 'github.com' ||
    !owner ||
    !/^[\w-]+$/u.test(owner) ||
    !repo ||
    !/^[\w.-]+$/u.test(repo) ||
    ['.', '..'].includes(repo) ||
    (page && (page !== 'tree' || !tail.length))
  ) {
    throw invalidUrl();
  }
  const parts = page ? tail : [];
  if (
    parts.length > 32 ||
    parts.some(
      (part) =>
        !part ||
        /[\\\u0000-\u001f\u007f]/u.test(part) ||
        part.split('/').some((seg) => !seg || seg === '.' || seg === '..'),
    )
  ) {
    throw invalidUrl();
  }
  return { owner, repo, parts };
}

function refPathCandidates(parts: readonly string[]): Array<{ ref: string; subdir: string }> {
  if (!parts.length) return [{ ref: 'HEAD', subdir: '' }];
  const count = parts[0]?.includes('/') ? 1 : parts.length;
  return Array.from({ length: count }, (_, index) => {
    const length = index + 1;
    return {
      ref: parts.slice(0, length).join('/'),
      subdir: parts.slice(length).join('/'),
    };
  }).filter(({ ref, subdir }) => ref.length <= 1024 && subdir.length <= 1024);
}

async function readResponseBytes(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw sourceChanged();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}

async function runParallel<T, U>(
  values: readonly T[],
  worker: (value: T) => Promise<U>,
): Promise<U[]> {
  const results: U[] = [];
  const entries = values.entries();
  await Promise.all(
    Array.from({ length: Math.min(values.length, 8) }, async () => {
      for (const [index, value] of entries) {
        results[index] = await worker(value);
      }
    }),
  );
  return results;
}

function collectPackageEntries(entries: readonly TreeEntry[]): {
  files: ExternalPackageFileEntry[];
  totalBytes: number;
} {
  if (entries.length > EXTERNAL_PLUGIN_LIMITS.maxEntries) throw tooLarge();
  const files: ExternalPackageFileEntry[] = [];
  let totalBytes = 0;

  for (const entry of entries) {
    if (entry.type === 'tree' && entry.mode === '040000') continue;
    // Reject symlinks (120000), submodules (160000), and any non-regular blobs.
    if (
      entry.type !== 'blob' ||
      !['100644', '100755'].includes(entry.mode) ||
      entry.size === undefined
    ) {
      throw new AppError(
        'PLUGIN_PACKAGE_UNSUPPORTED_ENTRY',
        `外部插件包包含不受支持的文件类型或符号链接：${entry.path}`,
        422,
      );
    }
    const maxAllowed =
      entry.path === EXTERNAL_PLUGIN_MANIFEST_FILE
        ? EXTERNAL_PLUGIN_LIMITS.maxManifestBytes
        : EXTERNAL_PLUGIN_LIMITS.maxFileBytes;
    if (entry.size > maxAllowed) throw tooLarge();
    totalBytes += entry.size;
    if (totalBytes > EXTERNAL_PLUGIN_LIMITS.maxTotalBytes) throw tooLarge();
    files.push({ path: entry.path, sha: entry.sha, size: entry.size });
  }

  assertUniqueCaseInsensitivePaths(files.map((item) => item.path));
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, totalBytes };
}

export async function previewGithubPlugin(
  sourceUrl: string,
  request: typeof fetch,
  options: { pinnedCommitSha?: string; signal?: AbortSignal } = {},
): Promise<GithubPluginPreviewResult> {
  const parsed = parseGithubPluginUrl(sourceUrl);
  const { owner, repo } = parsed;
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
  const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}`;
  const controller = new AbortController();
  const operationSignal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(60_000),
    ...(options.signal ? [options.signal] : []),
  ]);

  const transport = (url: string) =>
    request(url, {
      redirect: 'error',
      headers: { 'User-Agent': 'atelier-plugin-installer' },
      signal: AbortSignal.any([operationSignal, AbortSignal.timeout(12_000)]),
    });

  async function readUrl(
    url: string,
    limit: number,
    allowMissing = false,
  ): Promise<Buffer | undefined> {
    const response = await transport(url);
    if (allowMissing && [404, 422].includes(response.status)) {
      await response.body?.cancel();
      return undefined;
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.get('x-ratelimit-remaining') === '0' ||
            response.headers.has('retry-after')))
      ) {
        throw new AppError(
          'GITHUB_RATE_LIMIT',
          'GitHub API 请求达到频率限制，请稍后重试。',
          429,
          true,
        );
      }
      throw new AppError(
        'PLUGIN_SOURCE_HTTP',
        `GitHub 返回 HTTP ${response.status}。`,
        response.status === 404 ? 404 : 502,
      );
    }
    return readResponseBytes(response, limit);
  }

  async function fetchTree(sha: string, recursive: boolean): Promise<TreeEntry[]> {
    const bytes = await readUrl(
      `${apiBase}/git/trees/${sha}${recursive ? '?recursive=1' : ''}`,
      12 * 1024 * 1024,
    );
    if (!bytes) throw notFound();
    const parsedTree = gitTreeSchema.parse(JSON.parse(bytes.toString('utf8')));
    if (parsedTree.sha !== sha) throw sourceChanged();
    if (parsedTree.truncated) throw truncatedError();
    return parsedTree.tree;
  }

  async function locateCandidate(
    ref: string,
    subdir: string,
    pinnedCommitSha?: string,
  ): Promise<{ ref: string; subdir: string; commitSha: string; treeSha: string } | undefined> {
    const bytes = await readUrl(
      `${apiBase}/commits/${encodeURIComponent(pinnedCommitSha ?? ref)}`,
      2 * 1024 * 1024,
      true,
    );
    if (!bytes) return undefined;
    const commit = gitCommitSchema.parse(JSON.parse(bytes.toString('utf8')));
    if (pinnedCommitSha && commit.sha !== pinnedCommitSha) throw sourceChanged();
    let treeSha = commit.commit.tree.sha;
    for (const part of subdir ? subdir.split('/') : []) {
      const child = (await fetchTree(treeSha, false)).find((entry) => entry.path === part);
      if (!child || child.type !== 'tree' || child.mode !== '040000') return undefined;
      treeSha = child.sha;
    }
    return { ref, subdir, commitSha: commit.sha, treeSha };
  }

  try {
    let located: { ref: string; subdir: string; commitSha: string; treeSha: string } | undefined;
    for (const candidate of refPathCandidates(parsed.parts)) {
      located = await locateCandidate(candidate.ref, candidate.subdir, options.pinnedCommitSha);
      if (located) break;
    }
    if (!located) throw notFound();

    const treeEntries = await fetchTree(located.treeSha, true);
    const { files, totalBytes } = collectPackageEntries(treeEntries);
    const manifestEntry = files.find((item) => item.path === EXTERNAL_PLUGIN_MANIFEST_FILE);
    if (!manifestEntry) throw notFound();

    const repoRelativeManifest = located.subdir
      ? `${located.subdir}/${manifestEntry.path}`
      : manifestEntry.path;
    const manifestBytes = await readUrl(
      `${rawBase}/${located.commitSha}/${encodeUrlPath(repoRelativeManifest)}`,
      EXTERNAL_PLUGIN_LIMITS.maxManifestBytes,
    );
    if (!manifestBytes) throw notFound();
    if (
      manifestBytes.length !== manifestEntry.size ||
      gitBlobSha1(manifestBytes) !== manifestEntry.sha
    ) {
      throw sourceChanged();
    }

    let manifestText: string;
    try {
      manifestText = new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes);
    } catch {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        `${EXTERNAL_PLUGIN_MANIFEST_FILE} 必须使用 UTF-8 编码。`,
        422,
      );
    }
    const manifest = parseAndValidatePluginManifest(
      manifestText,
      new Set(files.map((item) => item.path)),
    );
    const packageDigest = computePackageDigest(files);

    return {
      manifest,
      source: {
        kind: 'github',
        owner,
        repo,
        ref: located.ref,
        subdir: located.subdir,
        commitSha: located.commitSha,
      },
      files,
      totalBytes,
      packageDigest,
      manifestBytes,
    };
  } finally {
    controller.abort();
  }
}

export async function downloadGithubPluginFiles(
  preview: GithubPluginPreviewResult,
  request: typeof fetch,
  signal?: AbortSignal,
): Promise<ExternalPackageFileContent[]> {
  const { owner, repo, commitSha, subdir } = preview.source;
  const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/${commitSha}`;
  const controller = new AbortController();
  const operationSignal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(90_000),
    ...(signal ? [signal] : []),
  ]);

  try {
    const downloaded = await runParallel(preview.files, async (file) => {
      if (file.path === EXTERNAL_PLUGIN_MANIFEST_FILE) {
        return { path: file.path, bytes: preview.manifestBytes };
      }
      const repoPath = subdir ? `${subdir}/${file.path}` : file.path;
      const response = await request(`${rawBase}/${encodeUrlPath(repoPath)}`, {
        redirect: 'error',
        headers: { 'User-Agent': 'atelier-plugin-installer' },
        signal: AbortSignal.any([operationSignal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new AppError(
          'PLUGIN_SOURCE_HTTP',
          `下载插件文件「${file.path}」失败（HTTP ${response.status}）。`,
          502,
        );
      }
      const bytes = await readResponseBytes(response, EXTERNAL_PLUGIN_LIMITS.maxFileBytes);
      if (bytes.length !== file.size || gitBlobSha1(bytes) !== file.sha) {
        throw sourceChanged();
      }
      return { path: file.path, bytes };
    });
    validatePluginSnippetPackFiles(preview.manifest, downloaded);
    return downloaded;
  } finally {
    controller.abort();
  }
}
