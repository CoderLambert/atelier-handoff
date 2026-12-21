/**
 * @file 扫描项目根目录特征文件与 package.json 依赖，生成编辑器扩展自动推荐集合。
 * @implementation 纯只读探测（支持短 TTL 缓存防重复磁盘 I/O），匹配 manifest.recommendWhen.anyFiles 与 anyPackageDeps。
 * @updated 2026-12-21T03:22:00-08:00
 */
import { access, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { join } from 'node:path';
import type { EditorExtensionManifest } from '#shared/editor-extensions/index.js';

const MAX_PACKAGE_JSON_BYTES = 256 * 1024;
const CACHE_TTL_MS = 15_000;

interface CacheEntry {
  readonly recommendedIds: ReadonlySet<string>;
  readonly computedAt: number;
}

const cache = new Map<string, CacheEntry>();

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function readPackageDependencyNames(projectRoot: string): Promise<ReadonlySet<string>> {
  const pkgPath = join(projectRoot, 'package.json');
  try {
    const raw = await readFile(pkgPath, 'utf8');
    if (raw.length > MAX_PACKAGE_JSON_BYTES) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return new Set();
    const record = parsed as Record<string, unknown>;
    const deps = new Set<string>();
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const section = record[key];
      if (typeof section === 'object' && section !== null) {
        for (const name of Object.keys(section as Record<string, unknown>)) {
          deps.add(name);
        }
      }
    }
    return deps;
  } catch {
    return new Set();
  }
}

export async function detectRecommendedExtensions(
  projectRoot: string,
  manifests: readonly EditorExtensionManifest[],
): Promise<ReadonlySet<string>> {
  const cached = cache.get(projectRoot);
  if (cached && Date.now() - cached.computedAt < CACHE_TTL_MS) {
    return cached.recommendedIds;
  }

  const pkgDeps = await readPackageDependencyNames(projectRoot);
  const recommended = new Set<string>();

  await Promise.all(
    manifests.map(async (manifest) => {
      const rule = manifest.recommendWhen;
      if (!rule) return;
      if (rule.anyPackageDeps?.some((dep) => pkgDeps.has(dep))) {
        recommended.add(manifest.id);
        return;
      }
      if (rule.anyFiles && rule.anyFiles.length > 0) {
        const checks = await Promise.all(
          rule.anyFiles.map((file) => pathExists(join(projectRoot, file))),
        );
        if (checks.some(Boolean)) {
          recommended.add(manifest.id);
        }
      }
    }),
  );

  cache.set(projectRoot, { recommendedIds: recommended, computedAt: Date.now() });
  return recommended;
}

export function clearRecommendationCache(projectRoot?: string): void {
  if (projectRoot) {
    cache.delete(projectRoot);
    return;
  }
  cache.clear();
}
