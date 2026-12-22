/**
 * @file 维护跨前后端与插件的单源语言描述符表（LSP / Monaco / 无后缀文件名 / 触发字符 / 格式化与词法元数据）。
 * @implementation 处于 shared/lsp 最底层（零 Node/React 依赖、零反向导入 shared/editor-extensions），作为 shared/lsp/languages.ts、前端 Monaco 桥接与插件语言推断的唯一事实来源。
 * @updated 2026-12-22T03:51:00-08:00
 */

export interface LanguageCommentConfig {
  readonly lineComment?: string;
  readonly blockComment?: readonly [string, string];
}

export interface LanguageDescriptor {
  readonly lspLanguageId: string;
  readonly monacoLanguageId: string;
  readonly extensions: readonly string[];
  readonly filenames?: readonly string[];
  readonly aliases?: readonly string[];
  readonly triggerCharacters?: readonly string[];
  readonly formattable?: boolean;
  readonly backendLsp?: boolean;
  readonly shikiFallback?: boolean;
  readonly comments?: LanguageCommentConfig;
  readonly brackets?: readonly (readonly [string, string])[];
}

export const LANGUAGE_DESCRIPTORS: readonly LanguageDescriptor[] = [
  {
    lspLanguageId: 'typescript',
    monacoLanguageId: 'typescript',
    extensions: ['.ts', '.mts', '.cts'],
    aliases: ['ts'],
    triggerCharacters: ['.', '"', "'", '`', '/', '@', '<'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'typescriptreact',
    monacoLanguageId: 'typescript',
    extensions: ['.tsx'],
    aliases: ['tsx'],
    triggerCharacters: ['.', '"', "'", '`', '/', '@', '<'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'javascript',
    monacoLanguageId: 'javascript',
    extensions: ['.js', '.mjs', '.cjs'],
    aliases: ['js'],
    triggerCharacters: ['.', '"', "'", '`', '/', '@', '<'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'javascriptreact',
    monacoLanguageId: 'javascript',
    extensions: ['.jsx'],
    aliases: ['jsx'],
    triggerCharacters: ['.', '"', "'", '`', '/', '@', '<'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'html',
    monacoLanguageId: 'html',
    extensions: ['.html', '.htm'],
    triggerCharacters: ['.', ':', '-', '"', "'", '/', '<', '@', ' '],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'css',
    monacoLanguageId: 'css',
    extensions: ['.css'],
    triggerCharacters: ['.', ':', '-', '"', "'", '/', '@', ' '],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'scss',
    monacoLanguageId: 'scss',
    extensions: ['.scss'],
    triggerCharacters: ['.', ':', '-', '"', "'", '/', '@', '$', ' '],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'less',
    monacoLanguageId: 'less',
    extensions: ['.less'],
    triggerCharacters: ['.', ':', '-', '"', "'", '/', '@', ' '],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'json',
    monacoLanguageId: 'json',
    extensions: ['.json'],
    triggerCharacters: ['"', ':', ','],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'jsonc',
    monacoLanguageId: 'json',
    extensions: ['.jsonc'],
    triggerCharacters: ['"', ':', ','],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'yaml',
    monacoLanguageId: 'yaml',
    extensions: ['.yml', '.yaml'],
    aliases: ['yml'],
    triggerCharacters: [':', ' ', '-', '.'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'python',
    monacoLanguageId: 'python',
    extensions: ['.py', '.pyi'],
    aliases: ['py'],
    triggerCharacters: ['.', '@'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'go',
    monacoLanguageId: 'go',
    extensions: ['.go'],
    aliases: ['golang'],
    triggerCharacters: ['.'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'rust',
    monacoLanguageId: 'rust',
    extensions: ['.rs'],
    aliases: ['rs'],
    triggerCharacters: ['.', ':', '<'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'c',
    monacoLanguageId: 'c',
    extensions: ['.c', '.h'],
    triggerCharacters: ['.', '>', ':', '/'],
    backendLsp: true,
  },
  {
    lspLanguageId: 'cpp',
    monacoLanguageId: 'cpp',
    extensions: ['.cc', '.cpp', '.cxx', '.hh', '.hpp', '.hxx'],
    aliases: ['c++', 'cxx', 'cc'],
    triggerCharacters: ['.', '>', ':', '/'],
    backendLsp: true,
  },
  {
    lspLanguageId: 'java',
    monacoLanguageId: 'java',
    extensions: ['.java'],
    triggerCharacters: ['.', '@', '#'],
    backendLsp: true,
  },
  {
    lspLanguageId: 'dockerfile',
    monacoLanguageId: 'dockerfile',
    extensions: ['.dockerfile'],
    filenames: ['Dockerfile', 'Containerfile'],
    aliases: ['docker'],
    triggerCharacters: ['.', '/', '-', '='],
    comments: { lineComment: '#' },
    backendLsp: true,
  },
  {
    lspLanguageId: 'markdown',
    monacoLanguageId: 'markdown',
    extensions: ['.md', '.mdx'],
    aliases: ['md'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'graphql',
    monacoLanguageId: 'graphql',
    extensions: ['.graphql', '.gql'],
    aliases: ['gql'],
    formattable: true,
  },
  {
    lspLanguageId: 'shell',
    monacoLanguageId: 'shell',
    extensions: ['.sh', '.bash', '.zsh'],
    aliases: ['sh', 'bash', 'zsh', 'shellscript'],
    formattable: true,
    backendLsp: true,
  },
  {
    lspLanguageId: 'toml',
    monacoLanguageId: 'toml',
    extensions: ['.toml'],
    formattable: true,
    shikiFallback: true,
    comments: { lineComment: '#' },
    brackets: [
      ['[', ']'],
      ['{', '}'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'ini',
    monacoLanguageId: 'ini',
    extensions: ['.ini'],
    comments: { lineComment: ';' },
  },
  {
    lspLanguageId: 'makefile',
    monacoLanguageId: 'makefile',
    extensions: ['.mk'],
    filenames: ['Makefile', 'GNUmakefile'],
    comments: { lineComment: '#' },
  },
  {
    lspLanguageId: 'cmake',
    monacoLanguageId: 'cmake',
    extensions: ['.cmake'],
    filenames: ['CMakeLists.txt'],
    comments: { lineComment: '#' },
    brackets: [['(', ')']],
  },
  {
    lspLanguageId: 'zig',
    monacoLanguageId: 'zig',
    extensions: ['.zig', '.zon'],
    triggerCharacters: ['.', '@'],
    shikiFallback: true,
    comments: { lineComment: '//' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'prisma',
    monacoLanguageId: 'prisma',
    extensions: ['.prisma'],
    triggerCharacters: ['@', '.'],
    shikiFallback: true,
    comments: { lineComment: '//' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'nix',
    monacoLanguageId: 'nix',
    extensions: ['.nix'],
    triggerCharacters: ['.'],
    shikiFallback: true,
    comments: { lineComment: '#', blockComment: ['/*', '*/'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
  },
  {
    lspLanguageId: 'vue',
    monacoLanguageId: 'vue',
    extensions: ['.vue'],
    triggerCharacters: ['.', '"', "'", '/', '<', '@', ':', '#'],
    shikiFallback: true,
    comments: { blockComment: ['<!--', '-->'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
      ['<', '>'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'svelte',
    monacoLanguageId: 'svelte',
    extensions: ['.svelte'],
    triggerCharacters: ['.', '"', "'", '/', '<', '@', ':'],
    shikiFallback: true,
    comments: { blockComment: ['<!--', '-->'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
      ['<', '>'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'astro',
    monacoLanguageId: 'astro',
    extensions: ['.astro'],
    triggerCharacters: ['.', '"', "'", '/', '<', '@'],
    shikiFallback: true,
    comments: { blockComment: ['<!--', '-->'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
      ['<', '>'],
    ],
  },
  {
    lspLanguageId: 'lua',
    monacoLanguageId: 'lua',
    extensions: ['.lua'],
    triggerCharacters: ['.', ':'],
    comments: { lineComment: '--', blockComment: ['--[[', ']]'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    backendLsp: true,
  },
  {
    lspLanguageId: 'kotlin',
    monacoLanguageId: 'kotlin',
    extensions: ['.kt', '.kts'],
    triggerCharacters: ['.', ':'],
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    backendLsp: true,
  },
] as const;
