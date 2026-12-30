/**
 * @file 提供单行与整文件 Git Blame（--porcelain / --line-porcelain）只读查询、200 行对齐窗口缓存与解析器。
 * @implementation 复用 LocalGit 受限执行环境与 resolveProjectPath 路径护栏，通过零 spawn 的 HEAD 解析与前后 stat 校验缓存 200 行窗口，支持整文件连续块合并、未提交行、未跟踪文件与 SHA-256 仓库。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  gitFileBlameResponse,
  gitPath,
  gitSafeRef,
  type GitFileBlameBlock,
  type GitFileBlameResponse,
} from '#shared/git/git-workbench.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { LocalGit } from './git-cli.js';

export interface GitLineBlame {
  readonly oid: string;
  readonly shortOid: string;
  readonly author: string;
  readonly authorTimeMs: number;
  readonly summary: string;
  readonly uncommitted: boolean;
}

const BLAME_WINDOW_SIZE = 200;
const BLAME_CACHE_TTL_MS = 30_000;
const BLAME_CACHE_MAX_ENTRIES = 128;
const MAX_PACKED_REFS_BYTES = 2 * 1024 * 1024;
const OID_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const ZERO_OID_PATTERN = /^0+$/u;
const OID_HEADER_REGEX = /^([0-9a-f]{40}|[0-9a-f]{64})\s+\d+\s+(\d+)/u;
const SAFE_REF_PATTERN = /^refs\/[^\0\r\n]+$/u;

interface BlameWindowCacheEntry {
  expiresAt: number;
  headKey: string;
  indexStat: string;
  fileStat: string;
  lines: Map<number, GitLineBlame>;
}

const blameWindowCache = new Map<string, BlameWindowCacheEntry>();

export function clearGitBlameCache(): void {
  blameWindowCache.clear();
}

function isMissingErrno(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  return error.code === 'ENOENT' || error.code === 'ENOTDIR';
}

async function statToken(path: string): Promise<string | null> {
  try {
    const info = await lstat(path, { bigint: true });
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  } catch (error) {
    if (isMissingErrno(error)) return 'ENOENT';
    return null;
  }
}

/**
 * 零子进程解析当前检出 HEAD 提交 OID（支持 detached HEAD、loose ref 与 packed-refs）。
 * 无法快速确定（如 reftable、未提交分支或超大 packed-refs）时返回 null 交由调用方回退。
 */
