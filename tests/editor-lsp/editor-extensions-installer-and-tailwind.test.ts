/**
 * @file 编辑器扩展 M2 托管安装器、安全入口解析器与 Tailwind CSS v3/v4 适配器单测。
 * @implementation 覆盖 USTAR 安全解包（拦截路径穿越与软链）、SHA-512 校验、镜像自动回退、工作区 JS 入口安全解析、Tailwind v3/v4 探测与服务安装/卸载闭环。
 * @updated 2026-12-28T11:32:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  assertSafeExternalHttpsUrl,
  createEditorExtensionService,
  extractTarGzSafely,
  installManagedExtensionPackage,
  resolveOptionalPlatformBinding,
  resolveManagedPackage,
  resolveWorkspaceNodePackage,
  uninstallManagedExtensionPackage,
  verifySha512Integrity,
} from '../../server/modules/editor-extensions/index.js';
import {
  buildTailwindLspSettings,
  createTailwindCssServerAdapter,
  detectPrimaryTailwindCssEntry,
  isTailwindProjectRoot,
  parseTailwindClassFunctionsSetting,
  sanitizeTailwindConfigFileSetting,
} from '../../server/modules/lsp/tailwindcss-adapter.js';
import {
  compileLspGlobPattern,
  createLspFileWatcherBridge,
  parseLspWatchers,
} from '../../server/modules/lsp/file-watcher.js';

interface SyntheticTarEntry {
  readonly name: string;
  readonly content?: string;
  readonly typeFlag?: number;
}

function buildSyntheticTarGz(entries: readonly SyntheticTarEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, Math.min(100, Buffer.byteLength(entry.name)), 'utf8');
    const data = entry.content !== undefined ? Buffer.from(entry.content, 'utf8') : Buffer.alloc(0);
    const sizeOctal = data.length.toString(8).padStart(11, '0');
    header.write(sizeOctal, 124, 11, 'utf8');
    header[156] = entry.typeFlag ?? 48; // '0' regular file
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

test('extractTarGzSafely extracts regular files and blocks traversal and symlinks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-tar-test-'));
  try {
    const valid = buildSyntheticTarGz([
      { name: 'package/package.json', content: '{"name":"demo","version":"1.0.0"}' },
      { name: 'package/bin/cli.js', content: 'console.log("ok");' },
    ]);
    const dest = join(dir, 'ok');
    const count = await extractTarGzSafely(valid, dest);
    assert.equal(count, 2);
    assert.equal(await readFile(join(dest, 'bin/cli.js'), 'utf8'), 'console.log("ok");');

    const traversal = buildSyntheticTarGz([{ name: 'package/../../evil.js', content: 'bad' }]);
    await assert.rejects(() => extractTarGzSafely(traversal, join(dir, 'trav')), /路径穿越/);

    const symlinkEntry = buildSyntheticTarGz([{ name: 'package/link.js', typeFlag: 50 }]);
    await assert.rejects(() => extractTarGzSafely(symlinkEntry, join(dir, 'sym')), /不允许的链接/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('verifySha512Integrity accepts matching digest and rejects tampered payload', () => {
  const payload = Buffer.from('tailwind-server-payload');
  const integrity = `sha512-${createHash('sha512').update(payload).digest('base64')}`;
  assert.equal(verifySha512Integrity(payload, integrity), true);
  assert.equal(verifySha512Integrity(Buffer.from('tampered'), integrity), false);
  assert.equal(verifySha512Integrity(payload, 'sha256-invalid'), false);
});

test('resolveWorkspaceNodePackage resolves bin JS entry safely and blocks escaping symlinks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-resolve-'));
  const outside = await mkdtemp(join(tmpdir(), 'atelier-outside-'));
  try {
    const projectRoot = join(dir, 'proj');
    const pkgDir = join(projectRoot, 'node_modules', '@tailwindcss', 'language-server');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: '@tailwindcss/language-server',
        version: '0.14.0',
        bin: { 'tailwindcss-language-server': 'bin/tailwindcss-language-server' },
      }),
    );
    await writeFile(join(pkgDir, 'bin', 'tailwindcss-language-server'), '#!/usr/bin/env node\n');

    const resolved = await resolveWorkspaceNodePackage([projectRoot], projectRoot, {
      packageName: '@tailwindcss/language-server',
      binName: 'tailwindcss-language-server',
    });
    assert.ok(resolved);
    assert.equal(resolved.source, 'workspace');
    assert.equal(resolved.version, '0.14.0');
    assert.equal(resolved.command, process.execPath);

    // Replace entry with escaping symlink and confirm rejection
    const outsideFile = join(outside, 'evil.js');
    await writeFile(outsideFile, 'evil');
    await rm(join(pkgDir, 'bin', 'tailwindcss-language-server'));
    await symlink(outsideFile, join(pkgDir, 'bin', 'tailwindcss-language-server'));

    const blocked = await resolveWorkspaceNodePackage([projectRoot], projectRoot, {
      packageName: '@tailwindcss/language-server',
      binName: 'tailwindcss-language-server',
    });
    assert.equal(blocked, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('installManagedExtensionPackage falls back to npmmirror, writes receipt, and uninstalls cleanly', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-install-test-'));
  try {
    const tarball = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: '@tailwindcss/language-server',
          version: '0.14.2',
          bin: { 'tailwindcss-language-server': 'bin/tailwindcss-language-server' },
        }),
      },
      {
        name: 'package/bin/tailwindcss-language-server',
        content: '// mock server\n',
      },
    ]);
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    const calls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith('https://registry.npmjs.org/')) {
        throw new Error('npmjs timeout');
      }
      if (url.startsWith('https://registry.npmmirror.com/')) {
        return new Response(
          JSON.stringify({
            version: '0.14.2',
            dist: {
              tarball: 'https://cdn.example.com/tailwindcss-ls-0.14.2.tgz',
              integrity,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://cdn.example.com/tailwindcss-ls-0.14.2.tgz') {
        return new Response(new Uint8Array(tarball), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'lsp.tailwindcss',
      spec: {
        packageName: '@tailwindcss/language-server',
        binName: 'tailwindcss-language-server',
      },
      registryMode: 'auto',
      fetchImpl: mockFetch,
    });

    assert.equal(receipt.packageVersion, '0.14.2');
    assert.ok(calls.some((u) => u.startsWith('https://registry.npmjs.org/')));
    assert.ok(calls.some((u) => u.startsWith('https://registry.npmmirror.com/')));

    await uninstallManagedExtensionPackage(dataDir, 'lsp.tailwindcss');

    const svc = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: () => null,
      fetchImpl: mockFetch,
    });
    const before = await svc.list(null);
    const twBefore = before.items.find((i) => i.manifest.id === 'lsp.tailwindcss');
    assert.equal(twBefore?.installState, 'not-installed');

    const installed = await svc.install({ extensionId: 'lsp.tailwindcss', projectId: null });
    assert.equal(installed.installState, 'installed');
    assert.equal(installed.resolvedSource, 'managed');
    assert.equal(installed.resolvedVersion, '0.14.2');

    const removed = await svc.uninstall({ extensionId: 'lsp.tailwindcss', projectId: null });
    assert.equal(removed.installState, 'not-installed');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Tailwind v3/v4 adapter detects config files, v4 deps, and @import "tailwindcss"', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-tw-detect-'));
  try {
    const v3 = join(dir, 'v3');
    await mkdir(v3, { recursive: true });
    await writeFile(join(v3, 'tailwind.config.ts'), 'export default {};');
    assert.equal(await isTailwindProjectRoot(v3), true);

    const v4Dep = join(dir, 'v4-dep');
    await mkdir(v4Dep, { recursive: true });
    await writeFile(
      join(v4Dep, 'package.json'),
      JSON.stringify({ devDependencies: { '@tailwindcss/vite': '^4.0.0' } }),
    );
    assert.equal(await isTailwindProjectRoot(v4Dep), true);

    const v4Css = join(dir, 'v4-css');
    await mkdir(join(v4Css, 'src'), { recursive: true });
    await writeFile(join(v4Css, 'src', 'index.css'), '@import "tailwindcss";\n');
    assert.equal(await isTailwindProjectRoot(v4Css), true);

    const plain = join(dir, 'plain');
    await mkdir(plain, { recursive: true });
    await writeFile(join(plain, 'package.json'), JSON.stringify({ dependencies: { react: '19' } }));
    assert.equal(await isTailwindProjectRoot(plain), false);

    const adapter = createTailwindCssServerAdapter({ dataDir: dir });
    assert.equal(adapter.id, 'tailwindcss');
    assert.equal(adapter.priority, 200);
    assert.equal(await adapter.resolveRoot(join(v3, 'src', 'App.tsx'), v3), v3);
    assert.equal(await adapter.resolveRoot(join(plain, 'src', 'App.tsx'), plain), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('extractTarGzSafely supports PAX extended headers and GNU LongLink paths over 100 bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-tar-long-'));
  try {
    const paxLongPath =
      'package/dist/nested/very/deep/directory/structure/exceeding/one-hundred-bytes/for-pax-extended-header-entry.js';
    const paxLine = `path=${paxLongPath}\n`;
    const paxRecordLen =
      Buffer.byteLength(paxLine) + String(Buffer.byteLength(paxLine) + 4).length + 1;
    const paxRecord = `${paxRecordLen} ${paxLine}`;

    const gnuLongPath =
      'package/dist/nested/very/deep/directory/structure/exceeding/one-hundred-bytes/for-gnu-longlink-entry.js';

    const tarGz = buildSyntheticTarGz([
      { name: 'PaxHeader/entry', content: paxRecord, typeFlag: 120 },
      { name: 'truncated-name-placeholder', content: 'export const pax = 1;' },
      { name: '././@LongLink', content: `${gnuLongPath}\0`, typeFlag: 76 },
      { name: 'truncated-gnu-placeholder', content: 'export const gnu = 2;' },
    ]);

    const dest = join(dir, 'out');
    const count = await extractTarGzSafely(tarGz, dest);
    assert.equal(count, 2);
    assert.equal(
      await readFile(join(dest, paxLongPath.replace(/^package\//u, '')), 'utf8'),
      'export const pax = 1;',
    );
    assert.equal(
      await readFile(join(dest, gnuLongPath.replace(/^package\//u, '')), 'utf8'),
      'export const gnu = 2;',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('tarball installer blocks SSRF URLs and unbundled runtime dependencies', async () => {
  assert.throws(() => assertSafeExternalHttpsUrl('http://registry.npmjs.org', 'Registry'), /HTTPS/);
  assert.throws(() => assertSafeExternalHttpsUrl('https://127.0.0.1/pkg', 'Registry'), /内网/);
  assert.throws(
    () => assertSafeExternalHttpsUrl('https://169.254.169.254/latest', 'Tarball'),
    /内网/,
  );
  assert.throws(() => assertSafeExternalHttpsUrl('https://localhost:8443/pkg', 'Registry'), /内网/);

  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-dep-check-'));
  try {
    const tarballWithDeps = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'demo-pkg',
          version: '1.0.0',
          bin: { demo: 'bin/demo.js' },
          dependencies: { 'some-unbundled-dep': '^1.0.0' },
        }),
      },
      { name: 'package/bin/demo.js', content: 'console.log(1);' },
    ]);
    const integrity = `sha512-${createHash('sha512').update(tarballWithDeps).digest('base64')}`;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/latest')) {
        return new Response(
          JSON.stringify({
            version: '1.0.0',
            dist: { tarball: 'https://cdn.example.com/demo.tgz', integrity },
          }),
          { status: 200 },
        );
      }
      return new Response(new Uint8Array(tarballWithDeps), { status: 200 });
    };

    await assert.rejects(
      () =>
        installManagedExtensionPackage({
          dataDir,
          extensionId: 'lsp.demo',
          spec: { packageName: 'demo-pkg', binName: 'demo' },
          registryMode: 'npmjs',
          fetchImpl: mockFetch,
        }),
      /未内置的运行时依赖/,
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('installManagedExtensionPackage supports native platformPackages binary with chmod 0700 and direct execution', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-native-bin-'));
  try {
    const platformKey = `${process.platform}-${process.arch}`;
    const binName = process.platform === 'win32' ? 'biome.exe' : 'biome';
    const pkgName = `@biomejs/cli-${platformKey}`;
    const tarGz = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({ name: pkgName, version: '2.0.0' }),
      },
      {
        name: `package/${binName}`,
        content: '#!/bin/sh\necho biome-ok\n',
      },
    ]);
    const integrity = `sha512-${createHash('sha512').update(tarGz).digest('base64')}`;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes(encodeURIComponent(pkgName.slice(1))) && url.endsWith('/latest')) {
        return new Response(
          JSON.stringify({
            version: '2.0.0',
            dist: {
              tarball: 'https://registry.npmjs.org/@biomejs/cli/-/cli-2.0.0.tgz',
              integrity,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('.tgz')) {
        return new Response(new Uint8Array(tarGz), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'formatter.biome',
      spec: {
        packageName: '@biomejs/biome',
        binName: 'biome',
        platformPackages: {
          [platformKey]: { packageName: pkgName, binaryRelativePath: binName },
        },
      },
      registryMode: 'npmjs',
      fetchImpl: mockFetch,
    });

    assert.equal(receipt.packageName, pkgName);
    assert.equal(receipt.entryKind, 'native-binary');
    assert.equal(receipt.entryRelativePath, binName);

    const resolved = await resolveManagedPackage(dataDir, 'formatter.biome');
    assert.ok(resolved);
    assert.equal(resolved.source, 'managed');
    assert.equal(resolved.version, '2.0.0');
    assert.equal(resolved.command, resolved.entryPath);
    assert.deepEqual(resolved.args, []);
    if (process.platform !== 'win32') {
      const info = await stat(resolved.entryPath);
      assert.equal(info.mode & 0o777, 0o700);
    }

    // Unsupported platform architecture fails fast with clear error.
    await assert.rejects(
      () =>
        installManagedExtensionPackage({
          dataDir,
          extensionId: 'formatter.biome',
          spec: {
            packageName: '@biomejs/biome',
            binName: 'biome',
            platformPackages: {
              'unsupported-os-arch': {
                packageName: '@biomejs/cli-other',
                binaryRelativePath: 'biome',
              },
            },
          },
          registryMode: 'npmjs',
          fetchImpl: mockFetch,
        }),
      /暂不支持托管一键安装/,
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Tailwind v4 primary CSS entry detection, config sanitization, and user overrides', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-tw-v4-entry-'));
  try {
    await mkdir(join(root, 'frontend/src'), { recursive: true });
    await writeFile(
      join(root, 'frontend/src/styles.css'),
      "@import 'tailwindcss/theme.css' layer(theme);\n@import 'tailwindcss/utilities.css' layer(utilities);\n",
      'utf8',
    );
    assert.equal(await detectPrimaryTailwindCssEntry(root), 'frontend/src/styles.css');

    const autoSettings = await buildTailwindLspSettings(root);
    assert.deepEqual((autoSettings.tailwindCSS as { experimental?: unknown }).experimental, {
      configFile: 'frontend/src/styles.css',
    });

    // Explicit user overrides take precedence; path traversal is rejected.
    assert.equal(sanitizeTailwindConfigFileSetting('../etc/passwd'), null);
    assert.equal(sanitizeTailwindConfigFileSetting('/abs/styles.css'), null);
    assert.equal(sanitizeTailwindConfigFileSetting('C:/styles.css'), null);
    assert.equal(sanitizeTailwindConfigFileSetting('packages/ui/app.css'), 'packages/ui/app.css');
    assert.deepEqual(parseTailwindClassFunctionsSetting('cn, cx, myTw, 123bad, foo., a..b'), [
      'cn',
      'cx',
      'myTw',
    ]);

    const overridden = await buildTailwindLspSettings(root, {
      configFile: 'packages/ui/app.css',
      classFunctions: 'cn, cx, twJoin',
    });
    assert.deepEqual((overridden.tailwindCSS as { experimental?: unknown }).experimental, {
      configFile: 'packages/ui/app.css',
    });
    assert.deepEqual((overridden.tailwindCSS as { classFunctions?: unknown }).classFunctions, [
      'cn',
      'cx',
      'twJoin',
    ]);

    // Presence of Tailwind v3 config disables v4 CSS entry auto-override.
    await writeFile(join(root, 'tailwind.config.ts'), 'export default {};\n', 'utf8');
    assert.equal(await detectPrimaryTailwindCssEntry(root), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('LSP file watcher bridge compiles globs, enforces projectRoot boundary, and emits chokidar events', async () => {
  const cssGlob = compileLspGlobPattern('**/*.{css,scss}');
  assert.equal(cssGlob.test('frontend/src/styles.css'), true);
  assert.equal(cssGlob.test('styles.scss'), true);
  assert.equal(cssGlob.test('frontend/src/app.tsx'), false);

  const root = await mkdtemp(join(tmpdir(), 'atelier-lsp-watch-'));
  try {
    const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-lsp-outside-'));
    try {
      const escapedLink = join(root, 'escaped-link');
      await symlink(outsideDir, escapedLink);
      const outsideRules = parseLspWatchers(
        [
          { globPattern: { baseUri: 'file:///etc', pattern: '**/*.css' } },
          { globPattern: { baseUri: escapedLink, pattern: '**/*.css' } },
        ],
        root,
        root,
      );
      assert.equal(outsideRules.length, 0);
    } finally {
      await rm(outsideDir, { recursive: true, force: true });
    }

    const received: Array<{ uri: string; type: number }> = [];
    const bridge = createLspFileWatcherBridge({
      defaultRoot: root,
      projectRoot: root,
      debounceMs: 40,
      onFileEvents: (events) => {
        received.push(...events);
      },
    });
    bridge.register('reg-1', [{ globPattern: '**/*.css' }]);
    assert.equal(bridge.getActiveRegistrationCount(), 1);

    // Wait briefly for chokidar readiness, then write a CSS file and verify event delivery.
    await new Promise((r) => setTimeout(r, 150));
    await writeFile(join(root, 'styles.css'), '@import "tailwindcss";\n', 'utf8');
    for (let i = 0; i < 20 && received.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(received.some((e) => e.uri.endsWith('/styles.css')));

    await bridge.unregister('reg-1');
    assert.equal(bridge.getActiveRegistrationCount(), 0);
    await bridge.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('EditorExtensionService.updateSettings pushes syncServerSettings to LSP bridge', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ext-sync-'));
  try {
    const calls: Array<{ projectId: string | null; serverId: string }> = [];
    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: () => null,
      getLspBridge: () => ({
        getStatus: (pid) => ({ projectId: pid, servers: [], totalErrors: 0, totalWarnings: 0 }),
        restartServer: async () => undefined,
        syncServerEnabled: async () => undefined,
        syncServerSettings: async (projectId, serverId) => {
          calls.push({ projectId, serverId });
        },
      }),
    });

    await service.updateSettings({
      extensionId: 'lsp.tailwindcss',
      scope: 'project',
      projectId: 'proj-1',
      patch: { configFile: 'frontend/src/styles.css', classFunctions: 'cn, cx' },
    });
    assert.deepEqual(calls, [{ projectId: 'proj-1', serverId: 'tailwindcss' }]);
    assert.deepEqual(
      service.getEffectiveSettings('proj-1', 'lsp.tailwindcss').configFile,
      'frontend/src/styles.css',
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('installManagedExtensionPackage allows optionalDependencies mirrored in dependencies (e.g. pyright fsevents)', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-opt-dep-test-'));
  try {
    const tarball = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'pyright',
          version: '1.1.414',
          bin: { 'pyright-langserver': 'langserver.index.js' },
          dependencies: { fsevents: '~2.3.3' },
          optionalDependencies: { fsevents: '~2.3.3' },
        }),
      },
      {
        name: 'package/langserver.index.js',
        content: '// self-contained pyright bundle\n',
      },
    ]);
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://registry.npmjs.org/pyright/')) {
        return new Response(
          JSON.stringify({
            version: '1.1.414',
            dist: { tarball: 'https://cdn.example.com/pyright-1.1.414.tgz', integrity },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://cdn.example.com/pyright-1.1.414.tgz') {
        return new Response(new Uint8Array(tarball), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'lsp.python',
      spec: {
        packageName: 'pyright',
        binName: 'pyright-langserver',
        defaultEntryRelativePath: 'langserver.index.js',
      },
      registryMode: 'npmjs',
      fetchImpl: mockFetch,
    });
    assert.equal(receipt.packageName, 'pyright');
    assert.equal(receipt.entryRelativePath, 'langserver.index.js');

    const resolved = await resolveManagedPackage(dataDir, 'lsp.python');
    assert.ok(resolved);
    assert.equal(resolved.source, 'managed');
    assert.equal(resolved.version, '1.1.414');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('installManagedExtensionPackage recursively resolves and installs transitive npm dependencies with SHA-512 verification', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-transitive-deps-'));
  try {
    const rootTar = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'dockerfile-language-server-nodejs',
          version: '0.13.0',
          bin: { 'docker-langserver': 'bin/docker-langserver' },
          dependencies: { 'dockerfile-language-service': '^0.10.0' },
        }),
      },
      { name: 'package/bin/docker-langserver', content: 'console.log("ok");' },
    ]);
    const depTar = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'dockerfile-language-service',
          version: '0.10.2',
          dependencies: { 'vscode-languageserver-textdocument': '^1.0.0' },
        }),
      },
      { name: 'package/index.js', content: 'module.exports = {};' },
    ]);
    const leafTar = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'vscode-languageserver-textdocument',
          version: '1.0.12',
        }),
      },
      { name: 'package/index.js', content: 'module.exports = {};' },
    ]);
    const sha = (buf: Buffer) => `sha512-${createHash('sha512').update(buf).digest('base64')}`;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/dockerfile-language-server-nodejs/latest')) {
        return new Response(
          JSON.stringify({
            version: '0.13.0',
            dist: { tarball: 'https://registry.npmjs.org/root.tgz', integrity: sha(rootTar) },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/dockerfile-language-service')) {
        return new Response(
          JSON.stringify({
            'dist-tags': { latest: '0.10.2' },
            versions: {
              '0.10.2': {
                version: '0.10.2',
                dist: { tarball: 'https://registry.npmjs.org/dep.tgz', integrity: sha(depTar) },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/vscode-languageserver-textdocument')) {
        return new Response(
          JSON.stringify({
            'dist-tags': { latest: '1.0.12' },
            versions: {
              '1.0.12': {
                version: '1.0.12',
                dist: { tarball: 'https://registry.npmjs.org/leaf.tgz', integrity: sha(leafTar) },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/root.tgz')) return new Response(new Uint8Array(rootTar), { status: 200 });
      if (url.endsWith('/dep.tgz')) return new Response(new Uint8Array(depTar), { status: 200 });
      if (url.endsWith('/leaf.tgz')) return new Response(new Uint8Array(leafTar), { status: 200 });
      return new Response('not found', { status: 404 });
    };

    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'lsp.dockerfile',
      spec: {
        packageName: 'dockerfile-language-server-nodejs',
        binName: 'docker-langserver',
      },
      registryMode: 'npmjs',
      fetchImpl: mockFetch,
    });
    assert.equal(receipt.packageVersion, '0.13.0');
    const resolved = await resolveManagedPackage(dataDir, 'lsp.dockerfile');
    assert.ok(resolved);
    const leafPkg = JSON.parse(
      await readFile(
        join(
          dataDir,
          'editor-extensions',
          'packages',
          'lsp.dockerfile',
          'node_modules',
          'vscode-languageserver-textdocument',
          'package.json',
        ),
        'utf8',
      ),
    ) as { version: string };
    assert.equal(leafPkg.version, '1.0.12');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('resolveOptionalPlatformBinding selects Linux gnu/musl and macOS/Windows platform bindings', () => {
  const bindings = {
    'darwin-arm64': {
      packageName: '@oxfmt/binding-darwin-arm64',
      targetSubdir: 'node_modules/@oxfmt/binding-darwin-arm64',
    },
    'linux-x64-gnu': {
      packageName: '@oxfmt/binding-linux-x64-gnu',
      targetSubdir: 'node_modules/@oxfmt/binding-linux-x64-gnu',
    },
    'linux-x64-musl': {
      packageName: '@oxfmt/binding-linux-x64-musl',
      targetSubdir: 'node_modules/@oxfmt/binding-linux-x64-musl',
    },
    'win32-x64': {
      packageName: '@oxfmt/binding-win32-x64-msvc',
      targetSubdir: 'node_modules/@oxfmt/binding-win32-x64-msvc',
    },
  };

  assert.equal(
    resolveOptionalPlatformBinding(bindings, 'linux', 'x64', 'gnu')?.packageName,
    '@oxfmt/binding-linux-x64-gnu',
  );
  assert.equal(
    resolveOptionalPlatformBinding(bindings, 'linux', 'x64', 'musl')?.packageName,
    '@oxfmt/binding-linux-x64-musl',
  );
  assert.equal(
    resolveOptionalPlatformBinding(bindings, 'darwin', 'arm64', 'gnu')?.packageName,
    '@oxfmt/binding-darwin-arm64',
  );
  assert.equal(
    resolveOptionalPlatformBinding(bindings, 'win32', 'x64', 'gnu')?.packageName,
    '@oxfmt/binding-win32-x64-msvc',
  );
  assert.equal(resolveOptionalPlatformBinding(bindings, 'freebsd', 'x64', 'gnu'), undefined);
});

test('installManagedExtensionPackage installs lockstep optionalPlatformBindings and blocks escaping targetSubdir', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ext-binding-'));
  try {
    const mainTgz = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({
          name: 'oxfmt',
          version: '0.85.0',
          bin: { oxfmt: './bin/oxfmt' },
        }),
      },
      { name: 'package/bin/oxfmt', content: '#!/usr/bin/env node\nconsole.log("ok");\n' },
    ]);
    const bindingTgz = buildSyntheticTarGz([
      {
        name: 'package/package.json',
        content: JSON.stringify({ name: '@oxfmt/binding-test', version: '0.85.0' }),
      },
      { name: 'package/oxfmt.node', content: 'fake-napi-binary' },
    ]);
    const mainIntegrity = `sha512-${createHash('sha512').update(mainTgz).digest('base64')}`;
    const bindingIntegrity = `sha512-${createHash('sha512').update(bindingTgz).digest('base64')}`;

    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url.endsWith('/oxfmt/latest')) {
        return new Response(
          JSON.stringify({
            version: '0.85.0',
            dist: {
              tarball: 'https://registry.npmjs.org/oxfmt/-/oxfmt-0.85.0.tgz',
              integrity: mainIntegrity,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/oxfmt/-/oxfmt-0.85.0.tgz')) {
        return new Response(new Uint8Array(mainTgz), { status: 200 });
      }
      if (url.includes('binding-test') && url.endsWith('/0.85.0')) {
        return new Response(
          JSON.stringify({
            version: '0.85.0',
            dist: {
              tarball: 'https://registry.npmjs.org/@oxfmt/binding-test/-/binding-test-0.85.0.tgz',
              integrity: bindingIntegrity,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/binding-test-0.85.0.tgz')) {
        return new Response(new Uint8Array(bindingTgz), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const platformKey = `${process.platform}-${process.arch}`;
    const receipt = await installManagedExtensionPackage({
      dataDir,
      extensionId: 'formatter.oxfmt',
      spec: {
        packageName: 'oxfmt',
        binName: 'oxfmt',
        defaultEntryRelativePath: 'bin/oxfmt',
        optionalPlatformBindings: {
          [platformKey]: {
            packageName: '@oxfmt/binding-test',
            targetSubdir: 'node_modules/@oxfmt/binding-test',
          },
        },
      },
      registryMode: 'npmjs',
      fetchImpl: mockFetch,
    });

    assert.equal(receipt.packageVersion, '0.85.0');
    assert.ok(requestedUrls.some((u) => u.includes('binding-test') && u.includes('0.85.0')));
    const installedBinding = await readFile(
      join(
        dataDir,
        'editor-extensions',
        'packages',
        'formatter.oxfmt',
        'node_modules',
        '@oxfmt',
        'binding-test',
        'oxfmt.node',
      ),
      'utf8',
    );
    assert.equal(installedBinding, 'fake-napi-binary');

    await assert.rejects(
      () =>
        installManagedExtensionPackage({
          dataDir,
          extensionId: 'formatter.oxfmt',
          spec: {
            packageName: 'oxfmt',
            binName: 'oxfmt',
            defaultEntryRelativePath: 'bin/oxfmt',
            optionalPlatformBindings: {
              [platformKey]: {
                packageName: '@oxfmt/binding-test',
                targetSubdir: '../escape',
              },
            },
          },
          registryMode: 'npmjs',
          fetchImpl: mockFetch,
        }),
      /越界/u,
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
