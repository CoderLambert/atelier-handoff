/**
 * @file 验证编辑器文件读取单飞短 TTL 预读缓存的命中消费、并发合并、TTL 过期、容量淘汰与保存失效行为。
 * @implementation 使用可控时钟与延迟 Promise 测试 createFileReadPrefetchCache 的全部边界条件与错误隔离。
 * @updated 2026-12-28T14:00:00-08:00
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

test('invalidate drops cached entries and prefetch failures do not poison subsequent reads', async () => {
  let fetchCount = 0;
  const cache = createFileReadPrefetchCache(async (_projectId, path) => {
    fetchCount += 1;
    if (fetchCount === 1) throw new Error('transient network fail');
    return makeFile(path, `v${fetchCount}`);
  });

  // Prefetch error must be swallowed cleanly
  await cache.prefetch('p1', 'src/flaky.ts');
  assert.equal(fetchCount, 1);

  const recovered = await cache.readThrough('p1', 'src/flaky.ts');
  assert.equal(recovered.text, 'v2');
  assert.equal(fetchCount, 2);

  await cache.prefetch('p1', 'src/saved.ts');
  cache.invalidate('p1', 'src/saved.ts');
  const afterSave = await cache.readThrough('p1', 'src/saved.ts');
  assert.equal(afterSave.text, 'v4');
});
