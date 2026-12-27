/**
 * @file 验证文件树一键展开所有目录的状态合并逻辑与头部工具栏按钮渲染。
 * @implementation 覆盖 ListDirTreeResponse 合并到 dirCache/expanded、空响应防御、已有手动展开目录保留、展平可见节点及 FileTreeHeader 双语按钮无障碍属性。
 * @updated 2026-12-27T10:42:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';

Object.assign(globalThis, { React });
import { renderToStaticMarkup } from 'react-dom/server';
import { flattenVisibleTree } from '../file-tree-navigation';
import { formatPluginMessage, type PluginMessageKey } from '../i18n';
import type { DirEntry } from '../types';
import { FileTreeHeader } from './FileTreeHeader';
import { mergeExpandedDirTree } from './expand-all-state';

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
