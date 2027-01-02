/**
 * @file 验证 LspManager.getClientsForNavigation 能力感知调度：辅助 LSP 先就绪时不得短路阻塞主语言导航。
 * @implementation 通过 resolveSpawn 与 createStdioClient 模拟 tailwindcss（先行在 .css 上 ready，不支持 definition）与主语言（支持 definition）慢启动场景。
 * @updated 2026-12-23T07:56:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLspManager } from '../../server/modules/lsp/manager.js';
import type { LspBackendClient, LspServerAdapter } from '../../server/modules/lsp/types.js';

function makeClient(
  serverId: string,
  root: string,
  supportsDef: boolean,
  defPath?: string,
): LspBackendClient {
  return {
    serverId,
    backend: 'stdio',
    root,
    projectRoot: root,
    languageIds: ['typescript'],
    state: 'ready',
    supportsCapability: (cap) => cap === 'definition' && supportsDef,
    syncDocument: async () => undefined,
    notifySaved: async () => undefined,
    ensureFileOpened: async () => undefined,
    closeDocument: async () => undefined,
    getDiagnostics: () => [],
    waitForDiagnostics: async () => [],
    getDefinition: async () =>
      supportsDef && defPath
        ? [{ path: defPath, line: 1, column: 1, endLine: 1, endColumn: 1 }]
        : [],
    getReferences: async () => [],
    getHover: async () => null,
    getStatus: () => ({
      serverId,
      backend: 'stdio',
      languageIds: ['typescript'],
      root: '.',
      state: 'ready',
      errorCount: 0,
      warningCount: 0,
    }),
    dispose: async () => undefined,
  };
}

test('getDefinition waits for capable LSP when only an auxiliary non-definition server is ready', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-lsp-cap-gate-'));
  try {
    writeFileSync(join(dir, 'style.css'), '.a { color: red; }\n', 'utf-8');
    writeFileSync(join(dir, 'index.tsx'), 'export const x = 1;\n', 'utf-8');

    const auxClient = makeClient('aux-tailwind', dir, false);
    const primaryClient = makeClient('primary-ts', dir, true, 'target.tsx');

    let primarySpawns = 0;
    const auxAdapter: LspServerAdapter = {
      id: 'aux-tailwind',
      languageIds: ['css', 'typescriptreact'],
      extensions: ['.css', '.tsx'],
      resolveRoot: async () => dir,
      resolveSpawn: async () => ({
        serverId: 'aux-tailwind',
        backend: 'stdio',
        command: 'mock-aux',
        args: [],
        root: dir,
        languageIds: ['css', 'typescriptreact'],
      }),
    };
    const primaryAdapter: LspServerAdapter = {
      id: 'primary-ts',
      languageIds: ['typescriptreact'],
      extensions: ['.tsx'],
      resolveRoot: async () => dir,
      resolveSpawn: async () => ({
        serverId: 'primary-ts',
        backend: 'stdio',
        command: 'mock-primary',
        args: [],
        root: dir,
        languageIds: ['typescriptreact'],
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: () => dir,
      adapters: [auxAdapter, primaryAdapter],
      isServerEnabled: () => true,
      createStdioClient: async ({ spec }) => {
        if (spec.serverId === 'aux-tailwind') return auxClient;
        primarySpawns += 1;
        await new Promise((r) => setTimeout(r, 20));
        return primaryClient;
      },
    });

    // Warm up auxiliary server on style.css first so it is genuinely ready in manager.clients.
    await manager.getDiagnostics('proj-1', { path: 'style.css', waitMs: 50 });
    assert.equal(
      manager.getStatus('proj-1').servers.some((s) => s.serverId === 'aux-tailwind'),
      true,
    );
    assert.equal(primarySpawns, 0);

    // Call getDefinition on index.tsx: must NOT short-circuit to [aux-tailwind] and must wait for primary-ts.
    const locations = await manager.getDefinition('proj-1', 'index.tsx', 1, 14);
    assert.equal(primarySpawns, 1);
    assert.equal(locations.length, 1);
    assert.equal(locations[0]?.path, 'target.tsx');

    await manager.disposeAll();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
