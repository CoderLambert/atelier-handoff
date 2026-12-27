/**
 * @file 验证文件树一键展开所有目录的状态合并、异步竞态/错误处理与头部工具栏按钮渲染。
 * @implementation 覆盖 ListDirTreeResponse 合并、runExpandAllFolders 截断提示/异常兜底/刷新与折叠竞态取消、useFileTreeData 钩子依赖契约及 FileTreeHeader 双语按钮无障碍属性。
 * @updated 2026-12-27T11:20:00-06:00
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React, { createElement } from 'react';

Object.assign(globalThis, { React });
import { renderToStaticMarkup } from 'react-dom/server';
import { flattenVisibleTree } from '../file-tree-navigation';
import { formatPluginMessage, type PluginMessageKey } from '../i18n';
import type { CodeExplorerActions, DirEntry, ListDirTreeResponse } from '../types';
import { FileTreeHeader } from './FileTreeHeader';
import {
  collapseSubfoldersInSet,
  mergeExpandedDirTree,
  runExpandAllFolders,
} from './expand-all-state';
import { FileTreeList } from './FileTreeList';
import { FolderTreeMenuSection } from './FolderTreeMenuSection';

test('mergeExpandedDirTree merges loaded dirs and expands all discovered folders while keeping prior expanded folders', () => {
  const prevCache: Record<string, readonly DirEntry[]> = {
    '': [{ name: 'src', isDirectory: true }],
    dist: [{ name: 'app.js', isDirectory: false }],
  };
  const prevExpanded = new Set<string>(['', 'dist']);

  const merged = mergeExpandedDirTree(prevCache, prevExpanded, {
    dir: '',
    dirs: {
      '': [
        { name: 'dist', isDirectory: true },
        { name: 'src', isDirectory: true },
      ],
      src: [{ name: 'utils', isDirectory: true }],
      'src/utils': [{ name: 'math.ts', isDirectory: false }],
    },
    expandedPaths: ['', 'src', 'src/utils'],
    truncated: false,
    dirCount: 3,
  });

  assert.equal(merged.expanded.has(''), true);
  assert.equal(merged.expanded.has('src'), true);
  assert.equal(merged.expanded.has('src/utils'), true);
  assert.equal(merged.expanded.has('dist'), true);

  const visible = flattenVisibleTree(merged.dirCache, merged.expanded, '');
  assert.deepEqual(
    visible.map((node) => node.path),
    ['dist', 'dist/app.js', 'src', 'src/utils', 'src/utils/math.ts'],
  );

  // Filter should immediately find deep nested files once expanded
  const filtered = flattenVisibleTree(merged.dirCache, merged.expanded, 'math.ts');
  assert.deepEqual(
    filtered.map((node) => node.path),
    ['src', 'src/utils', 'src/utils/math.ts'],
  );
});

test('mergeExpandedDirTree safely handles empty or nullish worker responses', () => {
  const prevCache: Record<string, readonly DirEntry[]> = {
    '': [{ name: 'README.md', isDirectory: false }],
  };
  const merged = mergeExpandedDirTree(prevCache, new Set(['']), null);
  assert.deepEqual(merged.dirCache, prevCache);
  assert.deepEqual([...merged.expanded], ['']);
});

test('FileTreeHeader renders accessible Expand All Folders button with busy/disabled state', () => {
  const noop = () => undefined;
  const zhT = (key: PluginMessageKey, params?: Record<string, string | number>) =>
    formatPluginMessage('zh', key, params);
  const enT = (key: PluginMessageKey, params?: Record<string, string | number>) =>
    formatPluginMessage('en', key, params);

  const htmlZh = renderToStaticMarkup(
    createElement(FileTreeHeader, {
      tab: 'files',
      setTab: noop,
      tabRefs: { current: { files: null, pinned: null } },
      pinnedCount: 0,
      filter: '',
      setFilter: noop,
      selectedCount: 0,
      activeFilePath: null,
      expandingAll: false,
      onOpenSearch: noop,
      onClearSelection: noop,
      onCreateFile: noop,
      onCreateFolder: noop,
      onRevealActive: noop,
      onExpandAll: noop,
      onCollapseAll: noop,
      onRefreshAll: noop,
      t: zhT,
    }),
  );

  assert.match(htmlZh, /aria-label="展开全部文件夹"/u);
  assert.match(htmlZh, /title="展开全部文件夹"/u);
  assert.match(htmlZh, /aria-label="折叠全部文件夹"/u);

  const htmlEnBusy = renderToStaticMarkup(
    createElement(FileTreeHeader, {
      tab: 'files',
      setTab: noop,
      tabRefs: { current: { files: null, pinned: null } },
      pinnedCount: 0,
      filter: '',
      setFilter: noop,
      selectedCount: 0,
      activeFilePath: null,
      expandingAll: true,
      onOpenSearch: noop,
      onClearSelection: noop,
      onCreateFile: noop,
      onCreateFolder: noop,
      onRevealActive: noop,
      onExpandAll: noop,
      onCollapseAll: noop,
      onRefreshAll: noop,
      t: enT,
    }),
  );

  assert.match(htmlEnBusy, /aria-label="Expand all folders in Explorer"/u);
  assert.match(htmlEnBusy, /aria-busy="true"/u);
  assert.match(htmlEnBusy, /disabled=""/u);
});

test('explorer.expandAllTruncated formats bilingual truncation notices with count', () => {
  assert.equal(
    formatPluginMessage('zh', 'explorer.expandAllTruncated', { count: 500 }),
    '已展开前 500 个文件夹（目录较多已截断）',
  );
  assert.equal(
    formatPluginMessage('en', 'explorer.expandAllTruncated', { count: 500 }),
    'Expanded first 500 folders (truncated)',
  );
});

test('runExpandAllFolders emits localized truncation toast and updates state on truncated response', async () => {
  const refreshGenRef = { current: 1 };
  const expandAllGenRef = { current: 0 };
  let dirCache: Record<string, readonly DirEntry[]> = { '': [{ name: 'src', isDirectory: true }] };
  let expanded = new Set<string>(['']);
  let error = 'stale error';
  const busyTrace: boolean[] = [];
  const toasts: Array<{ message: string; tone?: string; durationMs?: number }> = [];

  await runExpandAllFolders({
    refreshGenRef,
    expandAllGenRef,
    getDirCache: () => dirCache,
    getExpanded: () => expanded,
    setDirCache: (next) => {
      dirCache = next;
    },
    setExpanded: (next) => {
      expanded = next;
    },
    setError: (next) => {
      error = next;
    },
    setExpandingAll: (busy) => {
      busyTrace.push(busy);
    },
    fetchDirTree: async () => ({
      dir: '',
      dirs: {
        '': [{ name: 'src', isDirectory: true }],
        src: [{ name: 'app.ts', isDirectory: false }],
      },
      expandedPaths: ['', 'src'],
      truncated: true,
      dirCount: 500,
    }),
    toast: (opts) => {
      toasts.push(opts);
    },
    t: (key, params) => formatPluginMessage('zh', key, params),
  });

  assert.deepEqual(busyTrace, [true, false]);
  assert.equal(error, '');
  assert.equal(expanded.has('src'), true);
  assert.deepEqual(toasts, [
    {
      message: '已展开前 500 个文件夹（目录较多已截断）',
      tone: 'info',
      durationMs: 3200,
    },
  ]);
});

test('runExpandAllFolders surfaces worker error and resets expandingAll on failure', async () => {
  const refreshGenRef = { current: 2 };
  const expandAllGenRef = { current: 0 };
  let error = '';
  const busyTrace: boolean[] = [];
  const toasts: unknown[] = [];

  await runExpandAllFolders({
    refreshGenRef,
    expandAllGenRef,
    getDirCache: () => ({}),
    getExpanded: () => new Set(['']),
    setDirCache: () => {
      assert.fail('should not update dirCache on failure');
    },
    setExpanded: () => {
      assert.fail('should not update expanded on failure');
    },
    setError: (next) => {
      error = next;
    },
    setExpandingAll: (busy) => {
      busyTrace.push(busy);
    },
    fetchDirTree: async () => {
      throw new Error('EACCES: root unreadable');
    },
    toast: (opts) => {
      toasts.push(opts);
    },
    t: (key, params) => formatPluginMessage('en', key, params),
  });

  assert.deepEqual(busyTrace, [true, false]);
  assert.equal(error, 'EACCES: root unreadable');
  assert.equal(toasts.length, 0);
});

test('runExpandAllFolders discards stale response when refresh or collapse invalidates generation mid-flight', async () => {
  const refreshGenRef = { current: 1 };
  const expandAllGenRef = { current: 0 };
  let dirCacheUpdated = false;
  let expandedUpdated = false;
  let errorUpdated = false;
  const busyTrace: boolean[] = [];
  const toasts: unknown[] = [];

  const deferredResolve: { fn?: (value: ListDirTreeResponse) => void } = {};
  const pending = runExpandAllFolders({
    refreshGenRef,
    expandAllGenRef,
    getDirCache: () => ({}),
    getExpanded: () => new Set(['']),
    setDirCache: () => {
      dirCacheUpdated = true;
    },
    setExpanded: () => {
      expandedUpdated = true;
    },
    setError: () => {
      errorUpdated = true;
    },
    setExpandingAll: (busy) => {
      busyTrace.push(busy);
    },
    fetchDirTree: () =>
      new Promise<ListDirTreeResponse>((resolve) => {
        deferredResolve.fn = resolve;
      }),
    toast: (opts) => {
      toasts.push(opts);
    },
    t: (key, params) => formatPluginMessage('en', key, params),
  });

  // Simulate user clicking Collapse All / Collapse Subfolders mid-flight
  expandAllGenRef.current += 1;
  deferredResolve.fn?.({
    dir: '',
    dirs: { '': [{ name: 'a', isDirectory: true }] },
    expandedPaths: ['', 'a'],
    truncated: true,
    dirCount: 2,
  });
  await pending;

  assert.equal(dirCacheUpdated, false);
  assert.equal(expandedUpdated, false);
  assert.equal(errorUpdated, false);
  assert.equal(toasts.length, 0);
  // Only the initial setExpandingAll(true) ran; stale finally did not toggle busy state
  assert.deepEqual(busyTrace, [true]);

  // Simulate refreshAll / project switch mid-flight
  const busyTraceRefresh: boolean[] = [];
  const deferredReject: { fn?: (reason?: unknown) => void } = {};
  const pendingRefresh = runExpandAllFolders({
    refreshGenRef,
    expandAllGenRef,
    getDirCache: () => ({}),
    getExpanded: () => new Set(['']),
    setDirCache: () => {
      dirCacheUpdated = true;
    },
    setExpanded: () => {
      expandedUpdated = true;
    },
    setError: () => {
      errorUpdated = true;
    },
    setExpandingAll: (busy) => {
      busyTraceRefresh.push(busy);
    },
    fetchDirTree: () =>
      new Promise<ListDirTreeResponse>((_resolve, reject) => {
        deferredReject.fn = reject;
      }),
    toast: (opts) => {
      toasts.push(opts);
    },
    t: (key, params) => formatPluginMessage('en', key, params),
  });

  refreshGenRef.current += 1;
  deferredReject.fn?.(new Error('aborted'));
  await pendingRefresh;

  assert.equal(errorUpdated, false);
  assert.deepEqual(busyTraceRefresh, [true]);
});

test('useFileTreeData keeps refreshGit independent of locale t while handleExpandAll tracks t', () => {
  const hookSource = fs.readFileSync(
    path.join(
      process.cwd(),
      'examples/plugins/code-explorer-ide/src/client/file-tree/useFileTreeData.ts',
    ),
    'utf8',
  );
  const refreshGitBlock = hookSource.match(
    /const refreshGit = useCallback\([\s\S]*?\n  \}, \[([^\]]*)\]\);/u,
  );
  assert.ok(refreshGitBlock, 'expected refreshGit useCallback block');
  assert.equal(
    refreshGitBlock[1]
      .split(',')
      .map((d) => d.trim())
      .includes('t'),
    false,
    'refreshGit must not depend on t (locale changes must not reset file tree)',
  );

  const expandSubfoldersBlock = hookSource.match(
    /const handleExpandSubfolders = useCallback\([\s\S]*?\n    \},\n    \[([^\]]*)\],\n  \);/u,
  );
  assert.ok(expandSubfoldersBlock, 'expected handleExpandSubfolders useCallback block');
  assert.equal(
    expandSubfoldersBlock[1]
      .split(',')
      .map((d) => d.trim())
      .includes('t'),
    true,
    'handleExpandSubfolders must depend on t so truncation toast uses the active locale',
  );

  const expandAllBlock = hookSource.match(
    /const handleExpandAll = useCallback\([\s\S]*?\n  \}, \[([^\]]*)\]\);/u,
  );
  assert.ok(expandAllBlock, 'expected handleExpandAll useCallback block');
  assert.equal(
    expandAllBlock[1]
      .split(',')
      .map((d) => d.trim())
      .includes('handleExpandSubfolders'),
    true,
    'handleExpandAll must delegate to handleExpandSubfolders',
  );
});

test('collapseSubfoldersInSet collapses target subfolder and descendants while preserving siblings', () => {
  const initial = new Set(['', 'src', 'src/a', 'src/a/deep', 'src/b', 'docs', 'docs/guide']);

  const afterSrcA = collapseSubfoldersInSet(initial, 'src/a');
  assert.deepEqual([...afterSrcA].sort(), ['', 'docs', 'docs/guide', 'src', 'src/b']);

  const afterRoot = collapseSubfoldersInSet(initial, '');
  assert.deepEqual([...afterRoot], ['']);
});

test('mergeExpandedDirTree expands ancestor paths when expanding a nested subfolder', () => {
  const result = mergeExpandedDirTree(
    { '': [{ name: 'packages', isDirectory: true }] },
    new Set(['']),
    {
      dir: 'packages/core/src',
      dirs: {
        'packages/core/src': [{ name: 'utils', isDirectory: true }],
        'packages/core/src/utils': [{ name: 'index.ts', isDirectory: false }],
      },
      expandedPaths: ['packages/core/src', 'packages/core/src/utils'],
      truncated: false,
      dirCount: 2,
    },
  );

  assert.equal(result.expanded.has(''), true);
  assert.equal(result.expanded.has('packages'), true);
  assert.equal(result.expanded.has('packages/core'), true);
  assert.equal(result.expanded.has('packages/core/src'), true);
  assert.equal(result.expanded.has('packages/core/src/utils'), true);
});

test('subfolder expand/collapse i18n keys format cleanly in zh and en', () => {
  assert.equal(formatPluginMessage('zh', 'explorer.menuExpandSubfolders'), '展开所有子文件夹');
  assert.equal(formatPluginMessage('en', 'explorer.menuExpandSubfolders'), 'Expand All Subfolders');
  assert.equal(
    formatPluginMessage('zh', 'explorer.rowExpandSubfolders', { name: 'src' }),
    '展开 src 下所有子文件夹',
  );
  assert.equal(
    formatPluginMessage('en', 'explorer.rowCollapseSubfolders', { name: 'src' }),
    'Collapse all subfolders in src',
  );
});

test('FileTreeList renders subfolder expand/collapse hover buttons on folders only and disables expand when busy', () => {
  const renderList = (expandingAll: boolean) =>
    renderToStaticMarkup(
      React.createElement(FileTreeList, {
        projectId: 'proj-1',
        actions: {} as unknown as CodeExplorerActions,
        visibleNodes: [
          {
            path: 'src',
            name: 'src',
            parentPath: '',
            depth: 0,
            isDirectory: true,
            isExpanded: true,
          },
          {
            path: 'src/index.ts',
            name: 'index.ts',
            parentPath: 'src',
            depth: 1,
            isDirectory: false,
            isExpanded: false,
          },
        ],
        loadingDirs: new Set<string>(),
        expandingAll,
        needle: '',
        activeFilePath: null,
        focusedPath: null,
        effectiveFocusPath: 'src',
        selectedPaths: new Set<string>(),
        dropTargetDir: null,
        clipboard: null,
        inlineEdit: null,
        inlineDraft: '',
        inlineError: '',
        mutating: false,
        pinned: [],
        gitMap: new Map(),
        dirtyDirs: new Set<string>(),
        treeDiagnostics: { byFile: new Map(), byDir: new Map(), totalErrors: 0, totalWarnings: 0 },
        aiTouchedSet: new Set<string>(),
        rowRefs: { current: new Map() },
        inlineInputRef: { current: null },
        selectionAnchorRef: { current: null },
        dragPathsRef: { current: [] },
        handleTreeKeyDown: () => undefined,
        handleDropOnDir: async () => undefined,
        openContextMenu: () => undefined,
        focusTreeRow: () => undefined,
        toggleFolder: () => undefined,
        handleExpandSubfolders: () => undefined,
        handleCollapseSubfolders: () => undefined,
        startInlineCreate: async () => undefined,
        startInlineRename: () => undefined,
        submitInlineEdit: async () => undefined,
        togglePin: () => undefined,
        setFilter: () => undefined,
        setFocusedPath: () => undefined,
        setSelectedPaths: () => undefined,
        setDropTargetDir: () => undefined,
        setInlineEdit: () => undefined,
        setInlineDraft: () => undefined,
        setInlineError: () => undefined,
        t: (key, params) => formatPluginMessage('zh', key, params),
      }),
    );

  const idleHtml = renderList(false);
  assert.match(idleHtml, /aria-label="展开 src 下所有子文件夹"/u);
  assert.match(idleHtml, /aria-label="折叠 src 下所有子文件夹"/u);
  assert.doesNotMatch(idleHtml, /展开 index\.ts 下所有子文件夹/u);

  const busyHtml = renderList(true);
  assert.match(busyHtml, /<button[^>]*aria-label="展开 src 下所有子文件夹"[^>]*disabled=""/u);
});

test('FolderTreeMenuSection renders expand/collapse/refresh subfolder actions with busy disabled state', () => {
  const noop = () => undefined;
  const zhHtml = renderToStaticMarkup(
    createElement(FolderTreeMenuSection, {
      dirPath: 'src/client',
      expandingAll: false,
      onExpandSubfolders: noop,
      onCollapseSubfolders: noop,
      onRefreshFolder: noop,
      t: (key, params) => formatPluginMessage('zh', key, params),
    }),
  );
  assert.match(zhHtml, /role="separator"/u);
  assert.match(zhHtml, /展开所有子文件夹/u);
  assert.match(zhHtml, /折叠子文件夹/u);
  assert.match(zhHtml, /<span>刷新<\/span>/u);
  assert.doesNotMatch(zhHtml, /disabled=""/u);

  const enBusyHtml = renderToStaticMarkup(
    createElement(FolderTreeMenuSection, {
      dirPath: 'src/client',
      expandingAll: true,
      onExpandSubfolders: noop,
      onCollapseSubfolders: noop,
      onRefreshFolder: noop,
      t: (key, params) => formatPluginMessage('en', key, params),
    }),
  );
  assert.match(enBusyHtml, /Expand All Subfolders/u);
  assert.match(enBusyHtml, /Collapse Subfolders/u);
  assert.match(enBusyHtml, /aria-busy="true"/u);
  assert.match(enBusyHtml, /disabled=""/u);
});
