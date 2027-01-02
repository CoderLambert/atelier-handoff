/**
 * @file 测试 Phase 2B-3 多语言 LSP 共享语言契约、Python/Go/Rust 适配器探测与多语言并行隔离。
 * @implementation 覆盖 shared/lsp/languages.ts 扩展名映射、Go 两阶段 go.work 优先根目录解析、Python 虚拟环境优先探测、多段 GOPATH/Cargo/Windows .exe 探测、可执行目录过滤及同项目多语言 LspManager 并行隔离。
 * @updated 2026-12-29T19:45:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import {
  isBackendLspSupported,
  MONACO_BACKEND_LSP_LANGUAGES,
  resolveLspLanguageId,
} from '#shared/lsp/index.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import {
  createDefaultLspAdapters,
  createGoServerAdapter,
  createPythonServerAdapter,
  createRustServerAdapter,
} from '#server/modules/lsp/registry.js';
import type { LspServerAdapter } from '#server/modules/lsp/types.js';

async function withTempDir(fn: (root: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-multilang-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function createFakeExecutable(filePath: string): Promise<void> {
  await mkdir(join(filePath, '..'), { recursive: true });
  await writeFile(filePath, '#!/bin/sh\nexit 0\n', 'utf8');
  if (process.platform !== 'win32') {
    await chmod(filePath, 0o755);
  }
}

test('shared/lsp/languages resolves TS/JS/Python/Go/Rust language IDs and rejects unknown extensions', () => {
  assert.equal(resolveLspLanguageId('src/app.ts'), 'typescript');
  assert.equal(resolveLspLanguageId('src/App.tsx'), 'typescriptreact');
  assert.equal(resolveLspLanguageId('src/index.mjs'), 'javascript');
  assert.equal(resolveLspLanguageId('src/App.jsx'), 'javascriptreact');
  assert.equal(resolveLspLanguageId('pkg/main.py'), 'python');
  assert.equal(resolveLspLanguageId('pkg/stubs.pyi'), 'python');
  assert.equal(resolveLspLanguageId('cmd/server/main.go'), 'go');
  assert.equal(resolveLspLanguageId('crates/core/src/lib.rs'), 'rust');
  assert.equal(resolveLspLanguageId('README.md'), 'markdown');
  assert.equal(resolveLspLanguageId('Makefile'), null);

  assert.equal(isBackendLspSupported('pkg/stubs.pyi'), true);
  assert.equal(isBackendLspSupported('cmd/main.go'), true);
  assert.equal(isBackendLspSupported('src/lib.rs'), true);
  assert.equal(isBackendLspSupported('notes.md', 'markdown'), true);
  assert.equal(isBackendLspSupported('Makefile'), false);
  assert.equal(isBackendLspSupported(undefined, 'python'), true);
  assert.equal(isBackendLspSupported(undefined, 'go'), true);
  assert.equal(isBackendLspSupported(undefined, 'rust'), true);
  for (const lang of [
    'typescript',
    'javascript',
    'html',
    'css',
    'scss',
    'less',
    'json',
    'yaml',
    'python',
    'go',
    'rust',
    'c',
    'cpp',
    'java',
    'vue',
    'svelte',
    'zig',
    'toml',
    'lua',
    'prisma',
    'shell',
    'dockerfile',
    'markdown',
    'kotlin',
  ]) {
    assert.ok(
      MONACO_BACKEND_LSP_LANGUAGES.includes(lang),
      `Expected ${lang} in MONACO_BACKEND_LSP_LANGUAGES`,
    );
  }
});

test('Python adapter resolves NearestRoot and prefers .venv basedpyright over PATH pyright/pylsp', async () => {
  await withTempDir(async (root) => {
    const svcDir = join(root, 'services', 'ml');
    const pyFile = join(svcDir, 'src', 'train.py');
    const pathBin = join(root, 'fake-path');
    await mkdir(join(svcDir, 'src'), { recursive: true });
    await writeFile(join(svcDir, 'pyproject.toml'), '[project]\nname = "ml"\n', 'utf8');
    await writeFile(pyFile, 'x = 1\n', 'utf8');

    // Create global pylsp + pyright-langserver on PATH
    await createFakeExecutable(join(pathBin, 'pylsp'));
    await createFakeExecutable(join(pathBin, 'pyright-langserver'));

    // Also create a directory named basedpyright-langserver on PATH to ensure directories are ignored
    await mkdir(join(pathBin, 'basedpyright-langserver'), { recursive: true });

    const adapter = createPythonServerAdapter({ env: { PATH: pathBin }, platform: 'linux' });
    const resolvedRoot = await adapter.resolveRoot(pyFile, root);
    assert.equal(resolvedRoot, svcDir);

    // Without venv basedpyright, pyright-langserver wins over pylsp (and ignores directory)
    const spec1 = await adapter.resolveSpawn(svcDir, root);
    assert.ok(spec1);
    assert.equal(spec1.serverId, 'python');
    assert.equal(spec1.command, join(pathBin, 'pyright-langserver'));
    assert.deepEqual([...(spec1.args ?? [])], ['--stdio']);

    // Adding .venv/bin/basedpyright-langserver takes highest priority
    const venvBin = join(svcDir, '.venv', 'bin', 'basedpyright-langserver');
    await createFakeExecutable(venvBin);
    const spec2 = await adapter.resolveSpawn(svcDir, root);
    assert.ok(spec2);
    assert.equal(spec2.command, venvBin);
    assert.deepEqual([...(spec2.args ?? [])], ['--stdio']);

    // Windows platform probes .exe in .venv/Scripts
    const winVenvExe = join(svcDir, '.venv', 'Scripts', 'basedpyright-langserver.exe');
    await createFakeExecutable(winVenvExe);
    const winAdapter = createPythonServerAdapter({ env: { PATH: '' }, platform: 'win32' });
    const winSpec = await winAdapter.resolveSpawn(svcDir, root);
    assert.ok(winSpec);
    assert.equal(winSpec.command, winVenvExe);
  });
});

test('Go adapter prefers ancestor go.work over inner go.mod and probes multi-entry GOPATH & ~/go/bin', async () => {
  await withTempDir(async (root) => {
    const apiDir = join(root, 'apps', 'api');
    const goFile = join(apiDir, 'main.go');
    await mkdir(apiDir, { recursive: true });
    await writeFile(join(apiDir, 'go.mod'), 'module example.com/api\n', 'utf8');
    await writeFile(goFile, 'package main\n', 'utf8');

    const gopathFirst = join(root, 'gopath1');
    const gopathSecond = join(root, 'gopath2');
    const fakeHome = join(root, 'home');
    const goplsPath = join(gopathSecond, 'bin', 'gopls');
    await createFakeExecutable(goplsPath);

    const adapter = createGoServerAdapter({
      env: { PATH: '', GOPATH: `${gopathFirst}${delimiter}${gopathSecond}` },
      homeDir: fakeHome,
      platform: 'linux',
    });

    // Without go.work, nearest go.mod wins
    assert.equal(await adapter.resolveRoot(goFile, root), apiDir);

    // Adding ancestor go.work overrides inner go.mod
    await writeFile(join(root, 'go.work'), 'go 1.23\nuse ./apps/api\n', 'utf8');
    assert.equal(await adapter.resolveRoot(goFile, root), root);

    // Multi-entry GOPATH resolves gopls in second entry
    const spec = await adapter.resolveSpawn(root, root);
    assert.ok(spec);
    assert.equal(spec.serverId, 'go');
    assert.equal(spec.command, goplsPath);
    assert.deepEqual([...(spec.args ?? [])], []);

    // Fallback to ~/go/bin/gopls.exe on Windows when GOPATH & PATH are empty
    const homeGoplsExe = join(fakeHome, 'go', 'bin', 'gopls.exe');
    await createFakeExecutable(homeGoplsExe);
    const winAdapter = createGoServerAdapter({
      env: { PATH: '', GOPATH: '' },
      homeDir: fakeHome,
      platform: 'win32',
    });
    const winSpec = await winAdapter.resolveSpawn(root, root);
    assert.ok(winSpec);
    assert.equal(winSpec.command, homeGoplsExe);
  });
});

test('Rust adapter resolves Cargo.toml root and probes ~/.cargo/bin/rust-analyzer', async () => {
  await withTempDir(async (root) => {
    const crateDir = join(root, 'crates', 'engine');
    const rsFile = join(crateDir, 'src', 'lib.rs');
    const fakeHome = join(root, 'home');
    await mkdir(join(crateDir, 'src'), { recursive: true });
    await writeFile(join(crateDir, 'Cargo.toml'), '[package]\nname = "engine"\n', 'utf8');
    await writeFile(rsFile, 'pub fn add(a: i32, b: i32) -> i32 { a + b }\n', 'utf8');

    const cargoBin = join(fakeHome, '.cargo', 'bin', 'rust-analyzer');
    await createFakeExecutable(cargoBin);

    const adapter = createRustServerAdapter({
      env: { PATH: '' },
      homeDir: fakeHome,
      platform: 'linux',
    });

    assert.equal(await adapter.resolveRoot(rsFile, root), crateDir);
    const spec = await adapter.resolveSpawn(crateDir, root);
    assert.ok(spec);
    assert.equal(spec.serverId, 'rust');
    assert.equal(spec.command, cargoBin);
    assert.deepEqual([...(spec.args ?? [])], []);

    // Default adapters register all community LSP servers
    const defaults = createDefaultLspAdapters({ env: { PATH: '' }, homeDir: fakeHome });
    assert.deepEqual(
      defaults.map((a) => a.id),
      [
        'typescript',
        'python',
        'ruff',
        'go',
        'rust',
        'html',
        'css',
        'json',
        'yaml',
        'clangd',
        'java',
        'vue',
        'svelte',
        'zig',
        'toml',
        'lua',
        'prisma',
        'bash',
        'dockerfile',
        'markdown',
        'kotlin',
        'ast-grep',
        'oxlint',
      ],
    );
  });
});

test('LspManager isolates concurrent multi-language servers (TS + mock Python) in the same project', async () => {
  await withTempDir(async (root) => {
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022' } }),
      'utf8',
    );
    await writeFile(join(root, 'src', 'ok.ts'), 'export const answer: number = 42;\n', 'utf8');
    await writeFile(join(root, 'src', 'app.py'), 'x: int = "wrong"\n', 'utf8');

    // Minimal push-only mock Python stdio LSP server
    const mockPyServer = join(root, 'mock-py-lsp.mjs');
    await writeFile(
      mockPyServer,
      `
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write(\`Content-Length: \${body.length}\\r\\n\\r\\n\`);
  process.stdout.write(body);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const sep = buf.indexOf('\\r\\n\\r\\n');
    if (sep === -1) return;
    const header = buf.slice(0, sep).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) return;
    const len = Number(match[1]);
    if (buf.length < sep + 4 + len) return;
    const payload = JSON.parse(buf.slice(sep + 4, sep + 4 + len).toString('utf8'));
    buf = buf.slice(sep + 4 + len);
    if (payload.method === 'initialize') {
      send({ jsonrpc: '2.0', id: payload.id, result: { capabilities: { textDocumentSync: 1 } } });
    } else if (payload.method === 'textDocument/didOpen') {
      const uri = payload.params.textDocument.uri;
      const lang = payload.params.textDocument.languageId;
      send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri,
          diagnostics: [{
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 10 } },
            severity: 1,
            source: 'mock-pyright',
            message: \`Mock \${lang} type error\`,
          }],
        },
      });
    } else if (payload.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: payload.id, result: null });
    }
  }
});
`,
      'utf8',
    );

    const mockPyAdapter: LspServerAdapter = {
      id: 'python',
      languageIds: ['python'],
      extensions: ['.py'],
      resolveRoot: async () => root,
      resolveSpawn: async () => ({
        serverId: 'python',
        backend: 'stdio',
        languageIds: ['python'],
        root,
        command: process.execPath,
        args: [mockPyServer],
      }),
    };

    const tsAdapter = createDefaultLspAdapters().find((a) => a.id === 'typescript');
    assert.ok(tsAdapter);

    const manager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [tsAdapter, mockPyAdapter],
    });

    try {
      const [tsDiag, pyDiag] = await Promise.all([
        manager.getDiagnostics('proj-multi', { path: 'src/ok.ts', waitMs: 3_000 }),
        manager.getDiagnostics('proj-multi', { path: 'src/app.py', waitMs: 3_000 }),
      ]);

      assert.equal(tsDiag.diagnostics.length, 0);
      assert.equal(pyDiag.diagnostics.length, 1);
      assert.equal(pyDiag.diagnostics[0]?.message, 'Mock python type error');

      const allDiag = await manager.getDiagnostics('proj-multi', {});
      assert.equal(allDiag.total, 1);
      assert.equal(allDiag.diagnostics[0]?.path, 'src/app.py');

      const status = manager.getStatus('proj-multi');
      const ids = status.servers.map((s) => s.serverId).sort();
      assert.deepEqual(ids, ['python', 'typescript']);
      assert.equal(status.totalErrors, 1);
    } finally {
      await manager.disposeAll();
    }
  });
});
