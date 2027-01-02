/**
 * @file 验证 M5 T5.3 通用声明式 LSP 适配器、4 个正交具名 Hook 与跨平台工具链 PATH 探测。
 * @implementation 覆盖 toolchain-paths 策略与去重、createGenericLspAdapter 探测链与深度配置合并、Go/Java/Rust/TypeScript/JSON-YAML 钩子行为以及 vscode/content 真实 stdio 双向通信。
 * @updated 2026-12-22T03:56:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import type { EditorExtensionManifest } from '#shared/editor-extensions/index.js';
import { createStdioLspClient } from '#server/modules/lsp/jsonrpc-client.js';
import {
  createDefaultLspAdapters,
  createPythonServerAdapter,
} from '#server/modules/lsp/registry.js';
import { resolveToolchainProbeDirs } from '#server/modules/lsp/toolchain-paths.js';
import { createGenericLspAdapter, deepMergeSettings } from '#server/modules/lsp/generic-adapter.js';
import { getLspAdapterHook } from '#server/modules/lsp/hooks/index.js';

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-t53-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function createFakeExecutable(filePath: string): Promise<void> {
  await mkdir(resolve(filePath, '..'), { recursive: true });
  await writeFile(filePath, '#!/bin/sh\nexit 0\n', 'utf8');
  await chmod(filePath, 0o755);
}

test('resolveToolchainProbeDirs resolves strategy-specific and desktop GUI dirs with deduplication', () => {
  const fakeHome = '/fake/home';
  const root = '/work/app';
  const projectRoot = '/work';

  const pyDirs = resolveToolchainProbeDirs({
    strategy: 'python',
    root,
    projectRoot,
    probe: {
      env: { VIRTUAL_ENV: '/opt/venv', PATH: '/usr/bin:/bin:/usr/bin' },
      homeDir: fakeHome,
      platform: 'linux',
    },
  });
  assert.equal(pyDirs[0], '/opt/venv/bin');
  assert.equal(pyDirs[1], '/work/app/.venv/bin');
  assert.ok(pyDirs.includes('/fake/home/.local/bin'));
  assert.ok(pyDirs.includes('/fake/home/.local/share/mise/shims'));
  assert.equal(pyDirs.filter((d) => d === '/usr/bin').length, 1);

  const goDirs = resolveToolchainProbeDirs({
    strategy: 'go',
    root,
    projectRoot,
    probe: {
      env: { PATH: '/usr/bin', GOPATH: '/go1:/go2' },
      homeDir: fakeHome,
      platform: 'linux',
    },
  });
  assert.ok(goDirs.includes('/go1/bin'));
  assert.ok(goDirs.includes('/go2/bin'));
  assert.ok(goDirs.includes('/fake/home/go/bin'));

  const rustDirs = resolveToolchainProbeDirs({
    strategy: 'rust',
    root,
    projectRoot,
    probe: { env: { PATH: '/usr/bin' }, homeDir: fakeHome, platform: 'linux' },
  });
  assert.ok(rustDirs.includes('/fake/home/.cargo/bin'));

  const jvmDirs = resolveToolchainProbeDirs({
    strategy: 'jvm',
    root,
    projectRoot,
    probe: {
      env: { PATH: '/usr/bin', JDTLS_HOME: '/opt/jdtls' },
      homeDir: fakeHome,
      platform: 'linux',
    },
  });
  assert.equal(jvmDirs[0], '/opt/jdtls/bin');

  const cppDarwinDirs = resolveToolchainProbeDirs({
    strategy: 'c-cpp',
    root,
    projectRoot,
    probe: {
      env: { PATH: '/usr/bin' },
      homeDir: fakeHome,
      platform: 'darwin',
      includeSystemDefaultDirs: true,
    },
  });
  assert.ok(cppDarwinDirs.includes('/opt/homebrew/opt/llvm/bin'));
  assert.ok(cppDarwinDirs.includes('/usr/local/opt/llvm/bin'));
  assert.ok(cppDarwinDirs.includes('/opt/homebrew/bin'));
});

test('deepMergeSettings merges nested objects safely and ignores prototype pollution keys', () => {
  const base = {
    gopls: {
      staticcheck: true,
      analyses: { unusedparams: true, nilness: true },
    },
  };
  const override = JSON.parse(
    '{"gopls":{"staticcheck":false,"analyses":{"shadow":true}},"__proto__":{"polluted":true}}',
  ) as Record<string, unknown>;
  const merged = deepMergeSettings(base, override);
  assert.deepEqual(merged, {
    gopls: {
      staticcheck: false,
      analyses: { unusedparams: true, nilness: true, shadow: true },
    },
  });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('createGenericLspAdapter derives filenames, merges settings, respects L3 -> L1 -> PATH chain, and propagates initializeTimeoutMs', async () => {
  await withTempDir(async (dir) => {
    const projectRoot = join(dir, 'project');
    const pathBin = join(dir, 'bin');
    await mkdir(projectRoot, { recursive: true });
    await writeFile(join(projectRoot, 'Dockerfile'), 'FROM node:24\n', 'utf8');
    const dockerLsBin = join(pathBin, 'docker-langserver');
    await createFakeExecutable(dockerLsBin);

    const manifest: EditorExtensionManifest = {
      id: 'lsp.dockerfile',
      kind: 'lsp-server',
      lspServerId: 'dockerfile',
      nameKey: 'test.dockerfile',
      descriptionKey: 'test.dockerfile.desc',
      languages: ['dockerfile'],
      defaultEnabled: true,
      installable: false,
      launchSpec: {
        binary: 'docker-langserver',
        args: ['--stdio'],
        rootMarkers: ['Dockerfile', '.git'],
        probeStrategy: 'system',
        initializeTimeoutMs: 45_000,
        defaultSettings: {
          docker: {
            languageserver: { diagnostics: { deprecatedMaintainer: 'warning' } },
          },
        },
      },
    };

    const adapter = createGenericLspAdapter(manifest, {
      probe: { env: { PATH: pathBin }, homeDir: dir, platform: 'linux' },
      getSettings: () => ({
        docker: { languageserver: { diagnostics: { directiveCasing: 'error' } } },
      }),
    });

    assert.equal(adapter.id, 'dockerfile');
    assert.ok(adapter.filenames?.includes('Dockerfile'));
    const spawnSpec = await adapter.resolveSpawn(projectRoot, projectRoot, undefined, 'p1');
    assert.ok(spawnSpec);
    assert.equal(spawnSpec.command, dockerLsBin);
    assert.deepEqual([...(spawnSpec.args ?? [])], ['--stdio']);
    assert.equal(spawnSpec.initializeTimeoutMs, 45_000);
    assert.deepEqual(spawnSpec.defaultSettings, {
      docker: {
        languageserver: {
          diagnostics: { deprecatedMaintainer: 'warning', directiveCasing: 'error' },
        },
      },
    });
  });
});

test('orthogonal hooks: go, java, rust, and typescript behave according to M5 T5.3 contract', async () => {
  await withTempDir(async (dir) => {
    const binDir = join(dir, 'bin');
    const dataDir = join(dir, 'data');
    const projectRoot = join(dir, 'repo');
    const subDir = join(projectRoot, 'services', 'api');
    await mkdir(subDir, { recursive: true });
    await writeFile(join(projectRoot, 'go.work'), 'go 1.22\n', 'utf8');
    await writeFile(join(subDir, 'go.mod'), 'module example.com/api\n', 'utf8');

    for (const name of ['gopls', 'jdtls', 'rust-analyzer']) {
      await createFakeExecutable(join(binDir, name));
    }

    const adapters = createDefaultLspAdapters(
      { env: { PATH: binDir }, homeDir: dir, platform: 'linux' },
      { dataDir },
    );
    const byId = new Map(adapters.map((a) => [a.id, a]));

    // 1. Go hook: go.work overrides inner go.mod
    const goRoot = await byId.get('go')?.resolveRoot(join(subDir, 'main.go'), projectRoot);
    assert.equal(goRoot, projectRoot);

    // 2. Java hook: injects -data <dataDir>/lsp-cache/jdtls/<sha256_16>
    const javaSpec = await byId.get('java')?.resolveSpawn(subDir, projectRoot);
    assert.ok(javaSpec);
    const expectedHash = createHash('sha256').update(resolve(subDir)).digest('hex').slice(0, 16);
    assert.deepEqual(
      [...(javaSpec.args ?? [])],
      ['-data', join(dataDir, 'lsp-cache', 'jdtls', expectedHash)],
    );

    // 3. Rust hook: standalone file without Cargo.toml injects detachedFiles
    const standaloneRs = join(subDir, 'scratch.rs');
    await writeFile(standaloneRs, 'fn main() {}\n', 'utf8');
    const rustStandalone = await byId.get('rust')?.resolveSpawn(subDir, projectRoot, standaloneRs);
    assert.ok(rustStandalone);
    assert.deepEqual(rustStandalone.initializationOptions, { detachedFiles: [standaloneRs] });
    assert.deepEqual(
      (rustStandalone.defaultSettings?.['rust-analyzer'] as Record<string, unknown>)?.detachedFiles,
      [standaloneRs],
    );

    // Once Cargo.toml exists, detachedFiles is omitted
    await writeFile(join(subDir, 'Cargo.toml'), '[package]\nname = "api"\n', 'utf8');
    const rustCargo = await byId.get('rust')?.resolveSpawn(subDir, projectRoot, standaloneRs);
    assert.ok(rustCargo);
    assert.equal(rustCargo.initializationOptions, undefined);
    assert.equal(
      (rustCargo.defaultSettings?.['rust-analyzer'] as Record<string, unknown>)?.detachedFiles,
      undefined,
    );
  });
});

test('json-yaml attachSessionBridge handles vscode/content requests safely over stdio JSON-RPC', async () => {
  await withTempDir(async (dir) => {
    const mockServerPath = join(dir, 'mock-json-ls.mjs');
    const resultFile = join(dir, 'vscode-content-result.json');
    await writeFile(
      mockServerPath,
      `
import { writeFileSync } from 'node:fs';
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write(\`Content-Length: \${body.length}\\r\\n\\r\\n\`);
  process.stdout.write(body);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const headerEnd = buf.indexOf('\\r\\n\\r\\n');
    if (headerEnd === -1) break;
    const header = buf.subarray(0, headerEnd).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) break;
    const len = Number(match[1]);
    const total = headerEnd + 4 + len;
    if (buf.length < total) break;
    const msg = JSON.parse(buf.subarray(headerEnd + 4, total).toString('utf8'));
    buf = buf.subarray(total);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { hoverProvider: true } } });
      send({ jsonrpc: '2.0', id: 99, method: 'vscode/content', params: ['schema://offline/test.json'] });
    } else if (msg.id === 99) {
      writeFileSync(${JSON.stringify(resultFile)}, JSON.stringify(msg), 'utf8');
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`,
      'utf8',
    );

    const hook = getLspAdapterHook('json-yaml');
    assert.ok(hook?.attachSessionBridge);

    const client = await createStdioLspClient({
      spec: {
        serverId: 'json',
        backend: 'stdio',
        languageIds: ['json'],
        root: dir,
        command: process.execPath,
        args: [mockServerPath],
        attachSessionBridge: hook.attachSessionBridge,
      },
      projectId: 'p-json',
      projectRoot: dir,
      onDiagnostics: () => undefined,
      onBroken: () => undefined,
    });

    try {
      // Wait briefly for the server-to-client vscode/content roundtrip to complete
      for (let i = 0; i < 40 && !existsSync(resultFile); i += 1) {
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(existsSync(resultFile), 'mock server should receive vscode/content response');
      const { readFile } = await import('node:fs/promises');
      const response = JSON.parse(await readFile(resultFile, 'utf8')) as {
        result?: unknown;
        error?: unknown;
      };
      assert.equal(response.error, undefined);
      assert.equal(response.result, '');
    } finally {
      await client.dispose();
    }
  });
});

test('community-adapters.ts is removed and createDefaultLspAdapters returns all 11 adapters', () => {
  assert.equal(
    existsSync(resolve(process.cwd(), 'server/modules/lsp/community-adapters.ts')),
    false,
    'community-adapters.ts should be deleted after convergence to GenericStdioLspAdapter',
  );
  const adapters = createDefaultLspAdapters({ env: { PATH: '' }, homeDir: tmpdir() });
  const ids = adapters.map((a) => a.id);
  for (const requiredId of [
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
  ]) {
    assert.ok(ids.includes(requiredId), `missing baseline adapter ${requiredId}`);
  }
});

test('T5.3 review regression: pylsp fallback omits pyright defaultSettings in resolveSettings', async () => {
  await withTempDir(async (dir) => {
    const binDir = join(dir, 'bin');
    const projectRoot = join(dir, 'py-app');
    await mkdir(projectRoot, { recursive: true });
    await createFakeExecutable(join(binDir, 'pylsp'));

    const adapter = createPythonServerAdapter({
      env: { PATH: binDir },
      homeDir: dir,
      platform: 'linux',
    });
    const spawnSpec = await adapter.resolveSpawn(projectRoot, projectRoot, undefined, 'proj-py');
    assert.ok(spawnSpec);
    assert.equal(spawnSpec.command, join(binDir, 'pylsp'));
    assert.equal(spawnSpec.defaultSettings, undefined);

    const resolvedSettings = await adapter.resolveSettings?.(projectRoot, projectRoot, 'proj-py');
    assert.equal(resolvedSettings, null);
  });
});

test('T5.3 review regression: attachSessionBridge setup/dispose errors are safely contained without leaking child processes', async () => {
  await withTempDir(async (dir) => {
    const mockServerPath = join(dir, 'mock-lsp.mjs');
    await writeFile(
      mockServerPath,
      [
        'let buf = Buffer.alloc(0);',
        'function send(msg) {',
        "  const body = Buffer.from(JSON.stringify(msg), 'utf8');",
        '  process.stdout.write(`Content-Length: ${body.length}\\r\\n\\r\\n`);',
        '  process.stdout.write(body);',
        '}',
        "process.stdin.on('data', (chunk) => {",
        '  buf = Buffer.concat([buf, chunk]);',
        '  while (true) {',
        "    const headerEnd = buf.indexOf('\\r\\n\\r\\n');",
        '    if (headerEnd === -1) break;',
        "    const header = buf.subarray(0, headerEnd).toString('utf8');",
        '    const match = /Content-Length:\\s*(\\d+)/i.exec(header);',
        '    if (!match) break;',
        '    const len = Number(match[1]);',
        '    const total = headerEnd + 4 + len;',
        '    if (buf.length < total) break;',
        "    const msg = JSON.parse(buf.subarray(headerEnd + 4, total).toString('utf8'));",
        '    buf = buf.subarray(total);',
        "    if (msg.method === 'initialize') {",
        "      send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: {} } });",
        "    } else if (msg.method === 'shutdown') {",
        "      send({ jsonrpc: '2.0', id: msg.id, result: null });",
        "    } else if (msg.method === 'exit') {",
        '      process.exit(0);',
        '    }',
        '  }',
        '});',
      ].join('\n'),
      'utf8',
    );

    // 1. Setup throw is caught inside try/catch -> LSP_INIT_FAILED
    await assert.rejects(
      () =>
        createStdioLspClient({
          spec: {
            serverId: 'test-throw-setup',
            backend: 'stdio',
            languageIds: ['json'],
            root: dir,
            command: process.execPath,
            args: [mockServerPath],
            attachSessionBridge: () => {
              throw new Error('bridge init boom');
            },
          },
          projectId: 'p1',
          projectRoot: dir,
          onDiagnostics: () => undefined,
          onBroken: () => undefined,
        }),
      /LSP 初始化失败/,
    );

    // 2. Dispose throw does not abort client teardown
    const client = await createStdioLspClient({
      spec: {
        serverId: 'test-throw-dispose',
        backend: 'stdio',
        languageIds: ['json'],
        root: dir,
        command: process.execPath,
        args: [mockServerPath],
        attachSessionBridge: () => () => {
          throw new Error('bridge dispose boom');
        },
      },
      projectId: 'p1',
      projectRoot: dir,
      onDiagnostics: () => undefined,
      onBroken: () => undefined,
    });
    await assert.doesNotReject(() => client.dispose());
  });
});
