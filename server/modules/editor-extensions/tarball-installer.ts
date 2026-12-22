/**
 * @file 零 npm 白名单 Registry Tarball 直装引擎（Node fetch + zlib + SHA-512 + USTAR/PAX/LongLink 解包）。
 * @implementation 支持 npmjs / npmmirror 自动回退、HTTPS 与私网/回环 SSRF 拦截、wx 原子锁与进程存活探测、流式 SHA-512 完整性校验、PAX/GNU LongLink 长路径与路径穿越/软链逃逸拦截、未打包运行时依赖校验以及带回滚的原子目录切换。
 * @updated 2026-12-22T03:37:00-08:00
 */
import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import {
  chmod,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { AppError } from '#shared/errors.js';
import type {
  EditorExtensionPackageSpec,
  EditorExtensionRegistryMode,
} from '#shared/editor-extensions/index.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { managedPackageDir, readPackageJsonInfo, type InstallReceipt } from './resolver.js';

const NPMJS_REGISTRY = 'https://registry.npmjs.org';
const NPMMIRROR_REGISTRY = 'https://registry.npmmirror.com';
const METADATA_TIMEOUT_MS = 4_000;
const TARBALL_TIMEOUT_MS = 30_000;
const STALE_LOCK_MS = 5 * 60_000;
const MAX_TARBALL_BYTES = 120 * 1024 * 1024;
const TAR_BLOCK_SIZE = 512;

export interface TarballInstallOptions {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly spec: EditorExtensionPackageSpec;
  readonly registryMode?: EditorExtensionRegistryMode;
  readonly customRegistryUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly beforeSwap?: () => Promise<void>;
}

interface LockPayload {
  readonly pid: number;
  readonly startedAt: number;
}

function isPrivateOrLoopbackIp(host: string): boolean {
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const lower = bare.toLowerCase();
  const ipVersion = isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map((p) => Number.parseInt(p, 10));
    const [a = 0, b = 0] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (/^fe[89ab]/u.test(lower)) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrLoopbackIp(lower.slice('::ffff:'.length));
    }
    return false;
  }
  return false;
}

export function assertSafeExternalHttpsUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError('INVALID_INPUT', `${label}不是合法的 URL: ${rawUrl}`, 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('INVALID_INPUT', `${label}仅允许使用 HTTPS 协议。`, 400);
  }
  if (parsed.username || parsed.password) {
    throw new AppError('INVALID_INPUT', `${label}不允许包含内嵌认证凭据。`, 400);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isPrivateOrLoopbackIp(hostname)
  ) {
    throw new AppError('INVALID_INPUT', `${label}不允许指向回环或内网地址: ${hostname}`, 400);
  }
  return parsed;
}

function resolveRegistryUrls(
  mode: EditorExtensionRegistryMode = 'auto',
  customRegistryUrl?: string,
): readonly string[] {
  const cleanCustom = customRegistryUrl?.trim().replace(/\/+$/u, '');
  if (mode === 'custom' && cleanCustom) {
    assertSafeExternalHttpsUrl(cleanCustom, '自定义 Registry 地址');
    return [cleanCustom];
  }
  if (mode === 'npmjs') return [NPMJS_REGISTRY];
  if (mode === 'npmmirror') return [NPMMIRROR_REGISTRY];
  return [NPMJS_REGISTRY, NPMMIRROR_REGISTRY];
}

function encodePackageNameForRegistry(packageName: string): string {
  return packageName.startsWith('@')
    ? `@${encodeURIComponent(packageName.slice(1))}`
    : encodeURIComponent(packageName);
}

function parseCString(buffer: Buffer, start: number, length: number): string {
  const slice = buffer.subarray(start, start + length);
  const nullIdx = slice.indexOf(0);
  const trimmed = nullIdx >= 0 ? slice.subarray(0, nullIdx) : slice;
  return trimmed.toString('utf8').trim();
}

