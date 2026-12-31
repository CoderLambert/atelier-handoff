/**
 * @file 校验外部插件包路径安全、清单完整性、包摘要并执行原子安全落盘。
 * @implementation 拒绝路径穿越、大小写冲突、非法文件名、缺失入口、工具重名与越权声明，按目录 0o700 / 文件 0o600 原子写入隔离安装目录。
 * @updated 2027-01-01T01:52:00+08:00
 */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { isCloudMetadataIpOrHost, isLoopbackOrLocalhostHost } from '#shared/security/url-guard.js';
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  MAX_SNIPPET_PACK_FILE_BYTES,
  snippetPackFileSchema,
} from '#shared/editor-extensions/index.js';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  externalPluginManifestSchema,
  type ExternalPluginManifestFile,
} from '#shared/plugins/index.js';
import { analyzePluginToolConflicts } from './tool-conflicts/analyze.js';

export const EXTERNAL_PLUGIN_MANIFEST_FILE = 'atelier-plugin.json';

export const EXTERNAL_PLUGIN_LIMITS = {
  maxEntries: 1000,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
  maxManifestBytes: 128 * 1024,
} as const;

export interface ExternalPackageFileEntry {
  path: string;
  sha: string;
  size: number;
}

export interface ExternalPackageFileContent {
  path: string;
  bytes: Buffer;
}

export function gitBlobSha1(bytes: Buffer): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

export function computePackageDigest(files: readonly ExternalPackageFileEntry[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

export function assertSafePluginRelativePath(relativePath: string): void {
  if (
    !relativePath ||
    relativePath.startsWith('/') ||
    Buffer.byteLength(relativePath, 'utf8') > 1024 ||
    relativePath.normalize('NFC') !== relativePath ||
    relativePath
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          /^\.git$/iu.test(part) ||
          /[<>:"\\|?*\u0000-\u001f\u007f]|[. ]$/u.test(part) ||
          Buffer.byteLength(part, 'utf8') > 255 ||
          /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part),
      )
  ) {
    throw new AppError(
      'PLUGIN_PACKAGE_UNSAFE_PATH',
      `外部插件包包含不安全的路径：${relativePath}`,
      422,
    );
  }
}

export function assertUniqueCaseInsensitivePaths(paths: readonly string[]): void {
  const foldedMap = new Map<string, string>();
  const fileSet = new Set<string>();
  for (const rawPath of paths) {
    assertSafePluginRelativePath(rawPath);
    const lower = rawPath.toLowerCase();
    if (foldedMap.has(lower)) {
      throw new AppError(
        'PLUGIN_PACKAGE_PATH_CONFLICT',
        `外部插件包存在大小写冲突或重复路径：${rawPath}`,
        422,
      );
    }
    const parts = rawPath.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const prefix = parts.slice(0, depth).join('/');
      const folded = prefix.toLowerCase();
      const existing = foldedMap.get(folded);
      if (existing && existing !== prefix) {
        throw new AppError(
          'PLUGIN_PACKAGE_PATH_CONFLICT',
          `外部插件包存在目录大小写冲突：${prefix}`,
          422,
        );
      }
      if (depth < parts.length && fileSet.has(folded)) {
        throw new AppError(
          'PLUGIN_PACKAGE_PATH_CONFLICT',
          `外部插件包存在文件与目录同名冲突：${prefix}`,
          422,
        );
      }
      foldedMap.set(folded, prefix);
    }
    fileSet.add(lower);
  }
}

