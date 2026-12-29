/**
 * @file 为 LocalGit.open 提供短时仓库元数据缓存与合并 rev-parse 探测。
 * @implementation 缓存前通过并行 lstat 校验 root/.git/config/config.worktree；写入缓存前做前后 stat 对比防 TOCTOU，若配置含 include/includeIf 则禁止缓存过滤器。
 * @updated 2026-12-28T23:40:00-08:00
 */
import { lstat, readFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { pathsEqual } from '#server/infra/platform/path.js';

const CACHE_TTL_MS = 3_000;
const CACHE_MAX_ENTRIES = 64;
const MAX_CONFIG_INSPECT_BYTES = 256 * 1024;
const INCLUDE_SECTION_PATTERN = /^\s*\[include(?:if)?\b/imu;

export interface CachedGitOpenData {
  readonly common: string;
  readonly admin: string;
  readonly repositoryId: string;
  readonly filters: readonly string[];
}

export interface OpenConfigSnapshot {
  readonly commonConfigStat: string | null;
  readonly worktreeConfigStat: string | null;
  readonly cacheableFilters: boolean;
}

interface CacheEntry {
  expiresAt: number;
  common: string;
  admin: string;
  repositoryId: string;
  rootStat: string;
  dotGitStat: string;
  commonConfigStat: string;
  worktreeConfigStat: string;
  /** `null` means config may include external files; filters must always be scanned live. */
  filters: readonly string[] | null;
}

const openCache = new Map<string, CacheEntry>();

export function clearGitOpenCache(): void {
  openCache.clear();
}

function isMissingErrno(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  return error.code === 'ENOENT' || error.code === 'ENOTDIR';
}

async function statToken(path: string): Promise<string | null> {
  try {
    const info = await lstat(path, { bigint: true });
    const kind = info.isDirectory() ? 'd' : info.isFile() ? 'f' : info.isSymbolicLink() ? 'l' : 'o';
    return `${kind}:${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  } catch (error) {
    if (isMissingErrno(error)) return 'ENOENT';
    return null;
  }
}

async function inspectConfigFile(
  path: string,
): Promise<{ stat: string | null; hasInclude: boolean }> {
  try {
    const info = await lstat(path, { bigint: true });
    const kind = info.isFile() ? 'f' : info.isSymbolicLink() ? 'l' : 'o';
    const stat = `${kind}:${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
    if (!info.isFile() || info.size > BigInt(MAX_CONFIG_INSPECT_BYTES)) {
      return { stat, hasInclude: true };
    }
    const text = await readFile(path, 'utf8');
    return { stat, hasInclude: INCLUDE_SECTION_PATTERN.test(text) };
  } catch (error) {
    if (isMissingErrno(error)) return { stat: 'ENOENT', hasInclude: false };
    return { stat: null, hasInclude: true };
  }
}

export async function captureOpenConfigSnapshot(
  common: string,
  admin: string,
): Promise<OpenConfigSnapshot> {
  const [commonConfig, worktreeConfig] = await Promise.all([
    inspectConfigFile(join(common, 'config')),
    inspectConfigFile(join(admin, 'config.worktree')),
  ]);
  return {
    commonConfigStat: commonConfig.stat,
    worktreeConfigStat: worktreeConfig.stat,
    cacheableFilters: !commonConfig.hasInclude && !worktreeConfig.hasInclude,
  };
}

export async function lookupGitOpenCache(
  root: string,
  loadFilters: () => Promise<readonly string[]>,
): Promise<CachedGitOpenData | null> {
  const key = normalize(root);
  const entry = openCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    openCache.delete(key);
    return null;
  }
  const [rootStat, dotGitStat, commonConfigStat, worktreeConfigStat] = await Promise.all([
    statToken(root),
    statToken(join(root, '.git')),
    statToken(join(entry.common, 'config')),
    statToken(join(entry.admin, 'config.worktree')),
  ]);
  if (
    !rootStat ||
    !dotGitStat ||
    !commonConfigStat ||
    !worktreeConfigStat ||
    rootStat !== entry.rootStat ||
    dotGitStat !== entry.dotGitStat ||
    commonConfigStat !== entry.commonConfigStat ||
    worktreeConfigStat !== entry.worktreeConfigStat
  ) {
    openCache.delete(key);
    return null;
  }
  const filters = entry.filters ?? (await loadFilters());
  // Re-check cache identity after awaiting live filters to avoid returning evicted/stale entries.
  if (openCache.get(key) !== entry) return null;
  // Refresh LRU recency.
  openCache.delete(key);
  openCache.set(key, entry);
  return {
    common: entry.common,
    admin: entry.admin,
    repositoryId: entry.repositoryId,
    filters,
  };
}

export async function storeGitOpenCache(
  root: string,
  data: CachedGitOpenData,
  beforeSnapshot: OpenConfigSnapshot,
): Promise<void> {
  if (!beforeSnapshot.commonConfigStat || !beforeSnapshot.worktreeConfigStat) return;
  const [rootStat, dotGitStat, afterCommonStat, afterWorktreeStat] = await Promise.all([
    statToken(root),
    statToken(join(root, '.git')),
    statToken(join(data.common, 'config')),
    statToken(join(data.admin, 'config.worktree')),
  ]);
  // Fail-closed against TOCTOU: if either config changed while filterOverrides ran, do not cache.
  if (
    !rootStat ||
    !dotGitStat ||
    afterCommonStat !== beforeSnapshot.commonConfigStat ||
    afterWorktreeStat !== beforeSnapshot.worktreeConfigStat
  ) {
    return;
  }
  const key = normalize(root);
  openCache.delete(key);
  if (openCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = openCache.keys().next().value;
    if (oldest !== undefined) openCache.delete(oldest);
  }
  openCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    common: data.common,
    admin: data.admin,
    repositoryId: data.repositoryId,
    rootStat,
    dotGitStat,
    commonConfigStat: beforeSnapshot.commonConfigStat,
    worktreeConfigStat: beforeSnapshot.worktreeConfigStat,
    filters: beforeSnapshot.cacheableFilters ? data.filters : null,
  });
}

export async function probeGitDirectories(
  root: string,
  probe: (...args: string[]) => Promise<string>,
): Promise<{ top: string; common: string; admin: string }> {
  if (!/[\r\n]/u.test(root)) {
    const combined = await probe(
      '--show-toplevel',
      '--path-format=absolute',
      '--git-common-dir',
      '--absolute-git-dir',
    );
    const lines = combined.split(/\r?\n/u);
    if (lines.length === 3) {
      const [rawTop, rawCommon, rawAdmin] = lines;
      if (rawTop && rawCommon && rawAdmin) {
        const normalizedTop = normalize(rawTop);
        if (pathsEqual(root, normalizedTop)) {
          return { top: normalizedTop, common: rawCommon, admin: rawAdmin };
        }
      }
    }
  }
  const top = normalize(await probe('--show-toplevel'));
  const common = await probe('--path-format=absolute', '--git-common-dir');
  const admin = await probe('--absolute-git-dir');
  return { top, common, admin };
}
