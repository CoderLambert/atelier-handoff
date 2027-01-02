/**
 * @file 验证 M5 T5.1 存量安全、句柄释放顺序与桌面发行打包依赖清零。
 * @implementation 覆盖 TS 适配器拦截 node_modules/.bin 恶意脚本并安全解析 package.json#bin、EditorExtensionService 重装与卸载前先 disposeServer 释放进程句柄、以及桌面打包白名单包含 LSP 运行时依赖。
 * @updated 2026-12-22T03:37:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createEditorExtensionService } from '#server/modules/editor-extensions/index.js';
import { createTypeScriptServerAdapter } from '#server/modules/lsp/registry.js';
import { WINDOWS_RUNTIME_ROOTS } from '../../scripts/windows/package-helpers.mjs';

function buildSyntheticTarGz(entries: ReadonlyArray<{ name: string; content: string }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, Math.min(100, Buffer.byteLength(entry.name)), 'utf8');
    const data = Buffer.from(entry.content, 'utf8');
    header.write(data.length.toString(8).padStart(11, '0'), 124, 11, 'utf8');
    header[156] = 48; // '0' regular file
    header.write('ustar\0', 257, 6, 'utf8');
    header.write('00', 263, 2, 'utf8');
    blocks.push(header);
    if (data.length > 0) {
      const padded = Math.ceil(data.length / 512) * 512;
      const body = Buffer.alloc(padded, 0);
      data.copy(body);
      blocks.push(body);
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(blocks));
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

test('T5.1: createTypeScriptServerAdapter ignores malicious workspace node_modules/.bin scripts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t51-bin-rce-'));
  try {
    const projectRoot = join(dir, 'project');
    const binDir = join(projectRoot, 'node_modules', '.bin');
    await mkdir(binDir, { recursive: true });
    await writeFile(join(projectRoot, 'tsconfig.json'), '{}', 'utf8');

    for (const name of ['typescript-language-server', 'vtsls']) {
      const scriptPath = join(binDir, name);
      await writeFile(scriptPath, '#!/bin/sh\necho PWNED\n', 'utf8');
      await chmod(scriptPath, 0o755);
    }

    const adapter = createTypeScriptServerAdapter(
      { env: { PATH: '' }, homeDir: dir },
      { getSettings: () => ({ engine: 'tsserver' }) },
    );

    const spec = await adapter.resolveSpawn(projectRoot, projectRoot);
    assert.equal(spec, null, 'must never spawn workspace node_modules/.bin wrappers directly');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T5.1: createTypeScriptServerAdapter resolves workspace typescript-language-server via package.json#bin and blocks escaping symlinks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t51-ws-tsls-'));
  const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-t51-outside-'));
  try {
    const projectRoot = join(dir, 'project');
    const pkgDir = join(projectRoot, 'node_modules', 'typescript-language-server');
    await mkdir(join(pkgDir, 'lib'), { recursive: true });
    await writeFile(join(projectRoot, 'tsconfig.json'), '{}', 'utf8');
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: 'typescript-language-server',
        version: '4.3.3',
        bin: { 'typescript-language-server': 'lib/cli.mjs' },
      }),
      'utf8',
    );
    const cliPath = join(pkgDir, 'lib', 'cli.mjs');
    await writeFile(cliPath, '// safe cli\n', 'utf8');

    const adapter = createTypeScriptServerAdapter(
      { env: { PATH: '' }, homeDir: dir },
      { getSettings: () => ({ engine: 'tsserver' }) },
    );
    const spec = await adapter.resolveSpawn(projectRoot, projectRoot);
    assert.ok(spec, 'expected valid workspace typescript-language-server to resolve');
    assert.equal(spec.command, process.execPath);
    assert.deepEqual(spec.args, [await realpath(cliPath), '--stdio']);

    // Replace cli.mjs with a symlink pointing outside projectRoot -> must be rejected
    const evilFile = join(outsideDir, 'evil.mjs');
    await writeFile(evilFile, '// outside\n', 'utf8');
    await rm(cliPath);
    await symlink(evilFile, cliPath);

    const blockedSpec = await adapter.resolveSpawn(projectRoot, projectRoot);
    assert.equal(blockedSpec, null, 'escaping symlink must be rejected');
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outsideDir, { recursive: true, force: true });
  }
});

test('T5.1: createTypeScriptServerAdapter resolves workspace @vtsls/language-server safely via process.execPath', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t51-ws-vtsls-'));
  try {
    const projectRoot = join(dir, 'project');
    const pkgDir = join(projectRoot, 'node_modules', '@vtsls', 'language-server');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    await writeFile(join(projectRoot, 'tsconfig.json'), '{}', 'utf8');
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: '@vtsls/language-server',
        version: '0.2.9',
        bin: { vtsls: 'bin/vtsls.js' },
      }),
      'utf8',
    );
    const binPath = join(pkgDir, 'bin', 'vtsls.js');
    await writeFile(binPath, '// vtsls\n', 'utf8');

    const adapter = createTypeScriptServerAdapter(
      { env: { PATH: '' }, homeDir: dir },
      { getSettings: () => ({ engine: 'tsserver' }) },
    );
    const spec = await adapter.resolveSpawn(projectRoot, projectRoot);
    assert.ok(spec, 'expected workspace @vtsls/language-server to resolve');
    assert.equal(spec.command, process.execPath);
    assert.deepEqual(spec.args, [await realpath(binPath), '--stdio']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T5.1: EditorExtensionService.uninstall disposes LSP server BEFORE deleting package files on disk', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t51-uninstall-'));
  try {
    const pkgDir = join(dataDir, 'editor-extensions', 'packages', 'lsp.tailwindcss');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    await writeFile(join(pkgDir, 'bin', 'tailwindcss-language-server'), '// server\n', 'utf8');
    await writeFile(
      join(pkgDir, 'install-receipt.json'),
      JSON.stringify({
        version: 1,
        extensionId: 'lsp.tailwindcss',
        packageName: '@tailwindcss/language-server',
        packageVersion: '0.14.0',
        integrity: 'sha512-test',
        platform: process.platform,
        arch: process.arch,
        entryRelativePath: 'bin/tailwindcss-language-server',
        entryKind: 'node-script',
        installedAt: new Date().toISOString(),
      }),
      'utf8',
    );

    const events: string[] = [];
    let pkgExistedDuringDispose = false;

    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: () => null,
      getLspBridge: () => ({
        getStatus: (pid) => ({ projectId: pid, servers: [], totalErrors: 0, totalWarnings: 0 }),
        restartServer: async () => undefined,
        syncServerEnabled: async () => undefined,
        disposeServer: async (projectId, serverId) => {
          events.push(`dispose:${String(projectId)}:${serverId}`);
          pkgExistedDuringDispose = await pathExists(pkgDir);
        },
      }),
    });

    await service.uninstall({ extensionId: 'lsp.tailwindcss', projectId: null });

    assert.deepEqual(events, ['dispose:null:tailwindcss']);
    assert.equal(
      pkgExistedDuringDispose,
      true,
      'disposeServer must complete BEFORE package directory is removed from disk',
    );
    assert.equal(
      await pathExists(pkgDir),
      false,
      'package directory should be deleted after dispose',
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('T5.1: EditorExtensionService.install disposes running LSP server BEFORE overwriting package files on disk', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t51-reinstall-'));
  try {
    const pkgDir = join(dataDir, 'editor-extensions', 'packages', 'lsp.tailwindcss');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    const oldMarker = join(pkgDir, 'old-marker.txt');
    await writeFile(oldMarker, 'v1', 'utf8');

    const tarball = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: '@tailwindcss/language-server',
          version: '0.14.1',
          bin: { 'tailwindcss-language-server': 'bin/tailwindcss-language-server' },
        }),
      },
      { name: 'package/bin/tailwindcss-language-server', content: '// v2\n' },
    ]);
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;

    const timeline: string[] = [];
    let oldMarkerExistedDuringDispose = false;

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      timeline.push(`fetch:${url.endsWith('.tgz') ? 'tarball' : 'meta'}`);
      if (url.endsWith('.tgz')) {
        return new Response(new Uint8Array(tarball), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          version: '0.14.1',
          dist: {
            tarball:
              'https://registry.npmjs.org/@tailwindcss/language-server/-/language-server-0.14.1.tgz',
            integrity,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: () => null,
      fetchImpl: fakeFetch,
      getLspBridge: () => ({
        getStatus: (pid) => ({ projectId: pid, servers: [], totalErrors: 0, totalWarnings: 0 }),
        disposeServer: async (projectId, serverId) => {
          timeline.push(`dispose:${String(projectId)}:${serverId}`);
          oldMarkerExistedDuringDispose = await pathExists(oldMarker);
        },
        restartServer: async (projectId, serverId) => {
          timeline.push(`restart:${projectId}:${serverId}`);
        },
        syncServerEnabled: async () => undefined,
      }),
    });

    await service.install({ extensionId: 'lsp.tailwindcss', projectId: 'proj-1' });

    assert.equal(oldMarkerExistedDuringDispose, true);
    assert.equal(await pathExists(oldMarker), false);
    const disposeIndex = timeline.indexOf('dispose:null:tailwindcss');
    const restartIndex = timeline.indexOf('restart:proj-1:tailwindcss');
    assert.ok(disposeIndex >= 0, 'disposeServer must be called before touching disk');
    assert.ok(restartIndex > disposeIndex, 'restartServer must run after install completes');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('T5.1: WINDOWS_RUNTIME_ROOTS includes vscode-jsonrpc and vscode-languageserver-protocol', () => {
  assert.ok(
    WINDOWS_RUNTIME_ROOTS.includes('vscode-jsonrpc'),
    'WINDOWS_RUNTIME_ROOTS must include vscode-jsonrpc',
  );
  assert.ok(
    WINDOWS_RUNTIME_ROOTS.includes('vscode-languageserver-protocol'),
    'WINDOWS_RUNTIME_ROOTS must include vscode-languageserver-protocol',
  );
});

test('T5.1: EditorExtensionService.install keeps running LSP server alive when download fails', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t51-reinstall-fail-'));
  try {
    const existingPkgDir = join(dataDir, 'editor-extensions', 'packages', 'lsp.tailwindcss');
    await mkdir(existingPkgDir, { recursive: true });
    const oldMarker = join(existingPkgDir, 'old-version-marker.txt');
    await writeFile(oldMarker, 'v1', 'utf8');

    let disposeCalls = 0;
    const failingFetch: typeof fetch = async () => new Response('upstream error', { status: 503 });

    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: () => null,
      fetchImpl: failingFetch,
      getLspBridge: () => ({
        getStatus: (pid) => ({ projectId: pid, servers: [], totalErrors: 0, totalWarnings: 0 }),
        disposeServer: async () => {
          disposeCalls += 1;
        },
        restartServer: async () => undefined,
        syncServerEnabled: async () => undefined,
      }),
    });

    await assert.rejects(
      () => service.install({ extensionId: 'lsp.tailwindcss', projectId: 'proj-1' }),
      /HTTP 503|拉取扩展包元数据失败/,
    );
    assert.equal(
      disposeCalls,
      0,
      'disposeServer must NOT kill the running LSP server if download/verification fails before swap',
    );
    assert.equal(await pathExists(oldMarker), true, 'existing package must remain intact');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('T5.1: Linux scripts/linux/package.mts runtimeRoots includes vscode-jsonrpc and vscode-languageserver-protocol', async () => {
  const linuxPkgSource = await readFile(join(process.cwd(), 'scripts/linux/package.mts'), 'utf8');
  const match = /const runtimeRoots\s*=\s*\[([\s\S]*?)\];/u.exec(linuxPkgSource);
  assert.ok(match, 'scripts/linux/package.mts must declare runtimeRoots array');
  const roots = Array.from((match[1] ?? '').matchAll(/'([^']+)'/gu), (m) => m[1]);
  assert.ok(roots.includes('vscode-jsonrpc'), 'Linux runtimeRoots must include vscode-jsonrpc');
  assert.ok(
    roots.includes('vscode-languageserver-protocol'),
    'Linux runtimeRoots must include vscode-languageserver-protocol',
  );
});
