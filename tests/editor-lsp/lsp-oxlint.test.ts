/**
 * @file 验证内置 lsp.oxlint 扩展注册、配置映射、工作区边界校验、设置热更新重启、本地 node_modules 探测与真实 oxlint --lsp 端到端诊断闭环。
 * @implementation 覆盖 BUILTIN_LSP_EXTENSIONS 元数据与 optionalPlatformBindings/workspacePackage、requireRootMarker 根探测、oxlintLspHook 初始化配置映射与 configPath 路径越界拦截、EditorExtensionService 设置更新触发重启、client-capabilities 的 source.fixAll.oxc 声明，以及通过 LspManager 真实启动 oxlint --lsp 的诊断与 Quick Fix 验证。
 * @updated 2026-12-28T14:04:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createEditorExtensionService } from '#server/modules/editor-extensions/index.js';
import { buildClientCapabilities } from '#server/modules/lsp/client/client-capabilities.js';
import { buildOxlintWorkspaceOptions } from '#server/modules/lsp/hooks/oxlint.js';
import { createGenericLspAdapter, createLspManager } from '#server/modules/lsp/index.js';
import {
  BUILTIN_LSP_EXTENSIONS,
  lspHookIds,
  type EditorExtensionPlatformBinding,
} from '#shared/editor-extensions/index.js';
import type { LspDiagnostic } from '#shared/lsp/index.js';

const EXPECTED_PLATFORM_BINDING_KEYS = [
  'darwin-arm64',
  'darwin-x64',
  'linux-x64-gnu',
  'linux-x64-musl',
  'linux-arm64-gnu',
  'linux-arm64-musl',
  'win32-x64',
  'win32-arm64',
] as const;

test('BUILTIN_LSP_EXTENSIONS registers lsp.oxlint with platform bindings, workspacePackage, launchSpec, and settings', () => {
  assert.ok(
    (lspHookIds as readonly string[]).includes('oxlint'),
    'lspHookIds must include "oxlint"',
  );

  const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.oxlint');
  assert.ok(manifest, 'lsp.oxlint manifest must exist in BUILTIN_LSP_EXTENSIONS');
  assert.equal(manifest.kind, 'lsp-server');
  assert.equal(manifest.lspServerId, 'oxlint');
  assert.equal(manifest.installable, true);
  assert.equal(manifest.defaultEnabled, true);

  for (const lang of [
    'typescript',
    'typescriptreact',
    'javascript',
    'javascriptreact',
    'vue',
    'svelte',
    'astro',
  ]) {
    assert.ok(manifest.languages.includes(lang), `lsp.oxlint must support language "${lang}"`);
  }

  assert.ok(manifest.recommendWhen?.anyFiles?.includes('.oxlintrc.json'));
  assert.ok(manifest.recommendWhen?.anyPackageDeps?.includes('oxlint'));

  assert.equal(manifest.packageSpec?.packageName, 'oxlint');
  assert.equal(manifest.packageSpec?.binName, 'oxlint');
  assert.equal(manifest.packageSpec?.defaultEntryRelativePath, 'bin/oxlint');
  const bindings = manifest.packageSpec?.optionalPlatformBindings;
  assert.ok(bindings, 'optionalPlatformBindings must be defined');
  for (const platformKey of EXPECTED_PLATFORM_BINDING_KEYS) {
    const entry: EditorExtensionPlatformBinding | undefined = bindings[platformKey];
    assert.ok(entry, `Missing optionalPlatformBindings entry for ${platformKey}`);
    assert.match(entry.packageName, /^@oxlint\/binding-/);
    assert.equal(entry.targetSubdir, `node_modules/${entry.packageName}`);
  }

  assert.equal(manifest.launchSpec?.binary, 'oxlint');
  assert.deepEqual(manifest.launchSpec?.args, ['--lsp']);
  assert.equal(manifest.launchSpec?.probeStrategy, 'node');
  assert.equal(manifest.launchSpec?.requireRootMarker, true);
  assert.equal(manifest.launchSpec?.hookId, 'oxlint');
  assert.deepEqual(manifest.launchSpec?.workspacePackage, {
    packageName: 'oxlint',
    binName: 'oxlint',
    defaultEntryRelativePath: 'bin/oxlint',
  });

  const settingKeys = new Set((manifest.settingsSchema ?? []).map((field) => field.key));
  for (const key of [
    'run',
    'configPath',
    'typeAware',
    'unusedDisableDirectives',
    'registryMode',
    'customRegistryUrl',
  ]) {
    assert.ok(settingKeys.has(key), `lsp.oxlint settingsSchema must include "${key}"`);
  }
});

test('buildClientCapabilities advertises source.fixAll.oxc for Oxlint autofix', () => {
  const caps = buildClientCapabilities();
  const valueSet =
    caps.textDocument?.codeAction?.codeActionLiteralSupport?.codeActionKind?.valueSet;
  assert.ok(Array.isArray(valueSet));
  assert.ok(
    valueSet.includes('source.fixAll.oxc'),
    'ClientCapabilities must advertise source.fixAll.oxc',
  );
});

test('buildOxlintWorkspaceOptions enforces workspace boundary on configPath and normalizes invalid values', () => {
  const root = '/tmp/oxlint-workspace';
  assert.deepEqual(buildOxlintWorkspaceOptions(undefined, root), { run: 'onType' });
  assert.deepEqual(
    buildOxlintWorkspaceOptions(
      {
        run: 'invalid-mode',
        configPath: '   ',
        typeAware: false,
        unusedDisableDirectives: 'unknown',
      },
      root,
    ),
    { run: 'onType' },
  );
  // Reject absolute paths and parent-directory traversal
  assert.deepEqual(
    buildOxlintWorkspaceOptions({ run: 'onType', configPath: '/etc/passwd' }, root),
    { run: 'onType' },
  );
  assert.deepEqual(
    buildOxlintWorkspaceOptions({ run: 'onType', configPath: '../../outside.json' }, root),
    { run: 'onType' },
  );
  // Allow relative paths inside workspace root
  assert.deepEqual(
    buildOxlintWorkspaceOptions(
      {
        run: 'onSave',
        configPath: 'configs/.oxlintrc.json',
        typeAware: true,
        unusedDisableDirectives: 'warn',
      },
      root,
    ),
    {
      run: 'onSave',
      configPath: 'configs/.oxlintrc.json',
      typeAware: true,
      unusedDisableDirectives: 'warn',
    },
  );
});

test('lsp.oxlint resolves workspace-local node_modules/oxlint without PATH injection and skips unconfigured projects', async () => {
  const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.oxlint');
  assert.ok(manifest);

  const emptyDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-empty-'));
  const configuredDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-ws-'));
  try {
    const emptyFile = join(emptyDir, 'index.ts');
    await writeFile(emptyFile, 'export const a = 1;\n', 'utf8');

    await writeFile(join(configuredDir, '.oxlintrc.json'), '{"rules":{"no-debugger":"error"}}\n');
    const cfgFile = join(configuredDir, 'index.ts');
    await writeFile(cfgFile, 'debugger;\n', 'utf8');

    // Create a workspace-local node_modules/oxlint package with an empty PATH
    const pkgDir = join(configuredDir, 'node_modules', 'oxlint');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'oxlint', version: '1.100.0', bin: { oxlint: './bin/oxlint' } }),
      'utf8',
    );
    const localEntry = join(pkgDir, 'bin', 'oxlint');
    await writeFile(localEntry, '#!/usr/bin/env node\n', 'utf8');

    const adapter = createGenericLspAdapter(manifest, {
      probe: {
        env: { PATH: '' },
        includeSystemDefaultDirs: false,
      },
      getSettings: () => ({
        run: 'onSave',
        configPath: './custom-oxlint.json',
        typeAware: true,
        unusedDisableDirectives: 'deny',
      }),
    });

    assert.equal(await adapter.resolveRoot(emptyFile, emptyDir), null);
    assert.equal(await adapter.resolveRoot(cfgFile, configuredDir), configuredDir);

    const spawnSpec = await adapter.resolveSpawn(configuredDir, configuredDir, cfgFile, 'proj-1');
    assert.ok(spawnSpec, 'Expected spawnSpec resolved from workspace node_modules/oxlint');
    assert.equal(spawnSpec.serverId, 'oxlint');
    assert.equal(spawnSpec.command, process.execPath);
    assert.deepEqual(spawnSpec.args, [localEntry, '--lsp']);
    assert.ok(Array.isArray(spawnSpec.initializationOptions), 'oxlint requires array initOptions');
    assert.deepEqual(spawnSpec.initializationOptions, [
      {
        workspaceUri: pathToFileURL(configuredDir).href,
        options: {
          run: 'onSave',
          configPath: './custom-oxlint.json',
          typeAware: true,
          unusedDisableDirectives: 'deny',
        },
      },
    ]);
  } finally {
    await rm(emptyDir, { recursive: true, force: true });
    await rm(configuredDir, { recursive: true, force: true });
  }
});

test('EditorExtensionService disposes lsp.oxlint on runtime setting changes so updated initializationOptions take effect', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-svc-data-'));
  const projectDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-svc-proj-'));
  try {
    await writeFile(join(projectDir, '.oxlintrc.json'), '{}\n', 'utf8');
    const disposed: Array<{ projectId: string | null; serverId: string }> = [];
    const synced: Array<{ projectId: string | null; serverId: string }> = [];

    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'p1' ? projectDir : null),
      getLspBridge: () => ({
        getStatus: (pid) => ({ projectId: pid, servers: [], totalErrors: 0, totalWarnings: 0 }),
        restartServer: async () => undefined,
        syncServerEnabled: async () => undefined,
        disposeServer: async (projectId, serverId) => {
          disposed.push({ projectId, serverId });
        },
        syncServerSettings: async (projectId, serverId) => {
          synced.push({ projectId, serverId });
        },
      }),
    });

    await service.updateSettings({
      extensionId: 'lsp.oxlint',
      scope: 'project',
      projectId: 'p1',
      patch: { run: 'onSave', typeAware: true },
    });

    assert.deepEqual(disposed, [{ projectId: 'p1', serverId: 'oxlint' }]);
    assert.deepEqual(synced, []);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

test('lsp.oxlint adapter launches real oxlint --lsp via LspManager and publishes diagnostics + quickfix actions', async () => {
  const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.oxlint');
  assert.ok(manifest);

  const root = await mkdtemp(join(tmpdir(), 'atelier-oxlint-e2e-'));
  try {
    await writeFile(
      join(root, '.oxlintrc.json'),
      JSON.stringify({ rules: { 'no-debugger': 'error', 'no-extra-boolean-cast': 'error' } }),
      'utf8',
    );
    const samplePath = join(root, 'sample.ts');
    const sampleText = 'export function f(x: boolean) { debugger; if (!!x) return 1; return 0; }\n';
    await writeFile(samplePath, sampleText, 'utf8');

    const binDir = join(process.cwd(), 'node_modules', '.bin');
    const adapter = createGenericLspAdapter(manifest, {
      probe: {
        env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ''}` },
      },
      getSettings: () => ({ run: 'onType' }),
    });

    let resolveDiags: ((diags: readonly LspDiagnostic[]) => void) | null = null;
    const diagsPromise = new Promise<readonly LspDiagnostic[]>((resolve, reject) => {
      resolveDiags = resolve;
      setTimeout(() => reject(new Error('Timed out waiting for oxlint --lsp diagnostics')), 5000);
    });

    const manager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [adapter],
      emitDiagnostics: (event) => {
        if (event.diagnostics.length > 0 && resolveDiags) {
          const cb = resolveDiags;
          resolveDiags = null;
          cb(event.diagnostics);
        }
      },
    });

    try {
      await manager.syncDocument('proj-e2e', 'sample.ts', sampleText, 1);
      const diagnostics = await diagsPromise;
      assert.ok(diagnostics.length >= 2, `Expected >= 2 diagnostics, got ${diagnostics.length}`);
      assert.ok(
        diagnostics.some((d) => String(d.code).includes('no-debugger')),
        'Expected no-debugger diagnostic from oxlint --lsp',
      );
      assert.ok(
        diagnostics.some((d) => d.source === 'oxc'),
        'Expected diagnostic source to be "oxc"',
      );

      const targetDiag = diagnostics[0];
      assert.ok(targetDiag);
      const actions = await manager.getCodeActions('proj-e2e', 'sample.ts', {
        line: targetDiag.line,
        column: targetDiag.column,
        endLine: targetDiag.endLine,
        endColumn: targetDiag.endColumn,
      });
      assert.ok(actions.length > 0, 'Expected quickfix code actions from oxlint --lsp');
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
