/**
 * @file 验证 T6.3 编译期精品工具锁模块、20+ 多语言目录、Vue 2.2.x 单进程模式与同步脚本检查。
 * @implementation 按 TDD 红绿重构顺序验证 curated-tools-lock.ts、catalog-lsp.ts、language-descriptors.ts、vueLspHook 与 i18n 双语词条完备性。
 * @updated 2026-12-22T04:46:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { BUILTIN_LSP_EXTENSIONS } from '../../shared/editor-extensions/index.js';
import {
  LANGUAGE_DESCRIPTORS,
  resolveLspLanguageId,
  isBackendLspSupported,
} from '../../shared/lsp/index.js';
import {
  CURATED_TOOLS_LOCK,
  getCuratedToolLockEntry,
  resolveCuratedReleaseArtifact,
} from '../../server/modules/editor-extensions/curated-tools-lock.js';
import { isOfficialWhitelistedHost } from '../../server/modules/editor-extensions/network-guard.js';
import { getLspAdapterHook } from '../../server/modules/lsp/hooks/index.js';
import { createEditorExtensionService } from '../../server/modules/editor-extensions/service.js';

const REPO_ROOT = resolve(import.meta.dirname, '../..');

test('T6.3: curated-tools-lock.ts exists as server TS module (not json, not in shared) and covers 20+ tools', () => {
  assert.equal(
    existsSync(join(REPO_ROOT, 'server/modules/editor-extensions/curated-tools-lock.ts')),
    true,
  );
  assert.equal(
    existsSync(join(REPO_ROOT, 'server/modules/editor-extensions/curated-tools-lock.json')),
    false,
  );
  assert.equal(
    existsSync(join(REPO_ROOT, 'shared/editor-extensions/curated-tools-lock.ts')),
    false,
  );

  assert.ok(
    CURATED_TOOLS_LOCK.length >= 20,
    `Expected >= 20 curated tools, got ${CURATED_TOOLS_LOCK.length}`,
  );
  assert.ok(
    BUILTIN_LSP_EXTENSIONS.length >= 20,
    `Expected >= 20 built-in LSP extensions, got ${BUILTIN_LSP_EXTENSIONS.length}`,
  );

  const requiredIds = [
    'lsp.typescript',
    'lsp.tailwindcss',
    'lsp.python',
    'lsp.ruff',
    'lsp.go',
    'lsp.rust',
    'lsp.html',
    'lsp.css',
    'lsp.json',
    'lsp.yaml',
    'lsp.clangd',
    'lsp.java',
    'lsp.zig',
    'lsp.toml',
    'lsp.lua',
    'lsp.prisma',
    'lsp.vue',
    'lsp.svelte',
    'lsp.bash',
    'lsp.dockerfile',
    'lsp.markdown',
    'lsp.kotlin',
  ];
  for (const id of requiredIds) {
    assert.ok(getCuratedToolLockEntry(id), `Missing curated lock entry for ${id}`);
    assert.ok(
      BUILTIN_LSP_EXTENSIONS.some((m) => m.id === id),
      `Missing catalog manifest for ${id}`,
    );
  }
});

test('T6.3: every native-release lock artifact uses official HTTPS host and 64-hex SHA-256, and pure-JS LSPs are L1 installable', () => {
  for (const entry of CURATED_TOOLS_LOCK) {
    if (entry.installChannel === 'native-release') {
      assert.ok(entry.artifacts, `native-release entry ${entry.extensionId} must define artifacts`);
      const targets = Object.entries(entry.artifacts);
      assert.ok(
        targets.length > 0,
        `native-release entry ${entry.extensionId} has empty artifacts`,
      );
      for (const [targetKey, artifact] of targets) {
        const parsed = new URL(artifact.url);
        assert.equal(
          parsed.protocol,
          'https:',
          `${entry.extensionId}[${targetKey}] must use HTTPS`,
        );
        assert.equal(
          isOfficialWhitelistedHost(parsed.hostname),
          true,
          `${entry.extensionId}[${targetKey}] host ${parsed.hostname} must be in official whitelist`,
        );
        assert.match(
          artifact.sha256,
          /^[0-9a-f]{64}$/u,
          `${entry.extensionId}[${targetKey}] sha256 must be 64 lowercase hex chars`,
        );
        assert.notEqual(
          artifact.sha256,
          'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          `${entry.extensionId}[${targetKey}] must not use empty-file placeholder SHA-256`,
        );
      }
    }
  }

  for (const id of [
    'lsp.html',
    'lsp.css',
    'lsp.json',
    'lsp.yaml',
    'lsp.vue',
    'lsp.svelte',
    'lsp.prisma',
    'lsp.bash',
    'lsp.dockerfile',
  ]) {
    const manifest = BUILTIN_LSP_EXTENSIONS.find((m) => m.id === id);
    assert.ok(manifest, `Expected manifest ${id}`);
    assert.equal(manifest.installable, true, `${id} must be L1 installable`);
    assert.ok(manifest.packageSpec, `${id} must declare packageSpec for zero-npm direct install`);
  }

  const zigLinux = resolveCuratedReleaseArtifact('lsp.zig', 'linux', 'x64');
  assert.ok(zigLinux);
  assert.equal(zigLinux.format, 'tar.xz');
});

test('T6.3: Vue LSP is pinned to @vue/language-server@2.2.x single-process hybridMode: false + typescript.tsdk', async () => {
  const vueManifest = BUILTIN_LSP_EXTENSIONS.find((m) => m.id === 'lsp.vue');
  assert.ok(vueManifest);
  assert.equal(vueManifest.packageSpec?.packageName, '@vue/language-server');
  assert.match(vueManifest.packageSpec?.versionTag ?? '', /^2\.2\./u);
  assert.equal(vueManifest.launchSpec?.hookId, 'vue');

  const vueLock = getCuratedToolLockEntry('lsp.vue');
  assert.ok(vueLock);
  assert.match(vueLock.version, /^2\.2\./u);

  const vueHook = getLspAdapterHook('vue');
  assert.ok(vueHook?.enrichInitOptions, 'vueLspHook must provide enrichInitOptions');

  const dir = await mkdtemp(join(tmpdir(), 'atelier-t63-vue-'));
  try {
    const tsLibDir = join(dir, 'node_modules', 'typescript', 'lib');
    await mkdir(tsLibDir, { recursive: true });
    await writeFile(join(tsLibDir, 'tsserverlibrary.js'), '', 'utf8');

    const initOpts = (await vueHook.enrichInitOptions({
      manifest: vueManifest,
      launchSpec: vueManifest.launchSpec!,
      root: dir,
      projectRoot: dir,
      projectId: 'p1',
      spawnSpec: {
        serverId: 'vue',
        backend: 'stdio',
        languageIds: ['vue'],
        root: dir,
        command: 'node',
        args: ['vue-language-server', '--stdio'],
      },
      runtime: { dataDir: dir },
    })) as Record<string, unknown>;

    assert.deepEqual(initOpts.vue, { hybridMode: false });
    assert.deepEqual(initOpts.typescript, { tsdk: tsLibDir });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T6.3: language-descriptors covers new languages and EditorExtensionService resolves curated native artifacts by default', async () => {
  const expectedFiles: readonly [string, string][] = [
    ['src/App.vue', 'vue'],
    ['src/Counter.svelte', 'svelte'],
    ['src/main.zig', 'zig'],
    ['Cargo.toml', 'toml'],
    ['init.lua', 'lua'],
    ['prisma/schema.prisma', 'prisma'],
    ['scripts/build.sh', 'shell'],
    ['Dockerfile', 'dockerfile'],
    ['README.md', 'markdown'],
    ['src/Main.kt', 'kotlin'],
  ];
  for (const [filePath, expectedLang] of expectedFiles) {
    assert.equal(resolveLspLanguageId(filePath), expectedLang, `resolveLspLanguageId(${filePath})`);
    assert.equal(isBackendLspSupported(filePath), true, `isBackendLspSupported(${filePath})`);
  }
  assert.ok(LANGUAGE_DESCRIPTORS.length >= 25);

  const dir = await mkdtemp(join(tmpdir(), 'atelier-t63-svc-'));
  try {
    const service = createEditorExtensionService({
      dataDir: dir,
      resolveProjectRoot: () => null,
    });
    const snapshot = await service.list(null);
    const zigItem = snapshot.items.find((i) => i.manifest.id === 'lsp.zig');
    assert.ok(zigItem);
    assert.equal(zigItem.installState, 'not-installed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T6.3 regression: tarball-installer honors pinned packageSpec.versionTag (Vue 2.2.8) and archive-stream supports raw binaries', async () => {
  const { installManagedExtensionPackage } =
    await import('../../server/modules/editor-extensions/tarball-installer.js');
  const { extractArchiveStreamSafely } =
    await import('../../server/modules/editor-extensions/archive-stream.js');
  const { readFile } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t63-reg-'));
  try {
    // 1. Verify raw binary extraction (marksman)
    const rawBin = join(dir, 'marksman-linux-x64');
    await writeFile(rawBin, '#!/bin/sh\necho marksman\n', 'utf8');
    const outDir = join(dir, 'raw-out');
    const extracted = await extractArchiveStreamSafely(rawBin, outDir, {
      format: 'raw',
      singleFileName: 'marksman',
    });
    assert.equal(extracted, 1);
    assert.equal(await readFile(join(outDir, 'marksman'), 'utf8'), '#!/bin/sh\necho marksman\n');

    // 2. Verify installManagedExtensionPackage requests pinned 2.2.8 metadata URL, not latest
    const requestedUrls: string[] = [];
    const vueManifest = BUILTIN_LSP_EXTENSIONS.find((m) => m.id === 'lsp.vue');
    assert.ok(vueManifest?.packageSpec);
    await assert.rejects(() =>
      installManagedExtensionPackage({
        dataDir: dir,
        extensionId: 'lsp.vue',
        spec: vueManifest.packageSpec!,
        registryMode: 'npmjs',
        fetchImpl: async (input) => {
          const url =
            typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          requestedUrls.push(url);
          return new Response('stop-after-url-check', { status: 500 });
        },
      }),
    );
    assert.ok(
      requestedUrls.some((u) => u.endsWith('/@vue%2Flanguage-server/2.2.8')),
      `Expected pinned 2.2.8 request, got: ${requestedUrls.join(', ')}`,
    );
    assert.ok(
      !requestedUrls.some((u) => u.endsWith('/@vue%2Flanguage-server/latest')),
      'Must never request @vue/language-server/latest when versionTag is pinned',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
