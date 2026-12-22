/**
 * @file TDD 验证全语言社区成熟 LSP 接入（Python Pyright+Ruff、Go gopls、Rust rust-analyzer、HTML/CSS/JSON、YAML、C/C++ clangd、Java jdtls）与多 LSP 并发 HTTP E2E。
 * @implementation 覆盖 shared/lsp 语言映射、shared/editor-extensions 目录元数据、各语言适配器根探测/命令解析/默认配置，以及 Python 双 LSP（pyright + ruff）并发 HTTP Quick Fix 端到端链路。
 * @updated 2026-12-21T21:55:00-08:00
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  getBuiltinEditorExtensionManifest,
  findBuiltinEditorExtensionByLspServerId,
} from '#shared/editor-extensions/index.js';
import {
  isBackendLspSupported,
  MONACO_BACKEND_LSP_LANGUAGES,
  resolveLspLanguageId,
} from '#shared/lsp/index.js';
import { createLspRoutes } from '#server/http/lsp/routes.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import { createDefaultLspAdapters, type LspProbeEnv } from '#server/modules/lsp/registry.js';
import type { LspServerAdapter } from '#server/modules/lsp/types.js';

async function createFakeBin(dir: string, name: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const target = join(dir, name);
  await writeFile(target, '#!/bin/sh\nexit 0\n', 'utf8');
  await chmod(target, 0o755);
  return target;
}

test('shared/lsp: maps all community LSP extensions and Monaco language IDs', () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['src/app.py', 'python'],
    ['src/main.go', 'go'],
    ['src/lib.rs', 'rust'],
    ['public/index.html', 'html'],
    ['src/styles.css', 'css'],
    ['src/theme.scss', 'scss'],
    ['src/theme.less', 'less'],
    ['package.json', 'json'],
    ['tsconfig.jsonc', 'jsonc'],
    ['.github/workflows/ci.yml', 'yaml'],
    ['config/app.yaml', 'yaml'],
    ['native/core.c', 'c'],
    ['native/engine.cpp', 'cpp'],
    ['native/engine.hpp', 'cpp'],
    ['src/Main.java', 'java'],
  ];

  for (const [filePath, expectedLang] of cases) {
    assert.equal(resolveLspLanguageId(filePath), expectedLang, `Mismatch for ${filePath}`);
    assert.equal(isBackendLspSupported(filePath), true, `Expected backend LSP support for ${filePath}`);
  }

  for (const monacoLang of ['json', 'yaml', 'c', 'cpp', 'java']) {
    assert.equal(
      (MONACO_BACKEND_LSP_LANGUAGES as readonly string[]).includes(monacoLang),
      true,
      `MONACO_BACKEND_LSP_LANGUAGES must include ${monacoLang}`,
    );
  }
});

test('catalog: lsp.python is managed-installable via pyright and all community LSP manifests are registered', () => {
  const py = getBuiltinEditorExtensionManifest('lsp.python');
  assert(py);
  assert.equal(py.installable, true);
  assert.equal(py.packageSpec?.packageName, 'pyright');
  assert.equal(py.packageSpec?.binName, 'pyright-langserver');
  assert.equal(py.packageSpec?.defaultEntryRelativePath, 'langserver.index.js');

  const requiredExtensions: ReadonlyArray<readonly [string, string]> = [
    ['lsp.ruff', 'ruff'],
    ['lsp.html', 'html'],
    ['lsp.css', 'css'],
    ['lsp.json', 'json'],
    ['lsp.yaml', 'yaml'],
    ['lsp.clangd', 'clangd'],
    ['lsp.java', 'java'],
  ];

  for (const [extId, serverId] of requiredExtensions) {
    const manifest = getBuiltinEditorExtensionManifest(extId);
    assert(manifest, `Missing catalog manifest for ${extId}`);
    assert.equal(manifest.kind, 'lsp-server');
    assert.equal(manifest.lspServerId, serverId);
    assert.equal(findBuiltinEditorExtensionByLspServerId(serverId)?.id, extId);
  }
});

test('adapters: Python falls back to managed pyright and Ruff runs alongside Python on .py files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-py-ruff-'));
  try {
    const projectDir = join(dir, 'proj');
    const dataDir = join(dir, 'data');
    const binDir = join(dir, 'bin');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'pyproject.toml'), '[project]\nname = "demo"\n', 'utf8');
    await writeFile(join(projectDir, 'app.py'), 'import os\n', 'utf8');

    // Stage managed pyright package + install-receipt.json in dataDir
    const managedPyrightDir = join(dataDir, 'editor-extensions', 'packages', 'lsp.python');
    await mkdir(managedPyrightDir, { recursive: true });
    const managedEntry = join(managedPyrightDir, 'langserver.index.js');
    await writeFile(managedEntry, '// mock pyright langserver\n', 'utf8');
    await writeFile(
      join(managedPyrightDir, 'install-receipt.json'),
      JSON.stringify({
        version: 1,
        extensionId: 'lsp.python',
        packageName: 'pyright',
        packageVersion: '1.1.414',
        integrity: 'sha512-mock',
        platform: process.platform,
        arch: process.arch,
        entryRelativePath: 'langserver.index.js',
        entryKind: 'node-script',
        installedAt: new Date().toISOString(),
      }),
      'utf8',
    );

    // Stage ruff binary in PATH
    const ruffBin = await createFakeBin(binDir, 'ruff');
    const probe: LspProbeEnv = {
      env: { PATH: binDir },
      homeDir: dir,
      platform: 'linux',
    };

    const adapters = createDefaultLspAdapters(probe, { dataDir });
    const pyAdapter = adapters.find((a) => a.id === 'python');
    const ruffAdapter = adapters.find((a) => a.id === 'ruff');
    assert(pyAdapter, 'python adapter must exist');
    assert(ruffAdapter, 'ruff adapter must exist');

    const pySpawn = await pyAdapter.resolveSpawn(projectDir, projectDir, join(projectDir, 'app.py'));
    assert(pySpawn, 'python adapter should resolve managed pyright');
    assert.equal(pySpawn.command, process.execPath);
    assert.deepEqual(pySpawn.args, [managedEntry, '--stdio']);
    assert.equal(
      (pySpawn.defaultSettings?.python as { analysis?: { autoImportCompletions?: boolean } })
        ?.analysis?.autoImportCompletions,
      true,
    );

    const ruffSpawn = await ruffAdapter.resolveSpawn(projectDir, projectDir, join(projectDir, 'app.py'));
    assert(ruffSpawn, 'ruff adapter should resolve ruff server');
    assert.equal(ruffSpawn.command, ruffBin);
    assert.deepEqual(ruffSpawn.args, ['server']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('adapters: Go (gopls) and Rust (rust-analyzer) supply mature community defaultSettings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-go-rs-'));
  try {
    const projectDir = join(dir, 'proj');
    const binDir = join(dir, 'bin');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'go.mod'), 'module example.com/demo\n', 'utf8');
    await writeFile(join(projectDir, 'Cargo.toml'), '[package]\nname = "demo"\n', 'utf8');
    await createFakeBin(binDir, 'gopls');
    await createFakeBin(binDir, 'rust-analyzer');

    const probe: LspProbeEnv = { env: { PATH: binDir }, homeDir: dir, platform: 'linux' };
    const adapters = createDefaultLspAdapters(probe);

    const goAdapter = adapters.find((a) => a.id === 'go');
    assert(goAdapter);
    const goSpawn = await goAdapter.resolveSpawn(projectDir, projectDir);
    assert(goSpawn);
    const goplsSettings = goSpawn.defaultSettings?.gopls as {
      completeUnimported?: boolean;
      staticcheck?: boolean;
    };
    assert.equal(goplsSettings?.completeUnimported, true);
    assert.equal(goplsSettings?.staticcheck, true);

    const rustAdapter = adapters.find((a) => a.id === 'rust');
    assert(rustAdapter);
    const rustSpawn = await rustAdapter.resolveSpawn(projectDir, projectDir);
    assert(rustSpawn);
    const raSettings = rustSpawn.defaultSettings?.['rust-analyzer'] as {
      check?: { command?: string };
    };
    assert.equal(raSettings?.check?.command, 'clippy');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('adapters: HTML/CSS/JSON/YAML/C++/Java community LSPs resolve roots and binaries cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-all-langs-'));
  try {
    const projectDir = join(dir, 'proj');
    const binDir = join(dir, 'bin');
    const localNodeBin = join(projectDir, 'node_modules', '.bin');
    await mkdir(join(projectDir, 'src'), { recursive: true });
    await writeFile(join(projectDir, 'compile_commands.json'), '[]', 'utf8');
    await writeFile(join(projectDir, 'pom.xml'), '<project/>', 'utf8');

    const htmlBin = await createFakeBin(localNodeBin, 'vscode-html-language-server');
    const cssBin = await createFakeBin(localNodeBin, 'vscode-css-language-server');
    const jsonBin = await createFakeBin(localNodeBin, 'vscode-json-language-server');
    const yamlBin = await createFakeBin(binDir, 'yaml-language-server');
    const clangdBin = await createFakeBin(binDir, 'clangd');
    const jdtlsBin = await createFakeBin(binDir, 'jdtls');

    const probe: LspProbeEnv = { env: { PATH: binDir }, homeDir: dir, platform: 'linux' };
    const adapters = createDefaultLspAdapters(probe);
    const byId = new Map(adapters.map((a) => [a.id, a]));

    const htmlSpawn = await byId.get('html')?.resolveSpawn(projectDir, projectDir);
    assert.equal(htmlSpawn?.command, htmlBin);
    assert.deepEqual(htmlSpawn?.args, ['--stdio']);

    const cssSpawn = await byId.get('css')?.resolveSpawn(projectDir, projectDir);
    assert.equal(cssSpawn?.command, cssBin);
    assert.deepEqual(cssSpawn?.args, ['--stdio']);

    const jsonSpawn = await byId.get('json')?.resolveSpawn(projectDir, projectDir);
    assert.equal(jsonSpawn?.command, jsonBin);
    assert.deepEqual(jsonSpawn?.args, ['--stdio']);

    const yamlSpawn = await byId.get('yaml')?.resolveSpawn(projectDir, projectDir);
    assert.equal(yamlSpawn?.command, yamlBin);
    assert.deepEqual(yamlSpawn?.args, ['--stdio']);

    const clangdRoot = await byId
      .get('clangd')
      ?.resolveRoot(join(projectDir, 'src', 'main.cpp'), projectDir);
    assert.equal(clangdRoot, projectDir);
    const clangdSpawn = await byId.get('clangd')?.resolveSpawn(projectDir, projectDir);
    assert(clangdSpawn);
    assert.equal(clangdSpawn.command, clangdBin);
    assert(clangdSpawn.args?.includes('--background-index'));
    assert(clangdSpawn.args?.includes('--clang-tidy'));

    const javaRoot = await byId
      .get('java')
      ?.resolveRoot(join(projectDir, 'src', 'Main.java'), projectDir);
    assert.equal(javaRoot, projectDir);
    const javaSpawn = await byId.get('java')?.resolveSpawn(projectDir, projectDir);
    assert.equal(javaSpawn?.command, jdtlsBin);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP E2E: dual Python LSPs (pyright + ruff) merge diagnostics and Quick Fixes concurrently on .py', async () => {
  const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-dual-py-'));
  const projectRoot = join(workRoot, 'proj');
  await mkdir(projectRoot, { recursive: true });
  const pySource = 'import os\n\nx: int = "bad"\n';
  await writeFile(join(projectRoot, 'app.py'), pySource, 'utf8');

  const pyrightScript = join(workRoot, 'mock-pyright.mjs');
  const ruffScript = join(workRoot, 'mock-ruff.mjs');

  const makeMockServer = (code: string, line: number, title: string, newText: string, endLine: number, endChar: number) => `
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}
process.stdin.on('data', (chunk) => {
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
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { textDocumentSync: 1, codeActionProvider: true } } });
    } else if (msg.method === 'textDocument/didOpen') {
      const uri = msg.params.textDocument.uri;
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: {
            uri,
            diagnostics: [{
              range: { start: { line: ${line}, character: 0 }, end: { line: ${endLine}, character: ${endChar} } },
              severity: 1,
              code: ${JSON.stringify(code)},
              message: ${JSON.stringify(title)},
            }],
          },
        });
      }, 40);
    } else if (msg.method === 'textDocument/codeAction') {
      const diags = msg.params?.context?.diagnostics ?? [];
      const matched = diags.some((d) => String(d.code) === ${JSON.stringify(code)});
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: matched ? [{
          title: ${JSON.stringify(title)},
          kind: 'quickfix',
          edit: {
            changes: {
              [msg.params.textDocument.uri]: [{
                range: { start: { line: ${line}, character: 0 }, end: { line: ${endLine}, character: ${endChar} } },
                newText: ${JSON.stringify(newText)},
              }],
            },
          },
        }] : [],
      });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
  }
});
`;

  await writeFile(pyrightScript, makeMockServer('reportAssignmentType', 2, 'Change annotation to str', 'x: str = "bad"', 2, 14), 'utf8');
  await writeFile(ruffScript, makeMockServer('F401', 0, 'Remove unused import `os`', '', 1, 0), 'utf8');

  const adapters: LspServerAdapter[] = [
    {
      id: 'python',
      languageIds: ['python'],
      extensions: ['.py'],
      resolveRoot: async () => projectRoot,
      resolveSpawn: async () => ({
        serverId: 'python',
        backend: 'stdio',
        languageIds: ['python'],
        root: projectRoot,
        command: process.execPath,
        args: [pyrightScript],
      }),
    },
    {
      id: 'ruff',
      languageIds: ['python'],
      extensions: ['.py'],
      resolveRoot: async () => projectRoot,
      resolveSpawn: async () => ({
        serverId: 'ruff',
        backend: 'stdio',
        languageIds: ['python'],
        root: projectRoot,
        command: process.execPath,
        args: [ruffScript],
      }),
    },
  ];

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    adapters,
  });
  const handleLsp = createLspRoutes({
    lsp: manager,
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    isShuttingDown: () => false,
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean);
    const handled = await handleLsp({ req, res, url, parts, method: req.method ?? 'GET' } as Parameters<typeof handleLsp>[0]);
    if (handled === false) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const postJson = async <T>(path: string, payload: unknown): Promise<T> => {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 200, `Unexpected HTTP ${res.status} on ${path}`);
    return (await res.json()) as T;
  };

  try {
    await postJson('/api/projects/p1/lsp/sync', { path: 'app.py', content: pySource });

    const [ruffActs, pyrightActs] = await Promise.all([
      postJson<{ actions: Array<{ title: string; serverId?: string; edit?: { changes: unknown[] } }> }>(
        '/api/projects/p1/lsp/code-actions',
        { path: 'app.py', range: { line: 1, column: 1, endLine: 1, endColumn: 10 } },
      ),
      postJson<{ actions: Array<{ title: string; serverId?: string; edit?: { changes: unknown[] } }> }>(
        '/api/projects/p1/lsp/code-actions',
        { path: 'app.py', range: { line: 3, column: 1, endLine: 3, endColumn: 14 } },
      ),
    ]);

    const removeUnused = ruffActs.actions.find((a) => a.title === 'Remove unused import `os`');
    const fixType = pyrightActs.actions.find((a) => a.title === 'Change annotation to str');
    assert(removeUnused?.edit, 'Expected Ruff quickfix on line 1');
    assert.equal(removeUnused.serverId, 'ruff');
    assert(fixType?.edit, 'Expected Pyright quickfix on line 3');
    assert.equal(fixType.serverId, 'python');

    await postJson('/api/projects/p1/lsp/apply-workspace-edit', { changes: removeUnused.edit.changes });
    const after = await readFile(join(projectRoot, 'app.py'), 'utf8');
    assert.equal(after.includes('import os'), false);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await manager.disposeAll();
    await rm(workRoot, { recursive: true, force: true });
  }
});
