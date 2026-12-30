/**
 * @file Code Explorer IDE 大纲树结构构建、折叠、排序与语义过滤单元测试。
 * @implementation 验证扁平符号到树节点的重建、折叠隐藏子级、仅结构模式、按名称排序及筛选保留祖先路径。
 * @updated 2026-12-23T17:25:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOutlineTree,
  extractDocumentSymbols,
  collectExpandableOutlineIds,
  flattenVisibleOutlineRows,
  isStructuralSymbolKind,
  type OutlineSymbol,
} from './outline-utils';

const SAMPLE_SYMBOLS: readonly OutlineSymbol[] = [
  { name: 'channelRepository', kind: 'function', line: 28, column: 1, depth: 0 },
  { name: 'deleteBinding', kind: 'method', line: 144, column: 3, depth: 1 },
  { name: 'result', kind: 'const', line: 145, column: 5, depth: 2 },
  { name: 'detachDeletedTarget', kind: 'method', line: 200, column: 3, depth: 1 },
  { name: '<unknown>', kind: 'property', line: 226, column: 5, depth: 2 },
  { name: 'channel', kind: 'const', line: 211, column: 5, depth: 2 },
  { name: 'replacement', kind: 'const', line: 216, column: 5, depth: 2 },
  { name: 'findBinding', kind: 'method', line: 105, column: 3, depth: 1 },
  { name: 'chatId', kind: 'property', line: 115, column: 5, depth: 2 },
];

test('isStructuralSymbolKind distinguishes container/structural symbols from leaf vars and properties', () => {
  assert.equal(isStructuralSymbolKind('function'), true);
  assert.equal(isStructuralSymbolKind('method'), true);
  assert.equal(isStructuralSymbolKind('class'), true);
  assert.equal(isStructuralSymbolKind('interface'), true);
  assert.equal(isStructuralSymbolKind('type'), true);
  assert.equal(isStructuralSymbolKind('enum'), true);
  assert.equal(isStructuralSymbolKind('heading'), true);
  assert.equal(isStructuralSymbolKind('const'), false);
  assert.equal(isStructuralSymbolKind('property'), false);
});

test('buildOutlineTree reconstructs nested hierarchy and deterministic expandable IDs', () => {
  const tree = buildOutlineTree(SAMPLE_SYMBOLS);
  assert.equal(tree.length, 1);
  assert.equal(tree[0]?.symbol.name, 'channelRepository');
  assert.equal(tree[0]?.children.length, 3);
  assert.deepEqual(
    tree[0]?.children.map((n) => n.symbol.name),
    ['deleteBinding', 'detachDeletedTarget', 'findBinding'],
  );
  assert.equal(tree[0]?.children[1]?.children.length, 3);

  const expandableIds = collectExpandableOutlineIds(tree);
  assert.equal(expandableIds.length, 4);
});

test('flattenVisibleOutlineRows hides descendants of collapsed containers and marks unknown symbols', () => {
  const tree = buildOutlineTree(SAMPLE_SYMBOLS);
  const detachNode = tree[0]!.children[1]!;

  const rows = flattenVisibleOutlineRows(tree, {
    filter: '',
    sortMode: 'position',
    structureOnly: false,
    collapsedIds: new Set([detachNode.id]),
  });

  assert.deepEqual(
    rows.map((r) => `${r.depth}:${r.symbol.name}`),
    [
      '0:channelRepository',
      '1:deleteBinding',
      '2:result',
      '1:detachDeletedTarget',
      '1:findBinding',
      '2:chatId',
    ],
  );
  const detachRow = rows.find((r) => r.symbol.name === 'detachDeletedTarget');
  assert.equal(detachRow?.hasChildren, true);
  assert.equal(detachRow?.isExpanded, false);

  const expandedRows = flattenVisibleOutlineRows(tree, {
    filter: '',
    sortMode: 'position',
    structureOnly: false,
    collapsedIds: new Set(),
  });
  const unknownRow = expandedRows.find((r) => r.symbol.name === '<unknown>');
  assert.equal(unknownRow?.isUnknown, true);
  assert.equal(unknownRow?.isStructural, false);
});

test('flattenVisibleOutlineRows structureOnly filters out variables/properties and drops empty chevrons', () => {
  const tree = buildOutlineTree(SAMPLE_SYMBOLS);
  const rows = flattenVisibleOutlineRows(tree, {
    filter: '',
    sortMode: 'position',
    structureOnly: true,
    collapsedIds: new Set(),
  });

  assert.deepEqual(
    rows.map((r) => r.symbol.name),
    ['channelRepository', 'deleteBinding', 'detachDeletedTarget', 'findBinding'],
  );
  assert.equal(rows[0]?.hasChildren, true);
  assert.equal(rows[1]?.hasChildren, false);
  assert.equal(rows[2]?.hasChildren, false);
  assert.equal(rows[3]?.hasChildren, false);
});

test('flattenVisibleOutlineRows sorts siblings alphabetically in name mode while keeping hierarchy', () => {
  const tree = buildOutlineTree(SAMPLE_SYMBOLS);
  const rows = flattenVisibleOutlineRows(tree, {
    filter: '',
    sortMode: 'name',
    structureOnly: false,
    collapsedIds: new Set(),
  });

  const level1Names = rows.filter((r) => r.depth === 1).map((r) => r.symbol.name);
  assert.deepEqual(level1Names, ['deleteBinding', 'detachDeletedTarget', 'findBinding']);

  const detachStart = rows.findIndex((r) => r.symbol.name === 'detachDeletedTarget');
  const detachChildren = rows.slice(detachStart + 1, detachStart + 4).map((r) => r.symbol.name);
  assert.deepEqual(detachChildren, ['<unknown>', 'channel', 'replacement']);
});

test('flattenVisibleOutlineRows auto-expands ancestors when filter matches nested symbols', () => {
  const tree = buildOutlineTree(SAMPLE_SYMBOLS);
  const allCollapsed = new Set(collectExpandableOutlineIds(tree));

  const rows = flattenVisibleOutlineRows(tree, {
    filter: 'replace',
    sortMode: 'position',
    structureOnly: false,
    collapsedIds: allCollapsed,
  });

  assert.deepEqual(
    rows.map((r) => `${r.depth}:${r.symbol.name}`),
    ['0:channelRepository', '1:detachDeletedTarget', '2:replacement'],
  );
  assert.equal(rows[0]?.isExpanded, true);
  assert.equal(rows[1]?.isExpanded, true);
});

test('extracts H1-H6 and skips YAML frontmatter and tilde fenced code blocks in Markdown', () => {
  const md = [
    '---',
    'title: Doc',
    '# frontmatter comment',
    '---',
    '# H1',
    '##### H5 Heading',
    '###### H6 Heading',
    '~~~bash',
    '# not a heading',
    '~~~',
    '## H2 After Fence',
  ].join('\n');

  const symbols = extractDocumentSymbols(md, 'docs/spec.md');
  assert.deepEqual(
    symbols.map((item) => ({ name: item.name, depth: item.depth, line: item.line })),
    [
      { name: 'H1', depth: 0, line: 5 },
      { name: 'H5 Heading', depth: 4, line: 6 },
      { name: 'H6 Heading', depth: 5, line: 7 },
      { name: 'H2 After Fence', depth: 1, line: 11 },
    ],
  );
});
