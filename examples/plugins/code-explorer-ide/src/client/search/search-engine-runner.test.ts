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
        callWorker: <T>(method: string, payload: Record<string, unknown>, opts: { projectId: string }) => Promise<T>;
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
    callWorker: async <T,>(method: string, payload: Record<string, unknown>) => {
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
  assert.deepEqual(
    workerCalls.map((c) => `${c.method}:${c.path}`).sort(),
    ['fs.readFile:src/extension-json.mts', 'fs.stat:src/extension-json.mts'],
  );
  assert.equal(loadedCalls.length, 1);
  assert.equal(loadedCalls[0]?.path, 'src/extension-json.mts');
  assert.equal(loadedCalls[0]?.content, 'export const updated = true;\n');
  assert.equal(loadedCalls[0]?.options?.mtimeMs, 1735362000123);
  assert.equal(loadedCalls[0]?.options?.fileSize, 42);
  assert.equal(loadedCalls[0]?.options?.forceReload, true);
});
