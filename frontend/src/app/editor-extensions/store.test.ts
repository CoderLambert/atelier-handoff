/**
 * @file 覆盖 EditorExtensionsClientStore 的 generation 竞态保护与非 abort 错误告警。
 * @implementation 通过模拟乱序 resolve 的 globalThis.fetch 验证旧请求不会覆盖 publishEditorExtensionsSnapshot 写入的新快照。
 * @updated 2026-12-27T03:25:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import {
  getCachedEditorExtensionsSnapshot,
  publishEditorExtensionsSnapshot,
  refreshEditorExtensionsSnapshot,
  subscribeEditorExtensionsSnapshot,
} from './store';

function makeSnapshot(projectId: string | null, updatedAt: string): EditorExtensionsSnapshot {
  return {
    projectId,
    updatedAt,
    items: [],
  };
}

test('EditorExtensionsClientStore ignores stale inflight response after newer publish', async () => {
  const originalFetch = globalThis.fetch;
  let resolveFetch: ((res: Response) => void) | undefined;
  const projectId = 'proj-race-test-1';

  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    })) as typeof fetch;

  const received: string[] = [];
  const unsubscribe = subscribeEditorExtensionsSnapshot(projectId, (snap) => {
    received.push(snap.updatedAt);
  });

  try {
    const refreshPromise = refreshEditorExtensionsSnapshot(projectId);
    assert.ok(resolveFetch, 'fetch should be started');

    const newer = makeSnapshot(projectId, '2026-12-27T03:25:02.000Z');
    publishEditorExtensionsSnapshot(projectId, newer);
    assert.equal(
      getCachedEditorExtensionsSnapshot(projectId)?.updatedAt,
      '2026-12-27T03:25:02.000Z',
    );

    const stale = makeSnapshot(projectId, '2026-12-27T03:25:01.000Z');
    resolveFetch(
      new Response(JSON.stringify(stale), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await refreshPromise;
    assert.equal(result?.updatedAt, '2026-12-27T03:25:02.000Z');
    assert.equal(
      getCachedEditorExtensionsSnapshot(projectId)?.updatedAt,
      '2026-12-27T03:25:02.000Z',
    );
    assert.deepEqual(received, ['2026-12-27T03:25:02.000Z']);
  } finally {
    unsubscribe();
    globalThis.fetch = originalFetch;
  }
});

test('EditorExtensionsClientStore warns on non-abort refresh failures', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const warnings: unknown[][] = [];

  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  globalThis.fetch = (async () => {
    throw new Error('network boom');
  }) as typeof fetch;

  try {
    const result = await refreshEditorExtensionsSnapshot('proj-warn-test-1');
    assert.equal(result, null);
    assert.equal(warnings.length, 1);
  } finally {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  }
});
