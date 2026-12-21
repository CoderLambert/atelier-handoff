/**
 * @file 零 npm 白名单 Registry Tarball 直装引擎（Node fetch + zlib + SHA-512 + USTAR 解包）。
 * @implementation 支持 npmjs / npmmirror 自动回退、wx 原子锁与僵死锁回收、流式 SHA-512 完整性校验、路径穿越与软链逃逸拦截、零 postinstall 执行以及 staging 原子 rename 切换。
 * @updated 2026-12-21T04:04:00-08:00
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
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
}

interface LockPayload {
  readonly pid: number;
  readonly startedAt: number;
}

function resolveRegistryUrls(
  mode: EditorExtensionRegistryMode = 'auto',
  customRegistryUrl?: string,
): readonly string[] {
  const cleanCustom = customRegistryUrl?.trim().replace(/\/+$/u, '');
  if (mode === 'custom' && cleanCustom) return [cleanCustom];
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

  while (offset + TAR_BLOCK_SIZE <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + TAR_BLOCK_SIZE);
    if (header.every((byte) => byte === 0)) break;

    const namePart = parseCString(header, 0, 100);
    const size = parseOctal(header, 124, 12);
    const typeFlag = header[156] ?? 0;
    const prefixPart = parseCString(header, 345, 155);
    const fullName = prefixPart ? `${prefixPart}/${namePart}` : namePart;

    const dataStart = offset + TAR_BLOCK_SIZE;
    const paddedSize = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    const nextOffset = dataStart + paddedSize;
    if (nextOffset > tarBuffer.length) {
      throw new AppError('INVALID_INPUT', 'Tarball 数据块不完整或已损坏。', 400);
    }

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
        if (age > STALE_LOCK_MS && attempt === 0) {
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

async function fetchLatestVersionMeta(
  registryUrl: string,
  packageName: string,
  fetchImpl: typeof fetch,
): Promise<RegistryPackageVersionMeta> {
  const url = `${registryUrl}/${encodePackageNameForRegistry(packageName)}/latest`;
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
  });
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
  return {
    version: data.version,
    tarballUrl: data.dist.tarball,
    integrity: data.dist.integrity,
  };
}

export async function installManagedExtensionPackage(
  options: TarballInstallOptions,
): Promise<InstallReceipt> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const registries = resolveRegistryUrls(options.registryMode, options.customRegistryUrl);
  const lockPath = await acquireInstallLock(options.dataDir, options.extensionId);
  const packagesDir = resolve(join(options.dataDir, 'editor-extensions', 'packages'));
  const stagingDir = join(packagesDir, `.staging-${options.extensionId}-${randomUUID()}`);
  const finalDir = managedPackageDir(options.dataDir, options.extensionId);

  try {
    let meta: RegistryPackageVersionMeta | null = null;
    let lastError: unknown = null;
    for (const registryUrl of registries) {
      try {
        meta = await fetchLatestVersionMeta(registryUrl, options.spec.packageName, fetchImpl);
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!meta) {
      const detail = lastError instanceof Error ? lastError.message : String(lastError);
      throw new AppError('INTERNAL_ERROR', `拉取扩展包元数据失败: ${detail}`, 502);
    }

    const tarballRes = await fetchImpl(meta.tarballUrl, {
      signal: AbortSignal.timeout(TARBALL_TIMEOUT_MS),
    });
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

    if (!verifySha512Integrity(tarGzBuffer, meta.integrity)) {
      throw new AppError('INVALID_INPUT', '扩展包 SHA-512 完整性校验失败，已拒绝安装。', 400);
    }

    await extractTarGzSafely(tarGzBuffer, stagingDir);

    const pkgInfo = await readPackageJsonInfo(stagingDir, options.spec.binName);
    const entryRelativePath = pkgInfo?.binRelativePath ?? options.spec.defaultEntryRelativePath;
    if (!entryRelativePath) {
      throw new AppError('INVALID_INPUT', '扩展包缺少可执行的 JS 入口定义。', 400);
    }
    const entryAbsPath = resolve(stagingDir, entryRelativePath);
    if (!isPathInside(stagingDir, entryAbsPath)) {
      throw new AppError('INVALID_INPUT', '扩展包入口路径越界。', 400);
    }
    await stat(entryAbsPath);

    const receipt: InstallReceipt = {
      version: 1,
      extensionId: options.extensionId,
      packageName: options.spec.packageName,
      packageVersion: meta.version,
      integrity: meta.integrity,
      platform: process.platform,
      arch: process.arch,
      entryRelativePath,
      installedAt: new Date().toISOString(),
    };
    await writeFile(join(stagingDir, 'install-receipt.json'), JSON.stringify(receipt, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });

    await mkdir(packagesDir, { recursive: true, mode: 0o700 });
    await rm(finalDir, { recursive: true, force: true });
    await rename(stagingDir, finalDir);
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