export function normalizeManifestEntryPath(entryPath: string): string {
  const normalized = posix.normalize(entryPath.replace(/^\.\//u, ''));
  assertSafePluginRelativePath(normalized);
  return normalized;
}

function isPrivateOrMetadataIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
  if (a !== undefined && a >= 224) return true;
  return false;
}

function isDisallowedNetworkAllowlistHost(rawHostname: string): boolean {
  const host = rawHostname
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '');
  if (!host) return true;
  if (isLoopbackOrLocalhostHost(host) || isCloudMetadataIpOrHost(host)) {
    return true;
  }
  if (host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    return isPrivateOrMetadataIpv4(host);
  }
  if (ipVersion === 6) {
    const mappedV4 = /^::(?:ffff:(?:0:)?)?(\d+\.\d+\.\d+\.\d+)$/u.exec(host);
    if (mappedV4?.[1]) return isPrivateOrMetadataIpv4(mappedV4[1]);
    const mappedHex = /^::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(host);
    if (mappedHex?.[1] && mappedHex?.[2]) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isPrivateOrMetadataIpv4(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`,
      );
    }
    const firstHextet = Number.parseInt(host.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstHextet & 0xff00) === 0xff00) return true; // multicast
    if (host.startsWith('64:ff9b:') || host.startsWith('2002:')) return true;
    return false;
  }
  return false;
}

export function parseAndValidatePluginManifest(
  rawText: string,
  filePaths: ReadonlySet<string>,
  hostVersion: string = ATELIER_HOST_VERSION,
): ExternalPluginManifestFile {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new AppError(
      'PLUGIN_MANIFEST_INVALID',
      `${EXTERNAL_PLUGIN_MANIFEST_FILE} 不是合法的 JSON 文件。`,
      422,
    );
  }
  const result = externalPluginManifestSchema.safeParse(parsedJson);
  if (!result.success) {
    const first = result.error.issues[0];
    const detail = first ? `${first.path.join('.') || 'manifest'}: ${first.message}` : '校验失败';
    throw new AppError(
      'PLUGIN_MANIFEST_INVALID',
      `${EXTERNAL_PLUGIN_MANIFEST_FILE} 清单校验失败（${detail}）。`,
      422,
    );
  }
  const manifest = result.data;
  const engineCompat = checkAtelierEngineCompatibility(hostVersion, manifest.engines?.atelier);
  if (!engineCompat.compatible) {
    throw new AppError(
      'PLUGIN_ENGINE_INCOMPATIBLE',
      engineCompat.reason ?? '插件与当前 Atelier 宿主版本不兼容。',
      422,
    );
  }
  const uiEntry = normalizeManifestEntryPath(manifest.uiEntry);
  let uiBundle: string | undefined;
  if (manifest.uiBundle) {
    uiBundle = normalizeManifestEntryPath(manifest.uiBundle);
    if (!filePaths.has(uiBundle)) {
      throw new AppError(
        'PLUGIN_MANIFEST_MISSING_ENTRY',
        `插件声明的 uiBundle「${uiBundle}」不存在于插件包内。`,
        422,
      );
    }
  }
  if ((manifest.trustLevel !== 'trusted-host' || !uiBundle) && !filePaths.has(uiEntry)) {
    throw new AppError(
      'PLUGIN_MANIFEST_MISSING_ENTRY',
      `插件声明的 uiEntry「${uiEntry}」不存在于插件包内。`,
      422,
    );
  }

  let serverEntry: string | undefined;
  if (manifest.serverEntry) {
    serverEntry = normalizeManifestEntryPath(manifest.serverEntry);
    if (!filePaths.has(serverEntry)) {
      throw new AppError(
        'PLUGIN_MANIFEST_MISSING_ENTRY',
        `插件声明的 serverEntry「${serverEntry}」不存在于插件包内。`,
        422,
      );
    }
    if (!manifest.permissions.includes('backend-worker')) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 serverEntry 的外部插件必须在 permissions 中申请 "backend-worker" 权限。',
        422,
      );
    }
  }

  if (manifest.contributes.storageTools && manifest.contributes.storageTools.length > 0) {
    if (!manifest.permissions.includes('storage') || !manifest.permissions.includes('mcp-tools')) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 storageTools 的外部插件必须在 permissions 中同时申请 "storage" 与 "mcp-tools" 权限。',
        422,
      );
    }
  }

  if (manifest.contributes.workerTools && manifest.contributes.workerTools.length > 0) {
    if (
      !manifest.permissions.includes('backend-worker') ||
      !manifest.permissions.includes('mcp-tools')
    ) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 workerTools 的外部插件必须在 permissions 中同时申请 "backend-worker" 与 "mcp-tools" 权限。',
        422,
      );
    }
  }

  // Keep the persisted manifest decoder permissive for previously installed packages.
  const [conflict] = analyzePluginToolConflicts([manifest], {
    reservedNames: new Set(),
    isVisible: () => true,
  });
  if (conflict) {
    const paths = conflict.sources.map(
      ({ sourceKind, index }) =>
        `contributes.${sourceKind === 'plugin-storage' ? 'storageTools' : 'workerTools'}[${index}].name`,
    );
    const reason = conflict.kind === 'reserved' ? '使用了宿主保留名' : '在同一插件内重复声明';
    throw new AppError(
      'PLUGIN_MANIFEST_INVALID',
      `工具「${conflict.localName}」${reason}（${paths.join('、')}）。`,
      422,
    );
  }

  if (manifest.networkAllowlist && manifest.networkAllowlist.length > 0) {
    if (!manifest.permissions.includes('network')) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 networkAllowlist 的外部插件必须在 permissions 中申请 "network" 权限。',
        422,
      );
    }
    for (const origin of manifest.networkAllowlist) {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        throw new AppError(
          'PLUGIN_MANIFEST_INVALID',
          `networkAllowlist 包含非法 URL 源：${origin}`,
          422,
        );
      }
      if (
        url.protocol !== 'https:' ||
        url.pathname !== '/' ||
        url.search ||
        url.hash ||
        url.username ||
        url.password
      ) {
        throw new AppError(
          'PLUGIN_MANIFEST_INVALID',
          `networkAllowlist 仅允许纯 HTTPS origin（如 https://api.example.com）：${origin}`,
          422,
        );
      }
      if (isDisallowedNetworkAllowlistHost(url.hostname)) {
        throw new AppError(
          'PLUGIN_MANIFEST_INVALID',
          `networkAllowlist 禁止配置回环、内网或云元数据地址：${origin}`,
          422,
        );
      }
    }
  }

  if (manifest.contributes.agentHooks && manifest.contributes.agentHooks.length > 0) {
    if (!manifest.permissions.includes('backend-worker')) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 agentHooks 的外部插件必须在 permissions 中申请 "backend-worker" 权限。',
        422,
      );
    }
  }

  if (manifest.contributes.slashCommands?.some((cmd) => cmd.mode === 'worker')) {
    if (!manifest.permissions.includes('backend-worker')) {
      throw new AppError(
        'PLUGIN_MANIFEST_INVALID',
        '声明了 worker 模式 slashCommands 的外部插件必须在 permissions 中申请 "backend-worker" 权限。',
        422,
      );
    }
  }

  if (manifest.contributes.editorExtensions) {
    for (const ext of manifest.contributes.editorExtensions) {
      if (ext.kind === 'snippet-pack' && typeof ext.path === 'string') {
        const snippetPath = normalizeManifestEntryPath(ext.path);
        if (!filePaths.has(snippetPath)) {
          throw new AppError(
            'PLUGIN_MANIFEST_MISSING_ENTRY',
            `插件声明的代码片段包路径「${snippetPath}」不存在于插件包内。`,
            422,
          );
        }
      }
    }
  }

  return {
    ...manifest,
    uiEntry,
    ...(uiBundle ? { uiBundle } : {}),
    ...(serverEntry ? { serverEntry } : {}),
  };
}

