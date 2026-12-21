/**
 * @file Code Explorer IDE 轻量中英文双语词典与宿主语言同步 Hook。
 * @implementation 零外部依赖，通过 MutationObserver + useSyncExternalStore 监听 document.documentElement.lang，自动在 zh 与 en 之间切换全插件文案。
 * @updated 2026-12-21T01:28:00-08:00
 */
import { useCallback, useSyncExternalStore } from 'react';

export type PluginLocale = 'en' | 'zh';

export function resolvePluginLocale(rawLang?: string | null): PluginLocale {
  const value = (
    rawLang ??
    (typeof document !== 'undefined' ? document.documentElement.lang : '') ??
    ''
  )
    .trim()
    .toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  return 'en';
}

const EN_MESSAGES = {
  // Explorer & File Tree
  'explorer.title': 'Explorer',
  'explorer.tabFiles': 'Files',
  'explorer.tabPinned': 'Pinned',
  'explorer.openSearch': 'Open global workspace search',
  'explorer.filterPlaceholder': 'Filter loaded files...',
  'explorer.filterAria': 'Filter loaded files',
  'explorer.sectionTitle': 'EXPLORER',
  'explorer.newFile': 'New file',
  'explorer.newFolder': 'New folder',
  'explorer.revealActive': 'Reveal active file in Explorer',
  'explorer.collapseAll': 'Collapse folders in Explorer',
  'explorer.refreshTree': 'Refresh explorer tree',
  'explorer.loadingRoot': 'Loading workspace...',
  'explorer.emptyFilter': 'No loaded files match your filter.',
  'explorer.emptyWorkspace': 'Workspace directory is empty.',
  'explorer.noPinned':
    'No pinned files yet. Click the pin icon in the editor toolbar to pin files here.',
  'explorer.noPinnedFilter': 'No pinned files match filter.',
  'explorer.clearFilter': 'Clear filter',
  'explorer.aiModifiedHeader': 'AI MODIFIED',
  'explorer.aiBadge': 'AI',
  'explorer.aiBadgeTitle': 'Modified by AI in recent run',
  'explorer.clearAiTouched': 'Clear AI modified badges',
  'explorer.rename': 'Rename',
  'explorer.delete': 'Delete',
  'explorer.confirmDelete': 'Delete',
  'explorer.cancel': 'Cancel',
  'explorer.newFilePlaceholder': 'path/to/file.ts',
  'explorer.newFolderPlaceholder': 'path/to/folder',

  // Outline
  'outline.title': 'OUTLINE',
  'outline.filterPlaceholder': 'Filter symbols...',
  'outline.filterAria': 'Filter document symbols',
  'outline.noActiveFile': 'Open a file to inspect its symbols.',
  'outline.empty': 'No symbols found in current file.',
  'outline.count': '{count}',
  'outline.symbolTitle': '{name} (Ln {line})',
  'outline.resizeAria': 'Resize outline panel',
  'outline.resizeTitle': 'Drag to resize outline (double-click to reset)',

  // Code Viewer & Toolbar
  'editor.empty': 'Select a file from the Code Explorer sidebar to start viewing or editing.',
  'editor.streaming': 'Streaming...',
  'editor.save': 'Save',
  'editor.saving': 'Saving...',
  'editor.saveDirtyTitle': 'Save changes (Cmd/Ctrl+S)',
  'editor.saveCleanTitle': 'All changes saved',
  'editor.refs': 'Refs',
  'editor.refsTitle': 'Find semantic references at cursor (Shift+F12)',
  'editor.findTitle': 'Find in file (Cmd/Ctrl+F)',
  'editor.replaceTitle': 'Find and replace in file (Cmd/Ctrl+H)',
  'editor.wrap': 'Wrap',
  'editor.wrapTitle': 'Toggle line wrap',
  'editor.diff': 'Diff',
  'editor.diffTitle': 'Inspect Git diff for this file',
  'editor.quoteToChat': 'Ask AI',
  'editor.quoteRangeToChat': 'Ask AI (L{start}-{end})',
  'editor.quoteToChatTitle': 'Insert file/selection reference into active chat composer',
  'editor.quoteInserted': 'Reference inserted into chat composer',
  'editor.quoteFailed': 'Could not insert reference into chat',
  'editor.pin': 'Pin file',
  'editor.unpin': 'Unpin file',
  'editor.copyPath': 'Copy relative file path',
  'editor.copiedPath': 'Path copied',
  'editor.openPreview': 'Open in host file preview drawer',
  'editor.reload': 'Reload file from disk',
  'editor.saveAndClose': 'Save & Close',
  'editor.discardAndClose': 'Discard & Close',
  'editor.reloadFromDisk': 'Reload from Disk',
  'editor.overwriteAnyway': 'Overwrite Anyway',
  'editor.dismiss': 'Dismiss',
  'editor.unsavedPrompt': 'Save changes to {name} before closing?',
  'editor.unsavedHint': 'Unsaved · Cmd/Ctrl+S',
  'editor.synced': 'Synced',

  // Quick Open
  'quickOpen.trigger': 'Quick Open…',
  'quickOpen.title': 'Quick Open File',
  'quickOpen.placeholder': 'Search files by name (append :line to jump)…',
  'quickOpen.indexing': 'Indexing workspace files…',
  'quickOpen.noMatches': 'No matching files found.',
  'quickOpen.jumpActive': 'Press Enter to jump to line {line} in {path}',
  'quickOpen.jumpLine': 'Jump to line {line}',
  'quickOpen.shown': '{count} shown',
  'quickOpen.capped': ' · index capped at 5000 files',
  'quickOpen.unsaved': 'Unsaved',
  'quickOpen.open': 'Open',
  'quickOpen.hintNav': 'navigate',
  'quickOpen.hintOpen': 'open',
  'quickOpen.hintClose': 'close',

  // Workspace Search
  'search.placeholder': 'Search in workspace...',
  'search.replacePlaceholder': 'Replace with...',
  'search.includePlaceholder': 'files to include (e.g. src/**/*.ts)',
  'search.excludePlaceholder': 'files to exclude (e.g. **/*.test.ts)',
  'search.searchBtn': 'Search',
  'search.searching': 'Searching...',
  'search.replaceAll': 'Replace All',
  'search.toggleReplace': 'Toggle replace',
  'search.toggleFilters': 'Toggle include/exclude files',
  'search.caseSensitive': 'Match Case',
  'search.wholeWord': 'Match Whole Word',
  'search.regex': 'Use Regular Expression',
  'search.emptyPrompt': 'Enter a query to search across workspace files.',
  'search.noResults': 'No matches found.',

  // Problems & References
  'problems.tabProblems': 'Problems ({count})',
  'problems.tabReferences': 'References ({count})',
  'problems.noProblems': 'No problems detected in the workspace.',
  'problems.noReferences': 'No references found for this symbol.',
  'problems.referencesHint':
    'Place the cursor on a symbol and click Refs (Shift+F12) to inspect references.',

  // Status bar
  'status.openGitDiff': 'Open Git Diff',
  'status.offline': 'IDE offline',
  'status.changed': '{count} changed',
  'status.search': 'Search',
  'status.searchTitle': 'Search across workspace files',
  'status.tools': '{count} tools',
  'status.toolsTitle': 'AI tool calls observed in this workspace session',
  'status.noGit': 'No Git',
} as const;

