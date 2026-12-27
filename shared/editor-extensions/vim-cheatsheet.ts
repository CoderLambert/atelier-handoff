/**
 * @file 维护当前已启用 Vim 扩展与核心键位的动态分类速查表生成器。
 * @implementation 零 React 依赖的纯函数模块，根据 EditorExtensionsSnapshot 动态过滤已启用的 Vim 扩展快捷键，并按使用场景归类与支持关键词检索。
 * @updated 2026-12-23T06:05:00-08:00
 */
import { BUILTIN_VIM_EXTENSIONS } from './catalog-vim.js';
import type { EditorExtensionsSnapshot } from './types.js';

export type VimCheatsheetCategory = 'workbench' | 'navigation' | 'viewport-folding' | 'editing';
export type VimCheatsheetMode = 'Normal' | 'Visual' | 'Insert' | 'Ex' | 'Global';

export interface BilingualText {
  readonly zh: string;
  readonly en: string;
}

export interface VimCheatsheetCategoryMeta {
  readonly id: VimCheatsheetCategory;
  readonly label: BilingualText;
}

export interface VimCheatsheetEntry {
  readonly id: string;
  readonly category: VimCheatsheetCategory;
  readonly keys: readonly string[];
  readonly mode: VimCheatsheetMode;
  readonly title: BilingualText;
  readonly description: BilingualText;
  /** 关联的内置 Vim 扩展 ID；null 表示 Vim 模式核心内置键位 */
  readonly extensionId: string | null;
  readonly extensionName: BilingualText;
  readonly enabled: boolean;
  readonly note?: BilingualText;
}

export interface VimCheatsheetResult {
  readonly categories: readonly VimCheatsheetCategoryMeta[];
  readonly entries: readonly VimCheatsheetEntry[];
  readonly enabledExtensionCount: number;
  readonly totalExtensionCount: number;
}

export const VIM_CHEATSHEET_CATEGORIES: readonly VimCheatsheetCategoryMeta[] = [
  { id: 'workbench', label: { zh: '文件与工作台', en: 'Files & Workbench' } },
  { id: 'navigation', label: { zh: '代码导航与 LSP', en: 'Navigation & LSP' } },
  { id: 'viewport-folding', label: { zh: '视口与代码折叠', en: 'Viewport & Folding' } },
  { id: 'editing', label: { zh: '编辑与剪贴板', en: 'Editing & Clipboard' } },
];

const CORE_NAME: BilingualText = { zh: 'Vim 核心内置', en: 'Vim Core' };

interface StaticEntrySeed {
  readonly id: string;
  readonly category: VimCheatsheetCategory;
  readonly keys: readonly string[];
  readonly mode: VimCheatsheetMode;
  readonly title: BilingualText;
  readonly description: BilingualText;
  readonly extensionId: string | null;
  readonly extensionName: BilingualText;
}

