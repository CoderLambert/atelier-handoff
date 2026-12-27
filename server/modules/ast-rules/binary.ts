/**
 * @file 单源解析内置 ast-grep 原生二进制路径，严禁回退至系统 PATH 或 /usr/bin/sg。
 * @implementation 依次探测打包运行态与开发仓根下的 @ast-grep/cli-<target>/ast-grep(.exe) 并校验常规文件与可执行权限，缺失时 fail-closed 抛 503 AppError。
 * @updated 2026-12-27T08:56:00-08:00
 */
import { accessSync, constants, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';

interface PlatformBinarySpec {
  readonly packageName: string;
  readonly binaryName: string;
}

const PLATFORM_BINARY_SPECS: Readonly<Record<string, PlatformBinarySpec>> = {
  'linux:x64': {
    packageName: '@ast-grep/cli-linux-x64-gnu',
    binaryName: 'ast-grep',
  },
  'win32:x64': {
    packageName: '@ast-grep/cli-win32-x64-msvc',
    binaryName: 'ast-grep.exe',
  },
  'darwin:arm64': {
    packageName: '@ast-grep/cli-darwin-arm64',
    binaryName: 'ast-grep',
  },
  'darwin:x64': {
    packageName: '@ast-grep/cli-darwin-x64',
    binaryName: 'ast-grep',
  },
};

export interface ResolveAstGrepBinaryOptions {
  readonly packagedRuntimeRoot?: string;
  readonly devRepoRoot?: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
}

const DEFAULT_DEV_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function resolveDefaultPackagedRuntimeRoot(): string | undefined {
  const envRoot = process.env.ATELIER_RUNTIME_ROOT?.trim();
  if (envRoot) return envRoot;
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (typeof resourcesPath === 'string' && resourcesPath.length > 0) {
    return join(resourcesPath, 'runtime');
  }
  return undefined;
}

function isRunnableBinary(candidate: string, platform: NodeJS.Platform): boolean {
  try {
    const info = statSync(candidate);
    if (!info.isFile()) return false;
    accessSync(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveBundledAstGrepBinary(options: ResolveAstGrepBinaryOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const spec = PLATFORM_BINARY_SPECS[`${platform}:${arch}`];
  if (!spec) {
    throw new AppError(
      'AST_RULES_BINARY_UNAVAILABLE',
      `Unsupported platform for bundled ast-grep binary: ${platform}/${arch}.`,
      503,
    );
  }

  const packagedRoot =
    options.packagedRuntimeRoot !== undefined
      ? options.packagedRuntimeRoot
      : resolveDefaultPackagedRuntimeRoot();
  const devRoot = options.devRepoRoot ?? DEFAULT_DEV_REPO_ROOT;

  const candidates: string[] = [];
  if (packagedRoot) {
    candidates.push(join(packagedRoot, 'node_modules', spec.packageName, spec.binaryName));
  }
  candidates.push(join(devRoot, 'node_modules', spec.packageName, spec.binaryName));

  for (const candidate of candidates) {
    if (isRunnableBinary(candidate, platform)) {
      return candidate;
    }
  }

  throw new AppError(
    'AST_RULES_BINARY_UNAVAILABLE',
    `Bundled ast-grep binary (${spec.packageName}/${spec.binaryName}) is missing or not executable.`,
    503,
  );
}