function parseOctal(buffer: Buffer, start: number, length: number): number {
  const text = parseCString(buffer, start, length).replace(/\0/gu, '').trim();
  if (!text) return 0;
  const parsed = Number.parseInt(text, 8);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function parsePaxRecords(payload: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let cursor = 0;
  while (cursor < payload.length) {
    const spaceIdx = payload.indexOf(0x20, cursor);
    if (spaceIdx < 0) break;
    const lenText = payload.subarray(cursor, spaceIdx).toString('utf8');
    const recordLen = Number.parseInt(lenText, 10);
    if (!Number.isFinite(recordLen) || recordLen <= 0 || cursor + recordLen > payload.length) {
      break;
    }
    const body = payload.subarray(spaceIdx + 1, cursor + recordLen).toString('utf8');
    const trimmed = body.endsWith('\n') ? body.slice(0, -1) : body;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      records[trimmed.slice(0, eqIdx)] = trimmed.slice(eqIdx + 1);
    }
    cursor += recordLen;
  }
  return records;
}

function sanitizeTarEntryPath(rawPath: string): string | null {
  const stripped = rawPath.replace(/^package\//u, '').replace(/\\/gu, '/');
  if (!stripped || stripped === '.' || stripped === './') return null;
  if (stripped.startsWith('/') || /^[a-zA-Z]:/u.test(stripped)) {
    throw new AppError('INVALID_INPUT', `Tarball 包含越界绝对路径: ${rawPath}`, 400);
  }
  const normalized = normalize(stripped).replace(/\\/gu, '/');
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    throw new AppError('INVALID_INPUT', `Tarball 包含路径穿越条目: ${rawPath}`, 400);
  }
  return normalized;
}

export async function extractTarGzSafely(tarGzBuffer: Buffer, destDir: string): Promise<number> {
  const chunks: Buffer[] = [];
  await pipeline(
    Readable.from(tarGzBuffer),
    createGunzip(),
    async function collect(source: AsyncIterable<Buffer>) {
      let total = 0;
      for await (const chunk of source) {
        total += chunk.length;
        if (total > MAX_TARBALL_BYTES) {
          throw new AppError('INVALID_INPUT', '解压后扩展包体积超出安全上限。', 413);
        }
        chunks.push(chunk);
      }
    },
  );
  const tarBuffer = Buffer.concat(chunks);
  const resolvedDest = resolve(destDir);
  await mkdir(resolvedDest, { recursive: true, mode: 0o700 });

  let offset = 0;
  let extractedFiles = 0;
  let pendingLongPath: string | null = null;
  let globalPaxPath: string | null = null;

  while (offset + TAR_BLOCK_SIZE <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + TAR_BLOCK_SIZE);
    if (header.every((byte) => byte === 0)) break;

    const namePart = parseCString(header, 0, 100);
    const size = parseOctal(header, 124, 12);
    const typeFlag = header[156] ?? 0;
    const prefixPart = parseCString(header, 345, 155);

    const dataStart = offset + TAR_BLOCK_SIZE;
    const paddedSize = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    const nextOffset = dataStart + paddedSize;
    if (nextOffset > tarBuffer.length) {
      throw new AppError('INVALID_INPUT', 'Tarball 数据块不完整或已损坏。', 400);
    }

    // GNU LongLink ('L' = 76) overrides next entry's path
    if (typeFlag === 76) {
      const rawLong = tarBuffer.subarray(dataStart, dataStart + size).toString('utf8');
      const nullIdx = rawLong.indexOf('\0');
      pendingLongPath = (nullIdx >= 0 ? rawLong.slice(0, nullIdx) : rawLong).trim();
      offset = nextOffset;
      continue;
    }

    // PAX extended header ('x' = 120) and global PAX header ('g' = 103)
    if (typeFlag === 120 || typeFlag === 103) {
      const records = parsePaxRecords(tarBuffer.subarray(dataStart, dataStart + size));
      if (typeof records.path === 'string' && records.path.length > 0) {
        if (typeFlag === 120) {
          pendingLongPath = records.path;
        } else {
          globalPaxPath = records.path;
        }
      }
      offset = nextOffset;
      continue;
    }

    const fullName =
      pendingLongPath ?? globalPaxPath ?? (prefixPart ? `${prefixPart}/${namePart}` : namePart);
    pendingLongPath = null;

    // 0 or '0' (48) = regular file, '5' (53) = directory, '2' (50) = symlink, '1' (49) = hardlink
    if (typeFlag === 50 || typeFlag === 49) {
      throw new AppError('INVALID_INPUT', `Tarball 包含不允许的链接条目: ${fullName}`, 400);
    }

    const relativeTarget = sanitizeTarEntryPath(fullName);
    if (relativeTarget) {
      const targetPath = resolve(resolvedDest, relativeTarget);
      if (!isPathInside(resolvedDest, targetPath)) {
        throw new AppError('INVALID_INPUT', `Tarball 解压路径越界: ${fullName}`, 400);
      }

      if (typeFlag === 53) {
        await mkdir(targetPath, { recursive: true, mode: 0o700 });
      } else if (typeFlag === 0 || typeFlag === 48) {
        await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
        const content = tarBuffer.subarray(dataStart, dataStart + size);
        await writeFile(targetPath, content, { mode: 0o600 });
        extractedFiles += 1;
      }
    }

    offset = nextOffset;
  }

  return extractedFiles;
}

