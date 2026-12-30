/**
 * @file 验证 AST 替换后同步已打开干净标签页时正确刷新 mtimeMs 与 fileSize，避免后续保存触发误报外部修改冲突。
 * @implementation 覆盖正常同步（fs.stat + fs.readFile 并行读取）、脏标签跳过及 TOCTOU 竞态保护。
 * @updated 2026-12-27T21:20:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as runner from './search-engine-runner.js';

test('syncCleanOpenTabsAfterAstReplace fetches fs.stat mtimeMs alongside fs.readFile and passes it to markLoaded', async () => {
  const syncFn = (runner as Record<string, unknown>).syncCleanOpenTabsAfterAstReplace as
    | ((params: {
        changedPaths: readonly string[];
        projectId: string;
        callWorker: <T>(
          method: string,
          payload: Record<string, unknown>,
          opts: { projectId: string },
        ) => Promise<T>;
        getLiveEditorTabs: () => {
          state: { tabs: ReadonlyArray<{ path: string; isDirty: boolean; mtimeMs?: number }> };
          markLoaded: (
            path: string,
            content: string,
            options?: { mtimeMs?: number; fileSize?: number; forceReload?: boolean },
          ) => void;
        };
      }) => Promise<void>)
    | undefined;

  assert.equal(typeof syncFn, 'function', 'syncCleanOpenTabsAfterAstReplace must be exported');

  const workerCalls: Array<{ method: string; path: string }> = [];
  const loadedCalls: Array<{
    path: string;
    content: string;
    options?: { mtimeMs?: number; fileSize?: number; forceReload?: boolean };
  }> = [];

  await syncFn!({
    changedPaths: ['src/extension-json.mts', 'src/dirty.mts'],
    projectId: 'proj-1',
    callWorker: async <T>(method: string, payload: Record<string, unknown>) => {
      const p = String(payload.path ?? '');
      workerCalls.push({ method, path: p });
      if (method === 'fs.stat') {
        return { path: p, mtimeMs: 1735362000123, size: 42 } as T;
      }
      if (method === 'fs.readFile') {
        return { path: p, content: 'export const updated = true;\n' } as T;
      }
      throw new Error(`Unexpected worker call: ${method}`);
    },
    getLiveEditorTabs: () => ({
      state: {
        tabs: [
          { path: 'src/extension-json.mts', isDirty: false, mtimeMs: 1735361000000 },
          { path: 'src/dirty.mts', isDirty: true, mtimeMs: 1735361000000 },
        ],
      },
      markLoaded: (path, content, options) => {
        loadedCalls.push({ path, content, options });
      },
    }),
  });

  // Clean tab must call BOTH fs.stat and fs.readFile; dirty tab must be untouched
  assert.deepEqual(workerCalls.map((c) => `${c.method}:${c.path}`).sort(), [
    'fs.readFile:src/extension-json.mts',
    'fs.stat:src/extension-json.mts',
  ]);
  assert.equal(loadedCalls.length, 1);
  assert.equal(loadedCalls[0]?.path, 'src/extension-json.mts');
  assert.equal(loadedCalls[0]?.content, 'export const updated = true;\n');
  assert.equal(loadedCalls[0]?.options?.mtimeMs, 1735362000123);
  assert.equal(loadedCalls[0]?.options?.fileSize, 42);
  assert.equal(loadedCalls[0]?.options?.forceReload, true);
});

test('syncCleanOpenTabsAfterAstReplace skips tab that turns dirty mid-flight and handles fs.stat failure gracefully', async () => {
  let dirtyNow = false;
  const loadedCalls: Array<{
    path: string;
    content: string;
    options?: { mtimeMs?: number; fileSize?: number; forceReload?: boolean };
  }> = [];

  await runner.syncCleanOpenTabsAfterAstReplace({
    changedPaths: ['src/raced.ts', 'src/stat-fail.ts'],
    projectId: 'proj-1',
    callWorker: async <T>(method: string, payload: Record<string, unknown>) => {
      const p = String(payload.path ?? '');
      if (p === 'src/raced.ts' && method === 'fs.readFile') {
        dirtyNow = true;
        return { path: p, content: 'raced' } as T;
      }
      if (p === 'src/stat-fail.ts' && method === 'fs.stat') {
        throw new Error('stat unavailable');
      }
      if (method === 'fs.readFile') return { path: p, content: '中文内容' } as T;
      return { path: p, mtimeMs: 123, size: 5 } as T;
    },
    getLiveEditorTabs: () => ({
      state: {
        tabs: [
          { path: 'src/raced.ts', isDirty: dirtyNow, mtimeMs: 100 },
          { path: 'src/stat-fail.ts', isDirty: false, mtimeMs: 100 },
        ] as never,
      } as never,
      markLoaded: (path, content, options) => {
        loadedCalls.push({ path, content, options });
      },
    }),
  });

  assert.equal(loadedCalls.length, 1);
  assert.equal(loadedCalls[0]?.path, 'src/stat-fail.ts');
  assert.equal(loadedCalls[0]?.options?.mtimeMs, undefined);
  assert.equal(loadedCalls[0]?.options?.fileSize, undefined);
});

test('syncTextareaHeight clamps height to MAX_SEARCH_TEXTAREA_HEIGHT without ReferenceError', async () => {
  const { MAX_SEARCH_TEXTAREA_HEIGHT, syncTextareaHeight } =
    await import('./SearchInputControls.js');
  assert.equal(MAX_SEARCH_TEXTAREA_HEIGHT, 96);
  const fakeEl = { style: { height: '' }, scrollHeight: 180 } as unknown as HTMLTextAreaElement;
  syncTextareaHeight(fakeEl);
  assert.equal(fakeEl.style.height, '96px');
});

test('runEngineReplace with singleMatch and empty livePaths returns astReplaceConflict without calling replaceAstWorkspace', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    requestedUrls.push(url);
    if (url.includes('/ast-rules/replace')) {
      throw new Error('replaceAstWorkspace must not be called when livePaths is empty');
    }
    return new Response(
      JSON.stringify({
        matches: [],
        truncated: false,
        filesMatched: 0,
        durationMs: 1,
        language: 'typescript',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const out = await runner.runEngineReplace({
      engine: 'ast',
      projectId: 'proj-1',
      query: 'foo($A)',
      replaceQuery: 'bar($A)',
      showReplace: true,
      astDeleteMatch: false,
      astLanguage: 'typescript',
      caseSensitive: false,
      wholeWord: false,
      useRegex: false,
      includePattern: '',
      excludePattern: '',
      livePaths: [],
      liveSkip: new Set<string>(),
      singleMatch: {
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 8,
        expectedText: 'foo(1)',
      },
      sdk: {
        worker: {
          call: async () => {
            throw new Error('worker.call should not be invoked for AST engine');
          },
        },
      } as never,
      getLiveEditorTabs: () =>
        ({
          state: { tabs: [] },
          markLoaded: () => {},
        }) as never,
      t: (key: string) => key,
    });

    assert.equal(out.summaryMessage, 'search.astReplaceConflict');
    assert.equal(out.toastTone, 'warning');
    assert.equal(out.toastDurationMs, 3200);
    assert.equal(
      requestedUrls.some((u) => u.includes('/ast-rules/replace')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
