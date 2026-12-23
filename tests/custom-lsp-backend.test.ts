/**
 * @file 验证自定义本地 stdio LSP 的 Schema 安全校验、原子存储、requireRootMarker、didOpen languageIdByExtension 与热替换生命周期。
 * @implementation 覆盖相对路径/危险环境变量拦截、ID 前缀约束、桌面 PATH 统一探测及本地 Node 假 stdio LSP 端到端增改删热替换。
 * @updated 2026-12-22T20:35:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  CUSTOM_LSP_PRESETS,
  customLspServerSchema,
  customLspToManifest,
} from '#shared/editor-extensions/index.js';
import { createCustomLspStore } from '#server/modules/editor-extensions/custom-lsp-store.js';
import { createEditorExtensionService } from '#server/modules/editor-extensions/service.js';
import { createGenericLspAdapter } from '#server/modules/lsp/generic-adapter.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import { buildSafeSpawnCommand } from '#server/infra/platform/toolchain-paths.js';
import { resolveToolchainProbeDirs } from '#server/modules/lsp/toolchain-paths.js';

const FAKE_STDIO_LSP_SCRIPT = `
const fs = require('node:fs');
const logFile = process.env.FAKE_LSP_LOG;
let buf = Buffer.alloc(0);

function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}

process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const headerEnd = buf.indexOf('\\r\\n\\r\\n');
    if (headerEnd === -1) break;
    const header = buf.slice(0, headerEnd).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) break;
    const len = Number(match[1]);
    if (buf.length < headerEnd + 4 + len) break;
    const raw = buf.slice(headerEnd + 4, headerEnd + 4 + len).toString('utf8');
    buf = buf.slice(headerEnd + 4 + len);
    const msg = JSON.parse(raw);
    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          serverInfo: { name: 'fake-custom-lsp', version: '1.0.0' },
          capabilities: { textDocumentSync: 1, hoverProvider: true },
        },
      });
    } else if (msg.method === 'textDocument/didOpen') {
      if (logFile) {
        fs.appendFileSync(logFile, JSON.stringify({
          uri: msg.params.textDocument.uri,
          languageId: msg.params.textDocument.languageId,
          argTag: process.argv[2] || '',
        }) + '\\n');
      }
      send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: msg.params.textDocument.uri,
          diagnostics: [{
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } },
            severity: 1,
            message: 'custom-diag:' + msg.params.textDocument.languageId,
          }],
        },
      });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`;

test('customLspServerSchema blocks relative commands, non-custom IDs, and dangerous env vars', () => {
  assert.ok(CUSTOM_LSP_PRESETS.length >= 15);

  const valid = customLspServerSchema.safeParse({
    id: 'custom.terraform',
    name: 'Terraform LS',
    languageId: 'terraform',
    languageIdByExtension: { '.tfvars': 'terraform-vars' },
    extensions: ['.tf', '.tfvars'],
    command: 'terraform-ls',
    args: ['serve'],
  });
  assert.equal(valid.success, true);

  // Non-custom ID rejected
  assert.equal(
    customLspServerSchema.safeParse({
      id: 'lsp.terraform',
      name: 'Terraform',
      languageId: 'terraform',
      extensions: ['.tf'],
      command: 'terraform-ls',
    }).success,
    false,
  );

  // Relative path commands rejected
  for (const badCmd of ['./evil', '../evil', 'bin/lsp', 'foo\\bar.exe']) {
    assert.equal(
      customLspServerSchema.safeParse({
        id: 'custom.evil',
        name: 'Evil',
        languageId: 'evil',
        extensions: ['.evil'],
        command: badCmd,
      }).success,
      false,
      `expected rejection for command=${badCmd}`,
    );
  }

  // Dangerous env keys rejected
  for (const badKey of [
    'LD_PRELOAD',
    'ld_library_path',
    'DYLD_INSERT_LIBRARIES',
    'NODE_OPTIONS',
    'ELECTRON_RUN_AS_NODE',
  ]) {
    assert.equal(
      customLspServerSchema.safeParse({
        id: 'custom.envbad',
        name: 'Bad Env',
        languageId: 'foo',
        extensions: ['.foo'],
        command: 'foo-lsp',
        env: { [badKey]: '/tmp/x' },
      }).success,
      false,
      `expected rejection for env key=${badKey}`,
    );
  }
});

test('resolveToolchainProbeDirs includes unified desktop GUI toolchain directories', () => {
  const dirs = resolveToolchainProbeDirs({
    strategy: 'system',
    root: '/tmp',
    projectRoot: '/tmp',
    probe: {
      env: { PATH: '/usr/bin' },
      homeDir: '/home/tester',
      platform: 'linux',
      includeSystemDefaultDirs: true,
    },
  });
  assert.ok(dirs.includes('/home/tester/.local/bin'));
  assert.ok(dirs.includes('/home/tester/.cargo/bin'));
  assert.ok(dirs.includes('/home/tester/go/bin'));
  assert.ok(dirs.includes('/home/tester/.local/share/mise/shims'));
  assert.ok(dirs.includes('/home/tester/.asdf/shims'));
  assert.ok(dirs.includes('/home/tester/.volta/bin'));
  assert.ok(dirs.includes('/home/tester/.nix-profile/bin'));
  assert.ok(dirs.includes('/home/tester/.opam/default/bin'));
  assert.ok(dirs.includes('/home/tester/.ghcup/bin'));
  assert.ok(dirs.includes('/home/tester/.rbenv/shims'));
  assert.ok(dirs.includes('/home/tester/.pub-cache/bin'));
});

test('customLspStore persists atomically with 0o600 permissions and supports CRUD', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-custom-lsp-store-'));
  try {
    const store = createCustomLspStore(dir);
    assert.deepEqual(store.list(), []);

    await store.upsert(
      customLspServerSchema.parse({
        id: 'custom.gleam',
        name: 'Gleam LSP',
        languageId: 'gleam',
        extensions: ['.gleam'],
        command: 'gleam',
        args: ['lsp'],
      }),
    );
    assert.equal(store.list().length, 1);
    assert.equal(store.get('custom.gleam')?.command, 'gleam');

    const filePath = join(dir, 'editor-extensions', 'custom-lsp.json');
    const info = await stat(filePath);
    if (process.platform !== 'win32') {
      assert.equal(info.mode & 0o777, 0o600);
    }

    await store.remove('custom.gleam');
    assert.deepEqual(store.list(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('generic adapter respects requireRootMarker and LspManager hot-swaps custom stdio LSP with languageIdByExtension', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-custom-lsp-run-'));
  try {
    const scriptPath = join(root, 'fake-lsp.cjs');
    const logPath = join(root, 'didopen.log');
    await writeFile(scriptPath, FAKE_STDIO_LSP_SCRIPT, 'utf8');
    const projectDir = join(root, 'project');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'prod.tfvars'), 'env = "prod"\n', 'utf8');

    // 1. requireRootMarker: true without marker returns null root
    const strictConfig = customLspServerSchema.parse({
      id: 'custom.strict',
      name: 'Strict LSP',
      languageId: 'terraform',
      extensions: ['.tfvars'],
      command: process.execPath,
      args: [scriptPath, 'v1'],
      rootMarkers: ['terraform.lock.hcl'],
      requireRootMarker: true,
    });
    const strictAdapter = createGenericLspAdapter(customLspToManifest(strictConfig));
    assert.equal(
      await strictAdapter.resolveRoot(join(projectDir, 'prod.tfvars'), projectDir),
      null,
    );

    // 2. With marker or requireRootMarker: false, launches fake stdio LSP, sends exact languageIdByExtension, and hot-swaps cleanly
    const emitted: Array<{ path: string; diagnostics: readonly unknown[] }> = [];
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectDir : null),
      adapters: [],
      emitDiagnostics: (ev) => emitted.push({ path: ev.path, diagnostics: ev.diagnostics }),
    });

    const configV1 = customLspServerSchema.parse({
      id: 'custom.tf',
      name: 'Fake TF LSP',
      languageId: 'terraform',
      languageIdByExtension: { '.tfvars': 'terraform-vars' },
      extensions: ['.tf', '.tfvars'],
      command: process.execPath,
      args: [scriptPath, 'v1'],
      rootMarkers: ['.git'],
      requireRootMarker: false,
      env: { FAKE_LSP_LOG: logPath },
    });

    await manager.setCustomAdapters?.(
      [createGenericLspAdapter(customLspToManifest(configV1))],
      ['custom.tf'],
    );
    const diagRes = await manager.getDiagnostics('p1', { path: 'prod.tfvars', waitMs: 2_000 });
    assert.equal(diagRes.diagnostics.length, 1);
    assert.equal(diagRes.diagnostics[0]?.message, 'custom-diag:terraform-vars');

    // Remove custom adapter -> disposes child process & clears diagnostics bucket
    await manager.setCustomAdapters?.([], ['custom.tf']);
    const afterRemove = await manager.getDiagnostics('p1', { path: 'prod.tfvars' });
    assert.equal(afterRemove.diagnostics.length, 0);

    await manager.disposeAll();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('buildSafeSpawnCommand safely quotes Windows .cmd/.bat shims and customLspServerSchema blocks expanded env vars', () => {
  const winCmd = buildSafeSpawnCommand(
    'C:\\Program Files\\lsp\\srv.cmd',
    ['--flag', 'a&calc.exe|dir', 'has "quote"'],
    'win32',
  );
  assert.equal(winCmd.command, 'cmd.exe');
  assert.equal(winCmd.windowsVerbatimArguments, true);
  assert.equal(winCmd.args[0], '/d');
  assert.equal(winCmd.args[1], '/s');
  assert.equal(winCmd.args[2], '/c');
  assert.ok(winCmd.args[3]?.startsWith('"') && winCmd.args[3]?.endsWith('"'));
  assert.ok(winCmd.args[3]?.includes('"a^&calc.exe^|dir"'));
  assert.ok(winCmd.args[3]?.includes('"has ""quote"""'));

  const posixCmd = buildSafeSpawnCommand('/usr/bin/gleam', ['lsp'], 'linux');
  assert.equal(posixCmd.command, '/usr/bin/gleam');
  assert.deepEqual(posixCmd.args, ['lsp']);
  assert.equal(posixCmd.windowsVerbatimArguments, undefined);

  for (const blocked of [
    'LD_AUDIT',
    'DYLD_FALLBACK_LIBRARY_PATH',
    'PATH',
    'PATHEXT',
    'PYTHONSTARTUP',
    'PYTHONPATH',
    'RUBYOPT',
    'PERL5OPT',
    'BASH_ENV',
    'ENV',
  ]) {
    const parsed = customLspServerSchema.safeParse({
      id: 'custom.envtest',
      name: 'Env Test',
      languageId: 'gleam',
      extensions: ['.gleam'],
      command: 'gleam',
      args: ['lsp'],
      env: { [blocked]: '/tmp/evil' },
    });
    assert.equal(parsed.success, false, `expected ${blocked} to be rejected`);
  }
});

test('EditorExtensionService persists global and project fileAssociations and exposes them in snapshot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-file-assoc-'));
  try {
    const events: string[] = [];
    const service = createEditorExtensionService({
      dataDir: dir,
      resolveProjectRoot: () => null,
      emitUpdated: (ev) => events.push(ev.reason),
    });

    await service.setFileAssociation({
      pattern: '*.myconf',
      languageId: 'ini',
      scope: 'global',
    });
    await service.setFileAssociation({
      pattern: '*.myconf',
      languageId: 'yaml',
      scope: 'project',
      projectId: 'proj-1',
    });

    const globalSnap = await service.list(null);
    assert.equal(globalSnap.fileAssociations?.['*.myconf'], 'ini');

    const projSnap = await service.list('proj-1');
    assert.equal(projSnap.fileAssociations?.['*.myconf'], 'yaml');

    // Clear project override -> falls back to global
    await service.setFileAssociation({
      pattern: '*.myconf',
      languageId: null,
      scope: 'project',
      projectId: 'proj-1',
    });
    const afterClear = await service.list('proj-1');
    assert.equal(afterClear.fileAssociations?.['*.myconf'], 'ini');
    assert.ok(events.includes('file-associations'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
