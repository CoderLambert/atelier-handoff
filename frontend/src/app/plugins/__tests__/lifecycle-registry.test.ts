/**
 * @file 验证插件生命周期控制器、单飞互斥锁、按项目覆写解析与 TrustedHostPluginLoader 同步/卸载/熔断流程。
 * @implementation 覆盖 DisposableStore 幂等释放、PluginLifecycleController 状态机、resolveWorkbenchPlugins 三态隔离、buildTrustedAssetUrl 及 TrustedHostPluginLoader 加载/竞态/超时/切项目回归用例。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { type AtelierHostSDK, type PluginPreferences } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { PluginDisposableStore, PluginLifecycleController } from '@/app/plugins/lifecycle';
import { resolveWorkbenchPlugins } from '@/app/plugins/registry';
import { TrustedPluginContributionRegistry } from '@/app/plugins/host-sdk/slot-registry';
import {
  buildTrustedAssetUrl,
  TrustedHostPluginLoader,
} from '@/app/plugins/host-sdk/trusted-loader';
import { computeTrustedPluginSyncTargets } from '@/app/plugins/host-sdk/use-trusted-plugin-sync';
import { PluginSurfaceRegistry } from '@/app/plugins/surfaces/surface-store';
import { resolveWorkspaceActiveProjectId } from '@/app/workspace/use-plugin-fallback-guard';
import { createTrustedHostPlugin, DESKTOP_PLUGIN_ENV } from './host-helpers';

test('PluginDisposableStore releases items idempotently even if one disposable throws', () => {
  const store = new PluginDisposableStore();
  const log: string[] = [];
  store.add(() => log.push('first'));
  store.add(() => {
    log.push('second-throws');
    throw new Error('boom');
  });
  const cancelThird = store.add(() => log.push('third-canceled'));
  cancelThird();
  store.add({ dispose: () => log.push('fourth') });

  store.dispose();
  store.dispose();
  assert.deepEqual(log, ['first', 'second-throws', 'fourth']);
  assert.equal(store.isDisposed, true);
});

test('PluginLifecycleController serializes per-plugin single-flight transitions and tracks disabled/idle/active', async () => {
  const controller = new PluginLifecycleController();
  const initialVersion = controller.getVersion();
  assert.equal(controller.getLifecycle('atelier.git', true), 'idle');
  assert.equal(controller.getLifecycle('atelier.git', false), 'disabled');

  const store = controller.activate('atelier.git');
  assert.ok(controller.getVersion() > initialVersion);
  let cleaned = false;
  store.add(() => {
    cleaned = true;
  });
  assert.equal(controller.getLifecycle('atelier.git', true), 'active');

  const order: number[] = [];
  const p1 = controller.runSingleFlight('atelier.git', async () => {
    order.push(1);
    await new Promise((r) => setTimeout(r, 15));
    order.push(2);
    return 'a';
  });
  const p2 = controller.runSingleFlight('atelier.git', async () => {
    order.push(3);
    return 'b';
  });
  assert.equal(controller.isPending('atelier.git'), true);
  assert.deepEqual(await Promise.all([p1, p2]), ['a', 'b']);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(controller.isPending('atelier.git'), false);

  controller.deactivate('atelier.git');
  assert.equal(cleaned, true);
  assert.equal(controller.getLifecycle('atelier.git', true), 'idle');
});

test('resolveWorkbenchPlugins accurately computes per-project override tri-state and cross-project isolation', () => {
  const preferences: PluginPreferences = {
    version: 1,
    global: { 'atelier.git': false, 'atelier.schedules': true },
    byProject: {
      'proj-a': { 'atelier.git': true, 'atelier.schedules': false },
      'proj-b': { 'atelier.git': false },
    },
  };

  const projAPlugins = resolveWorkbenchPlugins({
    preferences,
    installed: [],
    activeProjectId: 'proj-a',
    environment: DESKTOP_PLUGIN_ENV,
  });
  const gitA = projAPlugins.find((item) => item.manifest.id === 'atelier.git');
  const schedA = projAPlugins.find((item) => item.manifest.id === 'atelier.schedules');
  assert.equal(gitA?.enabled, true);
  assert.equal(gitA?.globalEnabled, false);
  assert.equal(gitA?.projectOverride, true);
  assert.equal(schedA?.enabled, false);
  assert.equal(schedA?.globalEnabled, true);
  assert.equal(schedA?.projectOverride, false);

  const projCPlugins = resolveWorkbenchPlugins({
    preferences,
    installed: [],
    activeProjectId: 'proj-c',
    environment: DESKTOP_PLUGIN_ENV,
  });
  const gitC = projCPlugins.find((item) => item.manifest.id === 'atelier.git');
  const schedC = projCPlugins.find((item) => item.manifest.id === 'atelier.schedules');
  assert.equal(gitC?.enabled, false);
  assert.equal(gitC?.projectOverride, undefined);
  assert.equal(schedC?.enabled, true);
  assert.equal(schedC?.projectOverride, undefined);
});

test('resolveWorkspaceActiveProjectId preserves contextProjectId over fallback projects[0] on non-session routes', () => {
  assert.equal(
    resolveWorkspaceActiveProjectId({
      contextProjectId: 'proj-b',
      fallbackProjectId: 'proj-a',
    }),
    'proj-b',
  );
  assert.equal(
    resolveWorkspaceActiveProjectId({
      snapshotProjectId: 'proj-c',
      contextProjectId: 'proj-b',
      fallbackProjectId: 'proj-a',
    }),
    'proj-c',
  );
  assert.equal(
    resolveWorkspaceActiveProjectId({
      fallbackProjectId: 'proj-a',
    }),
    'proj-a',
  );
});

test('M2a: buildTrustedAssetUrl encodes local/semver versionKey, projectId, and digest cache key', () => {
  const digest = 'c'.repeat(64);
  const basePlugin = createTrustedHostPlugin({
    id: 'community.ide-explorer',
    name: 'IDE Explorer',
    version: '1.2.3',
    digest,
  });

  const localUrl = buildTrustedAssetUrl(basePlugin, 'dist/client/index.mjs', 'proj-1');
  assert.equal(
    localUrl,
    `/api/plugins/community.ide-explorer/trusted-assets/local-${digest.slice(0, 16)}/dist/client/index.mjs?projectId=proj-1&digest=${digest.slice(0, 12)}`,
  );
  assert.equal(
    new URL('./chunk.mjs', `http://127.0.0.1${localUrl}`).pathname,
    `/api/plugins/community.ide-explorer/trusted-assets/local-${digest.slice(0, 16)}/dist/client/chunk.mjs`,
  );

  const githubUrl = buildTrustedAssetUrl(
    {
      ...basePlugin,
      source: {
        kind: 'github',
        owner: 'acme',
        repo: 'ide-explorer',
        ref: 'main',
        subdir: '',
        commitSha: 'd'.repeat(40),
      },
    },
    '/dist/client/index.mjs',
    null,
  );
  assert.equal(
    githubUrl,
    `/api/plugins/community.ide-explorer/trusted-assets/${'d'.repeat(40)}/dist/client/index.mjs?digest=${digest.slice(0, 12)}`,
  );
});

test('M2a: TrustedHostPluginLoader activates frozen SDK, disposes on disable, and defers reload during streaming run', async () => {
  const digest = 'e'.repeat(64);
  const registry = new TrustedPluginContributionRegistry();
  let reloadCount = 0;
  let deactivated = false;
  let receivedFrozenSdk = false;

  const loader = new TrustedHostPluginLoader({
    registry,
    onRequestReload: () => {
      reloadCount += 1;
    },
    importModule: async () => ({
      activate(sdk) {
        receivedFrozenSdk =
          Object.isFrozen(sdk) &&
          Object.isFrozen(sdk.ui) &&
          Object.isFrozen(sdk.storage) &&
          Object.isFrozen(sdk.worker);
        sdk.ui.registerSlot({
          id: 'status-pill',
          slot: 'status-bar',
          render: () => null,
        });
        return () => {
          deactivated = true;
        };
      },
    }),
  });

  const plugin = createTrustedHostPlugin({
    id: 'community.ide-explorer',
    name: 'IDE Explorer',
    digest,
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  assert.equal(receivedFrozenSdk, true);
  assert.equal(registry.getSlotItems('status-bar').length, 1);
  assert.deepEqual(loader.getActivePluginIds(), ['community.ide-explorer']);
  assert.equal(reloadCount, 0);

  // Turning off global trust switch during an active streaming run disposes immediately but defers reload.
  await loader.sync({
    allowTrustedHostPlugins: false,
    targets: [{ plugin, enabled: false }],
    activeProjectId: 'proj-1',
    isStreamingRun: true,
  });

  assert.equal(deactivated, true);
  assert.equal(registry.getSlotItems('status-bar').length, 0);
  assert.equal(loader.hasPendingReload(), true);
  assert.equal(reloadCount, 0);

  // Once streaming finishes, soft reload executes exactly once.
  await loader.sync({
    allowTrustedHostPlugins: false,
    targets: [{ plugin, enabled: false }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });
  assert.equal(loader.hasPendingReload(), false);
  assert.equal(reloadCount, 1);
});

test('M2a regression: SDK disposers unregister slots, commands, and project listeners immediately before unload', async () => {
  const digest = 'f'.repeat(64);
  const registry = new TrustedPluginContributionRegistry();
  const seenProjects: (string | null)[] = [];
  let disposeSlot: (() => void) | undefined;
  let disposeCommand: (() => void) | undefined;
  let disposeProjectListener: (() => void) | undefined;

  const loader = new TrustedHostPluginLoader({
    registry,
    onRequestReload: () => {},
    importModule: async () => ({
      activate(sdk) {
        disposeSlot = sdk.ui.registerSlot({
          id: 'manual-slot',
          slot: 'composer-toolbar',
          render: () => null,
        });
        disposeCommand = sdk.ui.registerCommand({
          id: 'manual-cmd',
          title: 'Manual Cmd',
          run: () => {},
        });
        disposeProjectListener = sdk.context.onActiveProjectChange((projectId) => {
          seenProjects.push(projectId);
        });
      },
    }),
  });

  const plugin = createTrustedHostPlugin({
    id: 'community.manual-dispose',
    name: 'Manual Dispose',
    description: 'Tests manual SDK disposers',
    digest,
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true }],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });

  assert.equal(registry.getSlotItems('composer-toolbar').length, 1);
  assert.equal(registry.getCommands().length, 1);
  registry.setActiveProjectId('proj-b');
  assert.deepEqual(seenProjects, ['proj-b']);

  // Calling returned disposers must immediately unregister and stop future callbacks.
  assert.ok(disposeSlot);
  assert.ok(disposeCommand);
  assert.ok(disposeProjectListener);
  disposeSlot();
  disposeCommand();
  disposeProjectListener();
  // Calling again must be idempotent.
  disposeSlot();
  disposeCommand();
  disposeProjectListener();

  assert.equal(registry.getSlotItems('composer-toolbar').length, 0);
  assert.equal(registry.getCommands().length, 0);
  registry.setActiveProjectId('proj-c');
  assert.deepEqual(seenProjects, ['proj-b']);
});

test('M2a regression: in-flight loadPlugin aborts activation and requests reload if kill-switch fires mid-import', async () => {
  const digest = '9'.repeat(64);
  const registry = new TrustedPluginContributionRegistry();
  let reloadCount = 0;
  let activateCalled = false;
  let resolveImport: ((mod: { activate: () => void }) => void) | undefined;

  const loader = new TrustedHostPluginLoader({
    registry,
    onRequestReload: () => {
      reloadCount += 1;
    },
    importModule: () =>
      new Promise((resolve) => {
        resolveImport = resolve;
      }),
  });

  const plugin = createTrustedHostPlugin({
    id: 'community.race-plugin',
    name: 'Race Plugin',
    description: 'Tests in-flight import race',
    digest,
  });

  const firstSync = loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  // Kill-switch fires while importModule is still pending.
  await loader.sync({
    allowTrustedHostPlugins: false,
    targets: [{ plugin, enabled: false }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  assert.ok(resolveImport);
  resolveImport({
    activate() {
      activateCalled = true;
    },
  });
  await firstSync;

  assert.equal(activateCalled, false);
  assert.deepEqual(loader.getActivePluginIds(), []);
  assert.equal(reloadCount, 1);
});

test('M2a hardening: project switch unmounts slots without reload, streaming upgrade defers new bundle load, and failed activate trips digest circuit-breaker', async () => {
  const digest1 = '1'.repeat(64);
  const digest2 = '2'.repeat(64);
  const registry = new TrustedPluginContributionRegistry();
  let reloadCount = 0;
  const importedUrls: string[] = [];

  const loader = new TrustedHostPluginLoader({
    registry,
    onRequestReload: () => {
      reloadCount += 1;
    },
    importModule: async (url) => {
      importedUrls.push(url);
      if (url.includes('community.broken-plugin')) {
        return {
          activate() {
            throw new Error('boom during activate');
          },
        };
      }
      return {
        activate(sdk) {
          sdk.ui.registerSlot({
            id: 'bar-item',
            slot: 'status-bar',
            render: () => null,
          });
        },
      };
    },
  });

  const scopedPlugin = createTrustedHostPlugin({
    id: 'community.scoped-plugin',
    description: 'Hardening test plugin',
    digest: digest1,
    includeAssetBaseUrl: false,
  });
  const brokenPlugin = createTrustedHostPlugin({
    id: 'community.broken-plugin',
    description: 'Hardening test plugin',
    digest: digest1,
    includeAssetBaseUrl: false,
  });

  // 1. Activate scopedPlugin on proj-a and fail brokenPlugin once.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: scopedPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: brokenPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });

  const initialSlotSnapshot = registry.getSlotItems('status-bar');
  assert.equal(initialSlotSnapshot.length, 1);
  assert.equal(loader.getFailedPluginDigest('community.broken-plugin'), digest1);
  assert.equal(reloadCount, 0);

  // Registry snapshot reference stability across unrelated project/command updates.
  registry.registerCommand('other.plugin', { id: 'noop', title: 'Noop', run: () => {} });
  assert.strictEqual(registry.getSlotItems('status-bar'), initialSlotSnapshot);

  // 2. Switching activeProjectId to proj-b (where scopedPlugin is disabled, brokenPlugin still enabled)
  // must unmount scopedPlugin's slots WITHOUT triggering window reload, and must NOT retry brokenPlugin!
  const importsBeforeSwitch = importedUrls.length;
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: scopedPlugin, enabled: false, enabledInAnyScope: true },
      { plugin: brokenPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-b',
    isStreamingRun: false,
  });
  assert.equal(registry.getSlotItems('status-bar').length, 0);
  assert.equal(reloadCount, 0);
  assert.equal(importedUrls.length, importsBeforeSwitch);

  // Switching back to proj-a re-activates scopedPlugin cleanly without reload.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: scopedPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: brokenPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });
  assert.equal(registry.getSlotItems('status-bar').length, 1);
  assert.equal(reloadCount, 0);

  // 3. Upgrading scopedPlugin to digest2 during isStreamingRun unloads digest1, sets pendingReload,
  // and does NOT import digest2 into the dirty realm before reload.
  const upgradedScopedPlugin = createTrustedHostPlugin({
    id: 'community.scoped-plugin',
    description: 'Hardening test plugin',
    digest: digest2,
    includeAssetBaseUrl: false,
  });
  const importsBeforeStreamingUpgrade = importedUrls.length;
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: upgradedScopedPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: brokenPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: true,
  });
  assert.equal(registry.getSlotItems('status-bar').length, 0);
  assert.equal(loader.hasPendingReload(), true);
  assert.equal(reloadCount, 0);
  assert.equal(importedUrls.length, importsBeforeStreamingUpgrade);

  // Streaming ends -> triggers clean reload once.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: upgradedScopedPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: brokenPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });
  assert.equal(loader.hasPendingReload(), false);
  assert.equal(reloadCount, 1);
});

test('M2a regression: computeTrustedPluginSyncTargets passes null to avoid default activeProjectId fallback', () => {
  const plugin = createTrustedHostPlugin({
    id: 'community.global-plugin',
    name: 'Global Plugin',
    description: 'Global enabled plugin disabled in one project',
    digest: 'a'.repeat(64),
    includeAssetBaseUrl: false,
  });

  const activeProjectId = 'proj-b';
  const prefs = { byProject: { 'proj-b': { 'community.global-plugin': false } } };
  const isPluginEnabled = (id: string, projectId: string | null | undefined = activeProjectId) => {
    if (projectId) {
      const override = (prefs.byProject as Record<string, Record<string, boolean>>)[projectId]?.[
        id
      ];
      if (typeof override === 'boolean') return override;
    }
    return true;
  };

  const [target] = computeTrustedPluginSyncTargets(
    prefs,
    [plugin],
    isPluginEnabled,
    activeProjectId,
  );
  assert.ok(target);
  assert.equal(target.enabled, false);
  assert.equal(target.enabledInAnyScope, true);
});

test('M2a regression: overlapping sync during async deactivate and mid-import project switch do not reload', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const digest = 'b'.repeat(64);
  let reloadCount = 0;
  let releaseDeactivate: (() => void) | undefined;
  const deactivateGate = new Promise<void>((resolve) => {
    releaseDeactivate = resolve;
  });
  let deactivateStarted: (() => void) | undefined;
  const deactivateStartedPromise = new Promise<void>((resolve) => {
    deactivateStarted = resolve;
  });
  let releaseImport: ((mod: { activate: () => void }) => void) | undefined;
  const importGate = new Promise<{ activate: () => void }>((resolve) => {
    releaseImport = resolve;
  });
  let midImportActivated = false;

  const asyncPlugin = createTrustedHostPlugin({
    id: 'community.async-deactivate',
    digest,
    includeAssetBaseUrl: false,
  });
  const slowImportPlugin = createTrustedHostPlugin({
    id: 'community.slow-import',
    digest,
    includeAssetBaseUrl: false,
  });

  const loader = new TrustedHostPluginLoader({
    registry,
    onRequestReload: () => {
      reloadCount += 1;
    },
    importModule: async (url) => {
      if (url.includes('community.slow-import')) {
        return importGate;
      }
      return {
        activate() {},
        async deactivate() {
          deactivateStarted?.();
          await deactivateGate;
        },
      };
    },
  });

  // Activate asyncPlugin on proj-1.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin: asyncPlugin, enabled: true, enabledInAnyScope: true }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  // Switch to proj-2 (starts async deactivate), then fire overlapping sync on proj-2 before deactivate resolves.
  const firstSwitch = loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin: asyncPlugin, enabled: false, enabledInAnyScope: true }],
    activeProjectId: 'proj-2',
    isStreamingRun: false,
  });
  await deactivateStartedPromise;

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin: asyncPlugin, enabled: false, enabledInAnyScope: true }],
    activeProjectId: 'proj-2',
    isStreamingRun: true,
  });
  releaseDeactivate?.();
  await firstSwitch;

  assert.equal(reloadCount, 0);
  assert.equal(loader.hasPendingReload(), false);

  // Start slow import on proj-1, switch to proj-2 before import resolves -> must abort cleanly without reload.
  const importSync = loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: asyncPlugin, enabled: false, enabledInAnyScope: true },
      { plugin: slowImportPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: asyncPlugin, enabled: false, enabledInAnyScope: true },
      { plugin: slowImportPlugin, enabled: false, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-2',
    isStreamingRun: false,
  });

  releaseImport?.({
    activate() {
      midImportActivated = true;
    },
  });
  await importSync;

  assert.equal(midImportActivated, false);
  assert.equal(reloadCount, 0);
  assert.equal(loader.hasPendingReload(), false);
});

test('M2b hardening: hung deactivate times out without blocking kill-switch reload, disposed SDK is inert, and error toasts survive activate throw', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  const digest = 'd'.repeat(64);
  let reloadCount = 0;
  const capturedSdks: AtelierHostSDK[] = [];
  const lifecycleEvents: string[] = [];
  let releaseDeactivate: (() => void) | undefined;
  let hangForever = false;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    toastStore,
    deactivateTimeoutMs: 30,
    onRequestReload: () => {
      reloadCount += 1;
    },
    importModule: async (url) => {
      if (url.includes('community.diag-fail')) {
        return {
          activate(sdk) {
            sdk.ui.toast({ message: 'Transient info', tone: 'info', durationMs: 0 });
            sdk.ui.toast({ message: 'Missing git binary', tone: 'error', durationMs: 0 });
            throw new Error('Fatal activation failure');
          },
        };
      }
      return {
        activate(sdk) {
          lifecycleEvents.push('activate');
          capturedSdks.push(sdk);
          sdk.ui.registerSurface({ id: 'doc', title: 'Doc', render: () => null });
        },
        deactivate() {
          lifecycleEvents.push('deactivate:start');
          if (hangForever) {
            return new Promise<void>(() => {});
          }
          return new Promise<void>((resolve) => {
            releaseDeactivate = () => {
              lifecycleEvents.push('deactivate:end');
              resolve();
            };
          });
        },
      };
    },
  });

  const mainPlugin = createTrustedHostPlugin({
    id: 'community.hung-test',
    description: 'M2b hardening plugin',
    digest,
    includeAssetBaseUrl: false,
  });
  const failPlugin = createTrustedHostPlugin({
    id: 'community.diag-fail',
    description: 'M2b hardening plugin',
    digest,
    includeAssetBaseUrl: false,
  });

  // 1. Activate mainPlugin; failPlugin throws after emitting info + error toasts -> only error toast survives.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: mainPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: failPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });

  assert.equal(toastStore.getSnapshot().length, 1);
  assert.equal(toastStore.getSnapshot()[0]?.tone, 'error');
  assert.equal(toastStore.getSnapshot()[0]?.message, 'Missing git binary');
  const staleSdk = capturedSdks[0];
  assert.ok(staleSdk);

  // 2. Switch to proj-b (async deactivate starts), then immediately switch back to proj-a:
  // re-activation must wait for deactivate:end rather than overlapping!
  const unloadSync = loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: mainPlugin, enabled: false, enabledInAnyScope: true },
      { plugin: failPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-b',
    isStreamingRun: false,
  });

  // Stale SDK from proj-a must now be completely inert!
  assert.equal(staleSdk.ui.openSurface({ surfaceId: 'doc', resourceKey: 'leak.md' }), '');
  staleSdk.ui.registerSlot({ id: 'leak-slot', slot: 'status-bar', render: () => null });
  staleSdk.ui.registerCommand({ id: 'leak-cmd', title: 'Leak', run: () => {} });
  assert.equal(surfaces.getTabCount(), 0);
  assert.equal(registry.getSlotItems('status-bar').length, 0);
  assert.equal(registry.getCommands().length, 0);

  const reloadToProjA = loader.sync({
    allowTrustedHostPlugins: true,
    targets: [
      { plugin: mainPlugin, enabled: true, enabledInAnyScope: true },
      { plugin: failPlugin, enabled: true, enabledInAnyScope: true },
    ],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });
  assert.deepEqual(lifecycleEvents, ['activate', 'deactivate:start']);
  releaseDeactivate?.();
  await Promise.all([unloadSync, reloadToProjA]);
  assert.deepEqual(lifecycleEvents, ['activate', 'deactivate:start', 'deactivate:end', 'activate']);
  assert.equal(reloadCount, 0);

  // 3. Even if deactivate() hangs forever, turning off allowTrustedHostPlugins completes within 30ms and reloads!
  hangForever = true;
  await loader.sync({
    allowTrustedHostPlugins: false,
    targets: [{ plugin: mainPlugin, enabled: false, enabledInAnyScope: false }],
    activeProjectId: 'proj-a',
    isStreamingRun: false,
  });
  assert.equal(reloadCount, 1);
});

test('project-switch regression: TrustedHostPluginLoader.setActiveProjectId updates active project synchronously before sync()', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const toasts = new HostToastStore();
  let capturedContext: { getActiveProjectId(): string | null } | null = null;

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    toastStore: toasts,
    importModule: async () => ({
      activate: (sdk: { context: { getActiveProjectId(): string | null } }) => {
        capturedContext = sdk.context;
        return { dispose: () => {} };
      },
    }),
  });

  loader.setActiveProjectId('proj-A');
  assert.equal(registry.getActiveProjectId(), 'proj-A');

  const plugin = createTrustedHostPlugin({
    id: 'community.sync-proj-test',
    name: 'Sync Proj Test',
    description: 'Tests synchronous activeProjectId sync',
    icon: 'folder-git-2',
    permissions: [],
    installedAt: '2026-12-22T00:00:00Z',
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true }],
    activeProjectId: 'proj-A',
    isStreamingRun: false,
  });
  assert.ok(capturedContext);
  assert.equal(
    (capturedContext as { getActiveProjectId(): string | null }).getActiveProjectId(),
    'proj-A',
  );

  // Switching project synchronously before async sync() must immediately update registry and SDK context
  loader.setActiveProjectId('proj-B');
  assert.equal(registry.getActiveProjectId(), 'proj-B');
  assert.equal(
    (capturedContext as { getActiveProjectId(): string | null }).getActiveProjectId(),
    'proj-B',
  );
});