export async function resolveHeadFast(git: LocalGit): Promise<string | null> {
  let headRaw: string;
  try {
    headRaw = (await readFile(join(git.admin, 'HEAD'), 'utf8')).trim();
  } catch {
    return null;
  }
  if (OID_PATTERN.test(headRaw)) return headRaw;
  if (!headRaw.startsWith('ref:')) return null;

  const refName = headRaw.slice(4).trim();
  // Only resolve shared branch refs under refs/heads/; fail closed to CLI for per-worktree refs (refs/bisect/, refs/worktree/, etc.).
  if (
    !refName.startsWith('refs/heads/') ||
    !SAFE_REF_PATTERN.test(refName) ||
    refName.split('/').includes('..')
  ) {
    return null;
  }

  try {
    const loose = (await readFile(join(git.common, refName), 'utf8')).trim();
    // Loose refs always shadow packed-refs in Git; fail closed to CLI if symbolic or malformed.
    return OID_PATTERN.test(loose) ? loose : null;
  } catch (error) {
    if (!isMissingErrno(error)) return null;
  }

  try {
    const packedPath = join(git.common, 'packed-refs');
    const info = await lstat(packedPath, { bigint: true });
    if (!info.isFile() || info.size > BigInt(MAX_PACKED_REFS_BYTES)) return null;
    const packed = await readFile(packedPath, 'utf8');
    const suffix = ' ' + refName;
    for (const line of packed.split(/\r?\n/u)) {
      if (!line || line.startsWith('#') || line.startsWith('^')) continue;
      if (line.endsWith(suffix)) {
        const oid = line.slice(0, line.length - suffix.length);
        if (OID_PATTERN.test(oid)) return oid;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function parseGitBlamePorcelainWindow(output: string): Map<number, GitLineBlame> {
  const result = new Map<number, GitLineBlame>();
  if (!output.trim()) return result;

  const commitMeta = new Map<string, GitLineBlame>();
  const lines = output.split(/\r?\n/u);
  let i = 0;

  while (i < lines.length) {
    const header = lines[i] ?? '';
    const match = OID_HEADER_REGEX.exec(header);
    if (!match || !match[1] || !match[2]) {
      i += 1;
      continue;
    }
    const oid = match[1];
    const finalLine = Number.parseInt(match[2], 10);
    i += 1;

    const uncommitted = ZERO_OID_PATTERN.test(oid);
    let hasMeta = false;
    let author = '';
    let authorTimeSec = 0;
    let summary = '';

    while (i < lines.length) {
      const line = lines[i] ?? '';
      i += 1;
      if (line.startsWith('\t')) break;
      if (line.startsWith('author ')) {
        hasMeta = true;
        author = line.slice('author '.length).trim();
      } else if (line.startsWith('author-time ')) {
        hasMeta = true;
        const parsed = Number.parseInt(line.slice('author-time '.length).trim(), 10);
        if (Number.isFinite(parsed) && parsed >= 0) {
          authorTimeSec = parsed;
        }
      } else if (line.startsWith('summary ')) {
        hasMeta = true;
        summary = line.slice('summary '.length).trim();
      }
    }

    let entry = commitMeta.get(oid);
    if (hasMeta || !entry) {
      entry = {
        oid,
        shortOid: oid.slice(0, 7),
        author: author || entry?.author || (uncommitted ? 'Not Committed Yet' : 'Unknown'),
        authorTimeMs: authorTimeSec > 0 ? authorTimeSec * 1000 : (entry?.authorTimeMs ?? 0),
        summary: summary || entry?.summary || '',
        uncommitted,
      };
      commitMeta.set(oid, entry);
    }

    if (Number.isInteger(finalLine) && finalLine >= 1) {
      result.set(finalLine, entry);
    }
  }

  return result;
}

export function parseGitBlamePorcelain(output: string): GitLineBlame | null {
  const map = parseGitBlamePorcelainWindow(output);
  const first = map.values().next();
  return first.done ? null : first.value;
}

export async function readGitLineBlame(
  git: LocalGit,
  relativePath: string,
  line: number,
  signal?: AbortSignal,
): Promise<GitLineBlame | null> {
  if (!Number.isInteger(line) || line < 1) return null;
  // Enforce project root boundary (rejects .., symlinks, and sensitive paths).
  const resolvedPath = await resolveProjectPath(git.root, relativePath);

  const windowStart = Math.floor((line - 1) / BLAME_WINDOW_SIZE) * BLAME_WINDOW_SIZE + 1;
  const windowEnd = windowStart + BLAME_WINDOW_SIZE - 1;
  const cacheKey = `${git.repositoryId}\0${git.admin}\0${relativePath}\0${windowStart}`;

  const [fastHead, indexStat, fileStat] = await Promise.all([
    resolveHeadFast(git),
    statToken(join(git.admin, 'index')),
    statToken(resolvedPath),
  ]);
  const headKey = fastHead ?? (await git.oid('HEAD', signal)) ?? 'unborn';

  const cached = blameWindowCache.get(cacheKey);
  if (cached) {
    if (
      Date.now() < cached.expiresAt &&
      indexStat !== null &&
      fileStat !== null &&
      cached.headKey === headKey &&
      cached.indexStat === indexStat &&
      cached.fileStat === fileStat
    ) {
      blameWindowCache.delete(cacheKey);
      blameWindowCache.set(cacheKey, cached);
      return cached.lines.get(line) ?? null;
    }
    blameWindowCache.delete(cacheKey);
  }

  let raw: Buffer;
  try {
    raw = await git.run(
      ['blame', '--porcelain', '-L', `${windowStart},${windowEnd}`, '--', relativePath],
      {
        signal,
        allowExit: [128],
        maxBuffer: 4 * 1024 * 1024,
      },
    );
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'GIT_OUTPUT_LIMIT') throw error;
    // Fallback to single-line blame (uncached) when a wide/minified 200-line window exceeds 4 MiB.
    const singleRaw = await git.run(
      ['blame', '--porcelain', '-L', `${line},${line}`, '--', relativePath],
      {
        signal,
        allowExit: [128],
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    const singleOutput = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(
      singleRaw,
    );
    return parseGitBlamePorcelain(singleOutput);
  }
  // Use non-fatal UTF-8 decoding so a single non-UTF-8 source line never breaks blame with 409.
  const output = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(raw);
  const lines = parseGitBlamePorcelainWindow(output);

  if (indexStat !== null && fileStat !== null) {
    const [afterHead, afterIndexStat, afterFileStat] = await Promise.all([
      resolveHeadFast(git),
      statToken(join(git.admin, 'index')),
      statToken(resolvedPath),
    ]);
    const afterHeadKey =
      afterHead ?? (fastHead === null ? ((await git.oid('HEAD', signal)) ?? 'unborn') : null);
    if (
      afterHeadKey !== null &&
      afterHeadKey === headKey &&
      afterIndexStat === indexStat &&
      afterFileStat === fileStat
    ) {
      blameWindowCache.delete(cacheKey);
      if (blameWindowCache.size >= BLAME_CACHE_MAX_ENTRIES) {
        const oldest = blameWindowCache.keys().next().value;
        if (oldest !== undefined) blameWindowCache.delete(oldest);
      }
      blameWindowCache.set(cacheKey, {
        expiresAt: Date.now() + BLAME_CACHE_TTL_MS,
        headKey,
        indexStat,
        fileStat,
        lines,
      });
    }
  }

  return lines.get(line) ?? null;
}

const FILE_BLAME_MAX_LINES = 10_000;
const FILE_BLAME_MAX_BUFFER = 16 * 1024 * 1024;
const ZERO_OID_40 = '0'.repeat(40);

function parseGitFileBlameBlocks(output: string): {
  blocks: GitFileBlameBlock[];
  truncated: boolean;
} {
  const blocks: GitFileBlameBlock[] = [];
  if (!output.trim()) return { blocks, truncated: false };

  const rawLines = output.split(/\r?\n/u);
  let i = 0;
  let parsedLineCount = 0;
  let truncated = false;

  while (i < rawLines.length) {
    const header = rawLines[i] ?? '';
    const match = OID_HEADER_REGEX.exec(header);
    if (!match || !match[1] || !match[2]) {
      i += 1;
      continue;
    }

    const rawOid = match[1];
    const finalLine = Number.parseInt(match[2], 10);
    i += 1;

    const uncommitted = ZERO_OID_PATTERN.test(rawOid);
    const oid = uncommitted ? ZERO_OID_40 : rawOid;
    let author = '';
    let authorTimeSec = 0;
    let summary = '';

    while (i < rawLines.length) {
      const line = rawLines[i] ?? '';
      i += 1;
      if (line.startsWith('\t')) break;
      if (line.startsWith('author ')) {
        author = line.slice('author '.length).trim();
      } else if (line.startsWith('author-time ')) {
        const parsed = Number.parseInt(line.slice('author-time '.length).trim(), 10);
        if (Number.isFinite(parsed) && parsed >= 0) {
          authorTimeSec = parsed;
        }
      } else if (line.startsWith('summary ')) {
        summary = line.slice('summary '.length).trim();
      }
    }

    if (!Number.isInteger(finalLine) || finalLine < 1) continue;

    if (parsedLineCount >= FILE_BLAME_MAX_LINES) {
      truncated = true;
      break;
    }
    parsedLineCount += 1;

    const prev = blocks[blocks.length - 1];
    if (prev && prev.oid === oid && prev.endLine + 1 === finalLine) {
      prev.endLine = finalLine;
      continue;
    }

    blocks.push({
      startLine: finalLine,
      endLine: finalLine,
      oid,
      author: author || (uncommitted ? 'Not Committed Yet' : 'Unknown'),
      authorTimeMs: authorTimeSec > 0 ? authorTimeSec * 1000 : 0,
      summary: summary || '',
    });
  }

  return { blocks, truncated };
}

export async function readGitFileBlame(
  git: LocalGit,
  params: { path: string; ref?: string },
  signal?: AbortSignal,
): Promise<GitFileBlameResponse> {
  const path = gitPath.parse(params.path);
  const ref = params.ref !== undefined ? gitSafeRef.parse(params.ref) : undefined;
  if (!ref) {
    await resolveProjectPath(git.root, path);
  }

  const baseArgs = ['blame', '--line-porcelain', ...(ref ? [ref] : []), '--', path];
  let raw: Buffer;
  let forceTruncated = false;

  try {
    raw = await git.run(baseArgs, {
      signal,
      allowExit: [128],
      maxBuffer: FILE_BLAME_MAX_BUFFER,
    });
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'GIT_OUTPUT_LIMIT') throw error;
    forceTruncated = true;
    raw = await git.run(
      [
        'blame',
        '--line-porcelain',
        '-L',
        `1,${FILE_BLAME_MAX_LINES}`,
        ...(ref ? [ref] : []),
        '--',
        path,
      ],
      {
        signal,
        allowExit: [128],
        maxBuffer: FILE_BLAME_MAX_BUFFER,
      },
    );
  }

  const output = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(raw);
  const { blocks, truncated } = parseGitFileBlameBlocks(output);
  const isTruncated = forceTruncated || truncated;

  return gitFileBlameResponse.parse({
    path,
    blocks,
    ...(isTruncated ? { truncated: true } : {}),
  });
}
