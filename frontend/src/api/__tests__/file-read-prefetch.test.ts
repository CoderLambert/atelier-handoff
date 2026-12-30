/**
 * @file 验证编辑器文件读取单飞短 TTL 预读缓存的命中消费、并发合并、AbortSignal 响应、TTL 过期、容量淘汰与细粒度保存失效行为。
 * @implementation 使用可控时钟、AbortController 与延迟 Promise 测试 createFileReadPrefetchCache 的全部边界条件、abort 后 reject 隔离与不误伤无关在途预读。
 * @updated 2026-12-28T14:34:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReadProjectFileResponse } from '@shared/lsp';
import { createFileReadPrefetchCache } from '../file-read-prefetch';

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

test('readThrough honors AbortSignal before, during resolve, and during reject of an in-flight prefetch join', async () => {
  let fetchCount = 0;
  let resolveSlow!: (val: ReadProjectFileResponse) => void;
  let rejectFail!: (err: Error) => void;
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
        if (path === 'src/fail-after-abort.ts') {
          rejectFail = reject;
          return;
        }
        resolveSlow = resolve;
      }),
  );

  // 1. Mid-join abort followed by underlying resolve
  const prefetchPromise = cache.prefetch('p1', 'src/slow.ts');
  const ac = new AbortController();
  const joinedRead = cache.readThrough('p1', 'src/slow.ts', ac.signal);
  assert.equal(fetchCount, 1);

  ac.abort(new DOMException('Tab switched', 'AbortError'));
  await assert.rejects(
    joinedRead,
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );
  resolveSlow(makeFile('src/slow.ts', 'late'));
  await prefetchPromise;

  // 2. Mid-join abort followed by underlying reject (no unhandled rejection)
  const failingPrefetch = cache.prefetch('p1', 'src/fail-after-abort.ts');
  const ac2 = new AbortController();
  const joinedFailRead = cache.readThrough('p1', 'src/fail-after-abort.ts', ac2.signal);
  ac2.abort(new DOMException('Cancelled', 'AbortError'));
  await assert.rejects(
    joinedFailRead,
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );
  rejectFail(new Error('network reset after abort'));
  await failingPrefetch;

  // 3. Already-aborted signal bypasses cache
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

test('invalidate is scoped to target key/project without dropping unrelated in-flight prefetches', async () => {
  let fetchCount = 0;
  const resolvers = new Map<string, (val: ReadProjectFileResponse) => void>();
  const cache = createFileReadPrefetchCache(async (projectId, path) => {
    fetchCount += 1;
    if (path === 'src/flaky.ts' && fetchCount === 1) throw new Error('transient network fail');
    if (path === 'src/race-a.ts' && fetchCount === 3) {
      return new Promise<ReadProjectFileResponse>((resolve) => {
        resolvers.set('race-a', resolve);
      });
    }
    if (path === 'src/race-b.ts' && fetchCount === 4) {
      return new Promise<ReadProjectFileResponse>((resolve) => {
        resolvers.set('race-b', resolve);
      });
    }
    return makeFile(path, `${projectId}:v${fetchCount}`);
  });

  // 1. Prefetch error must be swallowed cleanly
  await cache.prefetch('p1', 'src/flaky.ts');
  const recovered = await cache.readThrough('p1', 'src/flaky.ts');
  assert.equal(recovered.text, 'p1:v2');

  // 2. Invalidating race-a must NOT drop unrelated in-flight race-b
  const pA = cache.prefetch('p1', 'src/race-a.ts');
  const pB = cache.prefetch('p1', 'src/race-b.ts');
  cache.invalidate('p1', 'src/race-a.ts');

  resolvers.get('race-a')?.(makeFile('src/race-a.ts', 'stale-a'));
  resolvers.get('race-b')?.(makeFile('src/race-b.ts', 'fresh-b'));
  await Promise.all([pA, pB]);

  const bHit = await cache.readThrough('p1', 'src/race-b.ts');
  assert.equal(bHit.text, 'fresh-b', 'unrelated in-flight prefetch must still populate cache');
  assert.equal(fetchCount, 4);

  const aMiss = await cache.readThrough('p1', 'src/race-a.ts');
  assert.equal(aMiss.text, 'p1:v5', 'invalidated in-flight prefetch must not populate cache');

  // 3. Project-wide invalidate clears only target project
  await cache.prefetch('p1', 'src/p1.ts');
  await cache.prefetch('p2', 'src/p2.ts');
  cache.invalidate('p1');

  const p2Hit = await cache.readThrough('p2', 'src/p2.ts');
  assert.equal(p2Hit.text, 'p2:v7', 'other project cache entry must remain intact');

  const p1Miss = await cache.readThrough('p1', 'src/p1.ts');
  assert.equal(p1Miss.text, 'p1:v8', 'invalidated project entry must refetch');
});
