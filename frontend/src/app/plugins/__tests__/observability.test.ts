/**
 * @file 验证前端 TrustedHostPluginLoader 冷启耗时/诊断快照与 PluginErrorBoundary 重试状态恢复机制。
 * @implementation 覆盖 deferred/active/failed/incompatible 状态诊断、可控时钟冷启计时、超长错误截断、摘要升级重置旧指标与卸载裁剪，以及错误边界重试计数递增与 pluginId 切换复位。
 * @updated 2026-12-21T05:06:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { TrustedPluginContributionRegistry } from '../host-sdk/slot-registry';
import { TrustedHostPluginLoader } from '../host-sdk/trusted-loader';
import {
  derivePluginDiagnosticsAlerts,
  subscribeCircuitCountdown,
} from '@features/inspector/settings/plugins/plugin-diagnostics-strip';
import { PluginErrorBoundary } from '../slots/plugin-error-boundary';
import { PluginSurfaceRegistry } from '../surfaces/surface-store';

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
    packageDigest: overrides.digest ?? 'a'.repeat(64),
    trustedApprovedDigest: overrides.digest ?? 'a'.repeat(64),
    installedAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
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

test('TrustedHostPluginLoader tracks deferred, active coldActivationMs, failed truncation, digest upgrade reset, and uninstall pruning', async () => {
  let clock = 100;
  let brokenShouldFail = true;
  const loader = new TrustedHostPluginLoader({
    registry: new TrustedPluginContributionRegistry(),
    surfaceRegistry: new PluginSurfaceRegistry(),
    toastStore: new HostToastStore(),
    wsClient: makeWsClientStub() as never,
    hostVersion: '0.2.0',
    nowMs: () => clock,
    onRequestReload: () => {},
    importModule: async (url) => {
      if (url.includes('community.broken') && brokenShouldFail) {
        throw new Error(`module init failed: ${'E'.repeat(260)}`);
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
    digest: 'a'.repeat(64),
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

  // Failed plugin records truncated error (<= 200 chars ending with ellipsis)
  const failedDiag = loader.getPluginDiagnostics('community.broken');
  assert.equal(failedDiag.state, 'failed');
  assert.equal(failedDiag.activationCount, 0);
  assert.ok(
    failedDiag.lastError &&
      failedDiag.lastError.length === 200 &&
      failedDiag.lastError.endsWith('…'),
  );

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
  assert.deepEqual(
    loader.getDiagnosticsSnapshot().map((item) => item.pluginId),
    ['community.broken', 'community.future', 'community.lazy'],
  );

  // Digest upgrade clears old error on brokenPlugin, and uninstalling incompatPlugin prunes it
  brokenShouldFail = false;
  const upgradedBroken = makePlugin('community.broken', {
    digest: 'b'.repeat(64),
    activationEvents: ['onRoute:community.broken'],
  });
  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: null,
    isStreamingRun: true,
    targets: [
      { plugin: lazyPlugin, enabled: true },
      { plugin: upgradedBroken, enabled: true },
    ],
  });
  const afterUpgradeDiag = loader.getPluginDiagnostics('community.broken');
  assert.equal(afterUpgradeDiag.lastError, null);
  assert.equal(afterUpgradeDiag.coldActivationMs, null);
  assert.equal(afterUpgradeDiag.activationCount, 0);
  assert.equal(
    loader.getDiagnosticsSnapshot().some((item) => item.pluginId === 'community.future'),
    false,
  );

  await loader.disposeAll();
});

test('PluginErrorBoundary retry and pluginId switch reset error state and increment retryKey', () => {
  const retriedPlugins: string[] = [];
  const boundary = new PluginErrorBoundary({
    pluginId: 'community.demo',
    onRetry: (id) => retriedPlugins.push(id),
    children: null,
  });

  const errorPatch = PluginErrorBoundary.getDerivedStateFromError();
  boundary.state = { ...boundary.state, ...errorPatch };
  assert.equal(boundary.state.hasError, true);
  assert.equal(boundary.state.retryKey, 0);

  boundary.setState = ((
    updater:
      | Partial<typeof boundary.state>
      | ((prev: typeof boundary.state) => Partial<typeof boundary.state>),
  ) => {
    const next = typeof updater === 'function' ? updater(boundary.state) : updater;
    boundary.state = { ...boundary.state, ...next };
  }) as typeof boundary.setState;

  // Retry resets error state, increments retryKey, and fires onRetry
  (boundary as unknown as { handleRetry: () => void }).handleRetry();
  assert.equal(boundary.state.hasError, false);
  assert.equal(boundary.state.retryKey, 1);
  assert.deepEqual(retriedPlugins, ['community.demo']);

  // Switching pluginId while in error state also resets error state and increments retryKey
  boundary.state = { ...boundary.state, hasError: true };
  boundary.componentDidUpdate({
    pluginId: 'community.other',
    onRetry: (id) => retriedPlugins.push(id),
    children: null,
  });
  assert.equal(boundary.state.hasError, false);
  assert.equal(boundary.state.retryKey, 2);
});

test('derivePluginDiagnosticsAlerts computes incompatible engine hints and circuit-breaker countdowns', () => {
  const healthy = makePlugin('community.ok', { enginesAtelier: '>=0.2.0' });
  assert.deepEqual(derivePluginDiagnosticsAlerts(healthy, { circuitOpenUntil: null }, 10_000), {
    engineIncompatible: null,
    circuitRemainingSeconds: null,
  });

  // Expired cooldown returns null
  assert.equal(
    derivePluginDiagnosticsAlerts(healthy, { circuitOpenUntil: 10_000 }, 10_000)
      .circuitRemainingSeconds,
    null,
  );

  // Active cooldown rounds up to whole seconds
  assert.equal(
    derivePluginDiagnosticsAlerts(healthy, { circuitOpenUntil: 14_200 }, 10_000)
      .circuitRemainingSeconds,
    5,
  );

  // Incompatible engine range is flagged regardless of Tier 1/Tier 2 sync state
  const future = makePlugin('community.future', { enginesAtelier: '>=99.0.0' });
  const alerts = derivePluginDiagnosticsAlerts(future, undefined, 10_000);
  assert.ok(alerts.engineIncompatible);
  assert.equal(alerts.engineIncompatible.requiredRange, '>=99.0.0');
  assert.equal(alerts.circuitRemainingSeconds, null);
});

test('subscribeCircuitCountdown skips expired timestamps, ticks while active, and cleans up on expiry or unsubscribe', async () => {
  let ticks = 0;
  // Already expired -> never schedules ticks
  const unsubExpired = subscribeCircuitCountdown(
    1_000,
    () => (ticks += 1),
    () => 1_500,
    10,
  );
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ticks, 0);
  unsubExpired();

  // Active cooldown ticks and auto-clears once now() >= circuitOpenUntil
  let fakeNow = 1_000;
  let activeTicks = 0;
  const unsubActive = subscribeCircuitCountdown(
    1_025,
    () => {
      activeTicks += 1;
      fakeNow += 15;
    },
    () => fakeNow,
    10,
  );
  await new Promise((r) => setTimeout(r, 60));
  const settledTicks = activeTicks;
  assert.ok(settledTicks >= 2);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(activeTicks, settledTicks);
  unsubActive();
});

test('TrustedHostPluginLoader records explicit inactiveReason for project override, unapproved digest, and policy off', async () => {
  const loader = new TrustedHostPluginLoader({
    registry: new TrustedPluginContributionRegistry(),
    surfaceRegistry: new PluginSurfaceRegistry(),
    toastStore: new HostToastStore(),
    onRequestReload: () => undefined,
    importModule: async () => ({ activate: () => undefined }),
  });

  const projectDisabledPlugin = makePlugin('community.project-off', {
    activationEvents: ['onSlot:ide-sidebar'],
  });
  const unapprovedPlugin: InstalledExternalPlugin = {
    ...makePlugin('community.unapproved', {
      activationEvents: ['onSlot:ide-sidebar'],
    }),
    trustedApprovedDigest: null,
  };

  await loader.sync({
    allowTrustedHostPlugins: true,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [
      { plugin: projectDisabledPlugin, enabled: false, enabledInAnyScope: true },
      { plugin: unapprovedPlugin, enabled: true, enabledInAnyScope: true },
    ],
  });

  const projectDiag = loader.getPluginDiagnostics('community.project-off');
  assert.equal(projectDiag.state, 'inactive');
  assert.equal(projectDiag.inactiveReason, 'disabled-in-project');

  const unapprovedDiag = loader.getPluginDiagnostics('community.unapproved');
  assert.equal(unapprovedDiag.state, 'inactive');
  assert.equal(unapprovedDiag.inactiveReason, 'unapproved-digest');

  await loader.sync({
    allowTrustedHostPlugins: false,
    activeProjectId: 'proj-1',
    isStreamingRun: false,
    targets: [{ plugin: projectDisabledPlugin, enabled: true, enabledInAnyScope: true }],
  });
  const policyDiag = loader.getPluginDiagnostics('community.project-off');
  assert.equal(policyDiag.state, 'inactive');
  assert.equal(policyDiag.inactiveReason, 'policy-disabled');

  await loader.disposeAll();
});
