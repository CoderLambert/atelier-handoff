/**
 * @file 编辑器扩展包安全解析器（workspace node_modules → managed package → system PATH）。
 * @implementation 严格通过 package.json 的 bin 字段定位 JS 入口并经 realpath + isPathInside 校验，严禁直接 spawn 工作区 node_modules/.bin/* 脚本；托管包读取 install-receipt.json 并支持悬空软链健康自检。
 * @updated 2026-12-22T20:38:00-08:00
 */
import { access, lstat, readFile, realpath, stat } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type {
  EditorExtensionPackageSpec,
  EditorExtensionResolvedSource,
} from '#shared/editor-extensions/index.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { resolveSystemPathToolchainDirs } from '#server/infra/platform/toolchain-paths.js';
import { catchMissingFile } from '#shared/utils/async.js';

export interface InstallReceipt {
  readonly version: 1;
  readonly extensionId: string;
  readonly packageName: string;
  readonly packageVersion: string;
  readonly integrity: string;
  readonly platform: string;
  readonly arch: string;
  readonly entryRelativePath: string;
  readonly entryKind?: 'node-script' | 'native-binary';
  readonly installedAt: string;
}

export interface ResolvedExtensionExecutable {
  readonly source: EditorExtensionResolvedSource;
  readonly version?: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly entryPath: string;
}

