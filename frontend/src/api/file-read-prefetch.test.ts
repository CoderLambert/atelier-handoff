/**
 * @file 验证编辑器文件读取单飞短 TTL 预读缓存的命中消费、并发合并、AbortSignal 响应、TTL 过期、容量淘汰与保存失效行为。
 * @implementation 使用可控时钟、AbortController 与延迟 Promise 测试 createFileReadPrefetchCache 的全部边界条件与错误隔离。
 * @updated 2026-12-28T14:12:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReadProjectFileResponse } from '@shared/lsp';
import { createFileReadPrefetchCache } from './file-read-prefetch';

function makeFile(path: string, text: string, mtimeMs = 1000): ReadProjectFileResponse {
  return {
    path,
    text,
    mtimeMs,
    byteSize: new TextEncoder().encode(text).byteLength,
  };
}

test('prefetch warms cache for one-shot readThrough and next readThrough fetches fresh', async () => {
  let fetchCount = 0;
  const cache = createFileReadPrefetchCache(async (_projectId, path) => {
    fetchCount += 1;
    return makeFile(path, `v${fetchCount}`);
  });

  await cache.prefetch('p1', 'src/a.ts');
  assert.equal(fetchCount, 1);

  const first = await cache.readThrough('p1', 'src/a.ts');
  assert.equal(first.text, 'v1');
  assert.equal(fetchCount, 1, 'first readThrough must consume prefetched entry');

  const second = await cache.readThrough('p1', 'src/a.ts');
  assert.equal(second.text, 'v2');
  assert.equal(fetchCount, 2, 'second readThrough must fetch fresh after one-shot consumption');
});

test('readThrough joins an in-flight prefetch without issuing a duplicate fetch', async () => {
  let fetchCount = 0;
  let resolveFetch!: (val: ReadProjectFileResponse) => void;
  const cache = createFileReadPrefetchCache(
    (_projectId, _path) =>
      new Promise<ReadProjectFileResponse>((resolve) => {
        fetchCount += 1;
        resolveFetch = resolve;
      }),
  );

  const prefetchPromise = cache.prefetch('p1', 'src/in-flight.ts');
  const readPromise = cache.readThrough('p1', 'src/in-flight.ts');
  assert.equal(fetchCount, 1, 'must deduplicate concurrent prefetch and readThrough');

  resolveFetch(makeFile('src/in-flight.ts', 'joined content'));
  await prefetchPromise;
  const res = await readPromise;
  assert.equal(res.text, 'joined content');
});

test('readThrough honors AbortSignal both before and during an in-flight prefetch join', async () => {
  let fetchCount = 0;
  let resolveFetch!: (val: ReadProjectFileResponse) => void;
  const cache = createFileReadPrefetchCache(
    (_projectId, path, signal) =>
      new Promise<ReadProjectFileResponse>((resolve, reject) => {
        fetchCount += 1;
        if (signal?.aborted) {
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        if (path === 'src/cached.ts') {
          resolve(makeFile(path, 'cached'));
          return;
        }
        resolveFetch = resolve;
      }),
  );

  // 1. Mid-join abort: caller rejects immediately without blocking on slow prefetch
  const prefetchPromise = cache.prefetch('p1', 'src/slow.ts');
  const ac = new AbortController();
  const joinedRead = cache.readThrough('p1', 'src/slow.ts', ac.signal);
  assert.equal(fetchCount, 1);

  ac.abort(new DOMException('Tab switched', 'AbortError'));
  await assert.rejects(
    joinedRead,
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );

  // Underlying prefetch settling afterwards does not throw unhandled errors
  resolveFetch(makeFile('src/slow.ts', 'late'));
  await prefetchPromise;

  // 2. Already-aborted signal bypasses cache
  await cache.prefetch('p1', 'src/cached.ts');
  const alreadyAborted = new AbortController();
  alreadyAborted.abort(new DOMException('Pre-aborted', 'AbortError'));
  await assert.rejects(
    cache.readThrough('p1', 'src/cached.ts', alreadyAborted.signal),
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );
});

test('expired prefetch entries are discarded and refetched', async () => {
  let now = 10_000;
  let fetchCount = 0;
  const cache = createFileReadPrefetchCache(
    async (_projectId, path) => {
      fetchCount += 1;
      return makeFile(path, `v${fetchCount}`);
    },
    { ttlMs: 5_000, now: () => now },
  );

  await cache.prefetch('p1', 'src/ttl.ts');
  now += 5_001;

  const res = await cache.readThrough('p1', 'src/ttl.ts');
  assert.equal(res.text, 'v2');
  assert.equal(fetchCount, 2);
});

test('cache enforces maxEntries and maxTotalBytes bounds and skips oversized files', async () => {
  let fetchCount = 0;
  const cache = createFileReadPrefetchCache(
    async (_projectId, path) => {
      fetchCount += 1;
      if (path === 'big.ts') return makeFile(path, 'x'.repeat(200));
      return makeFile(path, 'a'.repeat(40));
    },
    { maxEntries: 2, maxTotalBytes: 100 },
  );

  await cache.prefetch('p1', 'f1.ts');
  await cache.prefetch('p1', 'f2.ts');
  await cache.prefetch('p1', 'f3.ts'); // evicts f1.ts
  await cache.prefetch('p1', 'big.ts'); // > maxTotalBytes, not cached
  assert.equal(fetchCount, 4);

  // f2 and f3 should hit cache; f1 and big should refetch
  await cache.readThrough('p1', 'f2.ts');
  await cache.readThrough('p1', 'f3.ts');
  assert.equal(fetchCount, 4);

  await cache.readThrough('p1', 'f1.ts');
  await cache.readThrough('p1', 'big.ts');
  assert.equal(fetchCount, 6);
});

test('invalidate drops cached, in-flight, and project-wide entries without poisoning subsequent reads', async () => {
  let fetchCount = 0;
  let resolveInflight!: (val: ReadProjectFileResponse) => void;
  const cache = createFileReadPrefetchCache(async (projectId, path) => {
    fetchCount += 1;
    if (path === 'src/flaky.ts' && fetchCount === 1) throw new Error('transient network fail');
    if (path === 'src/race.ts' && fetchCount === 3) {
      return new Promise<ReadProjectFileResponse>((resolve) => {
        resolveInflight = resolve;
      });
    }
    return makeFile(path, `${projectId}:v${fetchCount}`);
  });

  // 1. Prefetch error must be swallowed cleanly
  await cache.prefetch('p1', 'src/flaky.ts');
  assert.equal(fetchCount, 1);

  const recovered = await cache.readThrough('p1', 'src/flaky.ts');
  assert.equal(recovered.text, 'p1:v2');
  assert.equal(fetchCount, 2);

  // 2. Mid-flight invalidate prevents stale prefetch from writing back into cache
  const inflightPrefetch = cache.prefetch('p1', 'src/race.ts');
  cache.invalidate('p1', 'src/race.ts');
  resolveInflight(makeFile('src/race.ts', 'stale-pre-save'));
  await inflightPrefetch;

  const afterRace = await cache.readThrough('p1', 'src/race.ts');
  assert.equal(afterRace.text, 'p1:v4', 'invalidated in-flight prefetch must not populate cache');

  // 3. Project-wide invalidate clears only target project
  await cache.prefetch('p1', 'src/p1.ts');
  await cache.prefetch('p2', 'src/p2.ts');
  cache.invalidate('p1');

  const p2Hit = await cache.readThrough('p2', 'src/p2.ts');
  assert.equal(p2Hit.text, 'p2:v6', 'other project cache entry must remain intact');

  const p1Miss = await cache.readThrough('p1', 'src/p1.ts');
  assert.equal(p1Miss.text, 'p1:v7', 'invalidated project entry must refetch');
});
