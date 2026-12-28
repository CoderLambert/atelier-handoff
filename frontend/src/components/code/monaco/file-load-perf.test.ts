/**
 * @file 验证编辑器文件加载端到端首帧性能打点器的阶段耗时统计、环形缓冲上限与竞态隔离。
 * @implementation 使用可控单调时钟测试 beginLoad -> markContentReady -> markFirstPaint 全链路，以及过期路径丢弃与环形容量淘汰。
 * @updated 2026-12-28T14:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFileLoadPerfTracker } from './file-load-perf';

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

test('createFileLoadPerfTracker ignores stale paths and enforces ring buffer cap', () => {
  let now = 0;
  const tracker = createFileLoadPerfTracker({ now: () => now, maxSamples: 2 });

  tracker.beginLoad('a.ts');
  tracker.beginLoad('b.ts'); // supersedes a.ts
  now = 10;
  assert.equal(tracker.markFirstPaint('a.ts'), null, 'stale path completion must be ignored');

  tracker.markContentReady('b.ts');
  now = 15;
  assert.ok(tracker.markFirstPaint('b.ts'));

  for (const name of ['c.ts', 'd.ts']) {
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
