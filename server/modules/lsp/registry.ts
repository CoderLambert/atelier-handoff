/**
 * @file 维护宿主 LSP 多语言服务适配器注册表与 NearestRoot 根目录发现算法。
 * @implementation 支持 TypeScript/JS（外部 TS LS + 内置 TS7 原生兜底）、Python（basedpyright/pyright/pylsp）、Go（gopls，支持 go.work 工作区优先）与 Rust（rust-analyzer），并加固跨平台可执行文件探测。
 * @updated 2026-12-21T08:06:00-08:00
 */
import { access, readFile, stat } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  GO_EXTENSIONS,
  GO_LANGUAGE_IDS,
  PYTHON_EXTENSIONS,
  PYTHON_LANGUAGE_IDS,
  resolveLspLanguageId,
  RUST_EXTENSIONS,
  RUST_LANGUAGE_IDS,
  TS_JS_EXTENSIONS,
  TS_JS_LANGUAGE_IDS,
} from '#shared/lsp/index.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import { managedPackageDir, resolveManagedPackage } from '../editor-extensions/index.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';

export {
  GO_EXTENSIONS,
  GO_LANGUAGE_IDS,
  PYTHON_EXTENSIONS,
  PYTHON_LANGUAGE_IDS,
  RUST_EXTENSIONS,
  RUST_LANGUAGE_IDS,
  TS_JS_EXTENSIONS,
  TS_JS_LANGUAGE_IDS,
};

export interface LspProbeEnv {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
}

export function languageIdForPath(filePath: string): string | null {
  return resolveLspLanguageId(filePath);
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function executableExists(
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

async function findExecutableInDirs(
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

function getPathDirs(probe?: LspProbeEnv): readonly string[] {
  const env = probe?.env ?? process.env;
  const platform = probe?.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const raw = env.PATH ?? env.Path ?? '';
  return raw.split(sep).filter(Boolean);
}

async function findExecutableInPath(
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

export interface TypeScriptAdapterRuntimeOptions {
  readonly dataDir?: string;
  readonly getSettings?: (projectId?: string) => Readonly<Record<string, unknown>>;
}

export interface DefaultLspAdapterRuntimeOptions {
  readonly dataDir?: string;
  readonly getSettings?: (
    extensionId: string,
    projectId?: string,
  ) => Readonly<Record<string, unknown>>;
}

async function detectWorkspaceTsServerJs(
  root: string,
  projectRoot: string,
): Promise<string | null> {
  const dirs = root === projectRoot ? [root] : [root, projectRoot];
  for (const dir of dirs) {
    const candidate = join(dir, 'node_modules', 'typescript', 'lib', 'tsserver.js');
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function detectExternalTypeScriptServer(
  root: string,
  projectRoot: string,
  probe?: LspProbeEnv,
  dataDir?: string,
): Promise<{
  command: string;
  args: readonly string[];
  initializationOptions?: Readonly<Record<string, unknown>>;
} | null> {
  const platform = probe?.platform ?? process.platform;
  const localDirs = [join(root, 'node_modules', '.bin'), join(projectRoot, 'node_modules', '.bin')];

  for (const binary of ['typescript-language-server', 'vtsls']) {
    const localMatch = await findExecutableInDirs(binary, localDirs, platform);
    if (localMatch) return { command: localMatch, args: ['--stdio'] };
  }

  if (dataDir) {
    const managed = await resolveManagedPackage(dataDir, 'lsp.typescript');
    if (managed) {
      const workspaceTsServer = await detectWorkspaceTsServerJs(root, projectRoot);
      const managedTsServer = join(
        managedPackageDir(dataDir, 'lsp.typescript'),
        'node_modules',
        'typescript',
        'lib',
        'tsserver.js',
      );
      const tsserverPath =
        workspaceTsServer ?? ((await fileExists(managedTsServer)) ? managedTsServer : null);
      return {
        command: managed.command,
        args: [...managed.args, '--stdio'],
        ...(tsserverPath ? { initializationOptions: { tsserver: { path: tsserverPath } } } : {}),
      };
    }
  }

  const globalTsLs = await findExecutableInPath('typescript-language-server', probe);
  if (globalTsLs) return { command: globalTsLs, args: ['--stdio'] };

  const globalVtsls = await findExecutableInPath('vtsls', probe);
  if (globalVtsls) return { command: globalVtsls, args: ['--stdio'] };

  return null;
}

async function detectBuiltinTypeScript7Lsp(): Promise<{
  command: string;
  args: readonly string[];
} | null> {
  try {
    const req = createRequire(import.meta.url);
    const pkgPath = req.resolve('typescript/package.json');
    const raw = await readFile(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    const major = typeof parsed.version === 'string' ? Number(parsed.version.split('.')[0]) : 0;
    if (!Number.isFinite(major) || major < 7) return null;
    const tscScript = join(dirname(pkgPath), 'bin', 'tsc');
    if (await fileExists(tscScript)) {
      return { command: process.execPath, args: [tscScript, '--lsp', '--stdio'] };
    }
  } catch {
    // TypeScript 7 native LSP unavailable in host node_modules.
  }
  return null;
}

export function createTypeScriptServerAdapter(
  probe?: LspProbeEnv,
  runtimeOptions?: TypeScriptAdapterRuntimeOptions,
): LspServerAdapter {
  return {
    id: 'typescript',
    languageIds: TS_JS_LANGUAGE_IDS,
    extensions: TS_JS_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['tsconfig.json', 'jsconfig.json', 'package.json'],
        excludeMarkers: ['deno.json', 'deno.jsonc'],
      }),
    async resolveSpawn(root, projectRoot, _absoluteFilePath, projectId): Promise<LspServerSpawnSpec | null> {
      const engineRaw = runtimeOptions?.getSettings?.(projectId)?.engine;
      const engine =
        engineRaw === 'tsserver' || engineRaw === 'ts7-native' ? engineRaw : 'auto';

      if (engine !== 'ts7-native') {
        const external = await detectExternalTypeScriptServer(
          root,
          projectRoot,
          probe,
          runtimeOptions?.dataDir,
        );
        if (external) {
          return {
            serverId: 'typescript',
            backend: 'stdio',
            languageIds: TS_JS_LANGUAGE_IDS,
            root,
            command: external.command,
            args: external.args,
            ...(external.initializationOptions
              ? { initializationOptions: external.initializationOptions }
              : {}),
          };
        }
        if (engine === 'tsserver') {
          return null;
        }
      }

      const nativeTs7 = await detectBuiltinTypeScript7Lsp();
      if (nativeTs7) {
        return {
          serverId: 'typescript',
          backend: 'ts-native',
          languageIds: TS_JS_LANGUAGE_IDS,
          root,
          command: nativeTs7.command,
          args: nativeTs7.args,
        };
      }
      return null;
    },
  };
}

function getPythonProbeDirs(root: string, projectRoot: string, probe?: LspProbeEnv): string[] {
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

export function createPythonServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'python',
    languageIds: PYTHON_LANGUAGE_IDS,
    extensions: PYTHON_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: [
          'pyproject.toml',
          'pyrightconfig.json',
          'setup.py',
          'setup.cfg',
          'requirements.txt',
        ],
      }),
    async resolveSpawn(root, projectRoot): Promise<LspServerSpawnSpec | null> {
      const dirs = getPythonProbeDirs(root, projectRoot, probe);
      const candidates: ReadonlyArray<{ readonly bin: string; readonly args: readonly string[] }> =
        [
          { bin: 'basedpyright-langserver', args: ['--stdio'] },
          { bin: 'pyright-langserver', args: ['--stdio'] },
          { bin: 'pylsp', args: [] },
        ];
      for (const candidate of candidates) {
        const match = await findExecutableInDirs(candidate.bin, dirs, platform);
        if (match) {
          return {
            serverId: 'python',
            backend: 'stdio',
            languageIds: PYTHON_LANGUAGE_IDS,
            root,
            command: match,
            args: candidate.args,
          };
        }
      }
      return null;
    },
  };
}

function getGoProbeDirs(probe?: LspProbeEnv): string[] {
  const env = probe?.env ?? process.env;
  const home = probe?.homeDir ?? homedir();
  const platform = probe?.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = [...getPathDirs(probe)];

  const rawGoPath = env.GOPATH ?? '';
  for (const entry of rawGoPath.split(sep).filter(Boolean)) {
    dirs.push(join(entry, 'bin'));
  }
  if (home) {
    dirs.push(join(home, 'go', 'bin'));
  }
  return dirs;
}

export function createGoServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'go',
    languageIds: GO_LANGUAGE_IDS,
    extensions: GO_EXTENSIONS,
    async resolveRoot(absoluteFilePath, projectRoot): Promise<string | null> {
      // Two-pass upward scan: Go workspace root (go.work) takes precedence over inner module go.mod.
      const workspaceRoot = await findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['go.work'],
        fallbackToProjectRoot: false,
      });
      if (workspaceRoot) return workspaceRoot;
      return findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['go.mod'],
      });
    },
    async resolveSpawn(root): Promise<LspServerSpawnSpec | null> {
      const match = await findExecutableInDirs('gopls', getGoProbeDirs(probe), platform);
      if (!match) return null;
      return {
        serverId: 'go',
        backend: 'stdio',
        languageIds: GO_LANGUAGE_IDS,
        root,
        command: match,
        args: [],
      };
    },
  };
}