const STATIC_SEEDS: readonly StaticEntrySeed[] = [
  // 1. 文件与工作台
  {
    id: 'core.ex.save',
    category: 'workbench',
    keys: [':w', ':wa'],
    mode: 'Ex',
    title: { zh: '保存当前文件 / 保存全部', en: 'Save file / Save all' },
    description: {
      zh: '触发当前编辑器保存或保存所有已修改标签页',
      en: 'Save active buffer or all dirty tabs',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'core.ex.quit',
    category: 'workbench',
    keys: [':q', ':wq'],
    mode: 'Ex',
    title: { zh: '关闭标签 / 保存并关闭', en: 'Close tab / Save & close' },
    description: {
      zh: '关闭当前编辑器标签页，:wq 会先等待保存完成',
      en: 'Close active tab; :wq waits for save first',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'core.leader.files',
    category: 'workbench',
    keys: ['<Space>ff', '<Space>fg', '<Space>e'],
    mode: 'Normal',
    title: { zh: '快速打开 / 全局搜索 / 文件树', en: 'Quick Open / Workspace Search / Explorer' },
    description: {
      zh: 'Neovim Leader 键快速唤起工作台文件跳转、全文检索与侧栏文件树',
      en: 'Leader shortcuts for Quick Open, global search, and file tree focus',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'ext.tabNavigation',
    category: 'workbench',
    keys: ['gt', 'gT'],
    mode: 'Normal',
    title: { zh: '切换下一个 / 上一个标签页', en: 'Next / Previous tab' },
    description: {
      zh: '在当前工作台已打开的文件标签间循环切换',
      en: 'Cycle forward or backward across open editor tabs',
    },
    extensionId: 'builtin.vim-tab-navigation',
    extensionName: { zh: '标签页切换', en: 'Tab Navigation' },
  },
  {
    id: 'ext.cheatsheet',
    category: 'workbench',
    keys: ['g?', '<Space>?'],
    mode: 'Normal',
    title: { zh: '打开 Vim 快捷键帮助面板', en: 'Open Vim keymap cheatsheet' },
    description: {
      zh: '查看当前已启用 Vim 扩展的分类快捷键说明与实时搜索',
      en: 'Inspect and search active Vim extension shortcuts by category',
    },
    extensionId: 'builtin.vim-cheatsheet',
    extensionName: { zh: 'Vim 快捷键帮助面板', en: 'Vim Cheatsheet' },
  },

  // 2. 代码导航与 LSP
  {
    id: 'core.lsp.goto',
    category: 'navigation',
    keys: ['gd', 'gI', 'gy', 'gr'],
    mode: 'Normal',
    title: {
      zh: '定义 / 实现 / 类型定义 / 引用',
      en: 'Definition / Implementation / Type / References',
    },
    description: {
      zh: '使用 LSP 跳转到符号定义、接口实现、类型定义或查找全部引用',
      en: 'Jump via LSP to definition, implementation, type definition, or references',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'core.lsp.hover',
    category: 'navigation',
    keys: ['K'],
    mode: 'Normal',
    title: { zh: '查看符号悬停文档', en: 'Show symbol hover' },
    description: {
      zh: '在光标处弹出类型签名与文档说明',
      en: 'Show hover signature and documentation at cursor',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'core.history',
    category: 'navigation',
    keys: ['<C-o>', '<C-i>'],
    mode: 'Normal',
    title: { zh: '跨文件跳转后退 / 前进', en: 'Jump back / forward' },
    description: {
      zh: '在代码跳转历史中回到上一位置或前进到下一位置',
      en: 'Navigate backward or forward across jump history',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'ext.diagnosticNav',
    category: 'navigation',
    keys: ['[d', ']d'],
    mode: 'Normal',
    title: { zh: '上一条 / 下一条诊断问题', en: 'Previous / Next diagnostic' },
    description: {
      zh: '在当前文件的错误与警告标记间快速跳转',
      en: 'Jump to previous or next error/warning marker',
    },
    extensionId: 'builtin.vim-diagnostic-nav',
    extensionName: { zh: '诊断跳转', en: 'Diagnostic Nav' },
  },

  // 3. 视口与代码折叠
  {
    id: 'core.viewport',
    category: 'viewport-folding',
    keys: ['zz', 'zt', 'zb'],
    mode: 'Normal',
    title: { zh: '光标行居中 / 置顶 / 置底', en: 'Center / Top / Bottom cursor line' },
    description: {
      zh: '滚动视口将当前光标所在行对齐到屏幕中央、顶部或底部',
      en: 'Scroll viewport to align current line to center, top, or bottom',
    },
    extensionId: null,
    extensionName: CORE_NAME,
  },
  {
    id: 'ext.folding.toggle',
    category: 'viewport-folding',
    keys: ['za', 'zc', 'zo'],
    mode: 'Normal',
    title: { zh: '切换 / 折叠 / 展开当前代码块', en: 'Toggle / Fold / Unfold block' },
    description: {
      zh: '控制光标所在代码块或作用域的折叠状态',
      en: 'Toggle, collapse, or expand the current code block',
    },
    extensionId: 'builtin.vim-folding',
    extensionName: { zh: '代码折叠', en: 'Code Folding' },
  },
  {
    id: 'ext.folding.all',
    category: 'viewport-folding',
    keys: ['zC', 'zO', 'zM', 'zR'],
    mode: 'Normal',
    title: { zh: '递归折叠展开 / 全文件折叠展开', en: 'Recursive / All fold & unfold' },
    description: {
      zh: 'zC/zO 递归操作当前块及子块，zM/zR 折叠或展开整个文件',
      en: 'zC/zO act recursively; zM/zR fold or unfold the entire file',
    },
    extensionId: 'builtin.vim-folding',
    extensionName: { zh: '代码折叠', en: 'Code Folding' },
  },
  {
    id: 'ext.relativeNumbers',
    category: 'viewport-folding',
    keys: ['5j', '8k'],
    mode: 'Normal',
    title: { zh: '混合相对行号跳转辅助', en: 'Hybrid relative line numbers' },
    description: {
      zh: '左侧行号槽显示当前行绝对行号与上下行相对距离，配合数字+j/k 精准跳转',
      en: 'Shows absolute line number on cursor line and relative distances elsewhere',
    },
    extensionId: 'builtin.vim-relative-numbers',
    extensionName: { zh: '混合相对行号', en: 'Relative Line Numbers' },
  },
  {
    id: 'ext.centerOnSearch',
    category: 'viewport-folding',
    keys: ['n', 'N'],
    mode: 'Normal',
    title: { zh: '搜索跳转后自动居中', en: 'Center viewport on search' },
    description: {
      zh: '按 n / N 跳转到下一个或上一个搜索结果后自动将光标行居中',
      en: 'Automatically centers the cursor line after jumping with n or N',
    },
    extensionId: 'builtin.vim-center-on-search',
    extensionName: { zh: '搜索跳转自动居中', en: 'Center on Search' },
  },

  // 4. 编辑与剪贴板
  {
    id: 'ext.comment',
    category: 'editing',
    keys: ['gcc', 'gc'],
    mode: 'Normal',
    title: { zh: '切换行注释 / 选区注释', en: 'Toggle line / selection comment' },
    description: {
      zh: 'Normal 模式按 gcc 注释当前行，Visual 模式选中后按 gc 批量注释',
      en: 'gcc toggles current line comment in Normal mode; gc comments selection in Visual mode',
    },
    extensionId: 'builtin.vim-comment',
    extensionName: { zh: '代码注释操作符', en: 'Comment Operator' },
  },
  {
    id: 'ext.moveAndIndent',
    category: 'editing',
    keys: ['J', 'K', '>', '<'],
    mode: 'Visual',
    title: { zh: '移动选中行 / 调整缩进', en: 'Move selected lines / Indent' },
    description: {
      zh: 'Visual 模式下 J/K 向下或向上移动选中行，>/< 增加或减少缩进',
      en: 'Move selected lines down/up with J/K and indent/outdent with >/< in Visual mode',
    },
    extensionId: 'builtin.vim-move-and-indent',
    extensionName: { zh: 'Visual 移动行与缩进', en: 'Visual Move & Indent' },
  },
  {
    id: 'ext.escapeClearSearch',
    category: 'editing',
    keys: ['<Esc>'],
    mode: 'Normal',
    title: { zh: '清除搜索高亮', en: 'Clear search highlights' },
    description: {
      zh: 'Normal 模式下按 Esc 自动执行 :nohlsearch 清除高亮',
      en: 'Pressing Esc in Normal mode clears active search highlights',
    },
    extensionId: 'builtin.vim-escape-clear-search',
    extensionName: { zh: 'Esc 清除搜索高亮', en: 'Esc Clears Search' },
  },
];

export function buildActiveVimCheatsheet(
  snapshot: EditorExtensionsSnapshot | null | undefined,
  options?: { readonly includeDisabled?: boolean },
): VimCheatsheetResult {
  const includeDisabled = Boolean(options?.includeDisabled);
  const byId = new Map((snapshot?.items ?? []).map((item) => [item.manifest.id, item]));
  const manifestById = new Map(BUILTIN_VIM_EXTENSIONS.map((m) => [m.id, m]));

  const isExtensionEnabled = (id: string): boolean => {
    const runtime = byId.get(id);
    if (runtime) return runtime.effectiveEnabled;
    return manifestById.get(id)?.defaultEnabled ?? true;
  };
  const getSetting = (id: string, key: string): unknown => byId.get(id)?.effectiveSettings?.[key];

  const entries: VimCheatsheetEntry[] = STATIC_SEEDS.map((seed) => ({
    ...seed,
    enabled: seed.extensionId ? isExtensionEnabled(seed.extensionId) : true,
  }));

  // Dynamic clipboard entry (reflects unnamedplus setting)
  const clipboardEnabled = isExtensionEnabled('builtin.vim-clipboard');
  const unnamedplus =
    clipboardEnabled && Boolean(getSetting('builtin.vim-clipboard', 'unnamedplus'));
  entries.push({
    id: 'ext.clipboard',
    category: 'editing',
    keys: unnamedplus ? ['"+y', '"+p', 'y / p'] : ['"+y', '"+p', '"*y'],
    mode: 'Normal',
    title: { zh: '系统剪贴板复制 / 粘贴', en: 'System clipboard yank / paste' },
    description: unnamedplus
      ? {
          zh: '已启用 unnamedplus：常规 y/p 与 "+ 寄存器均直通系统剪贴板',
          en: 'unnamedplus active: standard y/p and "+ register sync directly with OS clipboard',
        }
      : {
          zh: '通过 "+ 或 "* 寄存器读写系统剪贴板（可在扩展设置开启 unnamedplus）',
          en: 'Read/write OS clipboard via "+ or "* registers (enable unnamedplus in settings)',
        },
    extensionId: 'builtin.vim-clipboard',
    extensionName: { zh: '系统剪贴板寄存器', en: 'System Clipboard' },
    enabled: clipboardEnabled,
  });

  // Dynamic insert escape entry (reflects jk vs jj setting)
  const insertEscapeEnabled = isExtensionEnabled('builtin.vim-insert-escape');
  const rawSeq = getSetting('builtin.vim-insert-escape', 'sequence');
  const seq = rawSeq === 'jj' ? 'jj' : 'jk';
  entries.push({
    id: 'ext.insertEscape',
    category: 'editing',
    keys: [seq],
    mode: 'Insert',
    title: { zh: '插入模式双键退出', en: 'Two-key Insert mode escape' },
    description: {
      zh: `在 Insert 模式下快速连按 ${seq} 返回 Normal 模式`,
      en: `Press ${seq} quickly in Insert mode to return to Normal mode`,
    },
    extensionId: 'builtin.vim-insert-escape',
    extensionName: { zh: '插入模式双键退出', en: 'Insert Escape Sequence' },
    enabled: insertEscapeEnabled,
  });

  const totalExtensionCount = BUILTIN_VIM_EXTENSIONS.length;
  const enabledExtensionCount = BUILTIN_VIM_EXTENSIONS.filter((ext) =>
    isExtensionEnabled(ext.id),
  ).length;

  return {
    categories: VIM_CHEATSHEET_CATEGORIES,
    entries: includeDisabled ? entries : entries.filter((entry) => entry.enabled),
    enabledExtensionCount,
    totalExtensionCount,
  };
}

export function filterVimCheatsheetEntries(
  entries: readonly VimCheatsheetEntry[],
  filter: {
    readonly category?: VimCheatsheetCategory | 'all';
    readonly query?: string;
    readonly locale?: 'zh' | 'en';
  },
): readonly VimCheatsheetEntry[] {
  const category = filter.category ?? 'all';
  const q = (filter.query ?? '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    const haystack = [
      ...entry.keys,
      entry.mode,
      entry.title.zh,
      entry.title.en,
      entry.description.zh,
      entry.description.en,
      entry.extensionName.zh,
      entry.extensionName.en,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}
