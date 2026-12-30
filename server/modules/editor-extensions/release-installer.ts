/**
 * @file 提供原生预编译二进制语言服务的低内存流式直装器。
 * @implementation 结合 network-guard SSRF 守卫、archive-stream 流式 SHA-256 校验与解包、0o755 可执行赋权、先停进程后原子切换（beforeSwap）与失败零残留回滚。
 * @updated 2026-12-22T06:08:00-08:00
 */
import { randomUUID } from 'node:crypto';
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
import { join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import {
  downloadStreamToFileWithSha256,
  extractArchiveStreamSafely,
  type ArchiveFormat,
} from './archive-stream.js';
import { safeDownloadStream } from './network-guard.js';
import { managedPackageDir, type InstallReceipt } from './resolver.js';
import { catchMissingFile } from '#shared/utils/async.js';

const RELEASE_TIMEOUT_MS = 120_000;
const STALE_LOCK_MS = 5 * 60_000;

export interface ReleaseArtifactSpec {
  readonly packageName: string;
  readonly version: string;
  readonly url: string;
  readonly sha256: string;
  readonly format: ArchiveFormat;
  readonly binaryRelativePath: string;
  readonly stripComponents?: number;
}

export interface NativeReleaseInstallOptions {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly artifact: ReleaseArtifactSpec;
  readonly fetchImpl?: typeof fetch;
  readonly env?: NodeJS.ProcessEnv;
  readonly beforeSwap?: () => Promise<void>;
  readonly onProgress?: (bytesWritten: number, totalBytes: number | null) => void;
}

interface LockPayload {
  readonly pid: number;
  readonly startedAt: number;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function acquireExtensionInstallLock(
  dataDir: string,
  extensionId: string,
): Promise<string> {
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
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        const raw = await readFile(lockPath, 'utf8');
        const existing = JSON.parse(raw) as Partial<LockPayload>;
        const age = Date.now() - (typeof existing.startedAt === 'number' ? existing.startedAt : 0);
        const ownerDead = typeof existing.pid === 'number' && !isProcessAlive(existing.pid);
        if ((age > STALE_LOCK_MS || ownerDead) && attempt === 0) {
          await unlink(lockPath).catch(catchMissingFile(undefined));
          continue;
        }
      } catch {
        const info = await stat(lockPath).catch(catchMissingFile(null));
        if (info && Date.now() - info.mtimeMs > STALE_LOCK_MS && attempt === 0) {
          await unlink(lockPath).catch(catchMissingFile(undefined));
          continue;
        }
      }
      throw new AppError('CONFLICT', `扩展「${extensionId}」正在安装中，请稍后再试。`, 409);
    }
  }
  throw new AppError('CONFLICT', `扩展「${extensionId}」正在安装中，请稍后再试。`, 409);
}

export async function installNativeReleaseArtifact(
  options: NativeReleaseInstallOptions,
): Promise<InstallReceipt> {
  const { dataDir, extensionId, artifact } = options;
  if (!/^[a-zA-Z0-9._-]+$/u.test(extensionId) || extensionId.includes('..')) {
    throw new AppError('INVALID_INPUT', `非法的扩展标识: ${extensionId}`, 400);
  }
  const lockPath = await acquireExtensionInstallLock(dataDir, extensionId);
  const packagesDir = resolve(join(dataDir, 'editor-extensions', 'packages'));
  const token = randomUUID();
  const tempArchivePath = join(packagesDir, `.download-${extensionId}-${token}`);
  const stagingDir = join(packagesDir, `.staging-${extensionId}-${token}`);
  const backupDir = join(packagesDir, `.backup-${extensionId}-${token}`);
  const finalDir = managedPackageDir(dataDir, extensionId);

  try {
    await mkdir(packagesDir, { recursive: true, mode: 0o700 });
    const download = await safeDownloadStream({
      url: artifact.url,
      label: `${artifact.packageName} 原生二进制归档`,
      timeoutMs: RELEASE_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
      env: options.env,
    });

    await downloadStreamToFileWithSha256(download.stream, tempArchivePath, {
      expectedSha256: artifact.sha256,
      onProgress: (written) => options.onProgress?.(written, download.contentLength),
    });

    await extractArchiveStreamSafely(tempArchivePath, stagingDir, {
      format: artifact.format,
      stripComponents: artifact.stripComponents ?? 0,
      singleFileName: artifact.binaryRelativePath,
    });
    await unlink(tempArchivePath).catch(catchMissingFile(undefined));

    const entryAbsPath = resolve(stagingDir, artifact.binaryRelativePath);
    if (!isPathInside(stagingDir, entryAbsPath)) {
      throw new AppError('INVALID_INPUT', '原生二进制入口路径越界。', 400);
    }
    const entryInfo = await stat(entryAbsPath).catch(catchMissingFile(null));
    if (!entryInfo || !entryInfo.isFile()) {
      throw new AppError(
        'INVALID_INPUT',
        `归档解压后未找到预期可执行文件: ${artifact.binaryRelativePath}`,
        400,
      );
    }
    if (process.platform !== 'win32') {
      await chmod(entryAbsPath, 0o755);
    }

    const receipt: InstallReceipt = {
      version: 1,
      extensionId,
      packageName: artifact.packageName,
      packageVersion: artifact.version,
      integrity: `sha256-${artifact.sha256.toLowerCase()}`,
      platform: process.platform,
      arch: process.arch,
      entryRelativePath: artifact.binaryRelativePath,
      entryKind: 'native-binary',
      installedAt: new Date().toISOString(),
    };
    await writeFile(join(stagingDir, 'install-receipt.json'), JSON.stringify(receipt, null, 2), {
      mode: 0o600,
    });

    if (options.beforeSwap) {
      await options.beforeSwap();
    }

    const hasExisting = await stat(finalDir)
      .then(() => true)
      .catch(() => false);
    if (hasExisting) {
      await rename(finalDir, backupDir);
    }
    try {
      await rename(stagingDir, finalDir);
      if (hasExisting) {
        await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
      }
    } catch (swapError) {
      if (hasExisting) {
        await rename(backupDir, finalDir).catch(() => undefined);
      }
      throw swapError;
    }

    return receipt;
  } finally {
    await unlink(tempArchivePath).catch(catchMissingFile(undefined));
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
    await unlink(lockPath).catch(catchMissingFile(undefined));
  }
}
