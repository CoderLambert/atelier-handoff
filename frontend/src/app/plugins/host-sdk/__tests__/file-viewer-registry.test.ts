/**
 * @file 宿主通用文件查看器注册表与扩展名默认偏好持久化单测。
 * @implementation 验证按扩展名/自定义 matcher 解析、优先级排序、插件卸载自动清理、订阅通知与 localStorage 默认查看器读写。
 * @updated 2027-01-01T16:56:40+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFileViewerRegistry } from '../file-viewer-registry';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('register, resolve by extension & matcher, sort by priority, and dispose cleanly', () => {
  const registry = createFileViewerRegistry({ storage: createMemoryStorage() });
  let notifications = 0;
  const unsub = registry.subscribe(() => {
    notifications += 1;
  });

  const disposeLow = registry.register('plugin.a', {
    id: 'viewer.low',
    label: 'Low Priority',
    extensions: ['.svg'],
    priority: 50,
    render: () => null,
  });

  registry.register('plugin.b', {
    id: 'viewer.high',
    label: 'High Priority',
    extensions: ['svg', 'SVG'],
    priority: 150,
    render: () => null,
  });

  registry.register('plugin.c', {
    id: 'viewer.matcher',
    label: 'Matcher Viewer',
    priority: 120,
    match: (path) => path.endsWith('.excalidraw.json'),
    render: () => null,
  });

  const svgViewers = registry.getForFile('assets/logo.SVG');
  assert.deepEqual(
    svgViewers.map((v) => v.id),
    ['viewer.high', 'viewer.low'],
  );

  const excalidrawViewers = registry.getForFile('docs/arch.excalidraw.json');
  assert.deepEqual(
    excalidrawViewers.map((v) => v.id),
    ['viewer.matcher'],
  );

  disposeLow();
  assert.deepEqual(
    registry.getForFile('assets/logo.svg').map((v) => v.id),
    ['viewer.high'],
  );

  registry.unregisterPlugin('plugin.b');
  assert.deepEqual(registry.getForFile('assets/logo.svg'), []);
  assert.ok(notifications >= 5);
  unsub();
});

test('persists and clears per-extension preferred viewer IDs safely', () => {
  const storage = createMemoryStorage();
  const registryA = createFileViewerRegistry({ storage });

  assert.equal(registryA.getPreferredViewer('.svg'), null);
  registryA.setPreferredViewer('SVG', 'builtin.code-editor');
  assert.equal(registryA.getPreferredViewer('.svg'), 'builtin.code-editor');

  // Re-instantiate with the same storage to verify persistence across reloads.
  const registryB = createFileViewerRegistry({ storage });
  assert.equal(registryB.getPreferredViewer('svg'), 'builtin.code-editor');

  registryB.setPreferredViewer('.svg', null);
  assert.equal(registryB.getPreferredViewer('.svg'), null);
});

test('registry isolates corrupt storage, throwing match predicates, and throwing subscribers', () => {
  const corruptStorage = {
    getItem: () => '{not valid json',
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => undefined,
  };
  const registry = createFileViewerRegistry({ storage: corruptStorage });
  assert.equal(registry.getPreferredViewer('.svg'), null);
  assert.doesNotThrow(() => registry.setPreferredViewer('.svg', 'custom.viewer'));

  registry.register('p.bad', {
    id: 'bad-matcher',
    label: 'Bad',
    match: () => {
      throw new Error('predicate boom');
    },
    render: () => null,
  });
  registry.register('p.good', {
    id: 'good-matcher',
    label: 'Good',
    extensions: ['.svg'],
    render: () => null,
  });

  const matched = registry.getForFile('logo.svg');
  assert.deepEqual(
    matched.map((v) => v.id),
    ['good-matcher'],
  );

  let notified = 0;
  registry.subscribe(() => {
    throw new Error('subscriber boom');
  });
  registry.subscribe(() => {
    notified += 1;
  });
  assert.doesNotThrow(() => registry.unregisterPlugin('p.good'));
  assert.equal(notified, 1);
});

test('editable drawing registration requires the workspace write grant and matches only its formats', () => {
  const registry = createFileViewerRegistry({ storage: null });
  const registration = {
    id: 'drawing',
    label: 'Drawing',
    editableText: true as const,
    match: (path: string) => /\.excalidraw(?:\.json)?$/iu.test(path),
    render: () => null,
  };
  registry.register('without-write', registration);
  const remove = registry.register('with-write', registration, true);
  for (const path of ['example.excalidraw', 'example.Excalidraw.JSON']) {
    const viewers = registry.getForFile(path);
    assert.equal(viewers.find((v) => v.pluginId === 'without-write')?.editableText, undefined);
    assert.equal(viewers.find((v) => v.pluginId === 'with-write')?.editableText, true);
  }
  assert.deepEqual(registry.getForFile('other.json'), []);
  remove();
  assert.equal(
    registry.getForFile('example.excalidraw').some((v) => v.editableText),
    false,
  );
});

test('binary registration becomes read-only without write access and unregisters cleanly', () => {
  const registry = createFileViewerRegistry({ storage: null });
  const registration = {
    id: 'sheet',
    label: 'Sheet',
    binary: 'editable' as const,
    extensions: ['xlsx'],
    render: () => null,
  };
  registry.register('p.read', registration);
  const dispose = registry.register('p.write', registration, true);
  assert.deepEqual(
    registry.getForFile('book.XLSX').map((v) => v.binary),
    ['readonly', 'editable'],
  );
  dispose();
  assert.deepEqual(
    registry.getForFile('book.xlsx').map((v) => v.pluginId),
    ['p.read'],
  );
});
