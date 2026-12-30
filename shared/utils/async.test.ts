/**
 * @file 验证 shared/utils/async.ts 的可中断睡眠、SSE 帧解析、p-catch-if 条件捕获与资源释放行为。
 * @implementation 覆盖立即中止、睡眠中提前中止、LF/CRLF SSE 块切分与单空格 data 提取、ENOENT/ENOTDIR 精准捕获与非预期异常透传、静默取消流、队列保活及 AbortError 告警控制。
 * @updated 2026-12-29T07:37:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cancelQuietly,
  closeQuietly,
  catchIfErrorCode,
  catchMissingFile,
  extractSseData,
  hasErrorCode,
  ignoreAbortError,
  isAbortError,
  isMissingFileError,
  parseSseBlocks,
  settleForQueue,
  sleepAbortable,
} from './async.js';

function errnoError(code: string, message = code): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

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

test('catchMissingFile handles ENOENT/ENOTDIR and rethrows unexpected errors', async () => {
  assert.equal(isMissingFileError(errnoError('ENOENT')), true);
  assert.equal(isMissingFileError(errnoError('ENOTDIR')), true);
  assert.equal(isMissingFileError(errnoError('EACCES')), false);
  assert.equal(isMissingFileError(new TypeError('bad path')), false);

  const missing = await Promise.reject(errnoError('ENOENT')).catch(catchMissingFile(null));
  assert.equal(missing, null);

  const notDir = await Promise.reject(errnoError('ENOTDIR')).catch(catchMissingFile(undefined));
  assert.equal(notDir, undefined);

  await assert.rejects(
    () => Promise.reject(errnoError('EACCES', 'denied')).catch(catchMissingFile(null)),
    /denied/,
  );
  await assert.rejects(
    () => Promise.reject(new TypeError('invalid')).catch(catchMissingFile(null)),
    /invalid/,
  );
});

test('catchIfErrorCode matches explicit error codes and rethrows others', async () => {
  assert.equal(hasErrorCode(errnoError('EBUSY'), 'EBUSY', 'EPERM'), true);
  const handled = await Promise.reject(errnoError('EBUSY')).catch(
    catchIfErrorCode(['EBUSY', 'EPERM'], (error) => `ignored:${error.message}`),
  );
  assert.equal(handled, 'ignored:EBUSY');

  await assert.rejects(
    () => Promise.reject(errnoError('EIO', 'disk')).catch(catchIfErrorCode('EBUSY', null)),
    /disk/,
  );
});

test('cancelQuietly and settleForQueue swallow cancellations without leaking rejections', async () => {
  await cancelQuietly(null);
  await cancelQuietly(undefined);
  await cancelQuietly({ cancel: () => Promise.reject(new Error('already closed')) });

  await closeQuietly(null);
  await closeQuietly(undefined);
  await closeQuietly({ close: () => Promise.reject(new Error('already closed')) });

  await settleForQueue(Promise.resolve(42));
  await settleForQueue(Promise.reject(new Error('queue step failed')));
});
