/**
 * @file 验证第三方开发者插件脚手架生成器（scripts/create-plugin.mts）的模板合法性、产物构建与激活契约。
 * @implementation 分别在临时目录生成 trusted-host（含 Agent Hooks）与 sandboxed 模板，校验 externalPluginManifestSchema、编译产物激活渲染及保留命名空间拦截。
 * @updated 2026-12-18T13:38:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { externalPluginManifestSchema } from '#shared/plugins/external-manifest.js';
import { scaffoldPlugin } from '../scripts/create-plugin.mjs';

test('create-plugin scaffolds valid trusted-host Plan B TSX plugin, builds bundle, and activates cleanly', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-trusted-'));
  try {
    const targetDir = join(root, 'sprint-helper');
    const result = await scaffoldPlugin({
      slug: 'sprint-helper',
      name: 'Sprint Helper',
      description: 'Track sprint milestones in Atelier.',
      tier: 'trusted-host',
      targetDir,
      withHooks: true,
      buildBundle: true,
    });

    assert.equal(result.pluginId, 'community.sprint-helper');
    assert.ok(result.builtBundlePath);

    const manifestRaw = JSON.parse(await readFile(join(targetDir, 'atelier-plugin.json'), 'utf8'));
    const manifest = externalPluginManifestSchema.parse(manifestRaw);
    assert.equal(manifest.id, 'community.sprint-helper');
    assert.equal(manifest.trustLevel, 'trusted-host');
    assert.equal(manifest.uiBundle, 'dist/client/index.mjs');
    assert.equal(manifest.contributes?.agentHooks?.length, 1);

    const mod = (await import(pathToFileURL(result.builtBundlePath).href)) as {
      activate: (sdk: unknown) => Promise<{ dispose(): void }>;
    };
    assert.equal(typeof mod.activate, 'function');

    const slots: Array<{ id: string; slot: string }> = [];
    const surfaces = new Map<string, React.ComponentType<Record<string, unknown>>>();

    const handle = await mod.activate(
      Object.freeze({
        sdkVersion: 1,
        pluginId: manifest.id,
        pluginVersion: manifest.version,
        context: Object.freeze({
          getActiveProjectId: () => 'proj-1',
          onActiveProjectChange: () => () => undefined,
        }),
        storage: Object.freeze({
          get: async () => null,
          list: async () => [],
          put: async () => ({}),
          delete: async () => ({ deleted: true }),
        }),
        worker: Object.freeze({
          call: async () => ({ items: [], updatedAt: '' }),
          openStream: async () => ({ streamId: 's1', cancel: () => undefined }),
          onEvent: async () => () => undefined,
        }),
        ui: Object.freeze({
          registerSlot: (r: { id: string; slot: string }) => {
            slots.push(r);
            return () => undefined;
          },
          registerCommand: () => () => undefined,
          registerSurface: (r: {
            id: string;
            render: React.ComponentType<Record<string, unknown>>;
          }) => {
            surfaces.set(r.id, r.render);
            return () => undefined;
          },
          openSurface: () => 'tab-1',
          closeSurface: () => undefined,
          toast: () => () => undefined,
          components: Object.freeze({
            DiffBlock: () => React.createElement('pre'),
            CodeViewer: () => React.createElement('pre'),
            Button: (props: { children?: React.ReactNode }) =>
              React.createElement('button', null, props.children),
            Badge: (props: { children?: React.ReactNode }) =>
              React.createElement('span', null, props.children),
            Input: (props: { placeholder?: string }) =>
              React.createElement('input', { placeholder: props.placeholder }),
            Switch: () => React.createElement('input', { type: 'checkbox' }),
          }),
        }),
      }),
    );

    assert.equal(slots.length, 2);
    const MainConsole = surfaces.get('main-console');
    assert.ok(MainConsole);
    const html = renderToStaticMarkup(
      React.createElement(MainConsole, {
        pluginId: manifest.id,
        surfaceId: 'main-console',
        resourceKey: 'default',
        title: 'Sprint Helper',
        params: {},
        projectId: 'proj-1',
        refreshSeq: 0,
        close: () => undefined,
      }),
    );
    assert.ok(html.includes('Add an item...'));
    handle.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('create-plugin scaffolds valid sandboxed plugin and blocks reserved atelier.* namespace', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-sandbox-'));
  try {
    const targetDir = join(root, 'quick-memo');
    const result = await scaffoldPlugin({
      slug: 'quick-memo',
      tier: 'sandboxed',
      targetDir,
    });
    assert.equal(result.builtBundlePath, null);
    const manifestRaw = JSON.parse(await readFile(join(targetDir, 'atelier-plugin.json'), 'utf8'));
    const manifest = externalPluginManifestSchema.parse(manifestRaw);
    assert.equal(manifest.trustLevel, 'sandboxed');
    assert.equal(manifest.uiEntry, 'ui/index.html');

    await assert.rejects(
      () =>
        scaffoldPlugin({
          slug: 'illegal',
          pluginId: 'atelier.illegal',
          targetDir: join(root, 'illegal'),
        }),
      /reserved "atelier\."/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
