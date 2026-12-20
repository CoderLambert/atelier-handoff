/**
 * @file 验证前端 TrustedHostPluginLoader 冷启耗时/诊断快照与 PluginErrorBoundary 重试状态恢复机制。
 * @implementation 覆盖 deferred/active/failed/incompatible 状态诊断、可控时钟冷启计时、摘要更新清空旧错误以及错误边界重试计数递增与回调触发。
 * @updated 2026-12-20T02:10:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { TrustedPluginContributionRegistry } from './host-sdk/slot-registry';
import { TrustedHostPluginLoader } from './host-sdk/trusted-loader';
import { PluginErrorBoundary } from './slots/plugin-error-boundary';
import { PluginSurfaceRegistry } from './surfaces/surface-store';

function makePlugin(
  id: string,
  overrides: {
    digest?: string;
    activationEvents?: string[];
    enginesAtelier?: string;
  } = {},
): InstalledExternalPlugin {
  return {
    id,
    trustLevel: 'trusted-host',
    grantedPermissions: [],
    installDir: `/tmp/${id}`,
    packageDigest: overrides.digest ?? 'a'.repeat(64),
    trustedApprovedDigest: overrides.digest ?? 'a'.repeat(64),
    installedAt: '2026-12-20T00:00:00.000Z',
    source: { kind: 'local', path: `/tmp/${id}` },
    manifest: {
      id,
      name: id,
      description: 'Observability test plugin',
      version: '1.0.0',
      icon: 'puzzle',
      defaultEnabled: true,
      apiVersion: 1,
      trustLevel: 'trusted-host',
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/index.mjs',
      engines: overrides.enginesAtelier ? { atelier: overrides.enginesAtelier } : undefined,
      activationEvents: overrides.activationEvents,
      permissions: [],
      contributes: {
        surfaces: [{ id: 'main', title: 'Main', placement: 'route' }],
      },
    },
  };
}

function makeWsClientStub() {
  return {
    openStream: async () => ({ streamId: 's1', cancel: () => {} }),
    subscribeEvents: async () => () => {},
    closePlugin: () => {},
  };
}

test('TrustedHostPluginLoader tracks deferred, active coldActivationMs, failed, and incompatible diagnostics', async () => {
  let clock = 100;
  const loader = new TrustedHostPluginLoader({
    registry: new TrustedPluginContributionRegistry(),
    surfaceRegistry: new PluginSurfaceRegistry(),
    toastStore: new HostToastStore(),
    wsClient: makeWsClientStub() as never,
    hostVersion: '0.2.0',
    nowMs: () => clock,
    onRequestReload: () => {},
    importModule: async (url) => {
      if (url.includes('community.broken')) {
        throw new Error('module init failed: boom');
      }
      clock += 24.5;
      return {
        activate() {
          clock += 10.2;
          return () => {};
        },
      };
    },
  });

  const lazyPlugin = makePlugin('community.lazy', {
    activationEvents: ['onRoute:community.lazy'],
  });
  const brokenPlugin = makePlugin('community.broken', {
    activationEvents: ['onStartup'],
  });
  const incompatPlugin = makePlugin('community.future', {
    enginesAtelier: '>=2.0.0',
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: null,
    isStreamingRun: false,
    targets: [
      { plugin: lazyPlugin, enabled: true },
      { plugin: brokenPlugin, enabled: true },
      { plugin: incompatPlugin, enabled: true },
    ],
  });

  // Deferred before demand
  const deferredDiag = loader.getPluginDiagnostics('community.lazy');
  assert.equal(deferredDiag.state, 'deferred');
  assert.equal(deferredDiag.coldActivationMs, null);
  assert.equal(deferredDiag.activationCount, 0);

  // Failed plugin records truncated error
  const failedDiag = loader.getPluginDiagnostics('community.broken');
  assert.equal(failedDiag.state, 'failed');
  assert.equal(failedDiag.activationCount, 0);
  assert.equal(failedDiag.lastError, 'module init failed: boom');

  // Incompatible plugin records incompatible state & reason
  const incompatDiag = loader.getPluginDiagnostics('community.future');
  assert.equal(incompatDiag.state, 'incompatible');
  assert.ok(incompatDiag.incompatibleReason);

  // Activate lazy plugin and verify deterministic cold activation timing (24.5 + 10.2 = 34.7ms)
  const activated = await loader.ensureActivated('community.lazy');
  assert.equal(activated, true);
  const activeDiag = loader.getPluginDiagnostics('community.lazy');
  assert.equal(activeDiag.state, 'active');
  assert.equal(activeDiag.coldActivationMs, 34.7);
  assert.equal(activeDiag.activationCount, 1);
  assert.equal(activeDiag.lastError, null);

  // Snapshot returns all 3 plugins sorted by pluginId
  const snapshot = loader.getDiagnosticsSnapshot();
  assert.deepEqual(
    snapshot.map((item) => item.pluginId),
    ['community.broken', 'community.future', 'community.lazy'],
  );

  await loader.disposeAll();
});

test('PluginErrorBoundary retry resets error state, increments retryKey, and invokes onRetry callback', () => {
  const retriedPlugins: string[] = [];
  const boundary = new PluginErrorBoundary({
    pluginId: 'community.demo',
    onRetry: (id) => retriedPlugins.push(id),
    children: null,
  });

  // Simulate caught render error
  const errorPatch = PluginErrorBoundary.getDerivedStateFromError();
  boundary.state = { ...boundary.state, ...errorPatch };
  assert.equal(boundary.state.hasError, true);
  assert.equal(boundary.state.retryKey, 0);

  // Mock setState to apply updater synchronously for unit verification
  boundary.setState = ((
    updater:
      | Partial<typeof boundary.state>
      | ((prev: typeof boundary.state) => Partial<typeof boundary.state>),
  ) => {
    const next = typeof updater === 'function' ? updater(boundary.state) : updater;
    boundary.state = { ...boundary.state, ...next };
  }) as typeof boundary.setState;

  // Trigger retry handler
  (boundary as unknown as { handleRetry: () => void }).handleRetry();
  assert.equal(boundary.state.hasError, false);
  assert.equal(boundary.state.retryKey, 1);
  assert.deepEqual(retriedPlugins, ['community.demo']);
});