export function verifySha512Integrity(buffer: Buffer, expectedIntegrity: string): boolean {
  if (!expectedIntegrity || !expectedIntegrity.startsWith('sha512-')) return false;
  const expectedBase64 = expectedIntegrity.slice('sha512-'.length).trim();
  const actualBase64 = createHash('sha512').update(buffer).digest('base64');
  return actualBase64 === expectedBase64;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'EPERM';
  }
}

async function acquireInstallLock(dataDir: string, extensionId: string): Promise<string> {
  const locksDir = resolve(join(dataDir, 'editor-extensions', 'locks'));
  await mkdir(locksDir, { recursive: true, mode: 0o700 });
  const lockPath = join(locksDir, `${extensionId}.lock`);
  const payload: LockPayload = { pid: process.pid, startedAt: Date.now() };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, 'wx', 0o600);
      try {
        await handle.writeFile(JSON.stringify(payload), 'utf8');
      } finally {
        await handle.close();
      }
      return lockPath;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw error;
      try {
        const raw = await readFile(lockPath, 'utf8');
        const existing = JSON.parse(raw) as Partial<LockPayload>;
        const age = Date.now() - (typeof existing.startedAt === 'number' ? existing.startedAt : 0);
        const ownerDead = typeof existing.pid === 'number' && !isProcessAlive(existing.pid);
        if ((age > STALE_LOCK_MS || ownerDead) && attempt === 0) {
          await unlink(lockPath).catch(() => undefined);
          continue;
        }
      } catch {
        const info = await stat(lockPath).catch(() => null);
        if (info && Date.now() - info.mtimeMs > STALE_LOCK_MS && attempt === 0) {
          await unlink(lockPath).catch(() => undefined);
          continue;
        }
      }
      throw new AppError('CONFLICT', `扩展「${extensionId}」正在安装中，请稍后再试。`, 409);
    }
  }
  throw new AppError('CONFLICT', `扩展「${extensionId}」正在安装中，请稍后再试。`, 409);
}

interface RegistryPackageVersionMeta {
  readonly version: string;
  readonly tarballUrl: string;
  readonly integrity: string;
}