function getRustProbeDirs(probe?: LspProbeEnv): string[] {
  const home = probe?.homeDir ?? homedir();
  const dirs = [...getPathDirs(probe)];
  if (home) {
    dirs.push(join(home, '.cargo', 'bin'));
  }
  return dirs;
}

export function createRustServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'rust',
    languageIds: RUST_LANGUAGE_IDS,
    extensions: RUST_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['Cargo.toml'],
      }),
    async resolveSpawn(root, _projectRoot, absoluteFilePath): Promise<LspServerSpawnSpec | null> {
      const match = await findExecutableInDirs('rust-analyzer', getRustProbeDirs(probe), platform);
      if (!match) return null;
      const hasCargoToml = await fileExists(join(root, 'Cargo.toml'));
      const standalone = !hasCargoToml && Boolean(absoluteFilePath);
      return {
        serverId: 'rust',
        backend: 'stdio',
        languageIds: RUST_LANGUAGE_IDS,
        root,
        command: match,
        args: [],
        ...(standalone && absoluteFilePath
          ? {
              initializationOptions: { detachedFiles: [absoluteFilePath] },
              defaultSettings: { 'rust-analyzer': { detachedFiles: [absoluteFilePath] } },
            }
          : {}),
      };
    },
  };
}

export function createDefaultLspAdapters(
  probe?: LspProbeEnv,
  runtimeOptions?: DefaultLspAdapterRuntimeOptions,
): readonly LspServerAdapter[] {
  return [
    createTypeScriptServerAdapter(probe, {
      ...(runtimeOptions?.dataDir ? { dataDir: runtimeOptions.dataDir } : {}),
      ...(runtimeOptions?.getSettings
        ? {
            getSettings: (projectId) =>
              runtimeOptions.getSettings?.('lsp.typescript', projectId) ?? {},
          }
        : {}),
    }),
    createPythonServerAdapter(probe),
    createGoServerAdapter(probe),
    createRustServerAdapter(probe),
  ];
}
