/**
 * @file 验证标准 LSP textDocument/formatting 兜底、5s 真实 initialize 握手测试器与 100 行 / 16 KB 内存环形日志缓冲。
 * @implementation 使用本地 Node 假 stdio LSP 进程覆盖正常握手、异常退出 stderr 捕获、LSP 格式化回退与日志上限截断。
 * @updated 2026-12-22T20:48:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { customLspServerSchema, customLspToManifest } from '#shared/editor-extensions/index.js';
import { testCustomLspServer } from '#server/modules/editor-extensions/custom-lsp-tester.js';
import { createGenericLspAdapter } from '#server/modules/lsp/generic-adapter.js';
import { createLspLogBuffer } from '#server/modules/lsp/log-buffer.js';
import { createLspManager } from '#server/modules/lsp/manager.js';

const FAKE_FORMAT_LSP = `
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}
process.stderr.write('fake-lsp-boot-stderr\\n');
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const end = buf.indexOf('\\r\\n\\r\\n');
    if (end === -1) break;
    const len = Number(/Content-Length:\\s*(\\d+)/i.exec(buf.slice(0, end).toString('utf8'))[1]);
    if (buf.length < end + 4 + len) break;
    const msg = JSON.parse(buf.slice(end + 4, end + 4 + len).toString('utf8'));
    buf = buf.slice(end + 4 + len);
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          serverInfo: { name: 'fake-fmt-lsp', version: '2.3.4' },
          capabilities: {
            textDocumentSync: 1,
            hoverProvider: true,
            documentFormattingProvider: true,
          },
        },
      });
    } else if (msg.method === 'initialized') {
      send({
        jsonrpc: '2.0',
        method: 'window/logMessage',
        params: { type: 3, message: 'fake-lsp-ready-log' },
      });
    } else if (msg.method === 'textDocument/formatting') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } },
            newText: 'FORMATTED',
          },
        ],
      });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`;

test('createLspLogBuffer enforces 100-entry and 16KB caps cleanly', () => {
  const buf = createLspLogBuffer();
  for (let i = 0; i < 150; i++) {
    buf.push({ source: 'stderr', message: `line-${i}` });
  }
  const entries = buf.getEntries();
  assert.equal(entries.length, 100);
  assert.equal(entries[0]?.message, 'line-50');
  assert.equal(entries[99]?.message, 'line-149');

  const big = createLspLogBuffer();
  for (let i = 0; i < 30; i++) {
    big.push({ source: 'logMessage', level: 'info', message: 'x'.repeat(1024) });
  }
  const totalBytes = big
    .getEntries()
    .reduce((acc, item) => acc + Buffer.byteLength(item.message), 0);
  assert.ok(totalBytes <= 16 * 1024, `expected <= 16KB, got ${totalBytes}`);
});

test('testCustomLspServer validates initialize handshake and reports failure stderr cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-test-'));
  try {
    const scriptPath = join(dir, 'fake-fmt-lsp.cjs');
    await writeFile(scriptPath, FAKE_FORMAT_LSP, 'utf8');

    const okConfig = customLspServerSchema.parse({
      id: 'custom.fmt',
      name: 'Fake Fmt LSP',
      languageId: 'mydsl',
      extensions: ['.mydsl'],
      command: process.execPath,
      args: [scriptPath],
    });
    const okRes = await testCustomLspServer(okConfig, dir);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.serverInfo?.name, 'fake-fmt-lsp');
    assert.equal(okRes.serverInfo?.version, '2.3.4');
    assert.equal(okRes.capabilities?.hover, true);
    assert.equal(okRes.capabilities?.formatting, true);

    const failConfig = customLspServerSchema.parse({
      id: 'custom.bad',
      name: 'Bad LSP',
      languageId: 'mydsl',
      extensions: ['.mydsl'],
      command: process.execPath,
      args: ['-e', 'process.stderr.write("boom-stderr-msg\\n"); process.exit(2);'],
    });
    const failRes = await testCustomLspServer(failConfig, dir);
    assert.equal(failRes.ok, false);
    assert.match(failRes.stderr ?? failRes.error ?? '', /boom-stderr-msg/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LspManager.formatDocument uses standard LSP textDocument/formatting and collects ring logs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-fmt-'));
  try {
    const scriptPath = join(dir, 'fake-fmt-lsp.cjs');
    await writeFile(scriptPath, FAKE_FORMAT_LSP, 'utf8');
    const projectDir = join(dir, 'proj');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'demo.mydsl'), 'hello\n', 'utf8');

    const cfg = customLspServerSchema.parse({
      id: 'custom.fmt',
      name: 'Fake Fmt LSP',
      languageId: 'mydsl',
      extensions: ['.mydsl'],
      command: process.execPath,
      args: [scriptPath],
    });
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectDir : null),
      adapters: [],
    });
    await manager.setCustomAdapters?.(
      [createGenericLspAdapter(customLspToManifest(cfg))],
      ['custom.fmt'],
    );

    const edits = await manager.formatDocument?.('p1', 'demo.mydsl', {
      tabSize: 2,
      insertSpaces: true,
    });
    assert.ok(Array.isArray(edits));
    assert.equal(edits.length, 1);
    assert.equal(edits[0]?.newText, 'FORMATTED');

    const logs = manager.getLogs?.('p1', 'custom.fmt') ?? [];
    assert.ok(logs.some((entry) => entry.message.includes('fake-lsp-boot-stderr')));

    await manager.disposeAll();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
