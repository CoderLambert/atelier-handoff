/**
 * @file 验证标准 LSP typeDefinition、implementation、documentHighlight 协议桥接与 LspManager 路由聚合。
 * @implementation 使用真实子进程 stdio JSON-RPC mock LSP 服务验证能力声明、Location/DocumentHighlight 归一化与不支持能力时的静默降级。
 * @updated 2026-12-23T01:24:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { customLspToManifest } from '#shared/editor-extensions/index.js';
import { createLspRoutes } from '#server/http/lsp/routes.js';
import { createGenericLspAdapter } from '#server/modules/lsp/generic-adapter.js';
import { createLspManager } from '#server/modules/lsp/manager.js';

const MOCK_NAV_LSP_SCRIPT = `
let buf = Buffer.alloc(0);
const supportsAll = process.env.DISABLE_NAV_CAPS !== '1';
function send(payload) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...payload });
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\\r\\n\\r\\n' + json);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) break;
    const header = buf.slice(0, idx).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) break;
    const len = Number(match[1]);
    if (buf.length < idx + 4 + len) break;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (msg.method === 'initialize') {
      const textDocCaps = msg.params?.capabilities?.textDocument ?? {};
      const ok = Boolean(textDocCaps.typeDefinition && textDocCaps.implementation && textDocCaps.documentHighlight);
      send({
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            definitionProvider: true,
            referencesProvider: true,
            typeDefinitionProvider: supportsAll && ok,
            implementationProvider: supportsAll && ok,
            documentHighlightProvider: supportsAll && ok,
          },
        },
      });
    } else if (msg.method === 'textDocument/typeDefinition') {
      send({
        id: msg.id,
        result: [{
          uri: msg.params.textDocument.uri,
          range: { start: { line: 0, character: 5 }, end: { line: 0, character: 12 } },
        }],
      });
    } else if (msg.method === 'textDocument/implementation') {
      send({
        id: msg.id,
        result: [{
          targetUri: msg.params.textDocument.uri,
          targetRange: { start: { line: 2, character: 0 }, end: { line: 4, character: 1 } },
          targetSelectionRange: { start: { line: 2, character: 6 }, end: { line: 2, character: 15 } },
        }],
      });
    } else if (msg.method === 'textDocument/documentHighlight') {
      send({
        id: msg.id,
        result: [
          { range: { start: { line: 0, character: 5 }, end: { line: 0, character: 12 } }, kind: 3 },
          { range: { start: { line: 2, character: 18 }, end: { line: 2, character: 25 } }, kind: 2 },
          { range: { start: { line: 5, character: 0 }, end: { line: 5, character: 7 } }, kind: 1 },
        ],
      });
    } else if (msg.method === 'shutdown') {
      send({ id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`;

test('LspManager routes typeDefinition, implementation, and documentHighlight over real stdio JSON-RPC', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-nav-'));
  try {
    const serverScript = join(dir, 'mock-nav-lsp.mjs');
    const sampleFile = join(dir, 'service.nav');
    await writeFile(serverScript, MOCK_NAV_LSP_SCRIPT, 'utf8');
    await writeFile(
      sampleFile,
      'type Service = {};\n\nclass ServiceImpl implements Service {\n}\n\nService\n',
      'utf8',
    );

    const adapter = createGenericLspAdapter(
      customLspToManifest({
        id: 'custom.nav',
        name: 'Mock Nav LSP',
        enabled: true,
        languageId: 'nav',
        extensions: ['.nav'],
        filenames: [],
        rootMarkers: ['.git'],
        requireRootMarker: false,
        command: process.execPath,
        args: [serverScript],
      }),
    );

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
      adapters: [adapter],
    });

    try {
      const typeDefs = (await manager.getTypeDefinition?.('p1', 'service.nav', 3, 20)) ?? [];
      assert.equal(typeDefs.length, 1);
      assert.equal(typeDefs[0]?.path, 'service.nav');
      assert.equal(typeDefs[0]?.line, 1);
      assert.equal(typeDefs[0]?.column, 6);

      const impls = (await manager.getImplementation?.('p1', 'service.nav', 1, 6)) ?? [];
      assert.equal(impls.length, 1);
      assert.equal(impls[0]?.path, 'service.nav');
      assert.equal(impls[0]?.line, 3);
      assert.equal(impls[0]?.column, 7);

      const highlights = (await manager.getDocumentHighlights?.('p1', 'service.nav', 1, 6)) ?? [];
      assert.equal(highlights.length, 3);
      assert.deepEqual(highlights[0], {
        range: { line: 1, column: 6, endLine: 1, endColumn: 13 },
        kind: 3,
      });
      assert.deepEqual(highlights[1], {
        range: { line: 3, column: 19, endLine: 3, endColumn: 26 },
        kind: 2,
      });
      assert.deepEqual(highlights[2], {
        range: { line: 6, column: 1, endLine: 6, endColumn: 8 },
        kind: 1,
      });
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LspManager short-circuits to empty arrays when server lacks nav/highlight capabilities', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-nav-nocaps-'));
  try {
    const serverScript = join(dir, 'mock-nav-lsp.mjs');
    const sampleFile = join(dir, 'service.nav');
    await writeFile(serverScript, MOCK_NAV_LSP_SCRIPT, 'utf8');
    await writeFile(sampleFile, 'type Service = {};\n', 'utf8');

    const adapter = createGenericLspAdapter(
      customLspToManifest({
        id: 'custom.nav-nocaps',
        name: 'Mock Nav NoCaps LSP',
        enabled: true,
        languageId: 'nav',
        extensions: ['.nav'],
        filenames: [],
        rootMarkers: ['.git'],
        requireRootMarker: false,
        command: process.execPath,
        args: [serverScript],
        env: { DISABLE_NAV_CAPS: '1' },
      }),
    );

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
      adapters: [adapter],
    });

    try {
      const start = Date.now();
      assert.deepEqual(await manager.getTypeDefinition?.('p1', 'service.nav', 1, 6), []);
      assert.deepEqual(await manager.getImplementation?.('p1', 'service.nav', 1, 6), []);
      assert.deepEqual(await manager.getDocumentHighlights?.('p1', 'service.nav', 1, 6), []);
      assert.ok(
        Date.now() - start < 2000,
        'Server with static definition/references capabilities should short-circuit missing nav/highlight capabilities quickly',
      );
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('jsonrpc-client clamps reversed single-line DocumentHighlight endColumn to startColumn', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-nav-clamp-'));
  try {
    const script = join(dir, 'mock-clamp-lsp.mjs');
    const sample = join(dir, 'service.nav');
    await writeFile(
      script,
      `
let buf = Buffer.alloc(0);
function send(payload) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...payload });
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\\r\\n\\r\\n' + json);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) break;
    const match = /Content-Length:\\s*(\\d+)/i.exec(buf.slice(0, idx).toString('utf8'));
    if (!match) break;
    const len = Number(match[1]);
    if (buf.length < idx + 4 + len) break;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (msg.method === 'initialize') {
      send({ id: msg.id, result: { capabilities: { textDocumentSync: 1, documentHighlightProvider: true } } });
    } else if (msg.method === 'textDocument/documentHighlight') {
      send({
        id: msg.id,
        result: [{ range: { start: { line: 0, character: 8 }, end: { line: 0, character: 2 } }, kind: 2 }],
      });
    } else if (msg.method === 'shutdown') {
      send({ id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`,
      'utf8',
    );
    await writeFile(sample, 'const mySymbol = 1;\n', 'utf8');
    const adapter = createGenericLspAdapter(
      customLspToManifest({
        id: 'custom.clamp',
        name: 'Clamp Mock LSP',
        enabled: true,
        languageId: 'nav',
        extensions: ['.nav'],
        filenames: [],
        rootMarkers: ['.git'],
        requireRootMarker: false,
        command: process.execPath,
        args: [script],
      }),
    );
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
      adapters: [adapter],
    });
    try {
      const highlights = (await manager.getDocumentHighlights?.('p1', 'service.nav', 1, 9)) ?? [];
      assert.deepEqual(highlights, [
        { range: { line: 1, column: 9, endLine: 1, endColumn: 9 }, kind: 2 },
      ]);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('jsonrpc-client supports dynamic registerCapability and unregisterCapability for nav & highlights', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-nav-dyn-'));
  try {
    const script = join(dir, 'mock-dyn-lsp.mjs');
    const sample = join(dir, 'service.nav');
    await writeFile(
      script,
      `
let buf = Buffer.alloc(0);
function send(payload) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...payload });
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\\r\\n\\r\\n' + json);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) break;
    const match = /Content-Length:\\s*(\\d+)/i.exec(buf.slice(0, idx).toString('utf8'));
    if (!match) break;
    const len = Number(match[1]);
    if (buf.length < idx + 4 + len) break;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (msg.method === 'initialize') {
      const td = msg.params?.capabilities?.textDocument ?? {};
      const dynOk = Boolean(td.typeDefinition?.dynamicRegistration && td.implementation?.dynamicRegistration && td.documentHighlight?.dynamicRegistration);
      send({ id: msg.id, result: { capabilities: { textDocumentSync: 1 } } });
      if (dynOk) {
        setTimeout(() => {
          send({
            id: 99,
            method: 'client/registerCapability',
            params: {
              registrations: [
                { id: 'r1', method: 'textDocument/typeDefinition' },
                { id: 'r2', method: 'textDocument/implementation' },
                { id: 'r3', method: 'textDocument/documentHighlight' },
              ],
            },
          });
        }, 25);
      }
    } else if (msg.method === 'textDocument/typeDefinition') {
      send({ id: msg.id, result: [{ uri: msg.params.textDocument.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } } }] });
    } else if (msg.method === 'textDocument/implementation') {
      send({ id: msg.id, result: [{ uri: msg.params.textDocument.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } } }] });
    } else if (msg.method === 'textDocument/documentHighlight') {
      send({ id: msg.id, result: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, kind: 1 }] });
      send({
        id: 100,
        method: 'client/unregisterCapability',
        params: {
          unregisterations: [
            { id: 'r1', method: 'textDocument/typeDefinition' },
            { id: 'r2', method: 'textDocument/implementation' },
            { id: 'r3', method: 'textDocument/documentHighlight' },
          ],
        },
      });
    } else if (msg.method === 'shutdown') {
      send({ id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`,
      'utf8',
    );
    await writeFile(sample, 'hello\n', 'utf8');
    const adapter = createGenericLspAdapter(
      customLspToManifest({
        id: 'custom.dyn',
        name: 'Dynamic Nav LSP',
        enabled: true,
        languageId: 'nav',
        extensions: ['.nav'],
        filenames: [],
        rootMarkers: ['.git'],
        requireRootMarker: false,
        command: process.execPath,
        args: [script],
      }),
    );
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
      adapters: [adapter],
    });
    try {
      const [td, impl, hl] = await Promise.all([
        manager.getTypeDefinition?.('p1', 'service.nav', 1, 1),
        manager.getImplementation?.('p1', 'service.nav', 1, 1),
        manager.getDocumentHighlights?.('p1', 'service.nav', 1, 1),
      ]);
      assert.equal(td?.length, 1);
      assert.equal(impl?.length, 1);
      assert.equal(hl?.length, 1);

      await new Promise((r) => setTimeout(r, 50));
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 300);
      const [tdAfter, implAfter, hlAfter] = await Promise.all([
        manager.getTypeDefinition?.('p1', 'service.nav', 1, 1, ac.signal).catch(() => []),
        manager.getImplementation?.('p1', 'service.nav', 1, 1, ac.signal).catch(() => []),
        manager.getDocumentHighlights?.('p1', 'service.nav', 1, 1, ac.signal).catch(() => []),
      ]);
      clearTimeout(timer);
      assert.deepEqual(tdAfter, []);
      assert.deepEqual(implAfter, []);
      assert.deepEqual(hlAfter, []);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('getDocumentHighlights propagates AbortSignal cancellation instead of calling next adapter', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-nav-abort-'));
  try {
    await writeFile(join(dir, 'service.nav'), 'symbol\n', 'utf8');
    let secondCalled = false;
    const makeAdapter = (id: string) => ({
      id,
      languageIds: ['nav'],
      extensions: ['.nav'],
      resolveRoot: async () => dir,
      resolveSpawn: async () => ({
        serverId: id,
        backend: 'stdio' as const,
        languageIds: ['nav'],
        root: dir,
      }),
    });
    const ac = new AbortController();
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
      adapters: [makeAdapter('custom.first'), makeAdapter('custom.second')],
      createStdioClient: async ({ spec }) => ({
        serverId: spec.serverId,
        backend: 'stdio',
        languageIds: ['nav'],
        root: dir,
        projectRoot: dir,
        state: 'ready',
        syncDocument: async () => undefined,
        notifySaved: async () => undefined,
        closeDocument: async () => undefined,
        ensureFileOpened: async () => undefined,
        waitForDiagnostics: async () => [],
        getDiagnostics: () => [],
        getDefinition: async () => [],
        getReferences: async () => [],
        getHover: async () => null,
        getDocumentHighlights: async () => {
          if (spec.serverId === 'custom.first') {
            ac.abort();
            throw new Error('aborted by caller');
          }
          secondCalled = true;
          return [{ range: { line: 1, column: 1, endLine: 1, endColumn: 3 }, kind: 1 }];
        },
        getStatus: () => ({
          serverId: spec.serverId,
          backend: 'stdio',
          languageIds: ['nav'],
          root: dir,
          state: 'ready',
          errorCount: 0,
          warningCount: 0,
        }),
        dispose: async () => undefined,
      }),
    });
    try {
      await assert.rejects(
        () =>
          manager.getDocumentHighlights?.('p1', 'service.nav', 1, 1, ac.signal) ??
          Promise.resolve([]),
      );
      assert.equal(
        secondCalled,
        false,
        'Second adapter must NOT be called after AbortSignal is aborted',
      );
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP routes handle type-definition, implementation, and document-highlight cleanly', async () => {
  const { createServer } = await import('node:http');
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-http-nav-'));
  const routes = createLspRoutes({
    lsp: {
      getStatus: () => ({ projectId: 'p1', servers: [], totalErrors: 0, totalWarnings: 0 }),
      getDiagnostics: async () => ({
        projectId: 'p1',
        total: 0,
        truncated: false,
        diagnostics: [],
      }),
      getDefinition: async () => [],
      getTypeDefinition: async () => [
        { path: 'a.ts', line: 2, column: 3, endLine: 2, endColumn: 6 },
      ],
      getImplementation: async () => [
        { path: 'b.ts', line: 4, column: 1, endLine: 4, endColumn: 5 },
      ],
      getDocumentHighlights: async () => [
        { range: { line: 1, column: 1, endLine: 1, endColumn: 4 }, kind: 2 },
      ],
      getReferences: async () => [],
      getHover: async () => null,
      getDocumentSymbols: async () => [],
      getDocumentColors: async () => [],
      getCompletion: async () => ({ isIncomplete: false, items: [] }),
      resolveCompletionItem: async (_p, _r, item) => item,
      getSignatureHelp: async () => null,
      getCodeActions: async () => [],
      executeCommand: async () => ({ executed: false }),
      prepareRename: async () => null,
      renameSymbol: async () => null,
      syncDocument: async () => undefined,
      notifySaved: async () => undefined,
      closeDocument: async () => undefined,
      restartServer: async () => undefined,
      syncServerEnabled: async () => undefined,
      registerExternalReadRoots: () => undefined,
      readExternalFile: async () => ({ path: '', text: '', mtimeMs: 0, readOnly: true }),
      scanOxlintWorkspace: async () => ({
        projectId: 'p1',
        totalFiles: 0,
        errorCount: 0,
        warningCount: 0,
        diagnosticCount: 0,
        durationMs: 0,
        diagnostics: [],
      }),
      clearOxlintWorkspace: () => ({ projectId: 'p1', clearedFiles: 0 }),
      disposeProject: async () => undefined,
      disposeAll: async () => undefined,
    },
    resolveProjectRoot: () => dir,
    isShuttingDown: () => false,
  });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean);
    const method = (req.method ?? 'GET').toUpperCase();
    const handled = await routes({ req, res, url, parts, method });
    if (!handled) {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const base = `http://127.0.0.1:${port}/api/projects/p1/lsp`;
    const reqBody = JSON.stringify({ path: 'a.ts', line: 1, column: 1 });
    const [tdRes, implRes, hlRes] = await Promise.all([
      fetch(`${base}/type-definition`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: reqBody,
      }),
      fetch(`${base}/implementation`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: reqBody,
      }),
      fetch(`${base}/document-highlight`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: reqBody,
      }),
    ]);
    assert.equal(tdRes.status, 200);
    assert.equal(implRes.status, 200);
    assert.equal(hlRes.status, 200);
    assert.equal(((await tdRes.json()) as { locations: unknown[] }).locations.length, 1);
    assert.equal(((await implRes.json()) as { locations: unknown[] }).locations.length, 1);
    assert.equal(((await hlRes.json()) as { highlights: unknown[] }).highlights.length, 1);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
