/**
 * @file 实现受控本地开发目录外部插件加载器（local:<absPath>）。
 * @implementation 仅在 ATELIER_ENABLE_LOCAL_PLUGINS=1 或运行时显式授权路径集合命中时放行；遍历目录拒绝符号链接、越界路径与超限文件并计算包摘要。
 * @updated 2026-12-17T16:20:00+08:00
 */
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { ExternalPluginManifestFile, ExternalPluginSource } from '#shared/plugins/index.js';
import {
  assertUniqueCaseInsensitivePaths,
  computePackageDigest,
  EXTERNAL_PLUGIN_LIMITS,
  EXTERNAL_PLUGIN_MANIFEST_FILE,
  gitBlobSha1,
  parseAndValidatePluginManifest,
  type ExternalPackageFileContent,
  type ExternalPackageFileEntry,
} from './package-validator.js';

export interface LocalPluginLoadResult {
  manifest: ExternalPluginManifestFile;
  source: Extract<ExternalPluginSource, { kind: 'local' }>;
  files: ExternalPackageFileEntry[];
  contents: ExternalPackageFileContent[];
  totalBytes: number;
  packageDigest: string;
}

export interface LocalPluginAuthorization {
  isEnvEnabled?: () => boolean;
  isPathAuthorized?: (realRootPath: string) => boolean;
}

export function isLocalPluginSource(source: string): boolean {
  return source.startsWith('local:');
}

export async function loadLocalPluginPackage(
  rawSource: string,
  auth: LocalPluginAuthorization = {},
): Promise<LocalPluginLoadResult> {
  if (!isLocalPluginSource(rawSource)) {
    throw new AppError('PLUGIN_SOURCE_INVALID', '本地插件来源必须以 local: 开头。', 400);
  }
  const rawPath = rawSource.slice('local:'.length).trim();
  if (!rawPath || !isAbsolute(rawPath)) {
    throw new AppError('PLUGIN_SOURCE_INVALID', '本地插件路径必须为绝对路径。', 400);
  }

  const envEnabled = (
    auth.isEnvEnabled ?? (() => process.env.ATELIER_ENABLE_LOCAL_PLUGINS === '1')
  )();

  let realRoot: string;
  try {
    const stat = await lstat(rawPath);
    if (!stat.isDirectory()) {
      if (!envEnabled) {
        throw new AppError(
          'LOCAL_PLUGINS_DISABLED',
          '本地目录插件加载默认禁用；请开启 ATELIER_ENABLE_LOCAL_PLUGINS=1 或通过桌面端原生目录选择器授权。',
          403,
        );
      }
      throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '指定的本地插件路径不是有效目录。', 404);
    }
    realRoot = await realpath(resolve(rawPath));
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (!envEnabled) {
      throw new AppError(
        'LOCAL_PLUGINS_DISABLED',
        '本地目录插件加载默认禁用；请开启 ATELIER_ENABLE_LOCAL_PLUGINS=1 或通过桌面端原生目录选择器授权。',
        403,
      );
    }
    throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '找不到指定的本地插件目录。', 404);
  }

  const explicitlyAuthorized = auth.isPathAuthorized?.(realRoot) ?? false;
  if (!envEnabled && !explicitlyAuthorized) {
    throw new AppError(
      'LOCAL_PLUGINS_DISABLED',
      '本地目录插件加载默认禁用；请开启 ATELIER_ENABLE_LOCAL_PLUGINS=1 或通过桌面端原生目录选择器授权。',
      403,
    );
  }

  const files: ExternalPackageFileEntry[] = [];
  const contents: ExternalPackageFileContent[] = [];
  let totalBytes = 0;
  let visitedEntries = 0;

  async function walk(currentDir: string): Promise<void> {
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') {
        continue;
      }
      visitedEntries += 1;
      if (visitedEntries > EXTERNAL_PLUGIN_LIMITS.maxEntries) {
        throw new AppError('PLUGIN_PACKAGE_TOO_LARGE', '本地插件目录文件数量超过上限。', 413);
      }
      const fullPath = join(currentDir, entry.name);
      const st = await lstat(fullPath);
      if (st.isSymbolicLink()) {
        throw new AppError(
          'PLUGIN_PACKAGE_UNSUPPORTED_ENTRY',
          `本地插件目录不允许包含符号链接：${entry.name}`,
          422,
        );
      }
      const realFullPath = await realpath(fullPath);
      if (realFullPath !== realRoot && !realFullPath.startsWith(`${realRoot}${sep}`)) {
        throw new AppError(
          'PLUGIN_PACKAGE_UNSAFE_PATH',
          `本地插件文件路径越界：${entry.name}`,
          422,
        );
      }
      if (st.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!st.isFile()) {
        throw new AppError(
          'PLUGIN_PACKAGE_UNSUPPORTED_ENTRY',
          `本地插件目录包含非普通文件：${entry.name}`,
          422,
        );
      }
      const relPosix = relative(realRoot, realFullPath).split(sep).join('/');
      const maxAllowed =
        relPosix === EXTERNAL_PLUGIN_MANIFEST_FILE
          ? EXTERNAL_PLUGIN_LIMITS.maxManifestBytes
          : EXTERNAL_PLUGIN_LIMITS.maxFileBytes;
      if (st.size > maxAllowed) {
        throw new AppError(
          'PLUGIN_PACKAGE_TOO_LARGE',
          `本地插件文件「${relPosix}」超过体积上限。`,
          413,
        );
      }
      totalBytes += st.size;
      if (totalBytes > EXTERNAL_PLUGIN_LIMITS.maxTotalBytes) {
        throw new AppError('PLUGIN_PACKAGE_TOO_LARGE', '本地插件包总体积超过上限。', 413);
      }
      const bytes = await readFile(realFullPath);
      files.push({
        path: relPosix,
        sha: gitBlobSha1(bytes),
        size: bytes.length,
      });
      contents.push({ path: relPosix, bytes });
    }
  }

  await walk(realRoot);
  assertUniqueCaseInsensitivePaths(files.map((item) => item.path));
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  contents.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const manifestContent = contents.find((item) => item.path === EXTERNAL_PLUGIN_MANIFEST_FILE);
  if (!manifestContent) {
    throw new AppError(
      'LOCAL_PLUGIN_NOT_FOUND',
      `本地插件目录缺少 ${EXTERNAL_PLUGIN_MANIFEST_FILE} 清单文件。`,
      404,
    );
  }
  let manifestText: string;
  try {
    manifestText = new TextDecoder('utf-8', { fatal: true }).decode(manifestContent.bytes);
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
    source: { kind: 'local', path: realRoot },
    files,
    contents,
    totalBytes,
    packageDigest,
  };
}
