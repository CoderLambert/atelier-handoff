/**
 * @file 验证 TrustedHostPluginLoader 的声明式 activationEvents 懒激活、命令占位过滤与刷新、槽位/斜杠命令触发、状态订阅及 engines.atelier 宿主版本门禁。
 * @implementation 覆盖冷启动零 import、单飞并发懒激活、deferred command stub 精准过滤与摘要刷新、onSlot/onSlashCommand 触发、状态变更订阅及不兼容/激活失败状态追踪。
 * @updated 2026-12-21T04:51:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { executePluginSlashCommand } from '@features/chat/commands/plugin-commands';
import { TrustedPluginContributionRegistry } from '../host-sdk/slot-registry';
import { TrustedHostPluginLoader } from '../host-sdk/trusted-loader';
import { PluginSurfaceRegistry } from '../surfaces/surface-store';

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
        slots: [{ slot: 'status-bar', id: 'studio-status' }],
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

test('Phase 1: deferred command stubs only register commands matched by activationEvents and refresh on digest change', async () => {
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
            id: 'open-studio-v2',
            title: 'Open Studio V2',
            run: () => {
              realCommandRuns += 1;
            },
          });
        },
      };
    },
    onRequestReload: () => undefined,
  });

  // Plugin declares two commands, but only 'open-studio' is in activationEvents.
  const v1 = makeTrustedPlugin({
    digest: DIGEST_A,
    activationEvents: ['onCommand:open-studio'],
    commands: [
      { id: 'open-studio', title: 'Open Studio' },
      { id: 'unlisted-cmd', title: 'Unlisted Command' },
    ],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: v1, enabled: true }],
  });

  assert.equal(importCount, 0);
  assert.deepEqual(
    registry.getCommands().map((c) => c.id),
    ['open-studio'],
  );

  // Updating manifest digest before activation refreshes deferred stubs cleanly.
  const v2 = makeTrustedPlugin({
    digest: DIGEST_B,
    activationEvents: ['onCommand:open-studio-v2'],
    commands: [{ id: 'open-studio-v2', title: 'Open Studio V2' }],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: v2, enabled: true }],
  });

  const updatedCmds = registry.getCommands();
  assert.deepEqual(
    updatedCmds.map((c) => c.id),
    ['open-studio-v2'],
  );

  await updatedCmds[0]?.run();
  assert.equal(importCount, 1);
  assert.equal(realCommandRuns, 1);
  assert.equal(registry.getCommands().length, 1);

  await loader.disposeAll();
  assert.equal(registry.getCommands().length, 0);
});

test('Phase 1: onSlot and onSlashCommand triggers activate deferred plugins on demand', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  let slotPluginImports = 0;
  let slashPluginImports = 0;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async (url) => {
      if (url.includes('slot-plugin')) {
        slotPluginImports += 1;
      } else {
        slashPluginImports += 1;
      }
      return { activate: () => undefined };
    },
    onRequestReload: () => undefined,
  });

  const slotPlugin = makeTrustedPlugin({
    id: 'community.slot-plugin',
    digest: DIGEST_A,
    activationEvents: ['onSlot:status-bar'],
  });
  const slashPlugin = makeTrustedPlugin({
    id: 'community.slash-plugin',
    digest: DIGEST_B,
    activationEvents: ['onSlashCommand:ping'],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [
      { plugin: slotPlugin, enabled: true },
      { plugin: slashPlugin, enabled: true },
    ],
  });

  assert.equal(loader.hasDeferredForEvent('onSlot:status-bar'), true);
  assert.equal(loader.hasDeferredForEvent('onSlot:right-panel'), false);
  assert.equal(await loader.activateByEvent('onSlot:status-bar'), true);
  assert.equal(slotPluginImports, 1);
  assert.equal(loader.hasDeferredForEvent('onSlot:status-bar'), false);

  const workerCalls: string[] = [];
  const handled = await executePluginSlashCommand({
    text: '/ping hello',
    commands: [
      {
        pluginId: slashPlugin.id,
        pluginName: 'Slash Plugin',
        name: 'ping',
        description: 'Ping plugin',
        mode: 'worker',
        method: 'commands.ping',
      },
    ],
    canSendPrompt: true,
    onCancelEnhancement: () => undefined,
    onUpdateDraftText: () => undefined,
    sendPrompt: async () => undefined,
    activateByEvent: (event, pluginId) => loader.activateByEvent(event, pluginId),
    callWorker: async (_pluginId, method) => {
      workerCalls.push(method);
      return { message: 'pong' };
    },
    showToast: () => () => undefined,
  });

  assert.equal(handled, true);
  assert.equal(slashPluginImports, 1);
  assert.deepEqual(workerCalls, ['commands.ping']);

  await loader.disposeAll();
});

test('Phase 1: engines.atelier incompatibility and activation failure emit state notifications cleanly', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  let notifications = 0;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async (url) => {
      if (url.includes('failing-plugin')) {
        throw new Error('simulated bundle failure');
      }
      return { activate: () => undefined };
    },
    onRequestReload: () => undefined,
  });

  const unsubscribe = loader.subscribeState(() => {
    notifications += 1;
  });

  const incompatible = makeTrustedPlugin({
    id: 'community.future-only',
    digest: DIGEST_A,
    engines: { atelier: '>=1.0.0' },
  });
  const failing = makeTrustedPlugin({
    id: 'community.failing-plugin',
    digest: DIGEST_B,
    engines: { atelier: '>=0.2.0' },
    activationEvents: ['onSurface:studio.main'],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [
      { plugin: incompatible, enabled: true },
      { plugin: failing, enabled: true },
    ],
  });

  assert.equal(loader.getIncompatiblePlugins().has(incompatible.id), true);
  assert.equal(loader.getIncompatiblePlugins().get(incompatible.id)?.requiredRange, '>=1.0.0');
  assert.equal(await loader.ensureActivated(incompatible.id), false);
  const versionBeforeFail = loader.getStateVersion();

  const activated = await loader.activateByEvent('onSurface:studio.main', failing.id);
  assert.equal(activated, false);
  assert.equal(loader.getFailedPluginDigest(failing.id), DIGEST_B);
  assert.ok(loader.getStateVersion() > versionBeforeFail);
  assert.ok(notifications >= 2);

  unsubscribe();
  await loader.disposeAll();
});

test('replays pre-sync broadcast activateByEvent (e.g. onSlot:ide-sidebar on refresh) once sync completes', async () => {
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
      return {
        activate(sdk) {
          sdk.ui.registerSlot({
            id: 'file-tree',
            slot: 'ide-sidebar',
            title: 'Explorer',
            render: () => null,
          });
        },
      };
    },
    onRequestReload: () => undefined,
  });

  // WorkbenchShell mounts and fires onSlot:ide-sidebar BEFORE plugin settings finish syncing.
  const preSyncResult = await loader.activateByEvent('onSlot:ide-sidebar');
  assert.equal(preSyncResult, false);
  assert.equal(importCount, 0);

  const idePlugin = makeTrustedPlugin({
    id: 'community.code-explorer-ide',
    activationEvents: ['onSlot:ide-sidebar', 'onSurface:code-viewer'],
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: idePlugin, enabled: true }],
  });

  assert.equal(importCount, 1);
  assert.deepEqual(loader.getActivePluginIds(), ['community.code-explorer-ide']);
  assert.equal(registry.getSlotItems('ide-sidebar').length, 1);

  await loader.disposeAll();
});
