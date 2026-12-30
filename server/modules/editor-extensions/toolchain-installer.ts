/**
 * @file 极薄 L2 系统工具链（go / uv）隔离安装器，严禁依赖本机 npm。
 * @implementation 支持 go install 隔离 GOBIN + GOTOOLCHAIN=auto + 超时 GOPROXY 回退，以及 uv 隔离虚拟环境安装；全程遵循先停进程后原子切换（beforeSwap）、计算真实 SHA-256 integrity 与失败零残留回滚。
 * @updated 2026-12-22T06:08:00-08:00
 */
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { acquireExtensionInstallLock } from './release-installer.js';
import { managedPackageDir, type InstallReceipt } from './resolver.js';
import { catchMissingFile } from '#shared/utils/async.js';

const execFileAsync = promisify(execFile);

const DEFAULT_GO_PROXY = 'https://proxy.golang.org,direct';
const DEFAULT_FALLBACK_GO_PROXY = 'https://goproxy.cn,direct';
const TOOLCHAIN_TIMEOUT_MS = 180_000;

export type ToolchainExecFn = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly timeout: number;
  },
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

const defaultExec: ToolchainExecFn = async (command, args, options) => {
  const res = await execFileAsync(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    timeout: options.timeout,
    maxBuffer: 4 * 1024 * 1024,
  });
  return { stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
};

export interface GoToolchainInstallOptions {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly packageSpec: string;
  readonly binaryName: string;
  readonly version: string;
  readonly goBinary?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fallbackGoProxy?: string;
  readonly timeoutMs?: number;
  readonly beforeSwap?: () => Promise<void>;
  readonly execImpl?: ToolchainExecFn;
}

export interface UvToolchainInstallOptions {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly packageSpec: string;
  readonly binaryName: string;
  readonly version: string;
  readonly uvBinary?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly beforeSwap?: () => Promise<void>;
  readonly execImpl?: ToolchainExecFn;
}

function assertSafeExtensionId(extensionId: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(extensionId) || extensionId.includes('..')) {
    throw new AppError('INVALID_INPUT', `非法的扩展标识: ${extensionId}`, 400);
  }
}

async function computeFileIntegrity(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  const digest = createHash('sha256').update(bytes).digest('hex');
  return `sha256-${digest}`;
}

function isRetryableNetworkError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('proxy.golang.org') ||
    msg.includes('dial tcp') ||
    msg.includes('i/o timeout')
  );
}

async function atomicSwapWithReceipt(params: {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly stagingDir: string;
  readonly receipt: InstallReceipt;
  readonly beforeSwap?: () => Promise<void>;
}): Promise<InstallReceipt> {
  const packagesRoot = resolve(join(params.dataDir, 'editor-extensions', 'packages'));
  const finalDir = managedPackageDir(params.dataDir, params.extensionId);
  const backupDir = join(packagesRoot, `.backup-${params.extensionId}-${randomUUID()}`);

  await writeFile(
    join(params.stagingDir, 'install-receipt.json'),
    `${JSON.stringify(params.receipt, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );

  if (params.beforeSwap) {
    await params.beforeSwap();
  }

  let movedBackup = false;
  try {
    await rename(finalDir, backupDir);
    movedBackup = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  try {
    await rename(params.stagingDir, finalDir);
  } catch (error) {
    if (movedBackup) {
      await rename(backupDir, finalDir).catch(() => undefined);
    }
    throw error;
  }

  if (movedBackup) {
    await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
  }
  return params.receipt;
}

async function rewriteVenvShebangs(
  binDir: string,
  stagingDir: string,
  finalDir: string,
): Promise<void> {
  const entries = await readdir(binDir, { withFileTypes: true }).catch(() => []);
  const fromPrefix = `#!${stagingDir}`;
  const toPrefix = `#!${finalDir}`;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const filePath = join(binDir, entry.name);
    const buf = await readFile(filePath).catch(catchMissingFile(null));
    if (!buf || buf.length < 2 || buf[0] !== 0x23 || buf[1] !== 0x21) continue;
    const newlineIdx = buf.indexOf(0x0a);
    const firstLine = buf.subarray(0, newlineIdx >= 0 ? newlineIdx : buf.length).toString('utf8');
    if (!firstLine.startsWith(fromPrefix)) continue;
    const updatedLine = `${toPrefix}${firstLine.slice(fromPrefix.length)}`;
    const rest = newlineIdx >= 0 ? buf.subarray(newlineIdx) : Buffer.alloc(0);
    await writeFile(filePath, Buffer.concat([Buffer.from(updatedLine, 'utf8'), rest]));
  }
}