export type PluginMessageKey = keyof typeof EN_MESSAGES;

const ZH_MESSAGES: Record<PluginMessageKey, string> = {
  // Explorer & File Tree
  'explorer.title': '资源管理器',
  'explorer.tabFiles': '文件',
  'explorer.tabPinned': '置顶',
  'explorer.openSearch': '打开全局代码搜索',
  'explorer.filterPlaceholder': '筛选已加载文件...',
  'explorer.filterAria': '筛选已加载文件',
  'explorer.sectionTitle': '文件树',
  'explorer.newFile': '新建文件',
  'explorer.newFolder': '新建文件夹',
  'explorer.revealActive': '在文件树中定位当前文件',
  'explorer.collapseAll': '折叠全部文件夹',
  'explorer.refreshTree': '刷新文件树',
  'explorer.loadingRoot': '正在加载工作区...',
  'explorer.emptyFilter': '没有匹配筛选条件的已加载文件。',
  'explorer.emptyWorkspace': '工作区目录为空。',
  'explorer.noPinned': '暂无置顶文件。点击编辑器工具栏中的图钉按钮即可将常用文件固定到这里。',
  'explorer.noPinnedFilter': '没有匹配筛选条件的置顶文件。',
  'explorer.clearFilter': '清空筛选',
  'explorer.aiModifiedHeader': '本轮 AI 修改',
  'explorer.aiBadge': 'AI',
  'explorer.aiBadgeTitle': '近期由 AI 修改过的文件',
  'explorer.clearAiTouched': '清空 AI 修改标记',
  'explorer.rename': '重命名',
  'explorer.delete': '删除',
  'explorer.confirmDelete': '确认删除',
  'explorer.cancel': '取消',
  'explorer.newFilePlaceholder': '输入文件路径，如 src/app.ts',
  'explorer.newFolderPlaceholder': '输入目录路径，如 src/utils',

  // Outline
  'outline.title': '大纲',
  'outline.filterPlaceholder': '筛选符号...',
  'outline.filterAria': '筛选当前文件符号',
  'outline.noActiveFile': '打开文件后即可查看代码大纲。',
  'outline.empty': '当前文件未提取到符号。',
  'outline.count': '{count}',
  'outline.symbolTitle': '{name}（第 {line} 行）',
  'outline.resizeAria': '调整大纲面板高度',
  'outline.resizeTitle': '拖动调整大纲高度（双击重置）',

  // Code Viewer & Toolbar
  'editor.empty': '从左侧资源管理器中选择文件即可开始浏览或编辑。',
  'editor.streaming': '加载中...',
  'editor.save': '保存',
  'editor.saving': '保存中...',
  'editor.saveDirtyTitle': '保存修改 (Cmd/Ctrl+S)',
  'editor.saveCleanTitle': '所有更改已保存',
  'editor.refs': '引用',
  'editor.refsTitle': '查找光标处符号的语义引用 (Shift+F12)',
  'editor.findTitle': '在文件内查找 (Cmd/Ctrl+F)',
  'editor.replaceTitle': '在文件内查找并替换 (Cmd/Ctrl+H)',
  'editor.wrap': '换行',
  'editor.wrapTitle': '切换自动换行',
  'editor.diff': '对比',
  'editor.diffTitle': '查看此文件的 Git Diff',
  'editor.quoteToChat': '引用到对话',
  'editor.quoteRangeToChat': '引用 L{start}-{end}',
  'editor.quoteToChatTitle': '将当前文件/选区代码引用回填到会话输入框并返回对话',
  'editor.quoteInserted': '已将代码引用插入会话输入框',
  'editor.quoteFailed': '无法将引用插入当前对话',
  'editor.pin': '置顶文件',
  'editor.unpin': '取消置顶',
  'editor.copyPath': '复制相对路径',
  'editor.copiedPath': '路径已复制',
  'editor.openPreview': '在宿主文件预览抽屉中打开',
  'editor.reload': '从磁盘重新加载',
  'editor.saveAndClose': '保存并关闭',
  'editor.discardAndClose': '放弃更改并关闭',
  'editor.reloadFromDisk': '从磁盘重载',
  'editor.overwriteAnyway': '强制覆盖',
  'editor.dismiss': '忽略',
  'editor.unsavedPrompt': '关闭前是否保存对 {name} 的更改？',
  'editor.unsavedHint': '未保存 · Cmd/Ctrl+S',
  'editor.synced': '已同步',

  // Quick Open
  'quickOpen.trigger': '快速打开…',
  'quickOpen.title': '快速打开文件',
  'quickOpen.placeholder': '输入文件名模糊搜索（支持 :行号 直达）…',
  'quickOpen.indexing': '正在索引工作区文件…',
  'quickOpen.noMatches': '未找到匹配的文件。',
  'quickOpen.jumpActive': '按 Enter 跳转到 {path} 第 {line} 行',
  'quickOpen.jumpLine': '跳转到第 {line} 行',
  'quickOpen.shown': '已显示 {count} 项',
  'quickOpen.capped': ' · 索引上限 5000 个文件',
  'quickOpen.unsaved': '未保存',
  'quickOpen.open': '已打开',
  'quickOpen.hintNav': '选择',
  'quickOpen.hintOpen': '打开',
  'quickOpen.hintClose': '关闭',

  // Workspace Search
  'search.placeholder': '在工作区中搜索...',
  'search.replacePlaceholder': '替换为...',
  'search.includePlaceholder': '包含文件（如 src/**/*.ts）',
  'search.excludePlaceholder': '排除文件（如 **/*.test.ts）',
  'search.searchBtn': '搜索',
  'search.searching': '搜索中...',
  'search.replaceAll': '全部替换',
  'search.toggleReplace': '展开/收起替换框',
  'search.toggleFilters': '展开/收起路径过滤',
  'search.caseSensitive': '区分大小写',
  'search.wholeWord': '全字匹配',
  'search.regex': '使用正则表达式',
  'search.emptyPrompt': '输入关键词在工作区源码中搜索。',
  'search.noResults': '未找到匹配结果。',

  // Problems & References
  'problems.tabProblems': '问题 ({count})',
  'problems.tabReferences': '引用 ({count})',
  'problems.noProblems': '当前工作区未检测到问题。',
  'problems.noReferences': '未找到该符号的引用。',
  'problems.referencesHint': '将光标放在符号上并点击「引用」(Shift+F12) 查看所有引用位置。',

  // Status bar
  'status.openGitDiff': '打开 Git Diff',
  'status.offline': 'IDE 离线',
  'status.changed': '{count} 个变更',
  'status.search': '搜索',
  'status.searchTitle': '在工作区文件中全局搜索',
  'status.tools': '{count} 次工具调用',
  'status.toolsTitle': '当前工作区会话中观测到的 AI 工具调用次数',
  'status.noGit': '非 Git 仓库',
};

