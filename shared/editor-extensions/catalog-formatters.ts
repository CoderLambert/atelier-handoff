/**
 * @file 维护宿主内置代码格式化器扩展目录（Oxfmt/Prettier/Biome/Ruff/gofmt/rustfmt/taplo/shfmt）。
 * @implementation 声明官方格式化器元数据与托管包契约，单文件保持在软行数门禁内。
 * @updated 2026-12-28T10:50:00-08:00
 */
import type { EditorExtensionManifest } from './types.js';

const NPM_FORMATTER_SETTINGS_SCHEMA: EditorExtensionManifest['settingsSchema'] = [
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
];

export const BUILTIN_FORMATTER_EXTENSIONS: readonly EditorExtensionManifest[] = [
  {
    id: 'formatter.oxfmt',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.oxfmt.name',
    descriptionKey: 'editorExtensions.items.oxfmt.description',
    languages: [
      'typescript',
      'typescriptreact',
      'javascript',
      'javascriptreact',
      'json',
      'jsonc',
      'css',
      'scss',
      'less',
      'html',
      'markdown',
      'yaml',
      'graphql',
      'toml',
      'vue',
      'svelte',
      'astro',
    ],
    defaultEnabled: true,
    installable: true,
    recommendWhen: {
      anyFiles: [
        '.oxfmtrc.json',
        '.oxfmtrc.jsonc',
        'oxfmt.config.ts',
        'oxfmt.config.js',
        'oxfmt.config.mjs',
        'oxfmt.config.cjs',
      ],
      anyPackageDeps: ['oxfmt'],
    },
    installHints: {
      macos: 'npm i -D oxfmt',
      linux: 'npm i -D oxfmt',
      windows: 'npm i -D oxfmt',
    },
    packageSpec: {
      packageName: 'oxfmt',
      binName: 'oxfmt',
      defaultEntryRelativePath: 'bin/oxfmt',
      optionalPlatformBindings: {
        'darwin-arm64': {
          packageName: '@oxfmt/binding-darwin-arm64',
          targetSubdir: 'node_modules/@oxfmt/binding-darwin-arm64',
        },
        'darwin-x64': {
          packageName: '@oxfmt/binding-darwin-x64',
          targetSubdir: 'node_modules/@oxfmt/binding-darwin-x64',
        },
        'linux-x64-gnu': {
          packageName: '@oxfmt/binding-linux-x64-gnu',
          targetSubdir: 'node_modules/@oxfmt/binding-linux-x64-gnu',
        },
        'linux-x64-musl': {
          packageName: '@oxfmt/binding-linux-x64-musl',
          targetSubdir: 'node_modules/@oxfmt/binding-linux-x64-musl',
        },
        'linux-arm64-gnu': {
          packageName: '@oxfmt/binding-linux-arm64-gnu',
          targetSubdir: 'node_modules/@oxfmt/binding-linux-arm64-gnu',
        },
        'linux-arm64-musl': {
          packageName: '@oxfmt/binding-linux-arm64-musl',
          targetSubdir: 'node_modules/@oxfmt/binding-linux-arm64-musl',
        },
        'win32-x64': {
          packageName: '@oxfmt/binding-win32-x64-msvc',
          targetSubdir: 'node_modules/@oxfmt/binding-win32-x64-msvc',
        },
        'win32-arm64': {
          packageName: '@oxfmt/binding-win32-arm64-msvc',
          targetSubdir: 'node_modules/@oxfmt/binding-win32-arm64-msvc',
        },
      },
    },
    settingsSchema: NPM_FORMATTER_SETTINGS_SCHEMA,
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
      'jsonc',
      'css',
      'scss',
      'less',
      'html',
      'markdown',
      'yaml',
      'graphql',
    ],
    defaultEnabled: false,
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
    settingsSchema: NPM_FORMATTER_SETTINGS_SCHEMA,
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
      'jsonc',
      'css',
    ],
    defaultEnabled: false,
    installable: true,
    recommendWhen: {
      anyFiles: ['biome.json', 'biome.jsonc'],
      anyPackageDeps: ['@biomejs/biome'],
    },
    installHints: {
      macos: 'brew install biome',
      linux: 'npm i -D @biomejs/biome',
      windows: 'winget install biomejs.biome',
    },
    packageSpec: {
      packageName: '@biomejs/biome',
      binName: 'biome',
      defaultEntryRelativePath: 'bin/biome',
      platformPackages: {
        'darwin-arm64': { packageName: '@biomejs/cli-darwin-arm64', binaryRelativePath: 'biome' },
        'darwin-x64': { packageName: '@biomejs/cli-darwin-x64', binaryRelativePath: 'biome' },
        'linux-x64': { packageName: '@biomejs/cli-linux-x64', binaryRelativePath: 'biome' },
        'linux-arm64': { packageName: '@biomejs/cli-linux-arm64', binaryRelativePath: 'biome' },
        'win32-x64': { packageName: '@biomejs/cli-win32-x64', binaryRelativePath: 'biome.exe' },
        'win32-arm64': { packageName: '@biomejs/cli-win32-arm64', binaryRelativePath: 'biome.exe' },
      },
    },
    settingsSchema: NPM_FORMATTER_SETTINGS_SCHEMA,
  },
  {
    id: 'formatter.ruff',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.ruff.name',
    descriptionKey: 'editorExtensions.items.ruff.description',
    languages: ['python'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['pyproject.toml', 'ruff.toml', '.ruff.toml', 'requirements.txt'],
    },
    installHints: {
      macos: 'brew install ruff',
      linux: 'uv tool install ruff',
      windows: 'winget install astral-sh.ruff',
    },
    packageSpec: {
      packageName: 'ruff',
      binName: 'ruff',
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
    id: 'formatter.gofmt',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.gofmt.name',
    descriptionKey: 'editorExtensions.items.gofmt.description',
    languages: ['go'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['go.mod', 'go.work'],
    },
    installHints: {
      macos: 'brew install go',
      linux: 'sudo apt install golang-go',
      windows: 'winget install GoLang.Go',
    },
    packageSpec: {
      packageName: 'gofmt',
      binName: 'gofmt',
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
    id: 'formatter.rustfmt',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.rustfmt.name',
    descriptionKey: 'editorExtensions.items.rustfmt.description',
    languages: ['rust'],
    defaultEnabled: true,
    installable: false,
    recommendWhen: {
      anyFiles: ['Cargo.toml', 'rustfmt.toml', '.rustfmt.toml'],
    },
    installHints: {
      macos: 'rustup component add rustfmt',
      linux: 'rustup component add rustfmt',
      windows: 'rustup component add rustfmt',
    },
    packageSpec: {
      packageName: 'rustfmt',
      binName: 'rustfmt',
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
    id: 'formatter.taplo',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.taplo.name',
    descriptionKey: 'editorExtensions.items.taplo.description',
    languages: ['toml'],
    defaultEnabled: true,
    installable: true,
    recommendWhen: {
      anyFiles: ['Cargo.toml', 'pyproject.toml', 'taplo.toml', '.taplo.toml'],
    },
    installHints: {
      macos: 'brew install taplo',
      linux: 'cargo install taplo-cli --locked',
      windows: 'winget install tamasfe.taplo',
    },
    packageSpec: {
      packageName: '@taplo/cli',
      binName: 'taplo',
      defaultEntryRelativePath: 'dist/cli.js',
    },
    settingsSchema: NPM_FORMATTER_SETTINGS_SCHEMA,
  },
  {
    id: 'formatter.shfmt',
    kind: 'formatter',
    nameKey: 'editorExtensions.items.shfmt.name',
    descriptionKey: 'editorExtensions.items.shfmt.description',
    languages: ['shell'],
    defaultEnabled: true,
    installable: false,
    installHints: {
      macos: 'brew install shfmt',
      linux: 'sudo apt install shfmt',
      windows: 'winget install mvdan.shfmt',
    },
    packageSpec: {
      packageName: 'shfmt',
      binName: 'shfmt',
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
] as const;
