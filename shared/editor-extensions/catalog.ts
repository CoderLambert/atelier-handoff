/**
 * @file 聚合宿主内置编辑器扩展元数据目录（Built-in Catalog 单一真相源）。
 * @implementation 薄聚合 catalog-lsp、catalog-features、catalog-vim 与 catalog-formatters，并提供按 extensionId 与 lspServerId 的只读索引查询。
 * @updated 2026-12-23T06:00:00-08:00
 */
import { BUILTIN_FEATURE_EXTENSIONS } from './catalog-features.js';
import { BUILTIN_FORMATTER_EXTENSIONS } from './catalog-formatters.js';
import { BUILTIN_LSP_EXTENSIONS } from './catalog-lsp.js';
import { BUILTIN_VIM_EXTENSIONS } from './catalog-vim.js';
import type { EditorExtensionManifest } from './types.js';

export {
  BUILTIN_FEATURE_EXTENSIONS,
  BUILTIN_FORMATTER_EXTENSIONS,
  BUILTIN_LSP_EXTENSIONS,
  BUILTIN_VIM_EXTENSIONS,
};

export const BUILTIN_EDITOR_EXTENSIONS: readonly EditorExtensionManifest[] = [
  ...BUILTIN_LSP_EXTENSIONS,
  ...BUILTIN_FEATURE_EXTENSIONS,
  ...BUILTIN_VIM_EXTENSIONS,
  ...BUILTIN_FORMATTER_EXTENSIONS,
] as const;

const MANIFEST_BY_ID = new Map<string, EditorExtensionManifest>(
  BUILTIN_EDITOR_EXTENSIONS.map((item) => [item.id, item]),
);

const MANIFEST_BY_LSP_SERVER_ID = new Map<string, EditorExtensionManifest>(
  BUILTIN_EDITOR_EXTENSIONS.flatMap((item) =>
    item.lspServerId ? ([[item.lspServerId, item]] as const) : [],
  ),
);

export function getBuiltinEditorExtensionManifest(
  extensionId: string,
): EditorExtensionManifest | undefined {
  return MANIFEST_BY_ID.get(extensionId);
}

export function findBuiltinEditorExtensionByLspServerId(
  serverId: string,
): EditorExtensionManifest | undefined {
  return MANIFEST_BY_LSP_SERVER_ID.get(serverId);
}