export const PLUGIN_I18N_DICTIONARIES: Readonly<
  Record<PluginLocale, Record<PluginMessageKey, string>>
> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
};

export function formatPluginMessage(
  locale: PluginLocale,
  key: PluginMessageKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = PLUGIN_I18N_DICTIONARIES[locale][key] ?? EN_MESSAGES[key];
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (_match, name: string) =>
    params[name] !== undefined ? String(params[name]) : `{${name}}`,
  );
}

const localeListeners = new Set<() => void>();
let currentLocale: PluginLocale = resolvePluginLocale();
let langObserver: MutationObserver | null = null;

function ensureLangObserver(): void {
  if (langObserver || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  currentLocale = resolvePluginLocale();
  langObserver = new MutationObserver(() => {
    const next = resolvePluginLocale();
    if (next !== currentLocale) {
      currentLocale = next;
      for (const listener of localeListeners) {
        try {
          listener();
        } catch {
          // isolate individual subscriber errors
        }
      }
    }
  });
  langObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}

function subscribeLocale(listener: () => void): () => void {
  ensureLangObserver();
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
    if (localeListeners.size === 0 && langObserver) {
      langObserver.disconnect();
      langObserver = null;
    }
  };
}

function getLocaleSnapshot(): PluginLocale {
  return currentLocale;
}

export function usePluginI18n(): {
  readonly locale: PluginLocale;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
} {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, () => 'en' as const);
  const t = useCallback(
    (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) =>
      formatPluginMessage(locale, key, params),
    [locale],
  );
  return { locale, t };
}
