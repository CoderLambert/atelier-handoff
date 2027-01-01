/**
 * @file 实现受控本地开发目录和预设 Orca 包加载器。
 * @implementation 仅在 ATELIER_ENABLE_LOCAL_PLUGINS=1 、运行时授权路径或固定 Orca 包命中时放行加载与扫描；遍历目录拒绝符号链接、越界路径与超限文件并计算包摘要。
 * @updated 2027-01-01T02:12:18+08:00
 */
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { orcaLocalSource, orcaPackages } from '#shared/plugins/orca-catalog.js';
import { AppError, isErrnoException } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import {
  externalPluginManifestSchema,
  type ExternalPluginManifestFile,
  type ExternalPluginSource,
} from '#shared/plugins/index.js';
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

const LOCAL_PLUGINS_DISABLED_MESSAGE =
  '本地目录插件加载默认禁用；请开启 ATELIER_ENABLE_LOCAL_PLUGINS=1 或通过桌面端原生目录选择器授权。';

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
  const orca = orcaPackages.find((item) => rawSource === orcaLocalSource(item.directory));
  const configuredRoot = process.env.ATELIER_ORCA_PLUGINS_DIR?.trim();
  const orcaRoot =
    configuredRoot || resolve(import.meta.dirname, '../../../../.local/orca-plugins');
  const rawPath = orca ? join(orcaRoot, orca.directory) : rawSource.slice('local:'.length).trim();
  if (!rawPath || !isAbsolute(rawPath)) {
    throw new AppError('PLUGIN_SOURCE_INVALID', '本地插件路径必须为绝对路径。', 400);
  }

  const envEnabled = (
    auth.isEnvEnabled ?? (() => process.env.ATELIER_ENABLE_LOCAL_PLUGINS === '1')
  )();

  let realRoot: string;
  try {
    if (orca && (await realpath(orcaRoot)) !== resolve(orcaRoot)) {
      throw new AppError('PLUGIN_PACKAGE_UNSAFE_PATH', 'Orca 包目录不能经过符号链接。', 403);
    }
    const stat = await lstat(rawPath);
    if (!stat.isDirectory()) {
      if (!envEnabled && !orca) {
        throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
      }
      throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '指定的本地插件路径不是有效目录。', 404);
    }
    realRoot = await realpath(resolve(rawPath));
    if (orca && realRoot !== resolve(rawPath)) {
      throw new AppError('PLUGIN_PACKAGE_UNSAFE_PATH', 'Orca 包目录不能经过符号链接。', 403);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (!envEnabled && !orca) {
      throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
    }
    if (orca) {
      if (!isErrnoException(error) || (error.code !== 'ENOENT' && error.code !== 'ENOTDIR'))
        throw error;
      throw new AppError(
        'ORCA_PACKAGE_NOT_FOUND',
        '未找到本机 Orca 包，请在 Atelier 仓库执行 node --import tsx scripts/orca/build.mts。',
        404,
      );
    }
    throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '找不到指定的本地插件目录。', 404);
  }

  const explicitlyAuthorized = auth.isPathAuthorized?.(realRoot) ?? false;
  if (!envEnabled && !explicitlyAuthorized && !orca) {
    throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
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
        throw new AppError(
          'PLUGIN_PACKAGE_TOO_LARGE',
          `本地插件目录文件数量超过上限（最多 ${EXTERNAL_PLUGIN_LIMITS.maxEntries} 项）。`,
          413,
        );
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
  if (orca && (manifest.id !== orca.id || manifest.trustLevel !== 'trusted-host')) {
    throw new AppError('PLUGIN_MANIFEST_INVALID', 'Orca 包的 ID 或信任类型与目录不匹配。', 422);
  }
  validatePluginSnippetPackFiles(manifest, contents);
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

const LOCAL_SCAN_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'release',
  'tmp',
  'logs',
  'artifacts',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  'target',
  '.venv',
  '__pycache__',
  '.idea',
]);

const LOCAL_SCAN_MAX_DEPTH = 5;
const LOCAL_SCAN_MAX_DIRS = 2000;
const LOCAL_SCAN_MAX_PLUGINS = 50;

export interface LocalScannedPluginCandidate {
  readonly manifest: ExternalPluginManifestFile;
  readonly realPath: string;
}

export interface LocalPluginScanResult {
  readonly rootPath: string;
  readonly plugins: LocalScannedPluginCandidate[];
  readonly skippedInvalid: number;
}

export async function scanLocalPluginDirectory(
  rawPath: string,
  auth: LocalPluginAuthorization = {},
): Promise<LocalPluginScanResult> {
  const trimmed = rawPath.trim();
  if (!trimmed || !isAbsolute(trimmed)) {
    throw new AppError('PLUGIN_SOURCE_INVALID', '扫描目录必须为绝对路径。', 400);
  }

  const envEnabled = (
    auth.isEnvEnabled ?? (() => process.env.ATELIER_ENABLE_LOCAL_PLUGINS === '1')
  )();

  let realRoot: string;
  try {
    const stat = await lstat(trimmed);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      if (!envEnabled) {
        throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
      }
      throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '所选路径不是有效的本地目录。', 404);
    }
    realRoot = await realpath(resolve(trimmed));
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (!envEnabled) {
      throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
    }
    throw new AppError('LOCAL_PLUGIN_NOT_FOUND', '找不到所选本地目录。', 404);
  }

  const explicitlyAuthorized = auth.isPathAuthorized?.(realRoot) ?? false;
  if (!envEnabled && !explicitlyAuthorized) {
    throw new AppError('LOCAL_PLUGINS_DISABLED', LOCAL_PLUGINS_DISABLED_MESSAGE, 403);
  }

  const queue: Array<{ dir: string; depth: number }> = [{ dir: realRoot, depth: 0 }];
  const plugins: LocalScannedPluginCandidate[] = [];
  let visitedDirs = 0;
  let skippedInvalid = 0;

  while (
    queue.length > 0 &&
    visitedDirs < LOCAL_SCAN_MAX_DIRS &&
    plugins.length < LOCAL_SCAN_MAX_PLUGINS
  ) {
    const current = queue.shift();
    if (!current) break;
    visitedDirs += 1;

    let entries;
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    const hasManifest = entries.some(
      (entry) => entry.name === EXTERNAL_PLUGIN_MANIFEST_FILE && entry.isFile(),
    );
    if (hasManifest) {
      const manifestPath = join(current.dir, EXTERNAL_PLUGIN_MANIFEST_FILE);
      try {
        const st = await lstat(manifestPath);
        if (!st.isSymbolicLink() && st.isFile() && st.size <= EXTERNAL_PLUGIN_LIMITS.maxFileBytes) {
          const text = await readFile(manifestPath, 'utf8');
          const parsed = externalPluginManifestSchema.parse(JSON.parse(text));
          const realPluginDir = await realpath(current.dir);
          if (isPathInside(realRoot, realPluginDir)) {
            plugins.push({ manifest: parsed, realPath: realPluginDir });
          } else {
            skippedInvalid += 1;
          }
        } else {
          skippedInvalid += 1;
        }
      } catch {
        skippedInvalid += 1;
      }
      continue;
    }

    if (current.depth >= LOCAL_SCAN_MAX_DEPTH) continue;

    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || LOCAL_SCAN_IGNORED_DIRS.has(entry.name)) continue;
      queue.push({ dir: join(current.dir, entry.name), depth: current.depth + 1 });
    }
  }

  plugins.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  return { rootPath: realRoot, plugins, skippedInvalid };
}