async function fetchPackageVersionMeta(
  registryUrl: string,
  packageName: string,
  versionTag: string,
  fetchImpl: typeof fetch,
): Promise<RegistryPackageVersionMeta> {
  const url = `${registryUrl}/${encodePackageNameForRegistry(packageName)}/${encodeURIComponent(versionTag)}`;
  assertSafeExternalHttpsUrl(url, 'Registry 元数据地址');
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
  });
  if (response.url) {
    assertSafeExternalHttpsUrl(response.url, 'Registry 重定向地址');
  }
  if (!response.ok) {
    throw new Error(`Registry ${registryUrl} returned HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    version?: unknown;
    dist?: { tarball?: unknown; integrity?: unknown };
  };
  if (
    typeof data.version !== 'string' ||
    typeof data.dist?.tarball !== 'string' ||
    typeof data.dist?.integrity !== 'string'
  ) {
    throw new Error(`Registry ${registryUrl} metadata missing version/tarball/integrity`);
  }
  assertSafeExternalHttpsUrl(data.dist.tarball, 'Tarball 下载地址');
  return {
    version: data.version,
    tarballUrl: data.dist.tarball,
    integrity: data.dist.integrity,
  };
}

async function assertNoUnbundledRuntimeDependencies(stagingDir: string): Promise<void> {
  let raw: string;
  try {
    raw = await readFile(join(stagingDir, 'package.json'), 'utf8');
  } catch {
    return;
  }
  const parsed = JSON.parse(raw) as {
    dependencies?: Record<string, unknown>;
    optionalDependencies?: Record<string, unknown>;
    bundledDependencies?: unknown;
    bundleDependencies?: unknown;
  };
  if (!parsed.dependencies || typeof parsed.dependencies !== 'object') return;
  const optionalDeps =
    parsed.optionalDependencies && typeof parsed.optionalDependencies === 'object'
      ? new Set(Object.keys(parsed.optionalDependencies))
      : new Set<string>();
  // Allowlisted built-in packages (SHA-512 verified) may mirror platform-only optionalDependencies (e.g. pyright -> fsevents) in dependencies.
  const depNames = Object.keys(parsed.dependencies).filter((dep) => !optionalDeps.has(dep));
  if (depNames.length === 0) return;

  const missing: string[] = [];
  for (const dep of depNames) {
    const depPkgPath = resolve(stagingDir, 'node_modules', dep, 'package.json');
    if (!isPathInside(stagingDir, depPkgPath)) {
      missing.push(dep);
      continue;
    }
    const exists = await stat(depPkgPath)
      .then(() => true)
      .catch(() => false);
    if (!exists) missing.push(dep);
  }
  if (missing.length > 0) {
    throw new AppError(
      'INVALID_INPUT',
      `扩展包声明了未内置的运行时依赖 (${missing.join(', ')})，零 npm 单包安装器仅支持自包含打包产物。`,
      400,
    );
  }
}

export async function installManagedExtensionPackage(
  options: TarballInstallOptions,
): Promise<InstallReceipt> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const registries = resolveRegistryUrls(options.registryMode, options.customRegistryUrl);
  const lockPath = await acquireInstallLock(options.dataDir, options.extensionId);
  const packagesDir = resolve(join(options.dataDir, 'editor-extensions', 'packages'));
  const stagingDir = join(packagesDir, `.staging-${options.extensionId}-${randomUUID()}`);
  const backupDir = join(packagesDir, `.backup-${options.extensionId}-${randomUUID()}`);
  const finalDir = managedPackageDir(options.dataDir, options.extensionId);

  try {
    const platformKey = `${process.platform}-${process.arch}`;
    const platformPkg =
      options.spec.platformPackages && Object.hasOwn(options.spec.platformPackages, platformKey)
        ? options.spec.platformPackages[platformKey]
        : undefined;
    if (options.spec.platformPackages && !platformPkg) {
      throw new AppError(
        'INVALID_INPUT',
        `当前系统架构 (${platformKey}) 暂不支持托管一键安装，请使用系统命令安装。`,
        400,
      );
    }
    const targetPackageName = platformPkg ? platformPkg.packageName : options.spec.packageName;
    const entryKind: 'node-script' | 'native-binary' = platformPkg
      ? 'native-binary'
      : 'node-script';

    const fetchAndExtractPackage = async (
      packageName: string,
      versionTag: string,
      targetDir: string,
    ): Promise<RegistryPackageVersionMeta> => {
      let pkgMeta: RegistryPackageVersionMeta | null = null;
      let lastError: unknown = null;
      for (const registryUrl of registries) {
        try {
          pkgMeta = await fetchPackageVersionMeta(registryUrl, packageName, versionTag, fetchImpl);
          break;
        } catch (error) {
          if (error instanceof AppError) throw error;
          lastError = error;
        }
      }
      if (!pkgMeta) {
        const detail = lastError instanceof Error ? lastError.message : String(lastError);
        throw new AppError('INTERNAL_ERROR', `拉取扩展包元数据失败: ${detail}`, 502);
      }

      assertSafeExternalHttpsUrl(pkgMeta.tarballUrl, 'Tarball 下载地址');
      const tarballRes = await fetchImpl(pkgMeta.tarballUrl, {
        signal: AbortSignal.timeout(TARBALL_TIMEOUT_MS),
      });
      if (tarballRes.url) {
        assertSafeExternalHttpsUrl(tarballRes.url, 'Tarball 重定向地址');
      }
      if (!tarballRes.ok) {
        throw new AppError(
          'INTERNAL_ERROR',
          `下载扩展包 Tarball 失败 (HTTP ${tarballRes.status})。`,
          502,
        );
      }
      const tarGzBuffer = Buffer.from(await tarballRes.arrayBuffer());
      if (tarGzBuffer.length > MAX_TARBALL_BYTES) {
        throw new AppError('INVALID_INPUT', '下载的扩展包超出安全体积上限。', 413);
      }

      if (!verifySha512Integrity(tarGzBuffer, pkgMeta.integrity)) {
        throw new AppError('INVALID_INPUT', '扩展包 SHA-512 完整性校验失败，已拒绝安装。', 400);
      }

      await extractTarGzSafely(tarGzBuffer, targetDir);
      return pkgMeta;
    };

    const meta = await fetchAndExtractPackage(targetPackageName, 'latest', stagingDir);
    for (const companion of options.spec.companionPackages ?? []) {
      const companionDir = resolve(stagingDir, companion.targetSubdir);
      if (!isPathInside(stagingDir, companionDir) || companionDir === resolve(stagingDir)) {
        throw new AppError(
          'INVALID_INPUT',
          `扩展伴随包目标路径越界: ${companion.targetSubdir}`,
          400,
        );
      }
      await fetchAndExtractPackage(
        companion.packageName,
        companion.versionTag ?? 'latest',
        companionDir,
      );
      await assertNoUnbundledRuntimeDependencies(companionDir);
    }
    await assertNoUnbundledRuntimeDependencies(stagingDir);

    const pkgInfo = await readPackageJsonInfo(stagingDir, options.spec.binName);
    const entryRelativePath =
      platformPkg?.binaryRelativePath ??
      pkgInfo?.binRelativePath ??
      options.spec.defaultEntryRelativePath;
    if (!entryRelativePath) {
      throw new AppError('INVALID_INPUT', '扩展包缺少可执行的入口定义。', 400);
    }
    const entryAbsPath = resolve(stagingDir, entryRelativePath);
    if (!isPathInside(stagingDir, entryAbsPath)) {
      throw new AppError('INVALID_INPUT', '扩展包入口路径越界。', 400);
    }
    await stat(entryAbsPath);
    if (entryKind === 'native-binary' && process.platform !== 'win32') {
      await chmod(entryAbsPath, 0o700);
    }

    const receipt: InstallReceipt = {
      version: 1,
      extensionId: options.extensionId,
      packageName: targetPackageName,
      packageVersion: meta.version,
      integrity: meta.integrity,
      platform: process.platform,
      arch: process.arch,
      entryRelativePath,
      entryKind,
      installedAt: new Date().toISOString(),
    };
    await writeFile(join(stagingDir, 'install-receipt.json'), JSON.stringify(receipt, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });

    await options.beforeSwap?.();

    await mkdir(packagesDir, { recursive: true, mode: 0o700 });
    let backedUp = false;
    try {
      await rename(finalDir, backupDir);
      backedUp = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    try {
      await rename(stagingDir, finalDir);
    } catch (error) {
      if (backedUp) {
        await rename(backupDir, finalDir).catch(() => undefined);
      }
      throw error;
    }

    if (backedUp) {
      await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return receipt;
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  } finally {
    await unlink(lockPath).catch(() => undefined);
  }
}

export async function uninstallManagedExtensionPackage(
  dataDir: string,
  extensionId: string,
): Promise<void> {
  const lockPath = await acquireInstallLock(dataDir, extensionId);
  try {
    await rm(managedPackageDir(dataDir, extensionId), { recursive: true, force: true });
  } finally {
    await unlink(lockPath).catch(() => undefined);
  }
}
