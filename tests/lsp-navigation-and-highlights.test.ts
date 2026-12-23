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
      assert.deepEqual(await manager.getTypeDefinition?.('p1', 'service.nav', 1, 6), []);
      assert.deepEqual(await manager.getImplementation?.('p1', 'service.nav', 1, 6), []);
      assert.deepEqual(await manager.getDocumentHighlights?.('p1', 'service.nav', 1, 6), []);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