export async function installViaGoToolchain(
  options: GoToolchainInstallOptions,
): Promise<InstallReceipt> {
  assertSafeExtensionId(options.extensionId);
  const lockPath = await acquireExtensionInstallLock(options.dataDir, options.extensionId);
  const packagesRoot = resolve(join(options.dataDir, 'editor-extensions', 'packages'));
  const stagingDir = join(packagesRoot, `.staging-${options.extensionId}-${randomUUID()}`);
  const binDir = join(stagingDir, 'bin');

  const execFn = options.execImpl ?? defaultExec;
  const goBin = options.goBinary ?? 'go';
  const baseEnv = options.env ?? process.env;
  const primaryProxy = baseEnv.GOPROXY?.trim() || DEFAULT_GO_PROXY;
  const fallbackProxy = options.fallbackGoProxy ?? DEFAULT_FALLBACK_GO_PROXY;
  const timeout = options.timeoutMs ?? TOOLCHAIN_TIMEOUT_MS;
  const exeName = process.platform === 'win32' ? `${options.binaryName}.exe` : options.binaryName;

  try {
    await mkdir(binDir, { recursive: true, mode: 0o700 });
    const runGoInstall = async (goproxy: string) =>
      execFn(goBin, ['install', options.packageSpec], {
        cwd: stagingDir,
        env: {
          ...baseEnv,
          GOBIN: binDir,
          GOTOOLCHAIN: 'auto',
          GOPROXY: goproxy,
        },
        timeout,
      });

    try {
      await runGoInstall(primaryProxy);
    } catch (error) {
      if (primaryProxy === fallbackProxy || !isRetryableNetworkError(error)) {
        throw error;
      }
      await runGoInstall(fallbackProxy);
    }

    const entryRelativePath = `bin/${exeName}`;
    const entryAbs = resolve(stagingDir, entryRelativePath);
    if (!isPathInside(stagingDir, entryAbs)) {
      throw new AppError('INVALID_INPUT', `Go 工具二进制路径越界: ${entryRelativePath}`, 400);
    }
    const entryStat = await stat(entryAbs).catch(catchMissingFile(null));
    if (!entryStat || !entryStat.isFile()) {
      throw new AppError('INVALID_INPUT', `go install 未生成预期可执行文件: ${exeName}`, 500);
    }
    if (process.platform !== 'win32') {
      await chmod(entryAbs, 0o755);
    }
    const integrity = await computeFileIntegrity(entryAbs);

    const receipt: InstallReceipt = {
      version: 1,
      extensionId: options.extensionId,
      packageName: options.packageSpec,
      packageVersion: options.version,
      integrity,
      entryRelativePath,
      entryKind: 'native-binary',
      platform: process.platform,
      arch: process.arch,
      installedAt: new Date().toISOString(),
    };
    return await atomicSwapWithReceipt({
      dataDir: options.dataDir,
      extensionId: options.extensionId,
      stagingDir,
      receipt,
      ...(options.beforeSwap ? { beforeSwap: options.beforeSwap } : {}),
    });
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    await unlink(lockPath).catch(catchMissingFile(undefined));
  }
}

export async function installViaUvToolchain(
  options: UvToolchainInstallOptions,
): Promise<InstallReceipt> {
  assertSafeExtensionId(options.extensionId);
  const lockPath = await acquireExtensionInstallLock(options.dataDir, options.extensionId);
  const packagesRoot = resolve(join(options.dataDir, 'editor-extensions', 'packages'));
  const stagingDir = join(packagesRoot, `.staging-${options.extensionId}-${randomUUID()}`);
  const venvDir = join(stagingDir, 'venv');
  const finalDir = managedPackageDir(options.dataDir, options.extensionId);

  const execFn = options.execImpl ?? defaultExec;
  const uvBin = options.uvBinary ?? 'uv';
  const baseEnv = options.env ?? process.env;
  const timeout = options.timeoutMs ?? TOOLCHAIN_TIMEOUT_MS;
  const isWin = process.platform === 'win32';
  const binSubdir = isWin ? 'Scripts' : 'bin';
  const venvPython = join(venvDir, binSubdir, isWin ? 'python.exe' : 'python');
  const exeName = isWin ? `${options.binaryName}.exe` : options.binaryName;

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    await execFn(uvBin, ['venv', venvDir], {
      cwd: stagingDir,
      env: { ...baseEnv },
      timeout,
    });
    await execFn(uvBin, ['pip', 'install', '--python', venvPython, options.packageSpec], {
      cwd: stagingDir,
      env: { ...baseEnv },
      timeout,
    });

    const entryRelativePath = `venv/${binSubdir}/${exeName}`;
    const entryAbs = resolve(stagingDir, entryRelativePath);
    if (!isPathInside(stagingDir, entryAbs)) {
      throw new AppError('INVALID_INPUT', `uv 工具二进制路径越界: ${entryRelativePath}`, 400);
    }
    const entryStat = await stat(entryAbs).catch(catchMissingFile(null));
    if (!entryStat || !entryStat.isFile()) {
      throw new AppError('INVALID_INPUT', `uv pip install 未生成预期可执行文件: ${exeName}`, 500);
    }
    if (!isWin) {
      await rewriteVenvShebangs(join(venvDir, binSubdir), stagingDir, finalDir);
      await chmod(entryAbs, 0o755);
    }
    const integrity = await computeFileIntegrity(entryAbs);

    const receipt: InstallReceipt = {
      version: 1,
      extensionId: options.extensionId,
      packageName: options.packageSpec,
      packageVersion: options.version,
      integrity,
      entryRelativePath,
      entryKind: 'native-binary',
      platform: process.platform,
      arch: process.arch,
      installedAt: new Date().toISOString(),
    };
    return await atomicSwapWithReceipt({
      dataDir: options.dataDir,
      extensionId: options.extensionId,
      stagingDir,
      receipt,
      ...(options.beforeSwap ? { beforeSwap: options.beforeSwap } : {}),
    });
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    await unlink(lockPath).catch(catchMissingFile(undefined));
  }
}
