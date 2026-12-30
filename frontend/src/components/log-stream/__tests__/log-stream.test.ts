/**
 * @file 验证前端实时日志流 ANSI/回车覆写解析器与外部增量缓冲区 Store 的引用稳定性及异常隔离。
 * @implementation 覆盖 \r 进度条折叠、16 色与 256/真彩色控制序列过滤、错误行识别，以及 useSyncExternalStore 快照恒等性与订阅者抛错隔离。
 * @updated 2026-12-26T12:42:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isErrorLikeLine,
  normalizeCarriageReturns,
  parseAnsiSegments,
  parseLogTextLines,
} from '../ansi-parser';
import {
  getLogStreamBufferSnapshot,
  notifyLogStreamSseReconnected,
  publishLogStreamUpdatedEvent,
  resetLogStreamBuffersForTest,
  subscribeLogStreamBuffer,
} from '@/use-query/log-streams';
import { HOST_UI_COMPONENTS } from '@/app/plugins/host-sdk/ui-primitives';

test('HOST_UI_COMPONENTS freezes and exposes LogStreamViewer to Tier 2 plugins', () => {
  assert.equal(Object.isFrozen(HOST_UI_COMPONENTS), true);
  assert.equal(typeof HOST_UI_COMPONENTS.LogStreamViewer, 'function');
});

test('normalizeCarriageReturns folds in-line progress overwrites and CRLF cleanly', () => {
  const raw = 'first line\r\nDownloading 10%\rDownloading 55%\rDownloading 100%\ndone\n';
  assert.deepEqual(normalizeCarriageReturns(raw), ['first line', 'Downloading 100%', 'done']);
});

test('parseAnsiSegments maps SGR colors to semantic tones and strips non-SGR escapes', () => {
  const line =
    '\x1b[2K\x1b[1;32m✔ PASS\x1b[0m \x1b[90m(12ms)\x1b[0m \x1b[38;2;255;0;0m\x1b[31mFAIL\x1b[0m';
  const parsed = parseAnsiSegments(line);
  assert.equal(parsed.plainText, '✔ PASS (12ms) FAIL');
  assert.equal(parsed.segments[0]?.tone, 'success');
  assert.equal(parsed.segments[0]?.bold, true);
  assert.equal(parsed.segments[2]?.tone, 'muted');
  const failSeg = parsed.segments.find((s) => s.text === 'FAIL');
  assert.equal(failSeg?.tone, 'error');
});

test('parseLogTextLines and isErrorLikeLine flag test/command failures accurately', () => {
  assert.equal(isErrorLikeLine('✔ all tests passed'), false);
  assert.equal(isErrorLikeLine('✖ deletion preview timed out'), true);
  assert.equal(isErrorLikeLine('[exit=1 duration=320ms]'), true);
  assert.equal(isErrorLikeLine('[exit=0 duration=120ms]'), false);

  const lines = parseLogTextLines('✔ ok\n✖ broken\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0]?.isErrorLike, false);
  assert.equal(lines[1]?.isErrorLike, true);
});

test('LogStream external buffer store maintains stable snapshot references and isolates subscriber exceptions', () => {
  resetLogStreamBuffersForTest();
  try {
    const snapA = getLogStreamBufferSnapshot('ls_teststream001');
    const snapB = getLogStreamBufferSnapshot('ls_teststream001');
    assert.equal(snapA, snapB);

    let healthyNotified = 0;
    const unsubBad = subscribeLogStreamBuffer('ls_teststream001', () => {
      throw new Error('simulated subscriber crash');
    });
    const unsubGood = subscribeLogStreamBuffer('ls_teststream001', () => {
      healthyNotified += 1;
    });

    publishLogStreamUpdatedEvent({
      streamId: 'ls_teststream001',
      scopeKind: 'branch-task-verify',
      scopeId: 'wave-1:task-1',
      status: 'running',
      activeStepIndex: 1,
      totalChars: 128,
      updatedAt: '2026-12-26T12:40:00Z',
    });

    assert.equal(healthyNotified, 1);
    const updatedSnap = getLogStreamBufferSnapshot('ls_teststream001');
    assert.notEqual(updatedSnap, snapA);
    assert.equal(updatedSnap.knownTotalChars, 128);
    assert.equal(updatedSnap, getLogStreamBufferSnapshot('ls_teststream001'));

    notifyLogStreamSseReconnected();
    assert.equal(healthyNotified, 2);
    assert.equal(getLogStreamBufferSnapshot('ls_teststream001').reconnectEpoch, 1);

    unsubBad();
    unsubGood();
  } finally {
    resetLogStreamBuffersForTest();
  }
});
