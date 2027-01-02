/**
 * @file 验证第三方开发者插件脚手架生成器（scripts/create-plugin.mts）的模板合法性、产物构建、Worker IPC 契约、安全护栏与 CLI 参数解析。
 * @implementation 覆盖 trusted-host（含真实 Node Worker IPC 往返、Agent Hooks 返回字段、CSS 作用域隔离、特殊字符转义）与 sandboxed 模板，以及边缘 slug/pluginId、--force 危险目录拦截和 CLI 缺参校验。
 * @updated 2026-12-20T04:58:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile, fork, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  shouldActivatePluginEagerly,
} from '#shared/plugins/engine-compat.js';
import { externalPluginManifestSchema } from '#shared/plugins/external-manifest.js';
import {
  parseCliArgs,
  parseInteractiveTier,
  scaffoldPlugin,
} from '../../scripts/create-plugin.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);

interface WorkerReply {
  id: string;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

function sendWorkerRpc(
  child: ChildProcess,
  id: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<WorkerReply> {
  return new Promise((resolveReply, rejectReply) => {
    const timer = setTimeout(() => {
      child.off('message', onMessage);
      rejectReply(new Error(`Timed out waiting for worker RPC "${method}"`));
    }, 5000);
    const onMessage = (msg: unknown) => {
      if (msg && typeof msg === 'object' && (msg as WorkerReply).id === id) {
        clearTimeout(timer);
        child.off('message', onMessage);
        resolveReply(msg as WorkerReply);
      }
    };
    child.on('message', onMessage);
    child.send({ id, method, params });
  });
}

test('create-plugin scaffolds valid trusted-host Plan B TSX plugin, builds bundle, scopes CSS, activates, and speaks Worker IPC', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-trusted-'));
  let worker: ChildProcess | null = null;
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
    assert.equal(manifest.engines?.atelier, `>=${ATELIER_HOST_VERSION}`);
    assert.equal(
      checkAtelierEngineCompatibility(ATELIER_HOST_VERSION, manifest.engines?.atelier).compatible,
      true,
    );
    assert.equal(shouldActivatePluginEagerly(manifest.activationEvents), false);
    assert.deepEqual(manifest.activationEvents, [
      'onSurface:main-console',
      'onSlot:sidebar-section',
      'onCommand:open-console',
    ]);
    assert.equal(manifest.contributes?.agentHooks?.length, 1);

    // ADR §3.1: every generated CSS selector must be scoped to [data-plugin-id="<pluginId>"]
    const stylesCss = await readFile(join(targetDir, 'src', 'client', 'styles.css'), 'utf8');
    assert.ok(
      stylesCss.includes('[data-plugin-id="community.sprint-helper"] .at-sprint-helper-root'),
    );
    assert.ok(
      stylesCss.includes(
        '[data-plugin-id="community.sprint-helper"] .at-sprint-helper-status-btn:hover',
      ),
    );

    // External --dir README should document standalone esbuild workflow instead of examples/plugins-only command
    const readme = await readFile(join(targetDir, 'README.md'), 'utf8');
    assert.ok(readme.includes('npx esbuild src/client/index.tsx'));

    // Verify generated server/index.mjs speaks real Atelier Worker IPC & returns { context } for hooks
    worker = fork(join(targetDir, 'server', 'index.mjs'), [], { stdio: 'ignore' });
    const initial = await sendWorkerRpc(worker, 'req-1', 'state.get', { projectId: 'proj-1' });
    assert.equal(initial.ok, true);
    assert.deepEqual(initial.result?.items, []);

    const [added1, added2] = await Promise.all([
      sendWorkerRpc(worker, 'req-2a', 'state.add', {
        projectId: 'proj-1',
        text: 'Ship v1',
      }),
      sendWorkerRpc(worker, 'req-2b', 'state.add', {
        projectId: 'proj-1',
        text: 'Ship v2',
      }),
    ]);
    assert.equal(added1.ok, true);
    assert.equal(added2.ok, true);
    const afterAdds = await sendWorkerRpc(worker, 'req-2c', 'state.get', { projectId: 'proj-1' });
    const itemsAfterAdds = afterAdds.result?.items as Array<{ id: string; text: string }>;
    assert.equal(itemsAfterAdds.length, 2);
    assert.notEqual(itemsAfterAdds[0]?.id, itemsAfterAdds[1]?.id);
    // Remove second item so downstream assertions stay at 1 item ("Ship v1")
    const secondItem = itemsAfterAdds.find((item) => item.text === 'Ship v2');
    assert.ok(secondItem);
    await sendWorkerRpc(worker, 'req-2d', 'state.remove', {
      projectId: 'proj-1',
      id: secondItem.id,
    });

    const status = await sendWorkerRpc(worker, 'req-3', 'tools.status', {
      projectId: 'proj-1',
      note: 'ping',
    });
    assert.equal(status.ok, true);
    assert.equal(status.result?.itemCount, 1);
    assert.equal(status.result?.note, 'ping');

    const summary = await sendWorkerRpc(worker, 'req-4', 'commands.summary', {
      projectId: 'proj-1',
    });
    assert.equal(summary.ok, true);
    assert.match(String(summary.result?.summary), /1 item\(s\)/);

    const hook = await sendWorkerRpc(worker, 'req-5', 'hooks.beforePromptAssemble', {
      projectId: 'proj-1',
    });
    assert.equal(hook.ok, true);
    assert.ok(typeof hook.result?.context === 'string');
    assert.ok(String(hook.result?.context).includes('[Sprint Helper] Active notes:'));
    assert.ok(String(hook.result?.context).includes('Ship v1'));
    assert.equal('contextText' in (hook.result ?? {}), false);

    const unknown = await sendWorkerRpc(worker, 'req-6', 'does.not.exist', {});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error?.code, 'WORKER_ERROR');

    // Verify compiled frontend bundle activates & renders cleanly
    const mod = (await import(pathToFileURL(result.builtBundlePath).href)) as {
      activate: (sdk: unknown) => Promise<{ dispose(): void }>;
    };
    assert.equal(typeof mod.activate, 'function');

    const slots: Array<{ id: string; slot: string }> = [];
    const surfaces = new Map<string, React.ComponentType<Record<string, unknown>>>();
    const toasts: Array<{ tone?: string; message?: string }> = [];
    const buttonClicks: Array<{ label: string; onClick?: () => void }> = [];
    let gitPanelResponse: 'fail-result' | 'reject' = 'fail-result';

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
          toast: (opts: { tone?: string; message?: string }) => {
            toasts.push(opts);
            return () => undefined;
          },
          components: Object.freeze({
            DiffBlock: () => React.createElement('pre'),
            CodeViewer: () => React.createElement('pre'),
            Button: (props: { children?: React.ReactNode; onClick?: () => void }) => {
              const label = React.Children.toArray(props.children)
                .filter((c) => typeof c === 'string')
                .join('');
              buttonClicks.push({ label, onClick: props.onClick });
              return React.createElement('button', null, props.children);
            },
            Badge: (props: { children?: React.ReactNode }) =>
              React.createElement('span', null, props.children),
            Input: (props: { placeholder?: string }) =>
              React.createElement('input', { placeholder: props.placeholder }),
            Switch: () => React.createElement('input', { type: 'checkbox' }),
          }),
        }),
        workbench: Object.freeze({
          git: Object.freeze({
            isAvailable: () => true,
            openPanel: async () => {
              if (gitPanelResponse === 'reject') {
                throw new Error('bridge offline');
              }
              return { ok: false, reason: 'module-unavailable', message: 'Git module disabled' };
            },
            openDiff: async () => ({ ok: true, data: undefined }),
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
    assert.ok(html.includes('Host Git'));
    const hostGitBtn = buttonClicks.find((btn) => btn.label.includes('Host Git'));
    assert.ok(hostGitBtn?.onClick);
    hostGitBtn.onClick();
    await new Promise((r) => setTimeout(r, 10));
    gitPanelResponse = 'reject';
    hostGitBtn.onClick();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(toasts, [
      { tone: 'warning', message: 'Git module disabled' },
      { tone: 'warning', message: 'bridge offline' },
    ]);
    handle.dispose();
  } finally {
    worker?.kill();
    await rm(root, { recursive: true, force: true });
  }
});

test('create-plugin safely escapes special characters in --name for both trusted-host and sandboxed tiers', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-escape-'));
  try {
    const trickyName = `Lambert's <Tool> & {Test} "v1" */`;

    // Trusted-host must compile cleanly with esbuild despite quotes, JSX brackets, and */
    const trustedDir = join(root, 'tricky-trusted');
    const trustedRes = await scaffoldPlugin({
      slug: 'tricky-trusted',
      name: trickyName,
      tier: 'trusted-host',
      targetDir: trustedDir,
      withHooks: true,
      buildBundle: true,
    });
    assert.ok(trustedRes.builtBundlePath);

    // Sandboxed HTML must escape tags/entities and app.mjs must parse as valid JS
    const sandboxDir = join(root, 'tricky-sandbox');
    await scaffoldPlugin({
      slug: 'tricky-sandbox',
      name: trickyName,
      tier: 'sandboxed',
      targetDir: sandboxDir,
    });
    const sandboxManifest = externalPluginManifestSchema.parse(
      JSON.parse(await readFile(join(sandboxDir, 'atelier-plugin.json'), 'utf8')),
    );
    assert.equal(sandboxManifest.engines?.atelier, `>=${ATELIER_HOST_VERSION}`);
    const html = await readFile(join(sandboxDir, 'ui', 'index.html'), 'utf8');
    assert.ok(!html.includes('<Tool>'));
    assert.ok(html.includes('&lt;Tool&gt;'));
    assert.ok(html.includes('Lambert&#39;s'));

    const appMjs = await readFile(join(sandboxDir, 'ui', 'app.mjs'), 'utf8');
    // Must be syntactically valid JS
    assert.doesNotThrow(() => new Function(appMjs));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('create-plugin normalizes edge-case slugs and rejects invalid or reserved plugin IDs', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-edge-'));
  try {
    for (const slug of ['plan', 'compact', '2fa-helper', 'x']) {
      const targetDir = join(root, `slug-${slug}`);
      await scaffoldPlugin({
        slug,
        tier: 'trusted-host',
        targetDir,
        buildBundle: false,
      });
      const manifestRaw = JSON.parse(
        await readFile(join(targetDir, 'atelier-plugin.json'), 'utf8'),
      );
      const manifest = externalPluginManifestSchema.parse(manifestRaw);
      assert.ok(manifest.contributes?.slashCommands?.[0]?.name);
      assert.ok(manifest.contributes?.workerTools?.[0]?.name);
    }

    for (const badId of ['atelier.illegal', 'foo..bar', 'foo.', 'no-namespace']) {
      await assert.rejects(
        () =>
          scaffoldPlugin({
            slug: 'bad-id-test',
            pluginId: badId,
            targetDir: join(root, `bad-${badId.replace(/[^a-z0-9]/g, '_')}`),
            buildBundle: false,
          }),
        /Invalid pluginId/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('create-plugin enforces --force safety guardrails and protects non-plugin / system directories', async () => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-scaffold-force-'));
  try {
    // Existing directory without --force must reject
    const existingPluginDir = join(root, 'existing-plugin');
    await scaffoldPlugin({
      slug: 'existing-plugin',
      tier: 'sandboxed',
      targetDir: existingPluginDir,
    });
    await assert.rejects(
      () =>
        scaffoldPlugin({
          slug: 'existing-plugin',
          tier: 'sandboxed',
          targetDir: existingPluginDir,
        }),
      /already exists/,
    );

    // --force on an existing plugin directory (contains atelier-plugin.json) succeeds
    await scaffoldPlugin({
      slug: 'existing-plugin',
      tier: 'sandboxed',
      targetDir: existingPluginDir,
      force: true,
    });

    // --force on a non-empty directory WITHOUT atelier-plugin.json must refuse
    const unrelatedDir = join(root, 'unrelated-dir');
    await mkdir(unrelatedDir, { recursive: true });
    await writeFile(join(unrelatedDir, 'important.txt'), 'do not delete', 'utf8');
    await assert.rejects(
      () =>
        scaffoldPlugin({
          slug: 'unrelated',
          tier: 'sandboxed',
          targetDir: unrelatedDir,
          force: true,
        }),
      /without an existing atelier-plugin\.json/,
    );
    assert.equal(await readFile(join(unrelatedDir, 'important.txt'), 'utf8'), 'do not delete');

    // --force on protected directories must refuse
    for (const dangerous of [process.cwd(), REPO_ROOT, homedir()]) {
      await assert.rejects(
        () =>
          scaffoldPlugin({
            slug: 'danger',
            tier: 'sandboxed',
            targetDir: dangerous,
            force: true,
          }),
        /protected directory/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('parseCliArgs rejects missing option values, invalid tiers, and unknown flags', () => {
  assert.throws(() => parseCliArgs(['my-plugin', '--dir']), /--dir requires a value/);
  assert.throws(() => parseCliArgs(['my-plugin', '--name', '--force']), /--name requires a value/);
  assert.throws(() => parseCliArgs(['my-plugin', '--tier', 'root']), /Invalid --tier/);
  assert.throws(() => parseCliArgs(['my-plugin', '--unknown-flag']), /Unknown argument/);

  const ok = parseCliArgs([
    'my-plugin',
    '--id',
    'acme.my-plugin',
    '--name',
    'My Plugin',
    '--tier',
    'sandboxed',
    '--dir',
    '/tmp/out',
    '--no-build',
    '--force',
  ]);
  assert.equal(ok.slug, 'my-plugin');
  assert.equal(ok.pluginId, 'acme.my-plugin');
  assert.equal(ok.name, 'My Plugin');
  assert.equal(ok.tier, 'sandboxed');
  assert.equal(ok.targetDir, '/tmp/out');
  assert.equal(ok.buildBundle, false);
  assert.equal(ok.force, true);

  // Interactive tier parser strictly validates values instead of silently elevating typos
  assert.equal(parseInteractiveTier(''), 'trusted-host');
  assert.equal(parseInteractiveTier('  TRUSTED-HOST  '), 'trusted-host');
  assert.equal(parseInteractiveTier('sandboxed'), 'sandboxed');
  assert.throws(() => parseInteractiveTier('sandbox'), /Invalid trust level/);
  assert.throws(() => parseInteractiveTier('root'), /Invalid trust level/);
});

test('create-plugin in-repo examples/plugins output passes tsc --noEmit and build-plugins --check immediately', async () => {
  const slug = `tmp-scaffold-check-${Date.now()}`;
  const targetDir = join(REPO_ROOT, 'examples', 'plugins', slug);
  try {
    await scaffoldPlugin({
      slug,
      name: 'Temp Check Plugin',
      tier: 'trusted-host',
      targetDir,
      withHooks: true,
      buildBundle: true,
    });

    const tscBin = join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
    await execFileAsync(
      process.execPath,
      [tscBin, '--noEmit', '-p', 'examples/plugins/tsconfig.json'],
      {
        cwd: REPO_ROOT,
      },
    );

    await execFileAsync(
      process.execPath,
      ['--import', 'tsx', 'scripts/build-plugins.mts', '--check', slug],
      { cwd: REPO_ROOT },
    );
  } finally {
    await rm(targetDir, { recursive: true, force: true });
  }
});
