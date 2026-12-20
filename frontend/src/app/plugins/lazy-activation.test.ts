/**
 * @file 验证 TrustedHostPluginLoader 的声明式 activationEvents 懒激活、命令占位触发与 engines.atelier 宿主版本门禁。
 * @implementation 覆盖冷启动零 import、单飞并发懒激活、deferred command stub 替换执行、停用清理及不兼容宿主版本安全跳过路径。
 * @updated 2026-12-20T01:26:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { TrustedPluginContributionRegistry } from './host-sdk/slot-registry';
import { TrustedHostPluginLoader } from './host-sdk/trusted-loader';
import { PluginSurfaceRegistry } from './surfaces/surface-store';

const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

function makeTrustedPlugin(overrides?: {
  id?: string;
  digest?: string;
  engines?: { atelier: string };
  activationEvents?: string[];
  commands?: Array<{ id: string; title: string }>;
}): InstalledExternalPlugin {
  const id = overrides?.id ?? 'community.lazy-studio';
  const digest = overrides?.digest ?? DIGEST_A;
  return {
    id,
    trustLevel: 'trusted-host',
    packageDigest: digest,
    trustedApprovedDigest: digest,
    trustedApprovedAt: '2026-12-20T00:00:00.000Z',
    grantedPermissions: ['storage'],
    installedAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    source: { kind: 'local', path: `/tmp/${id}` },
    manifest: {
      id,
      name: 'Lazy Studio',
      description: 'Lazy-activated trusted host plugin.',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'webhook',
      defaultEnabled: true,
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      ...(overrides?.engines ? { engines: overrides.engines } : {}),
      ...(overrides?.activationEvents ? { activationEvents: overrides.activationEvents } : {}),
      contributes: {
        surfaces: [{ id: 'studio.main', title: 'Studio Main', placement: 'route' }],
        commands: overrides?.commands ?? [{ id: 'open-studio', title: 'Open Studio' }],
      },
    },
  };
}

test('Phase 1: deferred plugin skips cold-start import and activates single-flight on onSurface event', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  let importCount = 0;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async () => {
      importCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return {
        activate(sdk) {
          sdk.ui.registerSurface({
            id: 'studio.main',
            title: 'Studio Main',
            render: () => null,
          });
        },
      };
    },
    onRequestReload: () => undefined,
  });

  const lazyPlugin = makeTrustedPlugin({
    activationEvents: ['onSurface:studio.main', 'onCommand:open-studio'],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: lazyPlugin, enabled: true }],
  });

  assert.equal(importCount, 0);
  assert.equal(loader.isPluginDeferred(lazyPlugin.id), true);
  assert.deepEqual(loader.getActivePluginIds(), []);

  // Unmatched event does not activate.
  const unmatched = await loader.activateByEvent('onSurface:other', lazyPlugin.id);
  assert.equal(unmatched, false);
  assert.equal(importCount, 0);

  // Concurrent matching triggers share a single in-flight import.
  const [first, second] = await Promise.all([
    loader.activateByEvent('onSurface:studio.main', lazyPlugin.id),
    loader.activateByEvent('onSurface:studio.main', lazyPlugin.id),
  ]);
  assert.equal(first, true);
  assert.equal(second, true);
  assert.equal(importCount, 1);
  assert.equal(loader.isPluginDeferred(lazyPlugin.id), false);
  assert.deepEqual(loader.getActivePluginIds(), [lazyPlugin.id]);
  assert.ok(surfaceRegistry.getDefinition(lazyPlugin.id, 'studio.main'));

  await loader.disposeAll();
});

test('Phase 1: deferred command stub triggers onCommand lazy activation and invokes real handler', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  let importCount = 0;
  let realCommandRuns = 0;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async () => {
      importCount += 1;
      return {
        activate(sdk) {
          sdk.ui.registerCommand({
            id: 'open-studio',
            title: 'Open Studio',
            run: () => {
              realCommandRuns += 1;
            },
          });
        },
      };
    },
    onRequestReload: () => undefined,
  });

  const lazyPlugin = makeTrustedPlugin({
    activationEvents: ['onCommand:open-studio'],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: lazyPlugin, enabled: true }],
  });

  // Command is discoverable in Quick Actions before activation without importing bundle.
  assert.equal(importCount, 0);
  const initialCmds = registry.getCommands();
  assert.equal(initialCmds.length, 1);
  assert.equal(initialCmds[0]?.id, 'open-studio');

  await initialCmds[0]?.run();
  assert.equal(importCount, 1);
  assert.equal(realCommandRuns, 1);
  assert.equal(registry.getCommands().length, 1);

  await loader.disposeAll();
  assert.equal(registry.getCommands().length, 0);
});

test('Phase 1: engines.atelier incompatibility skips activation cleanly without blocking compatible plugins', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  const imported: string[] = [];

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async (url) => {
      imported.push(url);
      return { activate: () => undefined };
    },
    onRequestReload: () => undefined,
  });

  const incompatible = makeTrustedPlugin({
    id: 'community.future-only',
    digest: DIGEST_A,
    engines: { atelier: '>=1.0.0' },
  });
  const compatible = makeTrustedPlugin({
    id: 'community.eager-ok',
    digest: DIGEST_B,
    engines: { atelier: '>=0.2.0' },
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [
      { plugin: incompatible, enabled: true },
      { plugin: compatible, enabled: true },
    ],
  });

  assert.equal(loader.getIncompatiblePlugins().has(incompatible.id), true);
  assert.equal(loader.getIncompatiblePlugins().get(incompatible.id)?.requiredRange, '>=1.0.0');
  assert.deepEqual(loader.getActivePluginIds(), [compatible.id]);
  assert.equal(imported.length, 1);
  assert.equal(await loader.ensureActivated(incompatible.id), false);

  await loader.disposeAll();
});
