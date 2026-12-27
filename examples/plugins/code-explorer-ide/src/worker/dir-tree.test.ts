/**
 * @file 验证 Code Explorer IDE Worker 端 `listDirTree` 递归目录树遍历与边界守卫。
 * @implementation 零外部依赖单元测试，覆盖多层递归、忽略目录不深入、maxDirs/maxDepth 上限、路径穿越拦截及子目录读取容错。
 * @updated 2026-12-27T10:42:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { listDirTree, type DirTreeHostBridge } from './dir-tree.js';
import type { HostDirEntry } from './workspace-ops.js';

function createMockBridge(fsMap: Record<string, HostDirEntry[] | Error>): {
  bridge: DirTreeHostBridge;
  calls: string[];
} {
  const calls: string[] = [];
  const bridge: DirTreeHostBridge = {
    async hostCall<T>(
      _domain: string,
      method: string,
      params?: Record<string, unknown>,
    ): Promise<T> {
      assert.equal(method, 'readdir');
      const target = String(params?.path ?? '');
      calls.push(target);
      const entry = fsMap[target];
      if (entry instanceof Error) {
        throw entry;
      }
      return (entry ?? []) as T;
    },
  };
  return { bridge, calls };
}

test('listDirTree recursively loads nested folders, sorts entries, filters .git, and skips ignored dirs', async () => {
  const { bridge, calls } = createMockBridge({
    '': [
      { name: 'README.md', isDirectory: false },
      { name: '.git', isDirectory: true },
      { name: 'node_modules', isDirectory: true },
      { name: 'src', isDirectory: true },
      { name: 'dist', isDirectory: true },
    ],
    src: [
      { name: 'index.ts', isDirectory: false },
      { name: 'components', isDirectory: true },
    ],
    'src/components': [{ name: 'Button.tsx', isDirectory: false }],
    node_modules: [{ name: 'should-not-read', isDirectory: true }],
    dist: [{ name: 'bundle.js', isDirectory: false }],
  });

  const res = await listDirTree(bridge, {});

  assert.equal(res.dir, '');
  assert.equal(res.truncated, false);
  assert.equal(res.dirCount, 3);
  assert.deepEqual(res.expandedPaths, ['', 'src', 'src/components']);

  // Root entries keep node_modules & dist visible (collapsed), but filter .git and sort folders first
  assert.deepEqual(
    res.dirs['']?.map((e) => e.name),
    ['dist', 'node_modules', 'src', 'README.md'],
  );
  assert.deepEqual(
    res.dirs['src']?.map((e) => e.name),
    ['components', 'index.ts'],
  );
  assert.deepEqual(
    res.dirs['src/components']?.map((e) => e.name),
    ['Button.tsx'],
  );

  // Ignored directories must NOT be recursed into
  assert.equal(res.dirs['node_modules'], undefined);
  assert.equal(res.dirs['dist'], undefined);
  assert.equal(calls.includes('node_modules'), false);
  assert.equal(calls.includes('dist'), false);
  assert.equal(calls.includes('.git'), false);
});

test('listDirTree enforces maxDirs cap and marks truncated', async () => {
  const { bridge } = createMockBridge({
    '': [
      { name: 'a', isDirectory: true },
      { name: 'b', isDirectory: true },
      { name: 'c', isDirectory: true },
    ],
    a: [{ name: 'a1', isDirectory: true }],
    b: [{ name: 'b1', isDirectory: true }],
    c: [{ name: 'c1', isDirectory: true }],
  });

  const res = await listDirTree(bridge, { maxDirs: 2 });

  assert.equal(res.truncated, true);
  assert.equal(res.dirCount, 2);
  assert.equal(res.expandedPaths.length, 2);
  assert.ok(res.dirs['']);
  assert.ok(res.dirs['a']);
  assert.equal(res.dirs['b'], undefined);
});

test('listDirTree enforces maxDepth cap', async () => {
  const { bridge } = createMockBridge({
    '': [{ name: 'l1', isDirectory: true }],
    l1: [{ name: 'l2', isDirectory: true }],
    'l1/l2': [{ name: 'l3', isDirectory: true }],
    'l1/l2/l3': [{ name: 'leaf.ts', isDirectory: false }],
  });

  const res = await listDirTree(bridge, { maxDepth: 2 });

  assert.deepEqual(res.expandedPaths, ['', 'l1', 'l1/l2']);
  assert.equal(res.dirs['l1/l2/l3'], undefined);
  assert.equal(res.truncated, true);
});

test('listDirTree rejects path traversal on dir parameter', async () => {
  const { bridge } = createMockBridge({});
  await assert.rejects(() => listDirTree(bridge, { dir: '../etc' }), /Invalid relative path/u);
  await assert.rejects(() => listDirTree(bridge, { dir: '/etc/passwd' }), /Invalid relative path/u);
});

test('listDirTree skips unreadable nested subdirectories but throws when root read fails', async () => {
  const { bridge: partialBridge } = createMockBridge({
    '': [
      { name: 'good', isDirectory: true },
      { name: 'locked', isDirectory: true },
    ],
    good: [{ name: 'ok.ts', isDirectory: false }],
    locked: new Error('EACCES: permission denied'),
  });

  const partial = await listDirTree(partialBridge, {});
  assert.deepEqual(partial.expandedPaths, ['', 'good']);
  assert.ok(partial.dirs['good']);
  assert.equal(partial.dirs['locked'], undefined);

  const { bridge: failingRootBridge } = createMockBridge({
    '': new Error('ENOENT: workspace missing'),
  });
  await assert.rejects(() => listDirTree(failingRootBridge, {}), /workspace missing/u);
});

test('listDirTree treats null, empty string, and boolean bounds as fallback defaults and skips unsafe entry names', async () => {
  const { bridge, calls } = createMockBridge({
    '': [
      { name: 'a', isDirectory: true },
      { name: 'b', isDirectory: true },
      { name: '..', isDirectory: true },
      { name: 'bad/name', isDirectory: true },
    ],
    a: [{ name: 'file.ts', isDirectory: false }],
    b: [{ name: 'other.ts', isDirectory: false }],
  });

  const res = await listDirTree(bridge, { maxDirs: null, maxDepth: '' });
  assert.equal(res.truncated, false);
  assert.deepEqual(res.expandedPaths, ['', 'a', 'b']);
  assert.equal(calls.includes('..'), false);
  assert.equal(calls.includes('bad/name'), false);
});

test('listDirTree scopes traversal to a nested subfolder without reading siblings', async () => {
  const { bridge, calls } = createMockBridge({
    '': [
      { name: 'src', isDirectory: true },
      { name: 'docs', isDirectory: true },
    ],
    src: [
      { name: 'components', isDirectory: true },
      { name: 'utils', isDirectory: true },
    ],
    'src/components': [
      { name: 'button', isDirectory: true },
      { name: 'index.ts', isDirectory: false },
    ],
    'src/components/button': [{ name: 'Button.tsx', isDirectory: false }],
    'src/utils': [{ name: 'math.ts', isDirectory: false }],
    docs: [{ name: 'README.md', isDirectory: false }],
  });

  const res = await listDirTree(bridge, { dir: 'src/components' });
  assert.equal(res.dir, 'src/components');
  assert.deepEqual(res.expandedPaths, ['src/components', 'src/components/button']);
  assert.deepEqual(Object.keys(res.dirs).sort(), ['src/components', 'src/components/button']);
  assert.equal(calls.includes('src/utils'), false);
  assert.equal(calls.includes('docs'), false);
});