export async function writePluginPackageAtomically(
  targetDir: string,
  files: readonly ExternalPackageFileContent[],
  deps?: { readonly rename?: typeof rename },
): Promise<void> {
  const renameImpl = deps?.rename ?? rename;
  const parentDir = dirname(targetDir);
  await mkdir(parentDir, { recursive: true, mode: 0o700 });
  await chmod(parentDir, 0o700).catch(() => undefined);

  const stageDir = `${targetDir}.stage-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  await mkdir(stageDir, { recursive: true, mode: 0o700 });
  await chmod(stageDir, 0o700);
  try {
    const createdDirs = new Set<string>([stageDir]);
    for (const file of files) {
      assertSafePluginRelativePath(file.path);
      const dest = join(stageDir, ...file.path.split('/'));
      const destDir = dirname(dest);
      if (!createdDirs.has(destDir)) {
        await mkdir(destDir, { recursive: true, mode: 0o700 });
        // Enforce 0o700 on every created nested directory up to stageDir.
        let cursor = destDir;
        while (cursor !== stageDir && !createdDirs.has(cursor)) {
          await chmod(cursor, 0o700);
          createdDirs.add(cursor);
          cursor = dirname(cursor);
        }
      }
      await writeFile(dest, file.bytes, { mode: 0o600 });
      await chmod(dest, 0o600);
    }

    const backupDir = `${targetDir}.backup-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    let movedTargetToBackup = false;
    try {
      await renameImpl(targetDir, backupDir);
      movedTargetToBackup = true;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined;
      if (code !== 'ENOENT') {
        throw error;
      }
    }

    try {
      await renameImpl(stageDir, targetDir);
      await chmod(targetDir, 0o700);
    } catch (replaceError) {
      if (movedTargetToBackup) {
        await renameImpl(backupDir, targetDir).catch((rollbackError: unknown) => {
          console.warn(
            `[plugin-package-validator] Failed to restore backup "${backupDir}" to "${targetDir}":`,
            rollbackError,
          );
        });
      }
      throw replaceError;
    }

    if (movedTargetToBackup) {
      await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    await rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

const MAX_PLUGIN_SNIPPET_PACK_BYTES = MAX_SNIPPET_PACK_FILE_BYTES;

export function validatePluginSnippetPackFiles(
  manifest: ExternalPluginManifestFile,
  files: readonly ExternalPackageFileContent[],
): void {
  const extensions = manifest.contributes.editorExtensions;
  if (!extensions || extensions.length === 0) return;

  const byPath = new Map(files.map((f) => [f.path, f.bytes]));
  for (const ext of extensions) {
    if (ext.kind !== 'snippet-pack' || typeof ext.path !== 'string') continue;
    const normalized = normalizeManifestEntryPath(ext.path);
    const bytes = byPath.get(normalized);
    if (!bytes) {
      throw new AppError(
        'PLUGIN_MANIFEST_MISSING_ENTRY',
        `插件声明的代码片段包路径「${normalized}」不存在于插件包内。`,
        422,
      );
    }
    if (bytes.byteLength > MAX_PLUGIN_SNIPPET_PACK_BYTES) {
      throw new AppError(
        'PLUGIN_SNIPPET_PACK_INVALID',
        `插件代码片段包「${normalized}」超过 256 KiB 大小限制。`,
        422,
      );
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new AppError(
        'PLUGIN_SNIPPET_PACK_INVALID',
        `插件代码片段包「${normalized}」不是合法的 JSON 文件。`,
        422,
      );
    }
    const checked = snippetPackFileSchema.safeParse(parsedJson);
    if (!checked.success) {
      const first = checked.error.issues[0];
      const detail = first ? `${first.path.join('.') || 'pack'}: ${first.message}` : '校验失败';
      throw new AppError(
        'PLUGIN_SNIPPET_PACK_INVALID',
        `插件代码片段包「${normalized}」Schema v2 校验失败（${detail}）。`,
        422,
      );
    }
  }
}
