/**
 * @file 验证 LSP Hover Quick Fix 性能与缓存路由不变量（Pull/Push 零诊断已结算缓存、脏态失效、workspace/diagnostic/refresh 及多 LSP 精准路由）。
 * @implementation 使用离线可控 Mock stdio LSP 进程分别模拟 Pull 模式（tsgo）、Push 模式（0 诊断不空等 3s）与 .tsx 双 LSP（慢 TypeScript + 快 TailwindCSS），验证 Hover onlyQuickFix 的零冗余 RPC 与低延迟响应，同时确保 Ctrl+. 全量 Code Action 与冷启动路径不回归。
 * @updated 2026-12-24T01:22:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLspManager } from '#server/modules/lsp/manager.js';
import type { LspServerAdapter } from '#server/modules/lsp/types.js';

function createJsonRpcMockHarness(body: string): string {
  return `
let buf = Buffer.alloc(0);
let nextReqId = 500;
const pending = new Map();
function send(msg) {
  const raw = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + raw.length + '\\r\\n\\r\\n');
  process.stdout.write(raw);
}
function sendRequest(method, params) {
  const id = nextReqId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
  });
}
process.stdin.on('data', async (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) return;
    const header = buf.slice(0, idx).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) return;
    const len = Number(match[1]);
    if (buf.length < idx + 4 + len) return;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (msg.id !== undefined && msg.method === undefined) {
      const resolver = pending.get(msg.id);
      if (resolver) {
        pending.delete(msg.id);
        resolver(msg.result);
      }
      continue;
    }
    ${body}
  }
});
`;
}

test('Pull-mode LSP caches 0-diagnostic files without re-pulling, short-circuits onlyQuickFix, and invalidates on edit & diagnostic/refresh', async () => {
  const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-pull-cache-'));
  const projectRoot = join(workRoot, 'proj');
  const scriptPath = join(workRoot, 'mock-pull-lsp.mjs');
  await mkdir(join(projectRoot, 'src'), { recursive: true });
  await writeFile(
    join(projectRoot, 'src/App.tsx'),
    'export function App() { return <div className="bg-[red]" />; }\n',
    'utf8',
  );

  await writeFile(
    scriptPath,
    createJsonRpcMockHarness(`
    globalThis.__stats = globalThis.__stats || { diagPulls: 0, codeActions: 0, mode: 'clean' };
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
            diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false },
            executeCommandProvider: { commands: ['_test.stats', '_test.triggerRefresh'] },
          },
        },
      });
    } else if (msg.method === 'textDocument/didChange') {
      const text = msg.params?.contentChanges?.[0]?.text ?? '';
      globalThis.__stats.mode = text.includes('BAD_IDENT') ? 'error' : 'clean';
    } else if (msg.method === 'textDocument/diagnostic') {
      globalThis.__stats.diagPulls += 1;
      const items =
        globalThis.__stats.mode === 'error'
          ? [
              {
                range: { start: { line: 0, character: 10 }, end: { line: 0, character: 19 } },
                severity: 1,
                code: 2304,
                source: 'ts',
                message: "Cannot find name 'BAD_IDENT'.",
              },
            ]
          : globalThis.__stats.mode === 'cross-file'
            ? [
                {
                  range: { start: { line: 0, character: 16 }, end: { line: 0, character: 19 } },
                  severity: 1,
                  code: 2322,
                  source: 'ts',
                  message: 'Cross-file type mismatch',
                },
              ]
            : [];
      send({ jsonrpc: '2.0', id: msg.id, result: { kind: 'full', items } });
    } else if (msg.method === 'textDocument/codeAction') {
      globalThis.__stats.codeActions += 1;
      const diags = msg.params?.context?.diagnostics ?? [];
      const actions = diags.map((d) => ({
        title: 'Fix: ' + d.message,
        kind: 'quickfix',
        edit: {
          changes: {
            [msg.params.textDocument.uri]: [
              { range: d.range, newText: 'FIXED' },
            ],
          },
        },
      }));
      send({ jsonrpc: '2.0', id: msg.id, result: actions });
    } else if (msg.method === 'workspace/executeCommand') {
      if (msg.params.command === '_test.stats') {
        send({ jsonrpc: '2.0', id: msg.id, result: globalThis.__stats });
      } else if (msg.params.command === '_test.triggerRefresh') {
        globalThis.__stats.mode = 'cross-file';
        await sendRequest('workspace/diagnostic/refresh', null);
        send({ jsonrpc: '2.0', id: msg.id, result: { refreshed: true } });
      }
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
    `),
    'utf8',
  );

  const adapter: LspServerAdapter = {
    id: 'typescript',
    languageIds: ['typescriptreact'],
    extensions: ['.tsx'],
    resolveRoot: async () => projectRoot,
    resolveSpawn: async () => ({
      serverId: 'typescript',
      backend: 'stdio',
      languageIds: ['typescriptreact'],
      root: projectRoot,
      command: process.execPath,
      args: [scriptPath],
    }),
  };

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    adapters: [adapter],
  });

  try {
    // 1. Initial pull settles file with 0 diagnostics.
    const initial = await manager.getDiagnostics('p1', { path: 'src/App.tsx', waitMs: 2_000 });
    assert.equal(initial.diagnostics.length, 0);

    const afterInit = await manager.executeCommand('p1', 'src/App.tsx', '_test.stats', []);
    const initPulls = (afterInit.result as { diagPulls: number; codeActions: number }).diagPulls;
    assert.equal(initPulls, 1);

    // 2. Repeated Hover onlyQuickFix on clean file must NOT re-pull or send textDocument/codeAction.
    const range = { line: 1, column: 48, endLine: 1, endColumn: 56 };
    const hover1 = await manager.getCodeActions('p1', 'src/App.tsx', range, {
      only: ['quickfix'],
    });
    const hover2 = await manager.getCodeActions('p1', 'src/App.tsx', range, {
      only: ['quickfix'],
    });
    assert.deepEqual(hover1, []);
    assert.deepEqual(hover2, []);

    const afterHover = await manager.executeCommand('p1', 'src/App.tsx', '_test.stats', []);
    const hoverStats = afterHover.result as { diagPulls: number; codeActions: number };
    assert.equal(hoverStats.diagPulls, 1, 'clean settled pull file must not re-pull on hover');
    assert.equal(
      hoverStats.codeActions,
      0,
      'onlyQuickFix with 0 diagnostics must skip codeAction RPC',
    );

    // 3. Editing the file marks it dirty -> next onlyQuickFix re-pulls and returns the new Quick Fix.
    await manager.syncDocument('p1', 'src/App.tsx', 'const x = BAD_IDENT;\n', 2);
    const afterEditActions = await manager.getCodeActions(
      'p1',
      'src/App.tsx',
      { line: 1, column: 11, endLine: 1, endColumn: 20 },
      { only: ['quickfix'] },
    );
    assert.ok(
      afterEditActions.some((a) => a.title.includes('BAD_IDENT')),
      `Expected quickfix after dirty edit, got: ${JSON.stringify(afterEditActions)}`,
    );

    // 4. Clean file again, wait for pull to settle, then trigger server workspace/diagnostic/refresh.
    await manager.syncDocument(
      'p1',
      'src/App.tsx',
      'export function App() { return <div />; }\n',
      3,
    );
    await manager.getDiagnostics('p1', { path: 'src/App.tsx', waitMs: 2_000 });
    await manager.executeCommand('p1', 'src/App.tsx', '_test.triggerRefresh', []);
    const afterRefresh = await manager.getCodeActions(
      'p1',
      'src/App.tsx',
      { line: 1, column: 17, endLine: 1, endColumn: 20 },
      { only: ['quickfix'] },
    );
    assert.ok(
      afterRefresh.some((a) => a.title.includes('Cross-file type mismatch')),
      `Expected quickfix after workspace/diagnostic/refresh, got: ${JSON.stringify(afterRefresh)}`,
    );
  } finally {
    await manager.disposeAll();
    await rm(workRoot, { recursive: true, force: true });
  }
});

test('Push-mode LSP with settled 0 diagnostics returns immediately instead of waiting 3s', async () => {
  const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-push-clean-'));
  const projectRoot = join(workRoot, 'proj');
  const scriptPath = join(workRoot, 'mock-push-clean.mjs');
  await mkdir(join(projectRoot, 'src'), { recursive: true });
  await writeFile(join(projectRoot, 'src/clean.ts'), 'export const ok = 1;\n', 'utf8');

  await writeFile(
    scriptPath,
    createJsonRpcMockHarness(`
    globalThis.__codeActions = globalThis.__codeActions || 0;
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
            executeCommandProvider: { commands: ['_test.count'] },
          },
        },
      });
    } else if (msg.method === 'textDocument/didOpen') {
      const uri = msg.params.textDocument.uri;
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: { uri, diagnostics: [] },
        });
      }, 20);
    } else if (msg.method === 'textDocument/codeAction') {
      globalThis.__codeActions += 1;
      send({ jsonrpc: '2.0', id: msg.id, result: [] });
    } else if (msg.method === 'workspace/executeCommand') {
      send({ jsonrpc: '2.0', id: msg.id, result: { codeActions: globalThis.__codeActions } });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
    `),
    'utf8',
  );

  const adapter: LspServerAdapter = {
    id: 'typescript',
    languageIds: ['typescript'],
    extensions: ['.ts'],
    resolveRoot: async () => projectRoot,
    resolveSpawn: async () => ({
      serverId: 'typescript',
      backend: 'stdio',
      languageIds: ['typescript'],
      root: projectRoot,
      command: process.execPath,
      args: [scriptPath],
    }),
  };

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    adapters: [adapter],
  });

  try {
    // Wait for initial empty publishDiagnostics to settle (including 150ms debounce).
    await manager.getDiagnostics('p1', { path: 'src/clean.ts', waitMs: 2_000 });

    const start = Date.now();
    const actions = await manager.getCodeActions(
      'p1',
      'src/clean.ts',
      { line: 1, column: 1, endLine: 1, endColumn: 6 },
      { only: ['quickfix'] },
    );
    const elapsedMs = Date.now() - start;

    assert.deepEqual(actions, []);
    assert.ok(
      elapsedMs < 300,
      `Expected settled 0-diagnostic push LSP to return immediately, took ${elapsedMs}ms`,
    );
    const countRes = await manager.executeCommand('p1', 'src/clean.ts', '_test.count', []);
    assert.equal((countRes.result as { codeActions: number }).codeActions, 0);
  } finally {
    await manager.disposeAll();
    await rm(workRoot, { recursive: true, force: true });
  }
});

test('Multi-LSP .tsx routes onlyQuickFix exclusively to diagnostic-matching client while Ctrl+. queries both', async () => {
  const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-multi-qf-'));
  const projectRoot = join(workRoot, 'proj');
  const slowTsScript = join(workRoot, 'mock-slow-ts.mjs');
  const fastTwScript = join(workRoot, 'mock-fast-tw.mjs');
  await mkdir(join(projectRoot, 'src'), { recursive: true });
  await writeFile(
    join(projectRoot, 'src/Button.tsx'),
    'export const Button = () => <button className="px-[16px]" />;\n',
    'utf8',
  );

  await writeFile(
    slowTsScript,
    createJsonRpcMockHarness(`
    globalThis.__tsCodeActions = globalThis.__tsCodeActions || 0;
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
            diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
            executeCommandProvider: { commands: ['_ts.count'] },
          },
        },
      });
    } else if (msg.method === 'textDocument/diagnostic') {
      // Simulate slow full-file TS pull (0 TS diagnostics)
      setTimeout(() => {
        send({ jsonrpc: '2.0', id: msg.id, result: { kind: 'full', items: [] } });
      }, 30);
    } else if (msg.method === 'textDocument/codeAction') {
      globalThis.__tsCodeActions += 1;
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          id: msg.id,
          result: [
            {
              title: 'Extract to function',
              kind: 'refactor.extract',
              command: { title: 'Extract to function', command: '_ts.extract' },
            },
          ],
        });
      }, 120);
    } else if (msg.method === 'workspace/executeCommand') {
      send({ jsonrpc: '2.0', id: msg.id, result: { codeActions: globalThis.__tsCodeActions } });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
    `),
    'utf8',
  );

  await writeFile(
    fastTwScript,
    createJsonRpcMockHarness(`
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
          },
        },
      });
    } else if (msg.method === 'textDocument/didOpen') {
      const uri = msg.params.textDocument.uri;
      send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri,
          diagnostics: [
            {
              range: { start: { line: 0, character: 47 }, end: { line: 0, character: 56 } },
              severity: 2,
              code: 'suggestCanonicalClasses',
              source: 'tailwindcss',
              message: "The class 'px-[16px]' can be written as 'px-4'",
            },
          ],
        },
      });
    } else if (msg.method === 'textDocument/codeAction') {
      const uri = msg.params.textDocument.uri;
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: [
          {
            title: "Replace with 'px-4'",
            kind: 'quickfix',
            isPreferred: true,
            edit: {
              changes: {
                [uri]: [
                  {
                    range: { start: { line: 0, character: 47 }, end: { line: 0, character: 56 } },
                    newText: 'px-4',
                  },
                ],
              },
            },
          },
        ],
      });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
    `),
    'utf8',
  );

  const tsAdapter: LspServerAdapter = {
    id: 'typescript',
    languageIds: ['typescriptreact'],
    extensions: ['.tsx'],
    resolveRoot: async () => projectRoot,
    resolveSpawn: async () => ({
      serverId: 'typescript',
      backend: 'stdio',
      languageIds: ['typescriptreact'],
      root: projectRoot,
      command: process.execPath,
      args: [slowTsScript],
    }),
  };

  const twAdapter: LspServerAdapter = {
    id: 'tailwindcss',
    languageIds: ['typescriptreact'],
    extensions: ['.tsx'],
    resolveRoot: async () => projectRoot,
    resolveSpawn: async () => ({
      serverId: 'tailwindcss',
      backend: 'stdio',
      languageIds: ['typescriptreact'],
      root: projectRoot,
      command: process.execPath,
      args: [fastTwScript],
    }),
  };

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    adapters: [tsAdapter, twAdapter],
  });

  try {
    // Warm up both adapters and let diagnostics settle.
    const diagRes = await manager.getDiagnostics('p1', { path: 'src/Button.tsx', waitMs: 2_000 });
    assert.equal(diagRes.diagnostics.length, 1);
    assert.equal(diagRes.diagnostics[0]?.source, 'tailwindcss');

    const twRange = { line: 1, column: 48, endLine: 1, endColumn: 57 };

    // 1. Hover onlyQuickFix must route ONLY to tailwindcss and finish well under 100ms.
    const t0 = Date.now();
    const hoverActions = await manager.getCodeActions('p1', 'src/Button.tsx', twRange, {
      only: ['quickfix'],
    });
    const elapsedMs = Date.now() - t0;

    assert.equal(hoverActions.length, 1);
    assert.equal(hoverActions[0]?.title, "Replace with 'px-4'");
    assert.equal(hoverActions[0]?.serverId, 'tailwindcss');
    assert.ok(elapsedMs < 100, `Expected routed hover quickfix < 100ms, took ${elapsedMs}ms`);

    const tsCountAfterHover = await manager.executeCommand(
      'p1',
      'src/Button.tsx',
      '_ts.count',
      [],
      {
        serverId: 'typescript',
      },
    );
    assert.equal(
      (tsCountAfterHover.result as { codeActions: number }).codeActions,
      0,
      'typescript client must not be queried during tailwindcss-only hover quickfix',
    );

    // 2. Manual Ctrl+. (no `only`) must still query BOTH typescript and tailwindcss.
    const manualActions = await manager.getCodeActions('p1', 'src/Button.tsx', twRange);
    const titles = manualActions.map((a) => a.title);
    assert.ok(
      titles.includes("Replace with 'px-4'"),
      `Missing tailwind action in ${JSON.stringify(titles)}`,
    );
    assert.ok(
      titles.includes('Extract to function'),
      `Missing typescript refactor in ${JSON.stringify(titles)}`,
    );
  } finally {
    await manager.disposeAll();
    await rm(workRoot, { recursive: true, force: true });
  }
});
