/**
 * @file 验证 shared/utils/async.ts 的可中断睡眠、SSE 帧解析与非 AbortError 告警行为。
 * @implementation 覆盖立即中止、睡眠中提前中止、LF/CRLF SSE 块切分与多行 data 提取、AbortError 静默与异常日志上报。
 * @updated 2026-12-29T04:53:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSseData,
  ignoreAbortError,
  isAbortError,
  parseSseBlocks,
  sleepAbortable,
} from './async.js';

test('sleepAbortable resolves immediately when signal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  const started = Date.now();
  await sleepAbortable(5_000, controller.signal);
  assert.ok(Date.now() - started < 200);
});

test('sleepAbortable resolves early when aborted mid-sleep', async () => {
  const controller = new AbortController();
  const started = Date.now();
  setTimeout(() => controller.abort(), 15);
  await sleepAbortable(5_000, controller.signal);
  assert.ok(Date.now() - started < 500);
});

test('parseSseBlocks and extractSseData support both LF and CRLF framing with remainder', () => {
  const lf = parseSseBlocks('data: {"id":1}\n\n: heartbeat\n\ndata: partial');
  assert.deepEqual(lf.blocks, ['data: {"id":1}', ': heartbeat']);
  assert.equal(lf.remainder, 'data: partial');
  assert.equal(extractSseData(lf.blocks[0]!), '{"id":1}');
  assert.equal(extractSseData(lf.blocks[1]!), undefined);

  const crlf = parseSseBlocks('event: msg\r\ndata: line1\r\ndata: line2\r\n\r\ndata: tail');
  assert.deepEqual(crlf.blocks, ['event: msg\r\ndata: line1\r\ndata: line2']);
  assert.equal(crlf.remainder, 'data: tail');
  assert.equal(extractSseData(crlf.blocks[0]!), 'line1\nline2');
  assert.equal(extractSseData('data:  indented '), ' indented ');
  assert.equal(extractSseData('data:no-space'), 'no-space');
});

test('ignoreAbortError suppresses AbortError/aborted/disposed and logs real failures', () => {
  const recorded: Array<{ message: string; error: unknown }> = [];
  const warn = (message: string, error: unknown) => recorded.push({ message, error });

  const abortErr = new Error('aborted');
  abortErr.name = 'AbortError';
  assert.equal(isAbortError(abortErr), true);

  ignoreAbortError('[test] op', abortErr, { warn });
  const controller = new AbortController();
  controller.abort();
  ignoreAbortError('[test] op', new Error('network'), { signal: controller.signal, warn });
  ignoreAbortError('[test] op', new Error('network'), { disposed: true, warn });
  assert.equal(recorded.length, 0);

  const realErr = new Error('boom');
  ignoreAbortError('[test] op', realErr, { warn });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0]?.message, '[test] op failed:');
  assert.equal(recorded[0]?.error, realErr);
});
