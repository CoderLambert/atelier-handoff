/**
 * @file 验证编辑器文件加载端到端首帧性能打点器的阶段耗时统计、分屏并发、环形缓冲上限与异常路径隔离。
 * @implementation 使用可控单调时钟测试 beginLoad -> markContentReady -> markFirstPaint 全链路、分屏多窗格并发记录、未触发 contentReady 与环形容量淘汰。
 * @updated 2026-12-28T14:12:00-08:00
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

test('createFileLoadPerfTracker tracks concurrent split-pane loads independently and handles missing contentReady', () => {
  let now = 10;
  const tracker = createFileLoadPerfTracker({ now: () => now, maxSamples: 5 });

  tracker.beginLoad('pane-a.ts');
  now = 15;
  tracker.beginLoad('pane-b.ts');
  now = 25;
  tracker.markContentReady('pane-a.ts');
  now = 30;
  // pane-b completes first paint without markContentReady
  const sampleB = tracker.markFirstPaint('pane-b.ts');
  now = 40;
  const sampleA = tracker.markFirstPaint('pane-a.ts');

  assert.ok(sampleB);
  assert.equal(sampleB.path, 'pane-b.ts');
  assert.equal(sampleB.contentReadyMs, null);
  assert.equal(sampleB.firstPaintMs, 15);

  assert.ok(sampleA);
  assert.equal(sampleA.path, 'pane-a.ts');
  assert.equal(sampleA.contentReadyMs, 15);
  assert.equal(sampleA.firstPaintMs, 30);

  // Unknown or already-completed paths return null
  assert.equal(tracker.markFirstPaint('pane-a.ts'), null);
  assert.equal(tracker.markFirstPaint('never-started.ts'), null);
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
