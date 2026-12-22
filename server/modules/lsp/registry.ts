/**
 * @file 维护宿主 LSP 多语言服务适配器注册表，统一委托 GenericStdioLspAdapter 与声明式 catalog-lsp 驱动。
 * @implementation 保留既有命名工厂签名兼容存量调用与单测，底层全部收口到 BUILTIN_LSP_EXTENSIONS + createGenericLspAdapter + 4 个正交具名 Hook。
 * @updated 2026-12-22T04:01:00-08:00
 */
import {
  BUILTIN_LSP_EXTENSIONS,
  type EditorExtensionManifest,
} from '#shared/editor-extensions/index.js';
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
import { createGenericLspAdapter } from './generic-adapter.js';
import {
  findExecutableInDirs,
  findNearestRoot,
  getPathDirs,
  getPythonProbeDirs,
  type LspProbeEnv,
} from './probe-helpers.js';
import type { LspServerAdapter } from './types.js';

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

export { findExecutableInDirs, findNearestRoot, getPathDirs, getPythonProbeDirs, type LspProbeEnv };

export function languageIdForPath(filePath: string): string | null {
  return resolveLspLanguageId(filePath);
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

function requireBuiltinLspManifest(extensionId: string): EditorExtensionManifest {
  const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === extensionId);
  if (!manifest?.launchSpec) {
    throw new Error(`Builtin LSP manifest "${extensionId}" with launchSpec not found.`);
  }
  return manifest;
}

export function createTypeScriptServerAdapter(
  probe?: LspProbeEnv,
  runtimeOptions?: TypeScriptAdapterRuntimeOptions,
): LspServerAdapter {
  return createGenericLspAdapter(requireBuiltinLspManifest('lsp.typescript'), {
    ...(probe ? { probe } : {}),
    ...(runtimeOptions?.dataDir ? { dataDir: runtimeOptions.dataDir } : {}),
    ...(runtimeOptions?.getSettings ? { getSettings: runtimeOptions.getSettings } : {}),
  });
}

export function createPythonServerAdapter(
  probe?: LspProbeEnv,
  runtimeOptions?: { readonly dataDir?: string },
): LspServerAdapter {
  return createGenericLspAdapter(requireBuiltinLspManifest('lsp.python'), {
    ...(probe ? { probe } : {}),
    ...(runtimeOptions?.dataDir ? { dataDir: runtimeOptions.dataDir } : {}),
  });
}

export function createGoServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createGenericLspAdapter(requireBuiltinLspManifest('lsp.go'), {
    ...(probe ? { probe } : {}),
  });
}

export function createRustServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createGenericLspAdapter(requireBuiltinLspManifest('lsp.rust'), {
    ...(probe ? { probe } : {}),
  });
}

export function createDefaultLspAdapters(
  probe?: LspProbeEnv,
  runtimeOptions?: DefaultLspAdapterRuntimeOptions,
): readonly LspServerAdapter[] {
  return BUILTIN_LSP_EXTENSIONS.filter((manifest) => Boolean(manifest.launchSpec)).map((manifest) =>
    createGenericLspAdapter(manifest, {
      ...(probe ? { probe } : {}),
      ...(runtimeOptions?.dataDir ? { dataDir: runtimeOptions.dataDir } : {}),
      ...(runtimeOptions?.getSettings
        ? {
            getSettings: (projectId) => runtimeOptions.getSettings?.(manifest.id, projectId) ?? {},
          }
        : {}),
    }),
  );
}
