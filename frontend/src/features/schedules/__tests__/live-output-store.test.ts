/**
 * @file 验证定时脚本实时日志外部 Store 的序号去重、引用稳定性、快照补齐竞态、终态清理、畸形载荷防御与监听异常隔离。
 * @implementation 按 TDD 覆盖 useSyncExternalStore 契约与所有边界条件，确保高频日志推送与中段补齐不丢前缀、不引发无限重渲染或广播链击穿。
 * @updated 2026-12-29T04:10:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendLiveScriptOutput,
  clearLiveScriptOutput,
  consumeScheduleHistoryFocus,
  getLiveScriptOutputSnapshot,
  hydrateLiveScriptOutput,
  publishLiveScriptOutputEvent,
  requestScheduleHistoryFocus,
  resetLiveScriptOutputStoreForTest,
  subscribeLiveScriptOutput,
} from '../live-output-store';

test('live-output-store appends chunks, deduplicates seq, and preserves snapshot reference stability', () => {
  resetLiveScriptOutputStoreForTest();
  assert.equal(getLiveScriptOutputSnapshot('run-1'), null);

  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stream: 'stdout',
    seq: 1,
    chunk: 'hello\n',
    truncated: false,
    elapsedMs: 120,
  });

  const snap1 = getLiveScriptOutputSnapshot('run-1');
  assert.ok(snap1);
  assert.equal(snap1.stdout, 'hello\n');
  assert.equal(snap1.stderr, '');
  assert.equal(snap1.lastSeq, 1);
  assert.equal(snap1.elapsedMs, 120);
  // Reference stability when unchanged
  assert.equal(getLiveScriptOutputSnapshot('run-1'), snap1);

  // Duplicate or out-of-order seq is ignored and reference remains identical
  let notified = 0;
  const unsub = subscribeLiveScriptOutput(() => {
    notified += 1;
  });
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stream: 'stdout',
    seq: 1,
    chunk: 'dup\n',
    truncated: false,
    elapsedMs: 130,
  });
  assert.equal(notified, 0);
  assert.equal(getLiveScriptOutputSnapshot('run-1'), snap1);

  // Valid next seq updates only run-1 and leaves run-2 untouched
  appendLiveScriptOutput({
    taskId: 'task-2',
    runRecordId: 'run-2',
    stream: 'stdout',
    seq: 1,
    chunk: 'other\n',
    truncated: false,
    elapsedMs: 50,
  });
  const snapRun2 = getLiveScriptOutputSnapshot('run-2');

  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stream: 'stderr',
    seq: 2,
    chunk: 'warn\n',
    truncated: true,
    elapsedMs: 450,
  });

  const snap2 = getLiveScriptOutputSnapshot('run-1');
  assert.ok(snap2);
  assert.notEqual(snap2, snap1);
  assert.equal(snap2.stdout, 'hello\n');
  assert.equal(snap2.stderr, 'warn\n');
  assert.equal(snap2.truncated, true);
  assert.equal(snap2.lastSeq, 2);
  assert.equal(snap2.elapsedMs, 450);
  // Unrelated run snapshot reference stays identical
  assert.equal(getLiveScriptOutputSnapshot('run-2'), snapRun2);

  unsub();
  resetLiveScriptOutputStoreForTest();
});

test('live-output-store hydrates late-opened snapshots and clears on terminal state', () => {
  resetLiveScriptOutputStoreForTest();

  hydrateLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stdout: 'earlier output\n',
    stderr: '',
    truncated: false,
    seq: 3,
    elapsedMs: 2100,
  });

  const hydrated = getLiveScriptOutputSnapshot('run-1');
  assert.ok(hydrated);
  assert.equal(hydrated.stdout, 'earlier output\n');
  assert.equal(hydrated.lastSeq, 3);

  // Older SSE frame after hydration must be dropped
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stream: 'stdout',
    seq: 2,
    chunk: 'stale\n',
    truncated: false,
    elapsedMs: 1000,
  });
  assert.equal(getLiveScriptOutputSnapshot('run-1'), hydrated);

  // Newer SSE frame seamlessly continues after hydration
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-1',
    stream: 'stdout',
    seq: 4,
    chunk: 'next line\n',
    truncated: false,
    elapsedMs: 2500,
  });
  assert.equal(getLiveScriptOutputSnapshot('run-1')?.stdout, 'earlier output\nnext line\n');

  // Clear removes entry; second clear is a no-op
  let clearCount = 0;
  const unsub = subscribeLiveScriptOutput(() => {
    clearCount += 1;
  });
  clearLiveScriptOutput('run-1');
  assert.equal(getLiveScriptOutputSnapshot('run-1'), null);
  assert.equal(clearCount, 1);

  clearLiveScriptOutput('run-1');
  assert.equal(clearCount, 1);

  unsub();
  resetLiveScriptOutputStoreForTest();
});

test('live-output-store merges mid-stream SSE chunks when /live snapshot resolves later without dropping prefix or duplicating overlap', () => {
  resetLiveScriptOutputStoreForTest();

  // Case 1: SSE seq=5 arrives before /live snapshot seq=4 resolves
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-race-1',
    stream: 'stdout',
    seq: 5,
    chunk: 'chunk-5\n',
    truncated: false,
    elapsedMs: 1500,
  });
  assert.equal(getLiveScriptOutputSnapshot('run-race-1')?.hydrated, false);

  hydrateLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-race-1',
    stdout: 'chunks-1-to-4\n',
    stderr: 'err-2\n',
    truncated: false,
    seq: 4,
    elapsedMs: 1200,
  });

  const merged1 = getLiveScriptOutputSnapshot('run-race-1');
  assert.ok(merged1);
  assert.equal(merged1.hydrated, true);
  assert.equal(merged1.stdout, 'chunks-1-to-4\nchunk-5\n');
  assert.equal(merged1.stderr, 'err-2\n');
  assert.equal(merged1.lastSeq, 5);
  assert.equal(merged1.elapsedMs, 1500);

  // Case 2: SSE seq=4 and seq=5 arrive before /live snapshot seq=4 resolves (overlap at seq=4 must not duplicate)
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-race-2',
    stream: 'stdout',
    seq: 4,
    chunk: 'chunk-4\n',
    truncated: false,
    elapsedMs: 1200,
  });
  appendLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-race-2',
    stream: 'stderr',
    seq: 5,
    chunk: 'err-5\n',
    truncated: false,
    elapsedMs: 1400,
  });

  hydrateLiveScriptOutput({
    taskId: 'task-1',
    runRecordId: 'run-race-2',
    stdout: 'chunks-1-to-3\nchunk-4\n',
    stderr: '',
    truncated: false,
    seq: 4,
    elapsedMs: 1200,
  });

  const merged2 = getLiveScriptOutputSnapshot('run-race-2');
  assert.ok(merged2);
  assert.equal(merged2.hydrated, true);
  assert.equal(merged2.stdout, 'chunks-1-to-3\nchunk-4\n');
  assert.equal(merged2.stderr, 'err-5\n');
  assert.equal(merged2.lastSeq, 5);

  resetLiveScriptOutputStoreForTest();
});

test('live-output-store rejects malformed payloads and manages history focus requests', () => {
  resetLiveScriptOutputStoreForTest();

  assert.doesNotThrow(() => {
    publishLiveScriptOutputEvent(null);
    publishLiveScriptOutputEvent({ taskId: '', runRecordId: 'run-x', stream: 'stdout', seq: 0 });
    publishLiveScriptOutputEvent({ taskId: 't1', runRecordId: 'run-x', stream: 'invalid', seq: 1 });
  });
  assert.equal(getLiveScriptOutputSnapshot('run-x'), null);

  publishLiveScriptOutputEvent({
    taskId: 'task-1',
    runRecordId: 'run-valid',
    stream: 'stdout',
    seq: 1,
    chunk: 'valid\n',
    truncated: false,
    elapsedMs: 20,
  });
  assert.equal(getLiveScriptOutputSnapshot('run-valid')?.stdout, 'valid\n');
  assert.equal(getLiveScriptOutputSnapshot('run-valid')?.hydrated, true);

  // Focus request ignores empty taskId and safely handles consume with mismatched nonce
  requestScheduleHistoryFocus('');
  requestScheduleHistoryFocus('task-focus');
  consumeScheduleHistoryFocus(999);
  consumeScheduleHistoryFocus(1);

  resetLiveScriptOutputStoreForTest();
});

test('live-output-store isolates throwing subscribers so later listeners still receive updates', () => {
  resetLiveScriptOutputStoreForTest();
  let secondCalled = 0;
  const unsub1 = subscribeLiveScriptOutput(() => {
    throw new Error('broken consumer');
  });
  const unsub2 = subscribeLiveScriptOutput(() => {
    secondCalled += 1;
  });

  assert.doesNotThrow(() => {
    appendLiveScriptOutput({
      taskId: 'task-1',
      runRecordId: 'run-1',
      stream: 'stdout',
      seq: 1,
      chunk: 'ok\n',
      truncated: false,
      elapsedMs: 10,
    });
  });
  assert.equal(secondCalled, 1);

  unsub1();
  unsub2();
  resetLiveScriptOutputStoreForTest();
});
