/**
 * @file 维护宿主内置编辑器扩展元数据目录（Built-in Catalog 单一真相源）。
 * @implementation 声明 M1 首批内置前端扩展（Emmet、JSX Auto-Close、React/TS Snippets、Path IntelliSense）与多语言 LSP 开关项（TypeScript、Python、Go、Rust），保持零 Node/React 依赖。
 * @updated 2026-12-21T03:10:00-08:00
 */
import type { EditorExtensionManifest } from './types.js';

export const BUILTIN_EDITOR_EXTENSIONS: readonly EditorExtensionManifest[] = [
  {
    id: 'lsp.typescript',
    kind: 'lsp-server',
    lspServerId: 'typescript',
    nameKey: 'editorExtensions.items.typescript.name',
    descriptionKey: 'editorExtensions.items.typescript.description',
    languages: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['tsconfig.json', 'jsconfig.json'],
      anyPackageDeps: ['typescript'],
    },
  },
  {
    id: 'lsp.python',
    kind: 'lsp-server',
    lspServerId: 'python',
    nameKey: 'editorExtensions.items.python.name',
    descriptionKey: 'editorExtensions.items.python.description',
    languages: ['python'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['pyproject.toml', 'requirements.txt', 'setup.py'],
    },
  },
  {
    id: 'lsp.go',
    kind: 'lsp-server',
    lspServerId: 'go',
    nameKey: 'editorExtensions.items.go.name',
    descriptionKey: 'editorExtensions.items.go.description',
    languages: ['go'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['go.mod', 'go.work'],
    },
  },
  {
    id: 'lsp.rust',
    kind: 'lsp-server',
    lspServerId: 'rust',
    nameKey: 'editorExtensions.items.rust.name',
    descriptionKey: 'editorExtensions.items.rust.description',
    languages: ['rust'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['Cargo.toml'],
    },
  },
  {
    id: 'builtin.emmet',
    kind: 'monaco-feature',
    nameKey: 'editorExtensions.items.emmet.name',
    descriptionKey: 'editorExtensions.items.emmet.description',
    languages: [
      'html',
      'css',
      'scss',
      'less',
      'javascriptreact',
      'typescriptreact',
      'javascript',
      'typescript',
    ],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['index.html', 'vite.config.ts', 'vite.config.js', 'next.config.mjs'],
      anyPackageDeps: ['react', 'vue', 'svelte'],
    },
  },
  {
    id: 'builtin.jsx-auto-close',
    kind: 'monaco-feature',
    nameKey: 'editorExtensions.items.jsxAutoClose.name',
    descriptionKey: 'editorExtensions.items.jsxAutoClose.description',
    languages: ['html', 'javascriptreact', 'typescriptreact', 'javascript', 'typescript'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyPackageDeps: ['react', 'preact', 'solid-js'],
    },
  },
  {
    id: 'builtin.react-snippets',
    kind: 'snippet-pack',
    nameKey: 'editorExtensions.items.reactSnippets.name',
    descriptionKey: 'editorExtensions.items.reactSnippets.description',
    languages: ['typescriptreact', 'javascriptreact', 'typescript', 'javascript'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyPackageDeps: ['react', 'react-dom', 'next'],
    },
  },
  {
    id: 'builtin.path-intellisense',
    kind: 'monaco-feature',
    nameKey: 'editorExtensions.items.pathIntellisense.name',
    descriptionKey: 'editorExtensions.items.pathIntellisense.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'html',
      'css',
      'scss',
      'less',
      'json',
      'markdown',
    ],
    defaultEnabled: true,
    installable: false,
  },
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
