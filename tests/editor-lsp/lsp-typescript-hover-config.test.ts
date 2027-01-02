/**
 * @file 回归测试：验证 TypeScript LSP Hook 为 typescript-language-server 与 vtsls 注入扩展的 maximumHoverLength 配置。
 * @implementation 分别验证 enrichInitOptions 注入 initializationOptions.preferences.maximumHoverLength（且不覆盖用户显式配置），以及 prepareSpawn 注入 defaultSettings 中的 typescript/javascript hover 长度上限。
 * @updated 2026-12-28T13:57:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getBuiltinEditorExtensionManifest } from '#shared/editor-extensions/index.js';
import {
  DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
  typescriptLspHook,
} from '#server/modules/lsp/hooks/typescript.js';
import type { LspServerSpawnSpec } from '#server/modules/lsp/types.js';

test('typescriptLspHook.enrichInitOptions injects preferences.maximumHoverLength for stdio servers while preserving overrides', async () => {
  const manifest = getBuiltinEditorExtensionManifest('lsp.typescript');
  assert.ok(manifest && manifest.launchSpec);
  assert.ok(typescriptLspHook.enrichInitOptions);

  const baseSpec: LspServerSpawnSpec = {
    serverId: 'typescript',
    backend: 'stdio',
    languageIds: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
    root: '/tmp/project',
    command: 'typescript-language-server',
    args: ['--stdio'],
  };

  const enriched = await typescriptLspHook.enrichInitOptions({
    manifest,
    launchSpec: manifest.launchSpec,
    root: '/tmp/project',
    projectRoot: '/tmp/project',
    spawnSpec: baseSpec,
    runtime: {},
  });

  assert.ok(enriched && !Array.isArray(enriched));
  const enrichedRecord = enriched as Readonly<Record<string, unknown>>;
  assert.equal(
    (enrichedRecord.preferences as Record<string, unknown> | undefined)?.maximumHoverLength,
    DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
  );
  assert.ok(DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH >= 2000);

  const customEnriched = await typescriptLspHook.enrichInitOptions({
    manifest,
    launchSpec: manifest.launchSpec,
    root: '/tmp/project',
    projectRoot: '/tmp/project',
    spawnSpec: {
      ...baseSpec,
      initializationOptions: {
        preferences: {
          maximumHoverLength: 1200,
          includeInlayParameterNameHints: 'all',
        },
      },
    },
    runtime: {},
  });

  assert.ok(customEnriched && !Array.isArray(customEnriched));
  assert.deepEqual((customEnriched as Readonly<Record<string, unknown>>).preferences, {
    maximumHoverLength: 1200,
    includeInlayParameterNameHints: 'all',
  });
});

test('typescriptLspHook.prepareSpawn attaches hover maximumHoverLength defaultSettings for typescript and javascript', async () => {
  const manifest = getBuiltinEditorExtensionManifest('lsp.typescript');
  assert.ok(manifest && manifest.launchSpec);
  assert.ok(typescriptLspHook.prepareSpawn);

  const workspaceDir = await mkdtemp(join(tmpdir(), 'atelier-ts-hover-'));
  try {
    const pkgDir = join(workspaceDir, 'node_modules', 'typescript-language-server');
    await mkdir(join(pkgDir, 'lib'), { recursive: true });
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: 'typescript-language-server',
        version: '4.3.0',
        bin: { 'typescript-language-server': './lib/cli.mjs' },
      }),
      'utf8',
    );
    await writeFile(join(pkgDir, 'lib', 'cli.mjs'), 'export {};\n', 'utf8');

    const spec = await typescriptLspHook.prepareSpawn({
      manifest,
      launchSpec: manifest.launchSpec,
      root: workspaceDir,
      projectRoot: workspaceDir,
      candidateSpec: {
        serverId: 'typescript',
        backend: 'stdio',
        languageIds: ['typescript'],
        root: workspaceDir,
        defaultSettings: {
          typescript: {
            format: { semicolons: 'insert' },
          },
        },
      },
      runtime: {},
    });

    assert.ok(spec, 'expected workspace typescript-language-server spawn spec');
    const tsSettings = spec.defaultSettings?.typescript as Record<string, unknown> | undefined;
    const jsSettings = spec.defaultSettings?.javascript as Record<string, unknown> | undefined;

    assert.equal(
      (tsSettings?.preferences as Record<string, unknown> | undefined)?.maximumHoverLength,
      DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
    );
    assert.equal(
      (tsSettings?.tsserver as Record<string, unknown> | undefined)?.maximumHoverLength,
      DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
    );
    assert.deepEqual(tsSettings?.format, { semicolons: 'insert' });
    assert.equal(
      (jsSettings?.preferences as Record<string, unknown> | undefined)?.maximumHoverLength,
      DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
    );
    assert.equal(
      (jsSettings?.tsserver as Record<string, unknown> | undefined)?.maximumHoverLength,
      DEFAULT_TYPESCRIPT_MAX_HOVER_LENGTH,
    );
  } finally {
    await rm(workspaceDir, { recursive: true, force: true });
  }
});
