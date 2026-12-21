/**
 * @file 维护宿主内置编辑器扩展元数据目录（Built-in Catalog 单一真相源）。
 * @implementation 声明 M1 首批内置前端扩展、多语言 LSP 开关项与 M2 托管安装的 Tailwind CSS 语言服务（含白名单包元数据），保持零 Node/React 依赖。
 * @updated 2026-12-21T06:51:00-08:00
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
    id: 'lsp.tailwindcss',
    kind: 'lsp-server',
    lspServerId: 'tailwindcss',
    nameKey: 'editorExtensions.items.tailwindcss.name',
    descriptionKey: 'editorExtensions.items.tailwindcss.description',
    languages: [
      'html',
      'css',
      'scss',
      'less',
      'javascript',
      'javascriptreact',
      'typescript',
      'typescriptreact',
    ],
    defaultEnabled: true,
    installable: true,
    recommendWhen: {
      anyFiles: [
        'tailwind.config.js',
        'tailwind.config.ts',
        'tailwind.config.mjs',
        'tailwind.config.cjs',
      ],
      anyPackageDeps: ['tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss'],
    },
    packageSpec: {
      packageName: '@tailwindcss/language-server',
      binName: 'tailwindcss-language-server',
      defaultEntryRelativePath: 'bin/tailwindcss-language-server',
    },
    settingsSchema: [
      {
        key: 'registryMode',
        type: 'enum',
        labelKey: 'editorExtensions.settings.registryMode.label',
        descriptionKey: 'editorExtensions.settings.registryMode.description',
        defaultValue: 'auto',
        enumValues: ['auto', 'npmjs', 'npmmirror', 'custom'],
      },
      {
        key: 'customRegistryUrl',
        type: 'string',
        labelKey: 'editorExtensions.settings.customRegistryUrl.label',
        descriptionKey: 'editorExtensions.settings.customRegistryUrl.description',
        defaultValue: '',
      },
    ],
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
    settingsSchema: [
      {
        key: 'triggerExpansionOnTab',
        type: 'boolean',
        labelKey: 'editorExtensions.settings.emmetTriggerOnTab.label',
        descriptionKey: 'editorExtensions.settings.emmetTriggerOnTab.description',
        defaultValue: true,
      },
      {
        key: 'showAbbreviationSuggestions',
        type: 'boolean',
        labelKey: 'editorExtensions.settings.emmetShowSuggestions.label',
        descriptionKey: 'editorExtensions.settings.emmetShowSuggestions.description',
        defaultValue: true,
      },
      {
        key: 'defaultLang',
        type: 'string',
        labelKey: 'editorExtensions.settings.emmetDefaultLang.label',
        descriptionKey: 'editorExtensions.settings.emmetDefaultLang.description',
        defaultValue: 'en',
      },
    ],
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
  {
    id: 'formatter.prettier',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.prettier.name',
    descriptionKey: 'editorExtensions.items.prettier.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'json',
      'css',
      'scss',
      'less',
      'html',
      'markdown',
      'yaml',
    ],
    defaultEnabled: true,
    installable: true,
    recommendWhen: {
      anyFiles: [
        '.prettierrc',
        '.prettierrc.json',
        '.prettierrc.yml',
        '.prettierrc.yaml',
        '.prettierrc.js',
        '.prettierrc.cjs',
        '.prettierrc.mjs',
        'prettier.config.js',
        'prettier.config.cjs',
        'prettier.config.mjs',
      ],
      anyPackageDeps: ['prettier'],
    },
    packageSpec: {
      packageName: 'prettier',
      binName: 'prettier',
      defaultEntryRelativePath: 'bin/prettier.cjs',
    },
    settingsSchema: [
      {
        key: 'formatOnSave',
        type: 'boolean',
        labelKey: 'editorExtensions.settings.formatOnSave.label',
        descriptionKey: 'editorExtensions.settings.formatOnSave.description',
        defaultValue: true,
      },
      {
        key: 'registryMode',
        type: 'enum',
        labelKey: 'editorExtensions.settings.registryMode.label',
        descriptionKey: 'editorExtensions.settings.registryMode.description',
        defaultValue: 'auto',
        enumValues: ['auto', 'npmjs', 'npmmirror', 'custom'],
      },
      {
        key: 'customRegistryUrl',
        type: 'string',
        labelKey: 'editorExtensions.settings.customRegistryUrl.label',
        descriptionKey: 'editorExtensions.settings.customRegistryUrl.description',
        defaultValue: '',
      },
    ],
  },
  {
    id: 'formatter.biome',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.biome.name',
    descriptionKey: 'editorExtensions.items.biome.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'json',
      'css',
    ],
    defaultEnabled: false,
    installable: false,
    recommendWhen: {
      anyFiles: ['biome.json', 'biome.jsonc'],
      anyPackageDeps: ['@biomejs/biome'],
    },
    packageSpec: {
      packageName: '@biomejs/biome',
      binName: 'biome',
      defaultEntryRelativePath: 'bin/biome',
    },
    settingsSchema: [
      {
        key: 'formatOnSave',
        type: 'boolean',
        labelKey: 'editorExtensions.settings.formatOnSave.label',
        descriptionKey: 'editorExtensions.settings.formatOnSave.description',
        defaultValue: true,
      },
    ],
  },
  {
    id: 'builtin.todo-highlight',
    kind: 'monaco-feature',
    nameKey: 'editorExtensions.items.todoHighlight.name',
    descriptionKey: 'editorExtensions.items.todoHighlight.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'css',
      'scss',
      'less',
      'html',
      'python',
      'go',
      'rust',
      'markdown',
      'yaml',
    ],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.json-schemas',
    kind: 'schema-catalog',
    nameKey: 'editorExtensions.items.jsonSchemas.name',
    descriptionKey: 'editorExtensions.items.jsonSchemas.description',
    languages: ['json'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['package.json', 'tsconfig.json', 'atelier-plugin.json'],
    },
  },
  {
    id: 'builtin.inline-git-blame',
    kind: 'monaco-feature',
    nameKey: 'editorExtensions.items.inlineGitBlame.name',
    descriptionKey: 'editorExtensions.items.inlineGitBlame.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'css',
      'scss',
      'less',
      'html',
      'json',
      'python',
      'go',
      'rust',
      'markdown',
      'yaml',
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
