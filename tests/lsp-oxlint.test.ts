/**
 * @file 验证内置 lsp.oxlint 扩展注册、配置映射、平台绑定声明与真实 oxlint --lsp 端到端诊断闭环。
 * @implementation 覆盖 BUILTIN_LSP_EXTENSIONS 元数据与 optionalPlatformBindings、requireRootMarker 根探测、oxlintLspHook 初始化配置映射、client-capabilities 的 source.fixAll.oxc 声明，以及通过 LspManager 真实启动 node_modules/oxlint/bin/oxlint --lsp 的诊断与 Quick Fix 闭环验证。
 * @updated 2026-12-28T13:55:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildClientCapabilities } from '#server/modules/lsp/client/client-capabilities.js';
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

test('BUILTIN_LSP_EXTENSIONS registers lsp.oxlint with platform bindings, launchSpec, and settings', () => {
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

test('lsp.oxlint adapter skips projects without config and maps settings into Oxc initializationOptions array', async () => {
  const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.oxlint');
  assert.ok(manifest);

  const emptyDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-empty-'));
  const configuredDir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-cfg-'));
  try {
    const emptyFile = join(emptyDir, 'index.ts');
    await writeFile(emptyFile, 'export const a = 1;\n', 'utf8');

    const cfgFile = join(configuredDir, 'index.ts');
    await writeFile(join(configuredDir, '.oxlintrc.json'), '{"rules":{"no-debugger":"error"}}\n');
    await writeFile(cfgFile, 'debugger;\n', 'utf8');

    const binDir = join(process.cwd(), 'node_modules', '.bin');
    const adapter = createGenericLspAdapter(manifest, {
      probe: {
        env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ''}` },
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
    assert.ok(spawnSpec, 'Expected spawnSpec for configured oxlint project');
    assert.equal(spawnSpec.serverId, 'oxlint');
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
