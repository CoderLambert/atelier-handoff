/**
 * @file LSP 根目录探测与跨平台可执行文件查找工具。
 * @implementation 提供无环依赖的 NearestRoot 根目录定位、PATH/虚拟环境目录扫描与可执行文件权限校验，供主注册表与多语言社区适配器共用。
 * @updated 2026-12-21T22:00:00-08:00
 */
import { access, stat } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';

export interface LspProbeEnv {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly includeSystemDefaultDirs?: boolean;
}

export async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function executableExists(
  targetPath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  try {
    const info = await stat(targetPath);
    if (!info.isFile()) return false;
    await access(targetPath, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function candidateBinaryNames(
  binaryName: string,
  platform: NodeJS.Platform = process.platform,
): readonly string[] {
  if (platform !== 'win32') return [binaryName];
  return [`${binaryName}.exe`, `${binaryName}.cmd`, `${binaryName}.bat`, binaryName];
}

export async function findExecutableInDirs(
  binaryName: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  const names = candidateBinaryNames(binaryName, platform);
  const seen = new Set<string>();
  for (const dir of dirs) {
    if (!dir) continue;
    if (seen.has(dir)) continue;
    seen.add(dir);
    for (const name of names) {
      const candidate = join(dir, name);
      if (await executableExists(candidate, platform)) {
        return candidate;
      }
    }
  }
  return null;
}

export function getPathDirs(probe?: LspProbeEnv): readonly string[] {
  const env = probe?.env ?? process.env;
  const platform = probe?.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const raw = env.PATH ?? env.Path ?? '';
  return raw.split(sep).filter(Boolean);
}

export async function findExecutableInPath(
  binaryName: string,
  probe?: LspProbeEnv,
): Promise<string | null> {
  return findExecutableInDirs(binaryName, getPathDirs(probe), probe?.platform ?? process.platform);
}

export async function findNearestRoot(options: {
  readonly absoluteFilePath: string;
  readonly projectRoot: string;
  readonly includeMarkers: readonly string[];
  readonly excludeMarkers?: readonly string[];
  readonly fallbackToProjectRoot?: boolean;
}): Promise<string | null> {
  const {
    absoluteFilePath,
    projectRoot,
    includeMarkers,
    excludeMarkers = [],
    fallbackToProjectRoot = true,
  } = options;
  const normalizedProjectRoot = resolve(projectRoot);
  let current = dirname(resolve(absoluteFilePath));

  if (
    !pathsEqual(current, normalizedProjectRoot) &&
    !isPathInside(normalizedProjectRoot, current)
  ) {
    return null;
  }

  while (true) {
    for (const excluded of excludeMarkers) {
      if (await fileExists(join(current, excluded))) {
        return null;
      }
    }
    for (const marker of includeMarkers) {
      if (await fileExists(join(current, marker))) {
        return current;
      }
    }
    if (pathsEqual(current, normalizedProjectRoot)) break;
    const parent = dirname(current);
    if (pathsEqual(parent, current)) break;
    if (
      !pathsEqual(parent, normalizedProjectRoot) &&
      !isPathInside(normalizedProjectRoot, parent)
    ) {
      break;
    }
    current = parent;
  }

  return fallbackToProjectRoot ? normalizedProjectRoot : null;
}

export function getPythonProbeDirs(
  root: string,
  projectRoot: string,
  probe?: LspProbeEnv,
): string[] {
  const platform = probe?.platform ?? process.platform;
  const venvBinDir = platform === 'win32' ? 'Scripts' : 'bin';
  const env = probe?.env ?? process.env;
  const dirs: string[] = [];

  if (env.VIRTUAL_ENV) {
    dirs.push(join(env.VIRTUAL_ENV, venvBinDir));
  }
  for (const base of [root, projectRoot]) {
    dirs.push(join(base, '.venv', venvBinDir), join(base, 'venv', venvBinDir));
  }
  dirs.push(...getPathDirs(probe));
  return dirs;
}
