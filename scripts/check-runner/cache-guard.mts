/**
 * @file 维护 npm run check 持久化缓存目录的配置指纹守卫与按域精确失效机制。
 * @implementation 对 Node 版本、锁文件及各工具配置文件（含 .editorconfig 与 workspace packages/markdown/package.json）计算 SHA-256 指纹并落盘 .cache/check-manifest.json，配置变更时仅清理受影响域缓存（杜绝 depcruise content 策略与 tsc/prettier 假绿灯），支持 --no-cache 全清（含 NODE_COMPILE_CACHE）与损坏账本自动恢复。
 * @updated 2026-12-28T03:38:00+08:00
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const MANIFEST_SCHEMA_VERSION = 1;

export type TscTargetName = 'root' | 'frontend' | 'desktop' | 'tools' | 'plugins';

export type CacheDomain =
  | 'prettier'
  | 'depcruise'
  | 'tsc:root'
  | 'tsc:frontend'
  | 'tsc:desktop'
  | 'tsc:tools'
  | 'tsc:plugins';

const cacheDomainsSchema = z.strictObject({
  prettier: z.string(),
  depcruise: z.string(),
  'tsc:root': z.string(),
  'tsc:frontend': z.string(),
  'tsc:desktop': z.string(),
  'tsc:tools': z.string(),
  'tsc:plugins': z.string(),
});

const checkManifestSchema = z.strictObject({
  schemaVersion: z.literal(MANIFEST_SCHEMA_VERSION),
  nodeVersion: z.string(),
  domains: cacheDomainsSchema,
});

export type CheckCacheManifest = z.infer<typeof checkManifestSchema>;

export interface CheckCachePaths {
  readonly cacheRoot: string;
  readonly manifestFile: string;
  readonly compileCacheDir: string;
  readonly prettierCacheFile: string;
  readonly prettierExperimentalCacheFile: string;
  readonly depcruiseSrvDir: string;
  readonly depcruiseFeDir: string;
  readonly tscBuildInfo: Readonly<Record<TscTargetName, string>>;
}

export function getCheckCachePaths(root: string): CheckCachePaths {
  const cacheRoot = join(root, '.cache');
  return {
    cacheRoot,
    manifestFile: join(cacheRoot, 'check-manifest.json'),
    compileCacheDir: join(cacheRoot, 'node-compile-cache'),
    prettierCacheFile: join(cacheRoot, 'prettier-cache.json'),
    prettierExperimentalCacheFile: join(cacheRoot, 'prettier-experimental-cache.json'),
    depcruiseSrvDir: join(cacheRoot, 'depcruise-srv'),
    depcruiseFeDir: join(cacheRoot, 'depcruise-fe'),
    tscBuildInfo: {
      root: join(cacheRoot, 'tsc-root.tsbuildinfo'),
      frontend: join(cacheRoot, 'tsc-frontend.tsbuildinfo'),
      desktop: join(cacheRoot, 'tsc-desktop.tsbuildinfo'),
      tools: join(cacheRoot, 'tsc-tools.tsbuildinfo'),
      plugins: join(cacheRoot, 'tsc-plugins.tsbuildinfo'),
    },
  };
}

const DOMAIN_CONFIG_FILES: Readonly<Record<CacheDomain, readonly string[]>> = {
  prettier: [
    'package.json',
    'package-lock.json',
    '.prettierrc.json',
    '.prettierignore',
    '.gitignore',
    '.editorconfig',
  ],
  depcruise: [
    'package.json',
    'package-lock.json',
    'packages/markdown/package.json',
    '.dependency-cruiser.cjs',
    'tsconfig.json',
    'frontend/tsconfig.json',
  ],
  'tsc:root': [
    'package.json',
    'package-lock.json',
    'packages/markdown/package.json',
    'tsconfig.json',
  ],
  'tsc:frontend': [
    'package.json',
    'package-lock.json',
    'packages/markdown/package.json',
    'frontend/tsconfig.json',
  ],
  'tsc:desktop': ['package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.desktop.json'],
  'tsc:tools': ['package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.tools.json'],
  'tsc:plugins': ['package.json', 'package-lock.json', 'examples/plugins/tsconfig.json'],
};

const ALL_DOMAINS: readonly CacheDomain[] = [
  'prettier',
  'depcruise',
  'tsc:root',
  'tsc:frontend',
  'tsc:desktop',
  'tsc:tools',
  'tsc:plugins',
];

function getDomainCacheTargets(paths: CheckCachePaths, domain: CacheDomain): readonly string[] {
  switch (domain) {
    case 'prettier':
      return [paths.prettierCacheFile, paths.prettierExperimentalCacheFile];
    case 'depcruise':
      return [paths.depcruiseSrvDir, paths.depcruiseFeDir];
    case 'tsc:root':
      return [paths.tscBuildInfo.root];
    case 'tsc:frontend':
      return [paths.tscBuildInfo.frontend];
    case 'tsc:desktop':
      return [paths.tscBuildInfo.desktop];
    case 'tsc:tools':
      return [paths.tscBuildInfo.tools];
    case 'tsc:plugins':
      return [paths.tscBuildInfo.plugins];
  }
}

async function computeFileHashes(
  root: string,
  relPaths: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const uniquePaths = Array.from(new Set(relPaths));
  const entries = await Promise.all(
    uniquePaths.map(async (relPath): Promise<readonly [string, string]> => {
      const absPath = join(root, relPath);
      try {
        const buf = await readFile(absPath);
        const digest = createHash('sha256').update(buf).digest('hex');
        return [relPath, digest];
      } catch {
        return [relPath, '<missing>'];
      }
    }),
  );
  return new Map(entries);
}

async function computeCurrentManifest(root: string): Promise<CheckCacheManifest> {
  const allFiles = ALL_DOMAINS.flatMap((domain) => DOMAIN_CONFIG_FILES[domain]);
  const fileHashes = await computeFileHashes(root, allFiles);
  const hashDomain = (domain: CacheDomain): string => {
    const hasher = createHash('sha256');
    hasher.update(`schema:${MANIFEST_SCHEMA_VERSION}\0node:${process.version}\0`);
    for (const relPath of DOMAIN_CONFIG_FILES[domain]) {
      hasher.update(`${relPath}:${fileHashes.get(relPath) ?? '<missing>'}\0`);
    }
    return hasher.digest('hex');
  };

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    nodeVersion: process.version,
    domains: {
      prettier: hashDomain('prettier'),
      depcruise: hashDomain('depcruise'),
      'tsc:root': hashDomain('tsc:root'),
      'tsc:frontend': hashDomain('tsc:frontend'),
      'tsc:desktop': hashDomain('tsc:desktop'),
      'tsc:tools': hashDomain('tsc:tools'),
      'tsc:plugins': hashDomain('tsc:plugins'),
    },
  };
}

async function readPreviousManifest(manifestFile: string): Promise<CheckCacheManifest | null> {
  if (!existsSync(manifestFile)) return null;
  try {
    const raw = await readFile(manifestFile, 'utf8');
    const parsed = checkManifestSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function writeManifestAtomically(
  manifestFile: string,
  manifest: CheckCacheManifest,
): Promise<void> {
  const tmpFile = `${manifestFile}.${process.pid}.tmp`;
  await writeFile(tmpFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await rename(tmpFile, manifestFile);
}

export interface PrepareCheckCachesOptions {
  readonly noCache: boolean;
}

export interface PrepareCheckCachesResult {
  readonly paths: CheckCachePaths;
  readonly manifest: CheckCacheManifest;
  readonly invalidatedDomains: readonly CacheDomain[];
}

export async function prepareCheckCaches(
  root: string,
  options: PrepareCheckCachesOptions,
): Promise<PrepareCheckCachesResult> {
  const paths = getCheckCachePaths(root);
  if (!options.noCache) {
    await mkdir(paths.cacheRoot, { recursive: true });
    await mkdir(paths.compileCacheDir, { recursive: true });
  }

  const current = await computeCurrentManifest(root);
  const previous = options.noCache ? null : await readPreviousManifest(paths.manifestFile);

  const invalidatedDomains: CacheDomain[] = [];
  for (const domain of ALL_DOMAINS) {
    const changed =
      options.noCache ||
      previous === null ||
      previous.nodeVersion !== current.nodeVersion ||
      previous.domains[domain] !== current.domains[domain];
    if (changed) {
      invalidatedDomains.push(domain);
    }
  }

  // Purge every stale domain BEFORE persisting the updated manifest so a crash mid-purge never leaves stale cache paired with a new fingerprint.
  await Promise.all(
    invalidatedDomains.flatMap((domain) =>
      getDomainCacheTargets(paths, domain).map((target) =>
        rm(target, { recursive: true, force: true }),
      ),
    ),
  );

  if (options.noCache) {
    await Promise.all([
      rm(paths.manifestFile, { force: true }),
      rm(paths.compileCacheDir, { recursive: true, force: true }),
    ]);
  } else {
    await writeManifestAtomically(paths.manifestFile, current);
  }

  return {
    paths,
    manifest: current,
    invalidatedDomains,
  };
}
