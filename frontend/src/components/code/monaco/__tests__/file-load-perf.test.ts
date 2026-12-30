/**
 * @file 验证编辑器文件加载端到端首帧性能打点器的阶段耗时统计、分屏同路径并发、孤儿 performance.mark 清理与环形缓冲上限。
 * @implementation 使用可控单调时钟与 performance.clearMarks 监控测试 beginLoad -> markContentReady -> markFirstPaint 全链路、同路径多窗格隔离、覆盖/淘汰清理与环形容量淘汰。
 * @updated 2026-12-28T14:34:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFileLoadPerfTracker } from '../file-load-perf';

test('createFileLoadPerfTracker records contentReadyMs and firstPaintMs accurately', () => {
  let now = 100;
  const tracker = createFileLoadPerfTracker({ now: () => now, maxSamples: 5 });

  tracker.beginLoad('src/app.ts');
  now = 112.5;
  tracker.markContentReady('src/app.ts');
  now = 128.0;
  const sample = tracker.markFirstPaint('src/app.ts');

  assert.ok(sample);
  assert.equal(sample.path, 'src/app.ts');
  assert.equal(sample.contentReadyMs, 12.5);
  assert.equal(sample.firstPaintMs, 28);
  assert.equal(tracker.getRecentSamples().length, 1);
});

test('createFileLoadPerfTracker isolates concurrent split-pane loads for the same path via distinct loadKey', () => {
  let now = 10;
  const tracker = createFileLoadPerfTracker({ now: () => now, maxSamples: 5 });

  tracker.beginLoad('src/index.ts', 'pane-1\0proj-a\0src/index.ts');
  now = 20;
  tracker.beginLoad('src/index.ts', 'pane-2\0proj-a\0src/index.ts');
  now = 35;
  tracker.markContentReady('pane-1\0proj-a\0src/index.ts');
  now = 45;
  // pane-2 finishes without markContentReady
  const sample2 = tracker.markFirstPaint('pane-2\0proj-a\0src/index.ts');
  now = 50;
  const sample1 = tracker.markFirstPaint('pane-1\0proj-a\0src/index.ts');

  assert.ok(sample2);
  assert.equal(sample2.path, 'src/index.ts');
  assert.equal(sample2.contentReadyMs, null);
  assert.equal(sample2.firstPaintMs, 25);

  assert.ok(sample1);
  assert.equal(sample1.path, 'src/index.ts');
  assert.equal(sample1.contentReadyMs, 25);
  assert.equal(sample1.firstPaintMs, 40);

  assert.equal(tracker.markFirstPaint('pane-1\0proj-a\0src/index.ts'), null);
  assert.equal(tracker.markFirstPaint('never-started.ts'), null);
});

test('createFileLoadPerfTracker clears orphan performance marks on overwrite and pending eviction', () => {
  const clearedMarks: string[] = [];
  const origClearMarks = performance.clearMarks?.bind(performance);
  performance.clearMarks = (name?: string) => {
    if (name) clearedMarks.push(name);
    origClearMarks?.(name);
  };

  try {
    let now = 0;
    const tracker = createFileLoadPerfTracker({ now: () => now, maxPending: 2 });

    tracker.beginLoad('a.ts'); // seq 1
    tracker.beginLoad('a.ts'); // overwrites seq 1 -> must clear start:1
    assert.ok(
      clearedMarks.some((m) => m.endsWith(':start:1')),
      'overwritten pending load must clear its start mark',
    );

    tracker.beginLoad('b.ts'); // seq 3 (pending: a.ts=2, b.ts=3)
    tracker.beginLoad('c.ts'); // seq 4 -> evicts oldest (a.ts=2) -> must clear start:2
    assert.ok(
      clearedMarks.some((m) => m.endsWith(':start:2')),
      'evicted pending load must clear its start mark',
    );
  } finally {
    if (origClearMarks) {
      performance.clearMarks = origClearMarks;
    }
  }
});

test('createFileLoadPerfTracker enforces ring buffer cap', () => {
  let now = 0;
  const tracker = createFileLoadPerfTracker({ now: () => now, maxSamples: 2 });

  for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.ts']) {
    now += 10;
    tracker.beginLoad(name);
    now += 5;
    tracker.markContentReady(name);
    now += 5;
    tracker.markFirstPaint(name);
  }

  const samples = tracker.getRecentSamples();
  assert.equal(samples.length, 2);
  assert.deepEqual(
    samples.map((s) => s.path),
    ['c.ts', 'd.ts'],
  );
});
