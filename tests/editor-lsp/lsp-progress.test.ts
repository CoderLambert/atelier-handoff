/**
 * @file LSP 启动、索引构建与慢查询进度通知单测。
 * @implementation 验证 LspManager 三层进度信号（生命周期 starting、$/progress 透传与 activeProgress 快照、慢查询降级提示及销毁清理）。
 * @updated 2026-12-23T08:40:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { LspLocation, LspProgressEvent } from '../../shared/lsp/index.js';
import { createLspManager } from '../../server/modules/lsp/manager.js';
import type { LspBackendClient, LspServerAdapter } from '../../server/modules/lsp/types.js';

function createTempProject(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'atelier-lsp-progress-'));
  writeFileSync(join(root, 'index.ts'), 'export const answer = 42;\n', 'utf-8');
  return {
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function createFakeAdapter(id = 'typescript'): LspServerAdapter {
  return {
    id,
    extensions: ['.ts'],
    languageIds: ['typescript'],
    async resolveRoot(_filePath, projectRoot) {
      return projectRoot;
    },
    async resolveSpawn(nearestRoot) {
      return {
        serverId: id,
        backend: 'stdio',
        command: 'fake-lsp',
        args: [],
        root: nearestRoot,
        languageIds: ['typescript'],
      };
    },
  };
}

function createFakeClient(
  serverId: string,
  root: string,
  projectRoot: string,
  getReferencesImpl?: () => Promise<readonly LspLocation[]>,
): LspBackendClient {
  return {
    serverId,
    backend: 'stdio',
    root,
    projectRoot,
    languageIds: ['typescript'],
    state: 'ready',
    getStatus: () => ({
      serverId,
      backend: 'stdio',
      languageIds: ['typescript'],
      root: '.',
      state: 'ready',
      errorCount: 0,
      warningCount: 0,
    }),
    supportsCapability: () => true,
    getDiagnostics: () => [],
    waitForDiagnostics: async () => [],
    ensureFileOpened: async () => undefined,
    syncDocument: async () => undefined,
    notifySaved: async () => undefined,
    closeDocument: async () => undefined,
    getDefinition: async () => [],
    getReferences: getReferencesImpl ?? (async () => []),
    getHover: async () => null,
    dispose: async () => undefined,
  };
}

describe('LSP progress reporting', () => {
  it('emits starting lifecycle progress and exposes activeProgress snapshot during indexing', async () => {
    const { root, cleanup } = createTempProject();
    const events: LspProgressEvent[] = [];
    let clientOnProgress: ((event: LspProgressEvent) => void) | undefined;

    try {
      const manager = createLspManager({
        resolveProjectRoot: (pid) => (pid === 'proj-1' ? root : null),
        adapters: [createFakeAdapter('typescript')],
        emitProgress: (ev) => events.push(ev),
        createStdioClient: async (opts) => {
          clientOnProgress = opts.onProgress;
          return createFakeClient(opts.spec.serverId, opts.spec.root, opts.projectRoot);
        },
      });

      await manager.syncDocument('proj-1', 'index.ts', 'export const answer = 42;\n', 1);

      const startingEvents = events.filter((e) => e.kind === 'starting');
      assert.equal(startingEvents.length, 2);
      assert.equal(startingEvents[0]?.phase, 'begin');
      assert.equal(startingEvents[1]?.phase, 'end');

      assert.ok(clientOnProgress, 'onProgress should be passed to stdioFactory');
      clientOnProgress!({
        projectId: 'proj-1',
        serverId: 'typescript',
        token: 'tok-1',
        phase: 'begin',
        kind: 'indexing',
        title: 'Initializing JS/TS language features',
        percentage: 10,
      });
      clientOnProgress!({
        projectId: 'proj-1',
        serverId: 'typescript',
        token: 'tok-1',
        phase: 'report',
        kind: 'indexing',
        title: 'Initializing JS/TS language features',
        message: 'Loading tsconfig.json',
        percentage: 60,
      });

      const midStatus = manager.getStatus('proj-1');
      assert.equal(midStatus.activeProgress?.length, 1);
      assert.equal(midStatus.activeProgress?.[0]?.percentage, 60);
      assert.equal(midStatus.activeProgress?.[0]?.message, 'Loading tsconfig.json');

      clientOnProgress!({
        projectId: 'proj-1',
        serverId: 'typescript',
        token: 'tok-1',
        phase: 'end',
        kind: 'indexing',
        title: 'Initializing JS/TS language features',
      });
      const doneStatus = manager.getStatus('proj-1');
      assert.equal(doneStatus.activeProgress, undefined);

      await manager.disposeAll();
    } finally {
      cleanup();
    }
  });

  it('emits querying fallback progress only when getReferences exceeds slowQueryProgressDelayMs', async () => {
    const { root, cleanup } = createTempProject();
    const events: LspProgressEvent[] = [];
    let delayMs = 0;

    try {
      const manager = createLspManager({
        resolveProjectRoot: (pid) => (pid === 'proj-1' ? root : null),
        adapters: [createFakeAdapter('typescript')],
        emitProgress: (ev) => events.push(ev),
        slowQueryProgressDelayMs: 40,
        createStdioClient: async (opts) =>
          createFakeClient(opts.spec.serverId, opts.spec.root, opts.projectRoot, async () => {
            if (delayMs > 0) {
              await new Promise((r) => setTimeout(r, delayMs));
            }
            return [{ path: 'index.ts', line: 1, column: 14, endLine: 1, endColumn: 20 }];
          }),
      });

      delayMs = 0;
      const fastRes = await manager.getReferences('proj-1', 'index.ts', 1, 14, true);
      assert.equal(fastRes.length, 1);
      assert.equal(events.filter((e) => e.kind === 'querying').length, 0);

      delayMs = 80;
      const slowRes = await manager.getReferences('proj-1', 'index.ts', 1, 14, true);
      assert.equal(slowRes.length, 1);
      const queryEvents = events.filter((e) => e.kind === 'querying');
      assert.equal(queryEvents.length, 2);
      assert.equal(queryEvents[0]?.phase, 'begin');
      assert.equal(queryEvents[1]?.phase, 'end');
      assert.equal(manager.getStatus('proj-1').activeProgress, undefined);

      await manager.disposeAll();
    } finally {
      cleanup();
    }
  });
});
