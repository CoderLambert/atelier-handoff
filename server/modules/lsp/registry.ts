/**
 * @file 维护宿主 LSP 语言服务适配器注册表与 NearestRoot 根目录发现算法。
 * @implementation 首批聚焦前端 / Electron 项目（TS/TSX/JS/JSX），按 OpenCode NearestRoot 规则向上定位最近包根并排除 deno.json；优先探测项目/全局 typescript-language-server 或 vtsls，未安装时自动使用宿主内置 TypeScript 7 原生 LSP（tsc --lsp --stdio）。
 * @updated 2026-12-20T08:08:00-08:00
 */
import { access, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';

export const TS_JS_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
] as const;

export const TS_JS_LANGUAGE_IDS = [
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
] as const;

export function languageIdForPath(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.tsx':
      return 'typescriptreact';
    case '.jsx':
      return 'javascriptreact';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    default:
      return 'typescript';
  }
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function executableExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function findExecutableInPath(binaryName: string): Promise<string | null> {
  const pathEnv = process.env.PATH ?? '';
  const separator = process.platform === 'win32' ? ';' : ':';
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  for (const dir of pathEnv.split(separator)) {
    if (!dir) continue;
    const candidate = join(dir, `${binaryName}${suffix}`);
    if (await executableExists(candidate)) return candidate;
    if (suffix) {
      const bare = join(dir, binaryName);
      if (await executableExists(bare)) return bare;
    }
  }
  return null;
}

export async function findNearestRoot(options: {
  readonly absoluteFilePath: string;
  readonly projectRoot: string;
  readonly includeMarkers: readonly string[];
  readonly excludeMarkers?: readonly string[];
}): Promise<string | null> {
  const { absoluteFilePath, projectRoot, includeMarkers, excludeMarkers = [] } = options;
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

  return normalizedProjectRoot;
}

async function detectExternalTypeScriptServer(
  root: string,
  projectRoot: string,
): Promise<{ command: string; args: readonly string[] } | null> {
  const binSuffix = process.platform === 'win32' ? '.cmd' : '';
  const localCandidates = [
    join(root, 'node_modules', '.bin', `typescript-language-server${binSuffix}`),
    join(projectRoot, 'node_modules', '.bin', `typescript-language-server${binSuffix}`),
    join(root, 'node_modules', '.bin', `vtsls${binSuffix}`),
    join(projectRoot, 'node_modules', '.bin', `vtsls${binSuffix}`),
  ];

  for (const candidate of localCandidates) {
    if (await executableExists(candidate)) {
      return { command: candidate, args: ['--stdio'] };
    }
  }

  const globalTsLs = await findExecutableInPath('typescript-language-server');
  if (globalTsLs) return { command: globalTsLs, args: ['--stdio'] };

  const globalVtsls = await findExecutableInPath('vtsls');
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

export function createTypeScriptServerAdapter(): LspServerAdapter {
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
    async resolveSpawn(root, projectRoot): Promise<LspServerSpawnSpec | null> {
      const external = await detectExternalTypeScriptServer(root, projectRoot);
      if (external) {
        return {
          serverId: 'typescript',
          backend: 'stdio',
          languageIds: TS_JS_LANGUAGE_IDS,
          root,
          command: external.command,
          args: external.args,
        };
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

export function createDefaultLspAdapters(): readonly LspServerAdapter[] {
  return [createTypeScriptServerAdapter()];
}
