/**
 * @file TypeScript / JavaScript 语言服务特例 Hook：支持引擎切换、安全工作区/托管探测、tsserver.js 路径注入与扩展 Hover 长度上限。
 * @implementation 仅实现 prepareSpawn 与 enrichInitOptions 正交钩子；严格经 resolveWorkspaceNodePackage 探测工作区依赖，严禁直接执行 node_modules/.bin；同时为 typescript-language-server 与 vtsls 注入默认 maximumHoverLength=4000 以减少复杂类型被截断。
 * @updated 2026-12-23T17:45:00-08:00
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { TS_JS_LANGUAGE_IDS } from '#shared/lsp/index.js';
import {
  managedPackageDir,
  resolveManagedPackage,
  resolveWorkspaceNodePackage,
} from '#server/modules/editor-extensions/index.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { fileExists, findExecutableInDirs } from '../probe-helpers.js';
import { resolveToolchainProbeDirs } from '../toolchain-paths.js';
import type { LspServerSpawnSpec } from '../types.js';
import type { LspAdapterHook, LspHookRuntimeContext } from './types.js';

export const DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH = 4000;

const WORKSPACE_TS_CANDIDATES = [
  {
    packageName: 'typescript-language-server',
    binName: 'typescript-language-server',
    defaultEntryRelativePath: 'lib/cli.mjs',
  },
  {
    packageName: '@vtsls/language-server',
    binName: 'vtsls',
    defaultEntryRelativePath: 'bin/vtsls.js',
  },
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mergeLanguageHoverSettings(
  existingSection: Readonly<Record<string, unknown>> | undefined,
): Readonly<Record<string, unknown>> {
  const base = asRecord(existingSection);
  const existingPrefs = asRecord(base.preferences);
  const existingTsServer = asRecord(base.tsserver);
  return {
    ...base,
    preferences: {
      maximumHoverLength: DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
      ...existingPrefs,
    },
    tsserver: {
      maximumHoverLength: DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
      ...existingTsServer,
    },
  };
}

function buildTypeScriptHoverDefaultSettings(
  existing?: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
  return {
    ...(existing ?? {}),
    typescript: mergeLanguageHoverSettings(existing?.typescript),
    javascript: mergeLanguageHoverSettings(existing?.javascript),
  };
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
  runtime: LspHookRuntimeContext,
): Promise<{ readonly command: string; readonly args: readonly string[] } | null> {
  const searchRoots = root === projectRoot ? [root] : [root, projectRoot];
  for (const candidate of WORKSPACE_TS_CANDIDATES) {
    const localMatch = await resolveWorkspaceNodePackage(searchRoots, projectRoot, candidate);
    if (localMatch) {
      return { command: localMatch.command, args: [...localMatch.args, '--stdio'] };
    }
  }

  if (runtime.dataDir) {
    const managed = await resolveManagedPackage(runtime.dataDir, 'lsp.typescript');
    if (managed) {
      return { command: managed.command, args: [...managed.args, '--stdio'] };
    }
  }

  const platform = runtime.probe?.platform ?? process.platform;
  const dirs = resolveToolchainProbeDirs({
    strategy: 'node',
    root,
    projectRoot,
    ...(runtime.probe ? { probe: runtime.probe } : {}),
  });
  const globalTsLs = await findExecutableInDirs('typescript-language-server', dirs, platform);
  if (globalTsLs) return { command: globalTsLs, args: ['--stdio'] };

  const globalVtsls = await findExecutableInDirs('vtsls', dirs, platform);
  if (globalVtsls) return { command: globalVtsls, args: ['--stdio'] };

  return null;
}

async function detectBuiltinTypeScript7Lsp(): Promise<{
  readonly command: string;
  readonly args: readonly string[];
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

export const typescriptLspHook: LspAdapterHook = {
  replacesDefaultProbe: true,
  async prepareSpawn({
    root,
    projectRoot,
    projectId,
    candidateSpec,
    runtime,
  }): Promise<LspServerSpawnSpec | null> {
    const engineRaw = runtime.getSettings?.(projectId)?.engine;
    const engine = engineRaw === 'tsserver' || engineRaw === 'ts7-native' ? engineRaw : 'auto';
    const defaultSettings = buildTypeScriptHoverDefaultSettings(candidateSpec?.defaultSettings);

    if (engine !== 'ts7-native') {
      const external = await detectExternalTypeScriptServer(root, projectRoot, runtime);
      if (external) {
        return {
          serverId: 'typescript',
          backend: 'stdio',
          languageIds: TS_JS_LANGUAGE_IDS,
          root,
          command: external.command,
          args: external.args,
          defaultSettings,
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
        defaultSettings,
      };
    }
    return null;
  },

  async enrichInitOptions({ root, projectRoot, spawnSpec, runtime }) {
    if (spawnSpec.backend !== 'stdio') {
      return spawnSpec.initializationOptions;
    }

    const existingInit = asRecord(spawnSpec.initializationOptions);
    const existingPrefs = asRecord(existingInit.preferences);
    const mergedInit: Record<string, unknown> = {
      ...existingInit,
      preferences: {
        maximumHoverLength: DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
        ...existingPrefs,
      },
    };

    if (!runtime.dataDir) {
      return mergedInit;
    }
    const managedDir = managedPackageDir(runtime.dataDir, 'lsp.typescript');
    const firstArg = spawnSpec.args?.[0];
    if (!firstArg || !isPathInside(managedDir, firstArg)) {
      return mergedInit;
    }

    const workspaceTsServer = await detectWorkspaceTsServerJs(root, projectRoot);
    const managedTsServer = join(managedDir, 'node_modules', 'typescript', 'lib', 'tsserver.js');
    const tsserverPath =
      workspaceTsServer ?? ((await fileExists(managedTsServer)) ? managedTsServer : null);
    if (!tsserverPath) {
      return mergedInit;
    }

    return {
      ...mergedInit,
      tsserver: { path: tsserverPath },
    };
  },
};
