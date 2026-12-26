/**
 * @file 验证完整 VS Code 级 TypeScript Quick Fix 与重构链路（executeCommand/applyEdit、多文件 CodeAction、伴随包托管安装与引擎切换）。
 * @implementation 使用可控 Mock stdio LSP 进程验证 workspace/executeCommand 与服务端反向 workspace/applyEdit 捕获及 fail-closed 拦截，验证 tarball 安装器伴随包安全解压，以及 TypeScript 适配器 auto/tsserver/ts7-native 引擎解析与服务卸载联动。
 * @updated 2026-12-21T21:10:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { getBuiltinEditorExtensionManifest } from '#shared/editor-extensions/index.js';
import { createEditorExtensionService } from '#server/modules/editor-extensions/service.js';
import { installManagedExtensionPackage } from '#server/modules/editor-extensions/tarball-installer.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import { createTypeScriptServerAdapter } from '#server/modules/lsp/registry.js';
import {
  applyWorkspaceEditToDisk,
  normalizeProtocolCodeActions,
  normalizeProtocolWorkspaceEditStrict,
} from '#server/modules/lsp/workspace-edit.js';
import { pathToFileURL } from 'node:url';
import type { LspServerAdapter } from '#server/modules/lsp/types.js';

function createTarGz(files: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(name, 0, Math.min(name.length, 100), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write(
      `${Math.floor(Date.now() / 1000)
        .toString(8)
        .padStart(11, '0')}\0`,
      136,
      12,
      'ascii',
    );
    header.write('        ', 148, 8, 'ascii');
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i] ?? 0;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    blocks.push(header);
    blocks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad > 0) blocks.push(Buffer.alloc(pad, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(blocks));
}

function sha512Integrity(buf: Buffer): string {
  return `sha512-${createHash('sha512').update(buf).digest('base64')}`;
}

test('Phase 1: workspace/executeCommand captures server workspace/applyEdit and rejects unsolicited edits fail-closed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-cmd-'));
  try {
    const mockServerPath = join(dir, 'mock-lsp.mjs');
    const projectRoot = join(dir, 'workspace');
    await mkdir(projectRoot, { recursive: true });
    await writeFile(join(projectRoot, 'demo.ts'), 'const unused = 1;\n', 'utf8');
    await writeFile(join(projectRoot, 'other.ts'), 'export const x = 1;\n', 'utf8');

    const mockServerScript = `
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

let buf = Buffer.alloc(0);
let nextId = 1000;
const pending = new Map();

function send(msg) {
  const json = JSON.stringify(msg);
  const frame = 'Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\\r\\n\\r\\n' + json;
  process.stdout.write(frame);
}

function sendRequest(method, params) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
  });
}

process.stdin.on('data', async (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const sep = buf.indexOf('\\r\\n\\r\\n');
    if (sep < 0) break;
    const header = buf.subarray(0, sep).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) break;
    const len = Number(match[1]);
    const total = sep + 4 + len;
    if (buf.length < total) break;
    const body = buf.subarray(sep + 4, total).toString('utf8');
    buf = buf.subarray(total);
    const msg = JSON.parse(body);

    if (msg.id !== undefined && msg.method === undefined) {
      const resolver = pending.get(msg.id);
      if (resolver) {
        pending.delete(msg.id);
        resolver(msg.result);
      }
      continue;
    }

    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
            executeCommandProvider: {
              commands: [
                '_test.applyRefactor',
                '_test.unsolicitedCheck',
                '_test.getUnsolicitedResult',
                '_test.partialEscapeEdit',
                '_test.duplicateSameFileEdit',
                '_test.concurrentEdit',
              ],
            },
          },
        },
      });
    } else if (msg.method === 'textDocument/codeAction') {
      const uri = msg.params.textDocument.uri;
      const otherUri = pathToFileURL(join(${JSON.stringify(projectRoot)}, 'other.ts')).href;
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: [
          {
            title: 'Refactor via command',
            kind: 'refactor.rewrite',
            command: {
              title: 'Refactor via command',
              command: '_test.applyRefactor',
              arguments: [uri, otherUri],
            },
          },
          {
            title: 'Raw command action',
            command: '_test.applyRefactor',
            arguments: [uri, otherUri],
          },
        ],
      });
    } else if (msg.method === 'workspace/executeCommand') {
      if (msg.params.command === '_test.applyRefactor') {
        const [uri, otherUri] = msg.params.arguments;
        const applyRes = await sendRequest('workspace/applyEdit', {
          label: 'Refactor',
          edit: {
            changes: {
              [uri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 17 } }, newText: 'export const used = 1;' }],
              [otherUri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 19 } }, newText: 'export const x = 2;' }],
            },
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { appliedFromServer: applyRes.applied } });
      } else if (msg.params.command === '_test.partialEscapeEdit') {
        const insideUri = pathToFileURL(join(${JSON.stringify(projectRoot)}, 'demo.ts')).href;
        const outsideUri = pathToFileURL('/etc/passwd').href;
        const applyRes = await sendRequest('workspace/applyEdit', {
          edit: {
            changes: {
              [insideUri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: 'ok' }],
              [outsideUri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: 'hack' }],
            },
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { appliedFromServer: applyRes.applied } });
      } else if (msg.params.command === '_test.duplicateSameFileEdit') {
        const insideUri = pathToFileURL(join(${JSON.stringify(projectRoot)}, 'demo.ts')).href;
        const first = await sendRequest('workspace/applyEdit', {
          edit: {
            changes: {
              [insideUri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, newText: 'let' }],
            },
          },
        });
        const second = await sendRequest('workspace/applyEdit', {
          edit: {
            changes: {
              [insideUri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'var' }],
            },
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { first: first.applied, second: second.applied } });
      } else if (msg.params.command === '_test.concurrentEdit') {
        const [targetName, text, delayMs] = msg.params.arguments;
        await new Promise((r) => setTimeout(r, delayMs));
        const uri = pathToFileURL(join(${JSON.stringify(projectRoot)}, targetName)).href;
        const applyRes = await sendRequest('workspace/applyEdit', {
          edit: {
            changes: {
              [uri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: text }],
            },
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { targetName, applied: applyRes.applied } });
      } else if (msg.params.command === '_test.unsolicitedCheck') {
        send({ jsonrpc: '2.0', id: msg.id, result: { ok: true } });
        setTimeout(async () => {
          const uri = pathToFileURL(join(${JSON.stringify(projectRoot)}, 'demo.ts')).href;
          const res = await sendRequest('workspace/applyEdit', {
            edit: {
              changes: {
                [uri]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: 'x' }],
              },
            },
          });
          globalThis.__unsolicitedResult = res;
        }, 15);
      } else if (msg.params.command === '_test.getUnsolicitedResult') {
        send({ jsonrpc: '2.0', id: msg.id, result: globalThis.__unsolicitedResult ?? null });
      }
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`;
    await writeFile(mockServerPath, mockServerScript, 'utf8');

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
        args: [mockServerPath],
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [adapter],
    });

    try {
      await manager.syncDocument('p1', 'demo.ts', 'const unused = 1;\n', 1);
      const actions = await manager.getCodeActions('p1', 'demo.ts', {
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 10,
      });

      const refactorAction = actions.find((a) => a.title === 'Refactor via command');
      assert.ok(refactorAction, 'command-backed CodeAction should be surfaced');
      assert.equal(refactorAction.command?.command, '_test.applyRefactor');

      const rawCmdAction = actions.find((a) => a.title === 'Raw command action');
      assert.ok(rawCmdAction, 'raw LSP Command item should be normalized to CodeAction');
      assert.equal(rawCmdAction.command?.command, '_test.applyRefactor');

      // Execute command -> captures multi-file workspace/applyEdit
      const execRes = await manager.executeCommand(
        'p1',
        'demo.ts',
        refactorAction.command!.command,
        refactorAction.command!.arguments,
        { serverId: 'typescript' },
      );
      assert.deepEqual(execRes.result, { appliedFromServer: true });
      assert.ok(execRes.edit, 'server-initiated workspace/applyEdit must be returned');
      assert.equal(execRes.edit.changes.length, 2);
      assert.equal(execRes.edit.changes[0]?.path, 'demo.ts');
      assert.equal(execRes.edit.changes[0]?.edits[0]?.newText, 'export const used = 1;');
      assert.equal(execRes.edit.changes[1]?.path, 'other.ts');
      assert.equal(execRes.edit.changes[1]?.edits[0]?.newText, 'export const x = 2;');

      // Security: partial path-escape workspace/applyEdit (valid + outside root) must be rejected fail-closed
      const escapeRes = await manager.executeCommand(
        'p1',
        'demo.ts',
        '_test.partialEscapeEdit',
        [],
        { serverId: 'typescript' },
      );
      assert.deepEqual(escapeRes.result, { appliedFromServer: false });
      assert.equal(escapeRes.edit, undefined);

      // Correctness: second sequential applyEdit on the same file in one command is rejected fail-closed
      const dupRes = await manager.executeCommand(
        'p1',
        'demo.ts',
        '_test.duplicateSameFileEdit',
        [],
        { serverId: 'typescript' },
      );
      assert.deepEqual(dupRes.result, { first: true, second: false });
      assert.equal(dupRes.edit?.changes.length, 1);
      assert.equal(dupRes.edit?.changes[0]?.edits[0]?.newText, 'let');

      // Concurrency: parallel executeCommand calls are serialized without cross-contaminating edits
      const [c1, c2] = await Promise.all([
        manager.executeCommand('p1', 'demo.ts', '_test.concurrentEdit', ['demo.ts', 'FIRST', 30], {
          serverId: 'typescript',
        }),
        manager.executeCommand('p1', 'demo.ts', '_test.concurrentEdit', ['other.ts', 'SECOND', 5], {
          serverId: 'typescript',
        }),
      ]);
      assert.equal(c1.edit?.changes.length, 1);
      assert.equal(c1.edit?.changes[0]?.path, 'demo.ts');
      assert.equal(c1.edit?.changes[0]?.edits[0]?.newText, 'FIRST');
      assert.equal(c2.edit?.changes.length, 1);
      assert.equal(c2.edit?.changes[0]?.path, 'other.ts');
      assert.equal(c2.edit?.changes[0]?.edits[0]?.newText, 'SECOND');

      // Security: unsolicited workspace/applyEdit outside active executeCommand must be rejected
      await manager.executeCommand('p1', 'demo.ts', '_test.unsolicitedCheck', [], {
        serverId: 'typescript',
      });
      await new Promise((r) => setTimeout(r, 60));
      const unsolicited = await manager.executeCommand(
        'p1',
        'demo.ts',
        '_test.getUnsolicitedResult',
        [],
        { serverId: 'typescript' },
      );
      assert.equal((unsolicited.result as { applied?: boolean })?.applied, false);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Phase 1: normalizeProtocolCodeActions preserves command-only actions alongside edit-backed actions', () => {
  const projectRoot = '/tmp/proj';
  const normalized = normalizeProtocolCodeActions(
    [
      {
        title: 'Delete all unused declarations',
        kind: 'quickfix',
        command: {
          title: 'Delete all unused declarations',
          command: '_typescript.applyFixAllCodeAction',
          arguments: [{ tsActionId: 'unusedIdentifier' }],
        },
      },
      {
        title: 'No edit and no command',
        kind: 'quickfix',
      },
    ],
    projectRoot,
    'typescript',
  );
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0]?.title, 'Delete all unused declarations');
  assert.equal(normalized[0]?.command?.command, '_typescript.applyFixAllCodeAction');
  assert.equal(normalized[0]?.serverId, 'typescript');
});

test('Phase 2: tarball installer installs companion packages with SHA-512 verification and blocks path traversal', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-companion-'));
  try {
    const mainTar = createTarGz({
      'package/package.json': JSON.stringify({
        name: 'typescript-language-server',
        version: '6.1.0',
        bin: { 'typescript-language-server': 'lib/cli.mjs' },
      }),
      'package/lib/cli.mjs': 'console.log("tsls");\n',
    });
    const tsTar = createTarGz({
      'package/package.json': JSON.stringify({
        name: 'typescript',
        version: '5.9.3',
      }),
      'package/lib/tsserver.js': '// mock tsserver 5.9.3\n',
    });

    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url.endsWith('/typescript-language-server/latest')) {
        return new Response(
          JSON.stringify({
            version: '6.1.0',
            dist: {
              tarball: 'https://registry.npmjs.org/typescript-language-server/-/tsls-6.1.0.tgz',
              integrity: sha512Integrity(mainTar),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/tsls-6.1.0.tgz')) {
        return new Response(new Uint8Array(mainTar), { status: 200 });
      }
      if (url.endsWith('/typescript/5.9.3')) {
        return new Response(
          JSON.stringify({
            version: '5.9.3',
            dist: {
              tarball: 'https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz',
              integrity: sha512Integrity(tsTar),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/typescript-5.9.3.tgz')) {
        return new Response(new Uint8Array(tsTar), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const manifest = getBuiltinEditorExtensionManifest('lsp.typescript');
    assert.ok(manifest?.packageSpec);
    assert.equal(manifest.installable, true);

    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'lsp.typescript',
      spec: manifest.packageSpec,
      registryMode: 'npmjs',
      fetchImpl: mockFetch,
    });
    assert.equal(receipt.packageVersion, '6.1.0');
    assert.equal(receipt.entryRelativePath, 'lib/cli.mjs');
    assert.ok(requestedUrls.some((u) => u.endsWith('/typescript/5.9.3')));

    const tsServerFile = join(
      dataDir,
      'editor-extensions',
      'packages',
      'lsp.typescript',
      'node_modules',
      'typescript',
      'lib',
      'tsserver.js',
    );
    const tsServerContent = await readFile(tsServerFile, 'utf8');
    assert.match(tsServerContent, /mock tsserver 5\.9\.3/);

    // Security: path traversal in companion targetSubdir must be rejected
    await assert.rejects(
      () =>
        installManagedExtensionPackage({
          dataDir,
          extensionId: 'lsp.typescript-evil',
          spec: {
            packageName: 'typescript-language-server',
            binName: 'typescript-language-server',
            companionPackages: [
              { packageName: 'typescript', versionTag: '5.9.3', targetSubdir: '../escape' },
            ],
          },
          registryMode: 'npmjs',
          fetchImpl: mockFetch,
        }),
      /目标路径越界/,
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Phase 2: createTypeScriptServerAdapter honors auto/tsserver/ts7-native engines and companion tsserver.js', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ts-engine-'));
  try {
    const dataDir = join(dir, 'data');
    const projectDir = join(dir, 'project');
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, 'tsconfig.json'), '{}', 'utf8');

    // Empty PATH so system binaries don't interfere
    const emptyProbe = { env: { PATH: '' }, homeDir: dir };

    // 1. Before managed install: auto -> ts-native, tsserver -> null, ts7-native -> ts-native
    const autoBefore = createTypeScriptServerAdapter(emptyProbe, {
      dataDir,
      getSettings: () => ({ engine: 'auto' }),
    });
    const spawnAutoBefore = await autoBefore.resolveSpawn(projectDir, projectDir);
    assert.equal(spawnAutoBefore?.backend, 'ts-native');

    const forcedTsServerBefore = createTypeScriptServerAdapter(emptyProbe, {
      dataDir,
      getSettings: () => ({ engine: 'tsserver' }),
    });
    const spawnForcedBefore = await forcedTsServerBefore.resolveSpawn(projectDir, projectDir);
    assert.equal(spawnForcedBefore, null);

    // 2. Install managed lsp.typescript + companion typescript/lib/tsserver.js
    const pkgDir = join(dataDir, 'editor-extensions', 'packages', 'lsp.typescript');
    await mkdir(join(pkgDir, 'lib'), { recursive: true });
    await mkdir(join(pkgDir, 'node_modules', 'typescript', 'lib'), { recursive: true });
    await writeFile(join(pkgDir, 'lib', 'cli.mjs'), '// cli\n', 'utf8');
    await writeFile(
      join(pkgDir, 'node_modules', 'typescript', 'lib', 'tsserver.js'),
      '// ts5\n',
      'utf8',
    );
    await writeFile(
      join(pkgDir, 'install-receipt.json'),
      JSON.stringify({
        version: 1,
        extensionId: 'lsp.typescript',
        packageName: 'typescript-language-server',
        packageVersion: '6.1.0',
        integrity: 'sha512-test',
        platform: process.platform,
        arch: process.arch,
        entryRelativePath: 'lib/cli.mjs',
        entryKind: 'node-script',
        installedAt: new Date().toISOString(),
      }),
      'utf8',
    );

    // auto -> managed stdio with companion tsserver.js in initializationOptions
    const spawnAutoAfter = await autoBefore.resolveSpawn(projectDir, projectDir);
    assert.equal(spawnAutoAfter?.backend, 'stdio');
    assert.deepEqual(spawnAutoAfter?.initializationOptions, {
      preferences: {
        maximumHoverLength: 4000,
      },
      tsserver: {
        path: join(pkgDir, 'node_modules', 'typescript', 'lib', 'tsserver.js'),
      },
    });

    // ts7-native -> explicitly uses built-in TS7 Native even when managed TSServer is installed
    const nativeOnly = createTypeScriptServerAdapter(emptyProbe, {
      dataDir,
      getSettings: () => ({ engine: 'ts7-native' }),
    });
    const spawnNative = await nativeOnly.resolveSpawn(projectDir, projectDir);
    assert.equal(spawnNative?.backend, 'ts-native');

    // 3. EditorExtensionService.updateSettings on engine disposes running typescript server
    const disposedCalls: Array<{ projectId: string | null; serverId: string }> = [];
    const extService = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'p1' ? projectDir : null),
      getLspBridge: () => ({
        getStatus: () => ({ projectId: 'p1', servers: [], totalErrors: 0, totalWarnings: 0 }),
        restartServer: async () => undefined,
        disposeServer: async (projectId, serverId) => {
          disposedCalls.push({ projectId, serverId });
        },
        syncServerEnabled: async () => undefined,
      }),
    });

    await extService.updateSettings({
      extensionId: 'lsp.typescript',
      patch: { engine: 'ts7-native' },
      scope: 'project',
      projectId: 'p1',
    });
    assert.deepEqual(disposedCalls, [{ projectId: 'p1', serverId: 'typescript' }]);

    await extService.uninstall({ extensionId: 'lsp.typescript', projectId: 'p1' });
    assert.deepEqual(disposedCalls, [
      { projectId: 'p1', serverId: 'typescript' },
      { projectId: null, serverId: 'typescript' },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Phase 2 regression: cold-start push-only getCodeActions waits for first publishDiagnostics', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-cold-push-'));
  const scriptPath = join(dir, 'push-only-lsp.mjs');
  const filePath = join(dir, 'demo.ts');
  await writeFile(filePath, 'export class A implements Greeter {}\n', 'utf8');
  await writeFile(
    scriptPath,
    `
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
    const payload = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (payload.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: payload.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
          },
        },
      });
    } else if (payload.method === 'textDocument/didOpen') {
      const uri = payload.params.textDocument.uri;
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: {
            uri,
            diagnostics: [
              {
                range: { start: { line: 0, character: 13 }, end: { line: 0, character: 14 } },
                severity: 1,
                code: 2420,
                source: 'typescript',
                message: "Class 'A' incorrectly implements interface 'Greeter'.",
              },
            ],
          },
        });
      }, 90);
    } else if (payload.method === 'textDocument/codeAction') {
      const diags = payload.params?.context?.diagnostics ?? [];
      const actions = diags.some((d) => String(d.code) === '2420')
        ? [
            {
              title: "Implement interface 'Greeter'",
              kind: 'quickfix',
              edit: {
                changes: {
                  [payload.params.textDocument.uri]: [
                    {
                      range: { start: { line: 0, character: 35 }, end: { line: 0, character: 35 } },
                      newText: ' greet() { return ""; } ',
                    },
                  ],
                },
              },
            },
          ]
        : [];
      send({ jsonrpc: '2.0', id: payload.id, result: actions });
    } else if (payload.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: payload.id, result: null });
    }
  }
});
`,
    'utf8',
  );

  const adapter: LspServerAdapter = {
    id: 'typescript',
    languageIds: ['typescript'],
    extensions: ['.ts'],
    resolveRoot: async () => dir,
    resolveSpawn: async () => ({
      serverId: 'typescript',
      backend: 'stdio',
      languageIds: ['typescript'],
      root: dir,
      command: process.execPath,
      args: [scriptPath],
    }),
  };

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
    adapters: [adapter],
  });
  try {
    await manager.syncDocument('p1', 'demo.ts', 'export class A implements Greeter {}\n');
    // Immediately request code actions with zero manual delay
    const actions = await manager.getCodeActions('p1', 'demo.ts', {
      line: 1,
      column: 14,
      endLine: 1,
      endColumn: 15,
    });
    assert.equal(
      actions.some((a) => a.title === "Implement interface 'Greeter'"),
      true,
      `Expected Implement interface quickfix, got: ${actions.map((a) => a.title).join(', ')}`,
    );
  } finally {
    await manager.disposeAll();
    await rm(dir, { recursive: true, force: true });
  }
});

test('Phase 2 regression: CreateFile resource operation creates new files safely while preserving pre-flight safety', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-create-file-'));
  try {
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(join(dir, 'src', 'demo.ts'), 'export class Foo {}\n', 'utf8');

    const newFileUri = pathToFileURL(join(dir, 'src', 'Foo.ts')).href;
    const demoUri = pathToFileURL(join(dir, 'src', 'demo.ts')).href;
    const { edit, rejectedOutsideRoot } = normalizeProtocolWorkspaceEditStrict(
      {
        documentChanges: [
          { kind: 'create', uri: newFileUri },
          {
            textDocument: { uri: newFileUri },
            edits: [
              {
                range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                newText: 'export class Foo {}\n',
              },
            ],
          },
          {
            textDocument: { uri: demoUri },
            edits: [
              {
                range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
                newText: '',
              },
            ],
          },
        ],
      },
      dir,
    );
    assert.equal(rejectedOutsideRoot, false);
    assert(edit);
    const created = edit.changes.find((c) => c.path === 'src/Foo.ts');
    assert.equal(created?.createIfMissing, true);

    const applied = await applyWorkspaceEditToDisk({
      projectRoot: dir,
      changes: edit.changes,
    });
    assert.deepEqual(applied.appliedPaths.sort(), ['src/Foo.ts', 'src/demo.ts']);
    assert.equal(await readFile(join(dir, 'src', 'Foo.ts'), 'utf8'), 'export class Foo {}\n');
    assert.equal(await readFile(join(dir, 'src', 'demo.ts'), 'utf8'), '');

    // Security: CreateFile outside projectRoot must be rejected fail-closed
    const outsideRes = normalizeProtocolWorkspaceEditStrict(
      {
        documentChanges: [
          { kind: 'create', uri: pathToFileURL(join(dir, '..', 'escape.ts')).href },
        ],
      },
      dir,
    );
    assert.equal(outsideRes.rejectedOutsideRoot, true);
    assert.equal(outsideRes.edit, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