async function isReadableFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    await access(filePath, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function isExecutableFile(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    await access(filePath, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function extractBinEntry(pkgJson: { readonly bin?: unknown }, binName: string): string | null {
  if (typeof pkgJson.bin === 'string' && pkgJson.bin.trim()) {
    return pkgJson.bin.trim();
  }
  if (pkgJson.bin && typeof pkgJson.bin === 'object' && !Array.isArray(pkgJson.bin)) {
    const record = pkgJson.bin as Record<string, unknown>;
    const preferred = record[binName];
    if (typeof preferred === 'string' && preferred.trim()) {
      return preferred.trim();
    }
    for (const value of Object.values(record)) {
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
  }
  return null;
}

export async function readPackageJsonInfo(
  pkgDir: string,
  binName: string,
): Promise<{ version?: string; binRelativePath: string | null } | null> {
  const pkgPath = join(pkgDir, 'package.json');
  try {
    const raw = await readFile(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown; bin?: unknown };
    return {
      ...(typeof parsed.version === 'string' && parsed.version ? { version: parsed.version } : {}),
      binRelativePath: extractBinEntry(parsed, binName),
    };
  } catch {
    return null;
  }
}

export async function resolveWorkspaceNodePackage(
  searchRoots: readonly string[],
  projectRoot: string,
  spec: EditorExtensionPackageSpec,
): Promise<ResolvedExtensionExecutable | null> {
  const realProjectRoot = await realpath(projectRoot).catch(() => resolve(projectRoot));
  const seenDirs = new Set<string>();

  for (const root of searchRoots) {
    const pkgDir = join(root, 'node_modules', ...spec.packageName.split('/'));
    if (seenDirs.has(pkgDir)) continue;
    seenDirs.add(pkgDir);

    const info = await readPackageJsonInfo(pkgDir, spec.binName);
    const relativeEntry = info?.binRelativePath ?? spec.defaultEntryRelativePath;
    if (!relativeEntry) continue;

    const candidate = resolve(pkgDir, relativeEntry);
    if (!(await isReadableFile(candidate))) continue;

    const realCandidate = await realpath(candidate).catch(catchMissingFile(null));
    if (!realCandidate || !isPathInside(realProjectRoot, realCandidate)) {
      continue;
    }

    return {
      source: 'workspace',
      ...(info?.version ? { version: info.version } : {}),
      command: process.execPath,
      args: [realCandidate],
      entryPath: realCandidate,
    };
  }

  return null;
}

export function managedPackageDir(dataDir: string, extensionId: string): string {
  return resolve(join(dataDir, 'editor-extensions', 'packages', extensionId));
}

export async function readInstallReceipt(
  dataDir: string,
  extensionId: string,
): Promise<InstallReceipt | null> {
  const receiptPath = join(managedPackageDir(dataDir, extensionId), 'install-receipt.json');
  try {
    const raw = await readFile(receiptPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<InstallReceipt>;
    if (
      parsed.version !== 1 ||
      parsed.extensionId !== extensionId ||
      typeof parsed.packageName !== 'string' ||
      typeof parsed.packageVersion !== 'string' ||
      typeof parsed.entryRelativePath !== 'string' ||
      (parsed.entryKind !== undefined &&
        parsed.entryKind !== 'node-script' &&
        parsed.entryKind !== 'native-binary') ||
      (parsed.entryKind === 'native-binary' &&
        (parsed.platform !== process.platform || parsed.arch !== process.arch))
    ) {
      return null;
    }
    return parsed as InstallReceipt;
  } catch {
    return null;
  }
}

export interface ManagedPackageHealth {
  readonly status: 'healthy' | 'missing' | 'dangling-symlink' | 'corrupted';
  readonly entryPath?: string;
  readonly detail?: string;
}

async function isDanglingSymlink(filePath: string): Promise<boolean> {
  try {
    const info = await lstat(filePath);
    if (!info.isSymbolicLink()) return false;
    const resolved = await realpath(filePath).catch(catchMissingFile(null));
    return resolved === null;
  } catch {
    return false;
  }
}

export async function checkManagedPackageHealth(
  dataDir: string,
  extensionId: string,
): Promise<ManagedPackageHealth> {
  const receipt = await readInstallReceipt(dataDir, extensionId);
  if (!receipt) {
    return { status: 'missing' };
  }
  const pkgRoot = managedPackageDir(dataDir, extensionId);
  const candidate = resolve(pkgRoot, receipt.entryRelativePath);
  if (!isPathInside(pkgRoot, candidate)) {
    return { status: 'corrupted', detail: 'Managed entry path escapes package root.' };
  }
  if (await isDanglingSymlink(candidate)) {
    return {
      status: 'dangling-symlink',
      entryPath: candidate,
      detail: 'Managed executable is a dangling symlink and can be repaired by reinstalling.',
    };
  }
  const venvPy = join(
    pkgRoot,
    'venv',
    process.platform === 'win32' ? 'Scripts' : 'bin',
    process.platform === 'win32' ? 'python.exe' : 'python',
  );
  if (await isDanglingSymlink(venvPy)) {
    return {
      status: 'dangling-symlink',
      entryPath: venvPy,
      detail:
        'Isolated venv Python interpreter is a dangling symlink and can be repaired by reinstalling.',
    };
  }
  const resolved = await resolveManagedPackage(dataDir, extensionId);
  if (!resolved) {
    return {
      status: 'corrupted',
      entryPath: candidate,
      detail: 'Managed entry is missing or not executable.',
    };
  }
  return { status: 'healthy', entryPath: resolved.entryPath };
}

export async function resolveManagedPackage(
  dataDir: string,
  extensionId: string,
): Promise<ResolvedExtensionExecutable | null> {
  const receipt = await readInstallReceipt(dataDir, extensionId);
  if (!receipt) return null;

  const pkgRoot = managedPackageDir(dataDir, extensionId);
  const realPkgRoot = await realpath(pkgRoot).catch(() => pkgRoot);
  const candidate = resolve(pkgRoot, receipt.entryRelativePath);
  if (!isPathInside(pkgRoot, candidate)) return null;
  const isNativeBinary = receipt.entryKind === 'native-binary';
  if (isNativeBinary) {
    if (!(await isExecutableFile(candidate))) return null;
  } else if (!(await isReadableFile(candidate))) {
    return null;
  }

  const realCandidate = await realpath(candidate).catch(catchMissingFile(null));
  if (!realCandidate || !isPathInside(realPkgRoot, realCandidate)) {
    return null;
  }

  return {
    source: 'managed',
    version: receipt.packageVersion,
    command: isNativeBinary ? realCandidate : process.execPath,
    args: isNativeBinary ? [] : [realCandidate],
    entryPath: realCandidate,
  };
}

export async function resolveSystemPathExecutable(
  binName: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<ResolvedExtensionExecutable | null> {
  const trimmed = binName.trim();
  if (!trimmed) return null;

  // Support explicit absolute or ~/ paths directly (e.g., custom LSP commands)
  const expanded =
    trimmed.startsWith('~/') || trimmed.startsWith('~\\')
      ? join(homedir(), trimmed.slice(2))
      : trimmed;
  if (isAbsolute(expanded) || /^[A-Za-z]:[\\/]/u.test(expanded)) {
    if (await isExecutableFile(expanded, platform)) {
      return {
        source: 'system-path',
        command: expanded,
        args: [],
        entryPath: expanded,
      };
    }
    return null;
  }

  const dirs = resolveSystemPathToolchainDirs({ env, platform });
  const names =
    platform === 'win32'
      ? [`${trimmed}.exe`, `${trimmed}.cmd`, `${trimmed}.bat`, trimmed]
      : [trimmed];
  const seen = new Set<string>();

  for (const dir of dirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    for (const name of names) {
      const candidate = join(dir, name);
      if (await isExecutableFile(candidate, platform)) {
        const versionInfo = await readPackageJsonInfo(dirname(candidate), trimmed);
        return {
          source: 'system-path',
          ...(versionInfo?.version ? { version: versionInfo.version } : {}),
          command: candidate,
          args: [],
          entryPath: candidate,
        };
      }
    }
  }
  return null;
}

export async function resolveExtensionExecutable(options: {
  readonly dataDir: string;
  readonly extensionId: string;
  readonly spec: EditorExtensionPackageSpec;
  readonly searchRoots?: readonly string[];
  readonly projectRoot?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}): Promise<ResolvedExtensionExecutable | null> {
  if (options.projectRoot) {
    const roots =
      options.searchRoots && options.searchRoots.length > 0
        ? options.searchRoots
        : [options.projectRoot];
    const ws = await resolveWorkspaceNodePackage(roots, options.projectRoot, options.spec);
    if (ws) return ws;
  }

  const managed = await resolveManagedPackage(options.dataDir, options.extensionId);
  if (managed) return managed;

  return resolveSystemPathExecutable(options.spec.binName, options.env, options.platform);
}
