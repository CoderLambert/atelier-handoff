/**
 * @file 维护宿主内置 Vim / Nvim 模态编辑增强扩展目录（统一纳管到左侧扩展面板的 Vim 分类）。
 * @implementation 声明零子进程内置 Vim 扩展清单，支持全局/项目双层作用域开关与动态参数设置。
 * @updated 2026-12-23T06:00:00-08:00
 */
import type { EditorExtensionManifest } from './types.js';

export const BUILTIN_VIM_EXTENSIONS: readonly EditorExtensionManifest[] = [
  {
    id: 'builtin.vim-relative-numbers',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimRelativeNumbers.name',
    descriptionKey: 'editorExtensions.items.vimRelativeNumbers.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-folding',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimFolding.name',
    descriptionKey: 'editorExtensions.items.vimFolding.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-comment',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimComment.name',
    descriptionKey: 'editorExtensions.items.vimComment.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-clipboard',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimClipboard.name',
    descriptionKey: 'editorExtensions.items.vimClipboard.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
    settingsSchema: [
      {
        key: 'unnamedplus',
        type: 'boolean',
        labelKey: 'editorExtensions.settings.vimClipboardUnnamedplus.label',
        descriptionKey: 'editorExtensions.settings.vimClipboardUnnamedplus.description',
        defaultValue: false,
      },
    ],
  },
  {
    id: 'builtin.vim-tab-navigation',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimTabNavigation.name',
    descriptionKey: 'editorExtensions.items.vimTabNavigation.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-escape-clear-search',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimEscapeClearSearch.name',
    descriptionKey: 'editorExtensions.items.vimEscapeClearSearch.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-insert-escape',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimInsertEscape.name',
    descriptionKey: 'editorExtensions.items.vimInsertEscape.description',
    languages: ['*'],
    defaultEnabled: false,
    installable: false,
    settingsSchema: [
      {
        key: 'sequence',
        type: 'enum',
        labelKey: 'editorExtensions.settings.vimInsertEscapeSequence.label',
        descriptionKey: 'editorExtensions.settings.vimInsertEscapeSequence.description',
        defaultValue: 'jk',
        enumValues: ['jk', 'jj'],
      },
    ],
  },
  {
    id: 'builtin.vim-center-on-search',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimCenterOnSearch.name',
    descriptionKey: 'editorExtensions.items.vimCenterOnSearch.description',
    languages: ['*'],
    defaultEnabled: false,
    installable: false,
  },
  {
    id: 'builtin.vim-move-and-indent',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimMoveAndIndent.name',
    descriptionKey: 'editorExtensions.items.vimMoveAndIndent.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
  {
    id: 'builtin.vim-diagnostic-nav',
    kind: 'vim-extension',
    nameKey: 'editorExtensions.items.vimDiagnosticNav.name',
    descriptionKey: 'editorExtensions.items.vimDiagnosticNav.description',
    languages: ['*'],
    defaultEnabled: true,
    installable: false,
  },
];
