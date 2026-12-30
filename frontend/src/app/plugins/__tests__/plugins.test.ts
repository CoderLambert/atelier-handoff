/**
 * @file 验证前端插件生命周期控制器、单飞互斥锁、三段式左栏派生、启动路由禁用回退与快捷入口过滤。
 * @implementation 覆盖 DisposableStore 幂等释放、availability × lifecycle 正交推导、未安装外部插件路由回退与动作级插件过滤。
 * @updated 2026-12-29T23:10:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import {
  applyPluginPreferencePatch,
  defaultPluginPreferences,
  type AtelierHostSDK,
  type PluginPreferences,
  toRuntimePluginManifest,
  type InstalledExternalPlugin,
} from '@shared/plugins';
import { resolveTerminalDisposeScopeFromPluginEvent } from '@/use-query/terminal/runtime-lifecycle';
import { deriveStaticQuickActions } from '../../quick-actions/registry';
import { terminalErrorMessage } from '@features/terminal/terminal-errors';
import {
  resolveInitialWorkspaceRoute,
  settingsPaths,
  settingsSection,
} from '../../workspace/state';
import { PluginDisposableStore, PluginLifecycleController } from '../lifecycle';
import { deriveRailPluginGroups, resolveWorkbenchPlugins } from '../registry';
import { resolveWorkspaceActiveProjectId } from '../../workspace/use-plugin-fallback-guard';
import { createPluginBridgeSession, resolveExternalPluginAssetUrl } from '../external/bridge-host';
import { installAtelierPluginReactRuntime } from '../host-sdk/runtime-bridge';
import { TrustedPluginContributionRegistry } from '../host-sdk/slot-registry';
import { PluginStreamingWsClient, type MinimalWebSocket } from '../host-sdk/ws-client';
import { buildTrustedAssetUrl, TrustedHostPluginLoader } from '../host-sdk/trusted-loader';
import { computeTrustedPluginSyncTargets } from '../host-sdk/use-trusted-plugin-sync';
import { parseUnifiedDiff } from '@components/code/diff-block';
import { HostToastStore, MAX_HOST_TOASTS } from '@components/ui/toast-store';
import { shouldRestoreSurfaceFocus } from '../surfaces/plugin-surface-tabs';
import { HOST_UI_COMPONENTS } from '../host-sdk/ui-primitives';
import { PluginLayoutStore, resolveDockDropZone } from '../slots/plugin-layout-store';
import { findReusablePluginTerminal, WorkbenchTerminalRunBus } from '../host-sdk/terminal-run-bus';
import {
  sanitizeWorkbenchTerminalCommand,
  workbenchPluginBridge,
} from '../host-sdk/workbench-bridge';
import {
  buildSurfaceTabKey,
  MAX_PLUGIN_SURFACE_TABS,
  PluginSurfaceRegistry,
} from '../surfaces/surface-store';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
} from '../workbench/workbench-navigation-store';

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

test('deriveRailPluginGroups builds workspace, tools, and manage sections and filters disabled plugins', () => {
  const prefs = applyPluginPreferencePatch(defaultPluginPreferences, {
    pluginId: 'atelier.browser',
    enabled: false,
  });
  const resolved = resolveWorkbenchPlugins({
    preferences: prefs,
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
  });
  const groups = deriveRailPluginGroups(resolved);

  assert.deepEqual(
    groups.workspace.map((item) => item.pluginId),
    ['atelier.chat', 'atelier.tickets'],
  );
  assert.deepEqual(
    groups.tools.map((item) => [item.pluginId, item.kind]),
    [
      ['atelier.git', 'right-panel'],
      ['atelier.terminal', 'right-panel'],
    ],
  );
  assert.deepEqual(
    groups.manage.map((item) => item.pluginId),
    ['atelier.extensions', 'atelier.agents', 'atelier.schedules'],
  );
});

test('resolveInitialWorkspaceRoute falls back when saved view, panel, or external plugin is disabled or uninstalled', () => {
  const sessionId = '11111111-2222-4333-8444-555555555555';
  const sessions = [{ id: sessionId, status: 'active' as const, projectId: 'p1' }];
  const prefs = applyPluginPreferencePatch(
    applyPluginPreferencePatch(defaultPluginPreferences, {
      pluginId: 'atelier.terminal',
      projectId: 'p1',
      enabled: false,
    }),
    {
      pluginId: 'atelier.tickets',
      enabled: false,
    },
  );

  // Disabled right-side panel route falls back to /sessions/:id
  assert.deepEqual(
    resolveInitialWorkspaceRoute({
      workspaceLocation: `/sessions/${sessionId}/terminal`,
      sessions,
      projects: [{}],
      pluginPreferences: prefs,
    }),
    { kind: 'replace-raw', path: `/sessions/${sessionId}` },
  );

  // Disabled top-level view falls back to restored session
  assert.deepEqual(
    resolveInitialWorkspaceRoute({
      workspaceLocation: '/tickets',
      sessions,
      projects: [{}],
      pluginPreferences: prefs,
    }),
    { kind: 'session', sessionId, openProjects: false },
  );

  // Uninstalled external /plugins/<id> route falls back cleanly instead of stranding user
  assert.deepEqual(
    resolveInitialWorkspaceRoute({
      workspaceLocation: '/plugins/community.todo-kanban',
      sessions,
      projects: [{}],
      pluginPreferences: prefs,
      installedPlugins: [],
    }),
    { kind: 'session', sessionId, openProjects: false },
  );

  assert.equal(settingsSection(settingsPaths.plugins), 'plugins');
});

test('deriveStaticQuickActions omits panels and actions belonging to disabled plugins', () => {
  const all = deriveStaticQuickActions((k) => k);
  assert.equal(
    all.some((item) => item.id.startsWith('git.') || item.id.startsWith('panel:atelier.git')),
    true,
  );

  const withoutGit = deriveStaticQuickActions((k) => k, {
    isPluginEnabled: (id) => id !== 'atelier.git',
  });
  assert.equal(
    withoutGit.some(
      (item) => item.id.startsWith('git.') || item.id.startsWith('panel:atelier.git'),
    ),
    false,
  );
  assert.equal(
    withoutGit.some((item) => item.id === 'panel:atelier.terminal'),
    true,
  );
});

test('resolveTerminalDisposeScopeFromPluginEvent handles enabled:null inherit-disabled, replay guard, and byProject overrides', () => {
  const makeEvent = (id: number, payload: Record<string, unknown>) => ({
    id,
    runId: 'r1',
    sessionId: '',
    type: 'settings.plugins.updated',
    at: '2026-12-17T15:00:00.000Z',
    payload,
  });

  // Replay guard ignores events at or below minLiveEventId.
  assert.equal(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(5, {
        pluginId: 'atelier.terminal',
        enabled: false,
        projectId: null,
        preferences: { version: 1, global: { 'atelier.terminal': false }, byProject: {} },
      }),
      5,
    ),
    null,
  );

  // Project reset (enabled: null) when global is disabled -> disposes that project's terminals.
  assert.deepEqual(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(6, {
        pluginId: 'atelier.terminal',
        enabled: null,
        projectId: 'proj-a',
        preferences: { version: 1, global: { 'atelier.terminal': false }, byProject: {} },
      }),
      5,
    ),
    { projectId: 'proj-a' },
  );

  // Project reset (enabled: null) when global is enabled -> stays enabled, no dispose.
  assert.equal(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(7, {
        pluginId: 'atelier.terminal',
        enabled: null,
        projectId: 'proj-a',
        preferences: { version: 1, global: { 'atelier.terminal': true }, byProject: {} },
      }),
      5,
    ),
    null,
  );

  // Global disable spares projects with explicit byProject override enabled.
  assert.deepEqual(
    resolveTerminalDisposeScopeFromPluginEvent(
      makeEvent(8, {
        pluginId: 'atelier.terminal',
        enabled: false,
        projectId: null,
        preferences: {
          version: 1,
          global: { 'atelier.terminal': false },
          byProject: {
            'proj-b': { 'atelier.terminal': true },
            'proj-c': { 'atelier.terminal': false },
          },
        },
      }),
      5,
    ),
    { excludeProjectIds: ['proj-b'] },
  );
});

test('terminalErrorMessage maps PLUGIN_DISABLED to a dedicated message', () => {
  const disabledMsg = terminalErrorMessage({ code: 'PLUGIN_DISABLED' });
  const genericMsg = terminalErrorMessage({ code: 'UNKNOWN_CODE' });
  assert.notEqual(disabledMsg, genericMsg);
  assert.ok(disabledMsg.length > 0);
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
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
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
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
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

test('T10: MessageChannel plugin bridge handles handshake, storage RPC, and host events without same-origin access', async () => {
  const memory = new Map<string, unknown>();
  let transferredPort: MessagePort | undefined;
  let initPayload: unknown;
  const fakeWindow = {
    postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]) {
      assert.equal(targetOrigin, '*');
      initPayload = message;
      transferredPort = transfer?.[0] as MessagePort | undefined;
    },
  } as unknown as Window;

  const session = createPluginBridgeSession({
    initialContext: {
      pluginId: 'acme.todo-kanban',
      projectId: 'proj-a',
      sessionId: 'sess-1',
      locale: 'zh-CN',
      theme: 'dark',
      cssVars: { '--background': '#000' },
    },
    handlers: {
      putStorage: async (scope, key, value) => {
        memory.set(`${scope}:${key}`, value);
        return {
          pluginId: 'acme.todo-kanban',
          scope,
          key,
          value,
          updatedAt: '2026-12-17T00:00:00Z',
        };
      },
      listStorage: async (scope) =>
        [...memory.entries()]
          .filter(([k]) => k.startsWith(`${scope}:`))
          .map(([k, value]) => ({ key: k.slice(scope.length + 1), value })),
    },
  });

  session.attach(fakeWindow);
  assert.ok(transferredPort);
  assert.equal((initPayload as { type: string }).type, 'atelier:plugin-init');

  const received: unknown[] = [];
  const waitMessage = () =>
    new Promise<unknown>((resolve) => {
      const handler = (ev: MessageEvent) => {
        transferredPort?.removeEventListener('message', handler);
        resolve(ev.data);
      };
      transferredPort?.addEventListener('message', handler);
    });
  transferredPort.start();

  const p1 = waitMessage();
  transferredPort.postMessage({
    kind: 'rpc-request',
    id: 'req-1',
    method: 'storage.put',
    params: { scope: 'project', key: 'todos:1', value: { title: 'Test card' } },
  });
  const res1 = (await p1) as { ok: boolean; id: string };
  assert.equal(res1.ok, true);
  assert.equal(res1.id, 'req-1');

  const p2 = waitMessage();
  session.pushEvent({
    kind: 'host-event',
    event: 'theme.changed',
    payload: { theme: 'light', cssVars: { '--background': '#fff' } },
  });
  const ev2 = (await p2) as { kind: string; event: string };
  assert.equal(ev2.kind, 'host-event');
  assert.equal(ev2.event, 'theme.changed');
  void received;

  transferredPort.close();
  session.dispose();

  const url = resolveExternalPluginAssetUrl({
    id: 'acme.todo-kanban',
    manifest: {
      id: 'acme.todo-kanban',
      name: 'Todo',
      description: 'Todo board',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
      contributes: {},
    },
    source: {
      kind: 'github',
      owner: 'acme',
      repo: 'todo-kanban',
      ref: 'main',
      subdir: '',
      commitSha: 'a'.repeat(40),
    },
    grantedPermissions: ['storage'],
    packageDigest: '',
    trustLevel: 'sandboxed',
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
  });
  assert.ok(url.startsWith(`/plugin-assets/acme.todo-kanban/${'a'.repeat(40)}/ui/index.html`));
});

test('T9/T10 regression: external plugin hooks send single-encoded JSON objects and exact-key GET via api()', async () => {
  const captured: Array<{ url: string; method: string; body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf-token' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const rawBody = typeof init?.body === 'string' ? init.body : undefined;
    const parsedBody = rawBody ? JSON.parse(rawBody) : undefined;
    captured.push({ url, method, body: parsedBody });

    if (url.includes('/worker/call')) {
      return new Response(JSON.stringify({ result: { pong: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (method === 'PUT') {
      return new Response(
        JSON.stringify({
          item: {
            pluginId: 'acme.todo',
            key: 'task:1',
            scope: 'global',
            value: { title: 'Test' },
            updatedAt: '2026-12-17T00:00:00Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        item: {
          pluginId: 'acme.todo',
          key: 'task:1',
          scope: 'global',
          value: { title: 'Test' },
          updatedAt: '2026-12-17T00:00:00Z',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    await putPluginStorageItem('acme.todo', 'global', 'task:1', { title: 'Test' });
    await callExternalPluginWorker('acme.todo', 'ping', { x: 1 }, 'proj-1');
    const item = await fetchPluginStorageItem('acme.todo', 'global', 'task:1');

    assert.equal(captured.length, 3);
    assert.equal(typeof captured[0]?.body, 'object');
    assert.deepEqual(captured[0]?.body, { scope: 'global', value: { title: 'Test' } });
    assert.equal(typeof captured[1]?.body, 'object');
    assert.deepEqual(captured[1]?.body, { method: 'ping', params: { x: 1 }, projectId: 'proj-1' });
    assert.ok(captured[2]?.url.includes('scope=global&key=task%3A1'));
    assert.equal(item?.key, 'task:1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('deriveRailPluginGroups mounts external panel plugins in tools group and hides them when disabled', () => {
  const installedRecord = {
    id: 'community.todo-kanban',
    version: '1.1.0',
    manifest: {
      id: 'community.todo-kanban',
      name: 'Todo Kanban',
      description: 'Right-side companion kanban board.',
      version: '1.1.0',
      apiVersion: 1 as const,
      trustLevel: 'sandboxed' as const,
      icon: 'kanban-square' as const,
      defaultEnabled: true,
      permissions: ['storage', 'mcp-tools'] as ('storage' | 'mcp-tools')[],
      uiEntry: 'ui/index.html',
      contributes: {
        rail: { group: 'tools' as const, order: 55, label: 'Todo Kanban' },
        panel: { scope: 'workspace' as const },
      },
    },
    source: { kind: 'local' as const, path: '/tmp/todo-kanban' },
    packageDigest: 'a'.repeat(64),
    grantedPermissions: ['storage', 'mcp-tools'] as ('storage' | 'mcp-tools')[],
    trustLevel: 'sandboxed' as const,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.todo-kanban/local',
    hasServerEntry: false,
  };

  const env = {
    isDesktopHost: true,
    supportsNativeBrowser: true,
    supportsPtyTerminal: true,
    supportsLocalGit: true,
    supportsSideChat: true,
  };

  const enabledResolved = resolveWorkbenchPlugins({
    preferences: { version: 1, global: {}, byProject: {} },
    installed: [installedRecord],
    activeProjectId: 'proj-1',
    environment: env,
  });
  const enabledGroups = deriveRailPluginGroups(enabledResolved);
  const toolsItem = enabledGroups.tools.find((item) => item.pluginId === 'community.todo-kanban');
  assert.ok(toolsItem);
  assert.equal(toolsItem.panelId, 'community.todo-kanban');

  const disabledResolved = resolveWorkbenchPlugins({
    preferences: {
      version: 1,
      global: {},
      byProject: { 'proj-1': { 'community.todo-kanban': false } },
    },
    installed: [installedRecord],
    activeProjectId: 'proj-1',
    environment: env,
  });
  const disabledGroups = deriveRailPluginGroups(disabledResolved);
  assert.equal(
    disabledGroups.tools.some((item) => item.pluginId === 'community.todo-kanban'),
    false,
  );
});

test('M2a: installAtelierPluginReactRuntime mounts frozen non-configurable bridge idempotently', () => {
  const fakeGlobal: Record<string, unknown> = {};
  const first = installAtelierPluginReactRuntime(fakeGlobal);
  const second = installAtelierPluginReactRuntime(fakeGlobal);
  assert.strictEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.ok(first.React);
  assert.ok(first.ReactDOM);
  const desc = Object.getOwnPropertyDescriptor(fakeGlobal, '__ATELIER_PLUGIN_RUNTIME__');
  assert.ok(desc);
  assert.equal(desc.writable, false);
  assert.equal(desc.configurable, false);
});

test('M2a: buildTrustedAssetUrl encodes local/semver versionKey, projectId, and digest cache key', () => {
  const digest = 'c'.repeat(64);
  const basePlugin = {
    id: 'community.ide-explorer',
    manifest: {
      id: 'community.ide-explorer',
      name: 'IDE Explorer',
      description: 'Test trusted plugin',
      version: '1.2.3',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'puzzle' as const,
      defaultEnabled: true,
      permissions: ['workspace-fs:read' as const],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/ide-explorer' },
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read' as const],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.ide-explorer/local',
    hasServerEntry: false,
  };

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
        kind: 'github' as const,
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

  const plugin = {
    id: 'community.ide-explorer',
    manifest: {
      id: 'community.ide-explorer',
      name: 'IDE Explorer',
      description: 'Test trusted plugin',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'puzzle' as const,
      defaultEnabled: true,
      permissions: ['workspace-fs:read' as const],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/ide-explorer' },
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read' as const],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.ide-explorer/local',
    hasServerEntry: false,
  };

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
  let disposeSlot!: () => void;
  let disposeCommand!: () => void;
  let disposeProjectListener!: () => void;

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

  const plugin = {
    id: 'community.manual-dispose',
    manifest: {
      id: 'community.manual-dispose',
      name: 'Manual Dispose',
      description: 'Tests manual SDK disposers',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'puzzle' as const,
      defaultEnabled: true,
      permissions: ['workspace-fs:read' as const],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/manual-dispose' },
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read' as const],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.manual-dispose/local',
    hasServerEntry: false,
  };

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
  let resolveImport!: (mod: { activate: () => void }) => void;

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

  const plugin = {
    id: 'community.race-plugin',
    manifest: {
      id: 'community.race-plugin',
      name: 'Race Plugin',
      description: 'Tests in-flight import race',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'puzzle' as const,
      defaultEnabled: true,
      permissions: ['workspace-fs:read' as const],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/race-plugin' },
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read' as const],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.race-plugin/local',
    hasServerEntry: false,
  };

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

  const makePlugin = (id: string, digest: string) => ({
    id,
    manifest: {
      id,
      name: id,
      description: 'Hardening test plugin',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'puzzle' as const,
      defaultEnabled: true,
      permissions: ['workspace-fs:read' as const],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
    source: { kind: 'local' as const, path: `/tmp/${id}` },
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read' as const],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    hasServerEntry: false,
  });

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

  const scopedPlugin = makePlugin('community.scoped-plugin', digest1);
  const brokenPlugin = makePlugin('community.broken-plugin', digest1);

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
  const upgradedScopedPlugin = makePlugin('community.scoped-plugin', digest2);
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
  const digest = 'a'.repeat(64);
  const plugin: InstalledExternalPlugin = {
    id: 'community.global-plugin',
    source: { kind: 'local', path: '/tmp/global-plugin' },
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    trustLevel: 'trusted-host',
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read'],
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: digest,
    manifest: {
      id: 'community.global-plugin',
      name: 'Global Plugin',
      version: '1.0.0',
      description: 'Global enabled plugin disabled in one project',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['workspace-fs:read'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
  };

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
  let releaseDeactivate!: () => void;
  const deactivateGate = new Promise<void>((resolve) => {
    releaseDeactivate = resolve;
  });
  let deactivateStarted!: () => void;
  const deactivateStartedPromise = new Promise<void>((resolve) => {
    deactivateStarted = resolve;
  });
  let releaseImport!: (mod: { activate: () => void }) => void;
  const importGate = new Promise<{ activate: () => void }>((resolve) => {
    releaseImport = resolve;
  });
  let midImportActivated = false;

  const makePlugin = (id: string): InstalledExternalPlugin => ({
    id,
    source: { kind: 'local', path: `/tmp/${id}` },
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    trustLevel: 'trusted-host',
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read'],
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: digest,
    manifest: {
      id,
      name: id,
      version: '1.0.0',
      description: 'Test plugin',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['workspace-fs:read'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
  });

  const asyncPlugin = makePlugin('community.async-deactivate');
  const slowImportPlugin = makePlugin('community.slow-import');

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
          deactivateStarted();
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
  releaseDeactivate();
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

  releaseImport({
    activate() {
      midImportActivated = true;
    },
  });
  await importSync;

  assert.equal(midImportActivated, false);
  assert.equal(reloadCount, 0);
  assert.equal(loader.hasPendingReload(), false);
});

test('M2b: PluginSurfaceRegistry deduplicates by {pluginId, surfaceId, resourceKey}, focuses & refreshes, and cleans up on disable', () => {
  const surfaces = new PluginSurfaceRegistry();
  let allClosedCount = 0;
  surfaces.onAllTabsClosed(() => {
    allClosedCount += 1;
  });

  surfaces.registerSurface('community.ide', {
    id: 'code-preview',
    title: 'Code Preview',
    render: () => null,
  });
  surfaces.registerSurface('community.ide', {
    id: 'settings-pane',
    title: 'Settings',
    singleton: true,
    render: () => null,
  });

  const keyA = surfaces.openSurface('community.ide', {
    surfaceId: 'code-preview',
    resourceKey: 'src/index.ts',
    title: 'index.ts',
    params: { line: 10 },
  });
  const keyB = surfaces.openSurface('community.ide', {
    surfaceId: 'code-preview',
    resourceKey: 'src/app.ts',
    title: 'app.ts',
  });
  assert.equal(keyA, buildSurfaceTabKey('community.ide', 'code-preview', 'src/index.ts'));
  assert.equal(surfaces.getSnapshot().tabs.length, 2);
  assert.equal(surfaces.getSnapshot().activeTabKey, keyB);

  // Re-opening src/index.ts must focus existing tab and increment refreshSeq without adding a duplicate tab.
  const keyAAgain = surfaces.openSurface('community.ide', {
    surfaceId: 'code-preview',
    resourceKey: 'src/index.ts',
    params: { line: 42 },
  });
  assert.equal(keyAAgain, keyA);
  const snapAfterReopen = surfaces.getSnapshot();
  assert.equal(snapAfterReopen.tabs.length, 2);
  assert.equal(snapAfterReopen.activeTabKey, keyA);
  assert.equal(snapAfterReopen.tabs[0]?.refreshSeq, 2);
  assert.deepEqual(snapAfterReopen.tabs[0]?.params, { line: 42 });

  // Singleton surface normalizes resourceKey to 'singleton'.
  const singletonKey1 = surfaces.openSurface('community.ide', {
    surfaceId: 'settings-pane',
    resourceKey: 'first',
  });
  const singletonKey2 = surfaces.openSurface('community.ide', {
    surfaceId: 'settings-pane',
    resourceKey: 'second',
  });
  assert.equal(singletonKey1, singletonKey2);
  assert.equal(surfaces.getSnapshot().tabs.length, 3);

  // Unregistering plugin closes all its tabs and notifies all-closed listeners for focus restoration.
  assert.equal(surfaces.unregisterPlugin('community.ide'), true);
  assert.equal(surfaces.getSnapshot().tabs.length, 0);
  assert.equal(surfaces.getSnapshot().activeTabKey, null);
  assert.equal(allClosedCount, 1);

  // Opening an unregistered surface throws explicitly.
  assert.throws(
    () => surfaces.openSurface('community.ide', { surfaceId: 'code-preview' }),
    /not registered/,
  );
});

test('M2b: HostToastStore maintains stable snapshots and dismisses plugin-scoped toasts on unload', () => {
  const toastStore = new HostToastStore();
  const initialSnap = toastStore.getSnapshot();
  assert.equal(initialSnap.length, 0);

  const dismissA = toastStore.show({
    message: 'Indexed 12 files',
    tone: 'success',
    durationMs: 0,
    sourcePluginId: 'community.ide',
  });
  toastStore.show({
    message: 'Global notice',
    tone: 'info',
    durationMs: 0,
  });
  assert.equal(toastStore.getSnapshot().length, 2);

  toastStore.dismissByPlugin('community.ide');
  assert.equal(toastStore.getSnapshot().length, 1);
  assert.equal(toastStore.getSnapshot()[0]?.message, 'Global notice');

  // Re-calling dismissA is idempotent and does not break remaining toasts.
  dismissA();
  assert.equal(toastStore.getSnapshot().length, 1);
  toastStore.clear();
  assert.equal(toastStore.getSnapshot().length, 0);
});

test('M2b: parseUnifiedDiff parses hunks, additions, deletions, and line numbers', () => {
  const sample = [
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,3 +1,4 @@',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;',
    ' export { a };',
  ].join('\n');
  const parsed = parseUnifiedDiff(sample);
  assert.equal(parsed.hunks.length, 1);
  assert.equal(parsed.additions, 2);
  assert.equal(parsed.deletions, 1);
  assert.equal(parsed.hunks[0]?.lines.length, 5);
  assert.equal(parsed.hunks[0]?.lines[1]?.kind, 'removed');
  assert.equal(parsed.hunks[0]?.lines[1]?.oldLine, 2);
  assert.equal(parsed.hunks[0]?.lines[2]?.kind, 'added');
  assert.equal(parsed.hunks[0]?.lines[2]?.newLine, 2);
});

test('M2b: TrustedHostPluginLoader wires frozen ui.components, surfaces, and toast with deterministic unload cleanup', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  const digest = 'c'.repeat(64);
  let capturedComponents: unknown = null;
  let capturedTabKey = '';

  const plugin: InstalledExternalPlugin = {
    id: 'community.m2b-ide',
    source: { kind: 'local', path: '/tmp/m2b-ide' },
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    trustLevel: 'trusted-host',
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read'],
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: digest,
    manifest: {
      id: 'community.m2b-ide',
      name: 'M2b IDE',
      version: '1.0.0',
      description: 'M2b full surface & slot test plugin',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['workspace-fs:read'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
  };

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    toastStore,
    onRequestReload: () => {},
    importModule: async () => ({
      activate(sdk) {
        capturedComponents = sdk.ui.components;
        sdk.ui.registerSlot({
          id: 'tree',
          slot: 'sidebar-section',
          title: 'Files',
          render: () => null,
        });
        sdk.ui.registerSlot({
          id: 'problems',
          slot: 'bottom-drawer',
          title: 'Problems',
          render: () => null,
        });
        sdk.ui.registerSurface({
          id: 'editor',
          title: 'Editor',
          render: () => null,
        });
        capturedTabKey = sdk.ui.openSurface({
          surfaceId: 'editor',
          resourceKey: 'README.md',
          title: 'README.md',
        });
        sdk.ui.toast({ message: 'Plugin ready', tone: 'success', durationMs: 0 });
      },
    }),
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true, enabledInAnyScope: true }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });

  assert.ok(capturedComponents && Object.isFrozen(capturedComponents));
  assert.equal(typeof (capturedComponents as { DiffBlock?: unknown }).DiffBlock, 'function');
  assert.equal(typeof (capturedComponents as { CodeViewer?: unknown }).CodeViewer, 'function');
  assert.equal(registry.getSlotItems('sidebar-section').length, 1);
  assert.equal(registry.getSlotItems('bottom-drawer').length, 1);
  assert.equal(surfaces.getSnapshot().activeTabKey, capturedTabKey);
  assert.equal(toastStore.getSnapshot().length, 1);

  // Disabling plugin cleans up slots, surfaces/tabs, and plugin-scoped toasts deterministically.
  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: false, enabledInAnyScope: false }],
    activeProjectId: 'proj-1',
    isStreamingRun: true,
  });

  assert.equal(registry.getSlotItems('sidebar-section').length, 0);
  assert.equal(registry.getSlotItems('bottom-drawer').length, 0);
  assert.equal(surfaces.getSnapshot().tabs.length, 0);
  assert.equal(toastStore.getSnapshot().length, 0);
});

test('M2b: HostToastStore clears evicted timers on MAX_HOST_TOASTS overflow and keeps activeDetail open across auto-dismiss', () => {
  const toastStore = new HostToastStore();
  for (let i = 0; i < MAX_HOST_TOASTS + 4; i += 1) {
    toastStore.show({
      message: `Notice ${i}`,
      tone: 'info',
      durationMs: 60_000,
      sourcePluginId: 'community.ide',
    });
  }
  assert.equal(toastStore.getSnapshot().length, MAX_HOST_TOASTS);
  assert.equal(toastStore.getActiveTimerCount(), MAX_HOST_TOASTS);

  toastStore.openDetail({
    message: 'Build failed',
    detail: 'Stack trace...',
    sourcePluginId: 'community.other',
  });
  toastStore.dismissByPlugin('community.ide');
  assert.equal(toastStore.getSnapshot().length, 0);
  assert.equal(toastStore.getActiveTimerCount(), 0);
  // Detail dialog from another source remains visible even when toast list is empty.
  assert.equal(toastStore.hasVisibleContent(), true);
  assert.equal(toastStore.getActiveDetail()?.detail, 'Stack trace...');

  toastStore.dismissByPlugin('community.other');
  assert.equal(toastStore.getActiveDetail(), null);
  assert.equal(toastStore.hasVisibleContent(), false);
  toastStore.clear();
});

test('M2b: parseUnifiedDiff strips trailing newline and isolates multi-file headers from hunk lines', () => {
  const multiFileDiff = [
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1111111..2222222 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,2 @@',
    '--- separator comment',
    '+// new comment',
    ' const keep = 1;',
    'diff --git a/src/b.ts b/src/b.ts',
    'index 3333333..4444444 100644',
    '--- a/src/b.ts',
    '+++ b/src/b.ts',
    '@@ -10,1 +10,2 @@',
    ' const x = 1;',
    '+const y = 2;',
    '',
  ].join('\n');

  const parsed = parseUnifiedDiff(multiFileDiff);
  assert.equal(parsed.hunks.length, 2);
  assert.equal(parsed.additions, 2);
  assert.equal(parsed.deletions, 1);
  // First hunk keeps the removed `-- separator comment` line and excludes file B headers.
  assert.equal(parsed.hunks[0]?.lines.length, 3);
  assert.equal(parsed.hunks[0]?.lines[0]?.kind, 'removed');
  assert.equal(parsed.hunks[0]?.lines[0]?.text, '-- separator comment');
  // Second hunk does not include a phantom trailing context line from the final newline.
  assert.equal(parsed.hunks[1]?.lines.length, 2);
  assert.equal(parsed.hunks[1]?.lines[1]?.kind, 'added');
  assert.equal(parsed.hunks[1]?.lines[1]?.text, 'const y = 2;');
});

test('M2b: PluginSurfaceRegistry closeTab fallback, closeSurface scoping, and superseded registerSurface disposer', () => {
  const surfaces = new PluginSurfaceRegistry();
  const disposeOld = surfaces.registerSurface('community.ide', {
    id: 'preview',
    title: 'Preview v1',
    render: () => null,
  });
  // Re-registering the same surface supersedes the previous registration.
  surfaces.registerSurface('community.ide', {
    id: 'preview',
    title: 'Preview v2',
    render: () => null,
  });

  const key1 = surfaces.openSurface('community.ide', {
    surfaceId: 'preview',
    resourceKey: 'a.ts',
  });
  const key2 = surfaces.openSurface('community.ide', {
    surfaceId: 'preview',
    resourceKey: 'b.ts',
  });
  const key3 = surfaces.openSurface('community.ide', {
    surfaceId: 'preview',
    resourceKey: 'c.ts',
  });

  // Disposing the superseded handle must not remove the active registration or its tabs.
  disposeOld();
  assert.equal(surfaces.getSnapshot().tabs.length, 3);
  assert.equal(surfaces.getDefinition('community.ide', 'preview')?.title, 'Preview v2');

  // Closing the active last tab falls back to the adjacent tab (key2).
  assert.equal(surfaces.getSnapshot().activeTabKey, key3);
  surfaces.closeTab(key3);
  assert.equal(surfaces.getSnapshot().activeTabKey, key2);

  // closeSurface with resourceKey closes only that resource tab.
  surfaces.closeSurface('community.ide', 'preview', 'a.ts');
  assert.deepEqual(
    surfaces.getSnapshot().tabs.map((tab) => tab.key),
    [key2],
  );

  // Re-open another tab and verify closeSurface without resourceKey closes all matching tabs.
  surfaces.openSurface('community.ide', { surfaceId: 'preview', resourceKey: 'd.ts' });
  assert.equal(surfaces.getSnapshot().tabs.length, 2);
  surfaces.closeSurface('community.ide', 'preview');
  assert.equal(surfaces.getSnapshot().tabs.length, 0);
  assert.equal(surfaces.getSnapshot().activeTabKey, null);
  assert.ok(key1);
});

test('M2b hardening: hung deactivate times out without blocking kill-switch reload, disposed SDK is inert, and error toasts survive activate throw', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  const digest = 'd'.repeat(64);
  let reloadCount = 0;
  const capturedSdks: AtelierHostSDK[] = [];
  const lifecycleEvents: string[] = [];
  let releaseDeactivate!: () => void;
  let hangForever = false;

  const makePlugin = (id: string): InstalledExternalPlugin => ({
    id,
    source: { kind: 'local', path: `/tmp/${id}` },
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    trustLevel: 'trusted-host',
    packageDigest: digest,
    grantedPermissions: ['workspace-fs:read'],
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: digest,
    manifest: {
      id,
      name: id,
      version: '1.0.0',
      description: 'M2b hardening plugin',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['workspace-fs:read'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
  });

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

  const mainPlugin = makePlugin('community.hung-test');
  const failPlugin = makePlugin('community.diag-fail');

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
  releaseDeactivate();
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

test('M2b hardening: shouldRestoreSurfaceFocus ignores body/outside elements, MAX_PLUGIN_SURFACE_TABS caps tabs, and HostToastStore sanitizes Infinity/NaN durationMs', () => {
  const insideChild = {} as Node;
  const outsideNode = {} as Node;
  const fakeContainer = {
    contains: (node: Node | null) => node === insideChild,
  };
  assert.equal(shouldRestoreSurfaceFocus(fakeContainer, insideChild), true);
  assert.equal(shouldRestoreSurfaceFocus(fakeContainer, outsideNode), false);
  assert.equal(shouldRestoreSurfaceFocus(fakeContainer, null), false);
  assert.equal(shouldRestoreSurfaceFocus(null, insideChild), false);

  const surfaces = new PluginSurfaceRegistry();
  surfaces.registerSurface('community.ide', {
    id: 'code',
    title: 'Code',
    render: () => null,
  });
  for (let i = 0; i < MAX_PLUGIN_SURFACE_TABS + 5; i += 1) {
    surfaces.openSurface('community.ide', {
      surfaceId: 'code',
      resourceKey: `file-${i}.ts`,
    });
  }
  assert.equal(surfaces.getTabCount(), MAX_PLUGIN_SURFACE_TABS);
  assert.equal(
    surfaces.getSnapshot().activeTabKey,
    buildSurfaceTabKey('community.ide', 'code', `file-${MAX_PLUGIN_SURFACE_TABS + 4}.ts`),
  );

  const toastStore = new HostToastStore();
  toastStore.show({ message: 'Inf duration', durationMs: Number.POSITIVE_INFINITY });
  toastStore.show({ message: 'NaN duration', durationMs: Number.NaN });
  toastStore.show({ message: 'Neg duration', durationMs: -100 });
  assert.equal(toastStore.getActiveTimerCount(), 0);
  assert.equal(toastStore.getSnapshot().length, 3);
  toastStore.clear();
});

test('M3: PluginStreamingWsClient negotiates dual subprotocol ticket, sequences async onChunk stream.ack credits, and closes on plugin unload', async () => {
  const sentFrames: Record<string, unknown>[] = [];
  let requestedProtocols: string[] = [];
  let socketClosed = false;
  const messageListeners = new Set<(ev: { readonly data?: unknown }) => void>();

  const fakeSocket: MinimalWebSocket = {
    readyState: 1,
    send(raw: string) {
      const frame = JSON.parse(raw) as Record<string, unknown>;
      sentFrames.push(frame);
      if (frame.type === 'stream.open') {
        const streamId = String(frame.streamId);
        queueMicrotask(() => {
          for (const fn of messageListeners) {
            fn({ data: JSON.stringify({ type: 'stream.opened', streamId }) });
            fn({
              data: JSON.stringify({ type: 'stream.chunk', streamId, data: 'part-1', bytes: 6 }),
            });
            fn({
              data: JSON.stringify({ type: 'stream.chunk', streamId, data: 'part-2', bytes: 6 }),
            });
            fn({ data: JSON.stringify({ type: 'stream.end', streamId, result: { total: 2 } }) });
          }
        });
      }
    },
    close() {
      socketClosed = true;
    },
    addEventListener(
      type: string,
      listener: ((ev: { readonly data?: unknown }) => void) | (() => void),
    ) {
      if (type === 'message') {
        messageListeners.add(listener as (ev: { readonly data?: unknown }) => void);
      }
    },
  };

  const ticketHex = 'f'.repeat(64);
  const wsClient = new PluginStreamingWsClient({
    requestTicket: async (pluginId) => ({
      ticket: ticketHex,
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: `/api/plugins/${pluginId}/ws`,
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: (_url, protocols) => {
      requestedProtocols = protocols;
      queueMicrotask(() => {
        for (const fn of messageListeners) {
          fn({
            data: JSON.stringify({
              type: 'ready',
              pluginId: 'community.m3-stream',
              projectId: 'proj-1',
              windowBytes: 262144,
            }),
          });
        }
      });
      return fakeSocket;
    },
  });

  const order: string[] = [];
  let finishedResolve!: () => void;
  const finished = new Promise<void>((resolve) => {
    finishedResolve = resolve;
  });

  const sub = await wsClient.openStream<string, { total: number }>(
    'community.m3-stream',
    'proj-1',
    'lsp.diagnostics',
    { file: 'src/index.ts' },
    {
      onOpened: () => order.push('opened'),
      onChunk: async (chunk) => {
        order.push(`chunk:${chunk}:start`);
        await new Promise((r) => setTimeout(r, 10));
        order.push(`chunk:${chunk}:done`);
      },
      onEnd: (res) => {
        order.push(`end:${res?.total ?? 0}`);
        finishedResolve();
      },
    },
  );

  await finished;
  assert.deepEqual(requestedProtocols, ['atelier.plugin.v1', `ticket.${ticketHex}`]);
  assert.deepEqual(order, [
    'opened',
    'chunk:part-1:start',
    'chunk:part-1:done',
    'chunk:part-2:start',
    'chunk:part-2:done',
    'end:2',
  ]);
  const acks = sentFrames.filter((f) => f.type === 'stream.ack');
  assert.equal(acks.length, 2);
  assert.equal(acks[0]?.bytes, 6);
  assert.equal(acks[1]?.bytes, 6);
  assert.ok(sub.streamId);

  wsClient.closePlugin('community.m3-stream');
  assert.equal(socketClosed, true);
});

test('M3 hardening: PluginStreamingWsClient aborts in-flight connect on closePlugin, stops queued onChunk after closePlugin, times out stalled ready, and HostToastStore filters activeDetail by tone', async () => {
  // 1. In-flight connect aborted by closePlugin()
  let resolveTicket!: (v: {
    ticket: string;
    expiresAt: number;
    protocol: 'atelier.plugin.v1';
    wsPath: string;
  }) => void;
  let socketsCreated = 0;
  const inflightClient = new PluginStreamingWsClient({
    requestTicket: () =>
      new Promise((resolve) => {
        resolveTicket = resolve;
      }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => {
      socketsCreated += 1;
      return {
        readyState: 1,
        send: () => undefined,
        close: () => undefined,
        addEventListener: () => undefined,
      };
    },
  });
  const pendingOpen = inflightClient.openStream('community.abort', 'proj-1', 'm', null, {
    onChunk: () => undefined,
  });
  inflightClient.closePlugin('community.abort');
  resolveTicket({
    ticket: 'e'.repeat(64),
    expiresAt: Date.now() + 30_000,
    protocol: 'atelier.plugin.v1',
    wsPath: '/api/plugins/community.abort/ws',
  });
  await assert.rejects(() => pendingOpen, /已卸载/u);
  assert.equal(socketsCreated, 0, 'Must not open socket after plugin unload during ticket fetch');

  // 2. Queued async onChunk does not run after closePlugin()
  const messageListeners = new Set<(ev: { readonly data?: unknown }) => void>();
  const delivered: string[] = [];
  let releaseChunk1!: () => void;
  const queuedClient = new PluginStreamingWsClient({
    requestTicket: async () => ({
      ticket: 'd'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.q/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => {
      queueMicrotask(() => {
        for (const fn of messageListeners) {
          fn({
            data: JSON.stringify({
              type: 'ready',
              pluginId: 'community.q',
              projectId: 'proj-1',
              windowBytes: 262144,
            }),
          });
        }
      });
      return {
        readyState: 1,
        send: (raw: string) => {
          const parsed = JSON.parse(raw) as { type: string; streamId?: string };
          if (parsed.type === 'stream.open' && parsed.streamId) {
            queueMicrotask(() => {
              for (const fn of messageListeners) {
                fn({
                  data: JSON.stringify({
                    type: 'stream.chunk',
                    streamId: parsed.streamId,
                    data: 'c1',
                    bytes: 2,
                  }),
                });
                fn({
                  data: JSON.stringify({
                    type: 'stream.chunk',
                    streamId: parsed.streamId,
                    data: 'c2',
                    bytes: 2,
                  }),
                });
              }
            });
          }
        },
        close: () => undefined,
        addEventListener: (type, listener) => {
          if (type === 'message') {
            messageListeners.add(listener as (ev: { readonly data?: unknown }) => void);
          }
        },
      };
    },
  });

  await queuedClient.openStream<string>('community.q', 'proj-1', 'm', null, {
    onChunk: async (chunk) => {
      delivered.push(chunk);
      if (chunk === 'c1') {
        await new Promise<void>((resolve) => {
          releaseChunk1 = resolve;
        });
      }
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  queuedClient.closePlugin('community.q');
  releaseChunk1();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(delivered, ['c1'], 'Queued c2 must not execute after closePlugin()');

  // 3. Stalled ready handshake times out cleanly
  let stalledClosed = false;
  const timeoutClient = new PluginStreamingWsClient({
    readyTimeoutMs: 25,
    requestTicket: async () => ({
      ticket: 'c'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.timeout/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => ({
      readyState: 1,
      send: () => undefined,
      close: () => {
        stalledClosed = true;
      },
      addEventListener: () => undefined,
    }),
  });
  await assert.rejects(
    () =>
      timeoutClient.openStream('community.timeout', 'proj-1', 'm', null, {
        onChunk: () => undefined,
      }),
    /超时/u,
  );
  assert.equal(stalledClosed, true);

  // 3b. closePlugin() immediately aborts an in-flight socket waiting for ready frame
  let inflightClosed = false;
  const abortClient = new PluginStreamingWsClient({
    readyTimeoutMs: 10_000,
    requestTicket: async () => ({
      ticket: 'd'.repeat(64),
      expiresAt: Date.now() + 30_000,
      protocol: 'atelier.plugin.v1',
      wsPath: '/api/plugins/community.abort/ws',
    }),
    resolveWsUrl: (wsPath) => `ws://127.0.0.1:4317${wsPath}`,
    createSocket: () => ({
      readyState: 1,
      send: () => undefined,
      close: () => {
        inflightClosed = true;
      },
      addEventListener: () => undefined,
    }),
  });
  const abortedPendingOpen = abortClient.openStream('community.abort', 'proj-1', 'm', null, {
    onChunk: () => undefined,
  });
  await new Promise((r) => setTimeout(r, 10));
  abortClient.closePlugin('community.abort');
  await assert.rejects(() => abortedPendingOpen, /取消建立流式连接/u);
  assert.equal(inflightClosed, true, 'closePlugin must immediately close in-flight socket');

  // 4. HostToastStore dismissByPlugin keepErrors filters activeDetail by tone
  const toastStore = new HostToastStore();
  toastStore.openDetail({
    message: 'Info detail',
    detail: 'details',
    tone: 'info',
    sourcePluginId: 'community.toast',
  });
  toastStore.dismissByPlugin('community.toast', { keepErrors: true });
  assert.equal(
    toastStore.getActiveDetail(),
    null,
    'Info detail modal should dismiss under keepErrors',
  );

  toastStore.openDetail({
    message: 'Error detail',
    detail: 'stack',
    tone: 'error',
    sourcePluginId: 'community.toast',
  });
  toastStore.dismissByPlugin('community.toast', { keepErrors: true });
  assert.equal(
    toastStore.getActiveDetail()?.message,
    'Error detail',
    'Error detail modal should survive keepErrors',
  );
});

test('M4 hardening: examples/plugins/code-explorer-ide/dist/client/index.mjs activates cleanly against frozen AtelierHostSDK and passes contract props', async () => {
  const clientEntry = [
    '..',
    '..',
    '..',
    '..',
    '..',
    'examples',
    'plugins',
    'code-explorer-ide',
    'dist',
    'client',
    'index.mjs',
  ].join('/');
  const clientMod = (await import(clientEntry)) as {
    activate: (sdk: unknown) => void;
    deactivate?: () => void;
  };
  const digest = 'c'.repeat(64);
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    importModule: async () => clientMod as never,
    onRequestReload: () => undefined,
  });

  const plugin = {
    id: 'community.code-explorer-ide',
    manifest: {
      id: 'community.code-explorer-ide',
      name: 'Code Explorer IDE',
      description: 'Reference IDE plugin',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'folder-git-2' as const,
      defaultEnabled: true,
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      serverEntry: 'worker/index.mjs',
      permissions: ['backend-worker' as const, 'workspace-fs:read' as const, 'git:read' as const],
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/code-explorer-ide' },
    packageDigest: digest,
    grantedPermissions: [
      'backend-worker' as const,
      'workspace-fs:read' as const,
      'git:read' as const,
    ],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    assetBaseUrl: '/plugin-assets/community.code-explorer-ide/local',
    hasServerEntry: true,
  };

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin, enabled: true }],
    activeProjectId: 'proj-ide',
    isStreamingRun: false,
  });

  // Verify slots, surfaces, and commands registered without throwing (v2.1.0 IDE slots + commands)
  assert.equal(registry.getSlotItems('ide-sidebar').length, 3);
  assert.equal(registry.getSlotItems('ide-bottom-panel').length, 1);
  assert.equal(registry.getSlotItems('status-bar').length, 1);
  const commands = registry.getCommands();
  assert.ok(commands.length >= 3);
  const openDiffCmd = commands.find((c) => c.id === 'open-diff');
  const openSearchCmd = commands.find((c) => c.id === 'open-search');
  const quickOpenCmd = commands.find((c) => c.id === 'quick-open');
  assert.ok(openDiffCmd);
  assert.ok(openSearchCmd);
  assert.ok(quickOpenCmd);
  assert.ok(surfaces.getDefinition(plugin.id, 'workspace-search'));

  // Verify open-search command focuses the registered ide-sidebar workspace-search slot via sdk.ui.focusSlot
  workbenchNavigationStore.setSidebarOpen(false);
  workbenchNavigationStore.setActiveSidebarKey(null);
  await openSearchCmd.run();
  const navSnapshot = workbenchNavigationStore.getSnapshot();
  assert.equal(navSnapshot.sidebarOpen, true);
  assert.equal(navSnapshot.activeSidebarKey, buildSlotItemKey(plugin.id, 'workspace-search'));
  assert.equal(surfaces.getSnapshot().tabs.length, 0);

  // Verify CodeViewerSurface reads { resourceKey, params } and renders CodeViewer with filePath
  const codeSurface = surfaces.getDefinition(plugin.id, 'code-viewer');
  assert.ok(codeSurface);
  const ReactMod = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const html = renderToStaticMarkup(
    ReactMod.createElement(codeSurface.render as React.ComponentType<any>, {
      pluginId: plugin.id,
      surfaceId: 'code-viewer',
      resourceKey: 'src/app.ts',
      title: 'app.ts',
      params: { path: 'src/app.ts' },
      projectId: 'proj-ide',
      refreshSeq: 0,
      close: () => undefined,
    }),
  );
  assert.ok(
    html.includes('ce-surface--editor') && html.includes('community.code-explorer-ide'),
    `Expected CodeViewer surface markup, got: ${html}`,
  );

  await loader.disposeAll();
  assert.equal(registry.getSlotItems('ide-sidebar').length, 0);
  assert.equal(surfaces.getSnapshot().tabs.length, 0);
});

test('PluginLayoutStore manages unified drawer visibility, clamped height, maximize, and sidebar collapse', () => {
  const store = new PluginLayoutStore();
  const initial = store.getSnapshot();
  assert.equal(initial.bottomDrawerOpen, false);
  assert.equal(initial.bottomDockMaximized, false);
  assert.equal(initial.bottomDockHeightPx, 320);

  store.openBottomDrawer('community.task-runner:task-drawer');
  assert.equal(store.getSnapshot().bottomDrawerOpen, true);
  assert.equal(store.getSnapshot().activeDrawerKey, 'community.task-runner:task-drawer');

  store.setBottomDockHeight(9999);
  assert.equal(store.getSnapshot().bottomDockHeightPx, 720);
  store.setBottomDockHeight(50);
  assert.equal(store.getSnapshot().bottomDockHeightPx, 180);

  store.toggleBottomDockMaximized();
  assert.equal(store.getSnapshot().bottomDockMaximized, true);
  store.closeBottomDrawer();
  assert.equal(store.getSnapshot().bottomDrawerOpen, false);
  assert.equal(store.getSnapshot().bottomDockMaximized, false);

  store.toggleSidebarSection('community.agent-guard:guard-sidebar');
  assert.equal(
    store.getSnapshot().collapsedSidebarSections['community.agent-guard:guard-sidebar'],
    true,
  );
  store.toggleSidebarSection('community.agent-guard:guard-sidebar');
  assert.equal(
    store.getSnapshot().collapsedSidebarSections['community.agent-guard:guard-sidebar'],
    false,
  );
});

test('HOST_UI_COMPONENTS exposes all frozen Atelier UI primitives', () => {
  assert.equal(Object.isFrozen(HOST_UI_COMPONENTS), true);
  assert.equal(typeof HOST_UI_COMPONENTS.DiffBlock, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.CodeViewer, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.CodeEditor, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.SchemaViewer, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.FilePreview, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.LogStreamViewer, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Button, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Badge, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Input, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Switch, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Checkbox, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Textarea, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.Tooltip, 'function');
  assert.equal(typeof HOST_UI_COMPONENTS.SplitPane, 'function');
});

test('PluginLayoutStore supports 3-zone docking, side width clamping, cycling, and drag commit/cancel', () => {
  const store = new PluginLayoutStore();
  assert.equal(store.getSnapshot().dockPosition, 'bottom');
  assert.equal(store.getSnapshot().sideDockWidthPx, 440);
  assert.equal(store.getSnapshot().dragState, null);

  store.cycleDockPosition();
  assert.equal(store.getSnapshot().dockPosition, 'right');
  store.cycleDockPosition();
  assert.equal(store.getSnapshot().dockPosition, 'left');
  store.cycleDockPosition();
  assert.equal(store.getSnapshot().dockPosition, 'bottom');

  store.setSideDockWidth(1200);
  assert.equal(store.getSnapshot().sideDockWidthPx, 760);
  store.setSideDockWidth(120);
  assert.equal(store.getSnapshot().sideDockWidthPx, 320);

  store.startDockDrag({ label: 'Git Inspector', clientX: 900, clientY: 300, target: 'right' });
  assert.equal(store.getSnapshot().dragState?.target, 'right');
  store.updateDockDrag({ clientX: 120, clientY: 320, target: 'left' });
  assert.equal(store.getSnapshot().dragState?.target, 'left');
  store.commitDockDrag();
  assert.equal(store.getSnapshot().dragState, null);
  assert.equal(store.getSnapshot().dockPosition, 'left');

  store.startDockDrag({ label: 'Task Runner', clientX: 500, clientY: 650, target: 'bottom' });
  store.cancelDockDrag();
  assert.equal(store.getSnapshot().dragState, null);
  assert.equal(store.getSnapshot().dockPosition, 'left');
});

test('resolveDockDropZone maps stage coordinates to left, right, bottom, or neutral center', () => {
  const stage = { left: 100, top: 50, width: 1000, height: 800 };
  assert.equal(resolveDockDropZone(stage, 200, 300), 'left');
  assert.equal(resolveDockDropZone(stage, 950, 300), 'right');
  assert.equal(resolveDockDropZone(stage, 600, 720), 'bottom');
  assert.equal(resolveDockDropZone(stage, 600, 300), null);
  assert.equal(resolveDockDropZone(stage, 10, 300), null);
});

test('sanitizeWorkbenchTerminalCommand rejects empty, multiline, NUL, and oversized commands', () => {
  assert.equal(sanitizeWorkbenchTerminalCommand('  npm run test  '), 'npm run test');
  assert.equal(sanitizeWorkbenchTerminalCommand('   '), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo hi\nrm -rf /'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo hi\rls'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('echo \0'), null);
  assert.equal(sanitizeWorkbenchTerminalCommand('a'.repeat(5000)), null);
});

test('WorkbenchTerminalRunBus queues, dispatches by session/project, and honors AbortSignal', async () => {
  const bus = new WorkbenchTerminalRunBus();
  let notified = 0;
  const unsub = bus.subscribe(() => {
    notified += 1;
  });

  const promise = bus.enqueue({
    requestId: 'req-1',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm test', title: 'test' },
  });
  assert.equal(notified, 1);
  assert.equal(bus.hasPendingForSession('sess-1', 'proj-1'), true);
  assert.equal(bus.takeNextForSession('sess-2', 'proj-1'), null);

  const taken = bus.takeNextForSession('sess-1', 'proj-1');
  assert.ok(taken);
  assert.equal(taken.request.command, 'npm test');
  taken.resolve({ ok: true, data: { terminalId: 'term-1', reused: false } });
  const result = await promise;
  assert.deepEqual(result, { ok: true, data: { terminalId: 'term-1', reused: false } });

  const controller = new AbortController();
  const abortedPromise = bus.enqueue({
    requestId: 'req-2',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm run build' },
    signal: controller.signal,
  });
  controller.abort();
  const abortedResult = await abortedPromise;
  assert.deepEqual(abortedResult, { ok: false, reason: 'aborted' });
  assert.equal(bus.hasPendingForSession('sess-1', 'proj-1'), false);
  unsub();
});

test('WorkbenchTerminalRunBus timeout aborts in-flight consumer signal', async () => {
  const bus = new WorkbenchTerminalRunBus();
  const promise = bus.enqueue({
    requestId: 'req-timeout',
    pluginId: 'community.task-runner',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    request: { command: 'npm test' },
    timeoutMs: 15,
  });
  const taken = bus.takeNextForSession('sess-1', 'proj-1');
  assert.ok(taken);
  assert.equal(taken.signal.aborted, false);
  const result = await promise;
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'timeout');
  assert.equal(taken.signal.aborted, true);
});

test('findReusablePluginTerminal isolates user tabs, cross-plugin tabs, exited tabs, and cwdRelative', () => {
  const makeRec = (overrides: Record<string, unknown>) =>
    ({
      runtimeId: '11111111-1111-4111-8111-111111111111',
      terminalId: '22222222-2222-4222-8222-222222222222',
      sessionId: '33333333-3333-4333-8333-333333333333',
      projectId: '44444444-4444-4444-8444-444444444444',
      workspaceId: null,
      initialCwd: '/repo',
      shellName: 'bash',
      cols: 80,
      rows: 24,
      state: 'running',
      createdAt: '2026-12-18T00:00:00.000Z',
      exitCode: null,
      exitSignal: null,
      ...overrides,
    }) as any;

  const userTab = makeRec({ terminalId: 't-user', title: 'dev' });
  const otherPluginTab = makeRec({
    terminalId: 't-other',
    title: 'dev',
    ownerPluginId: 'other.plugin',
  });
  const exitedTab = makeRec({
    terminalId: 't-exited',
    title: 'dev',
    ownerPluginId: 'p.a',
    state: 'exited',
  });
  const activeTab = makeRec({
    terminalId: 't-active',
    title: 'dev',
    ownerPluginId: 'p.a',
    state: 'running',
  });

  assert.equal(
    findReusablePluginTerminal([userTab, otherPluginTab, exitedTab], 'p.a', 'dev'),
    undefined,
  );
  assert.equal(
    findReusablePluginTerminal([userTab, otherPluginTab, exitedTab, activeTab], 'p.a', 'dev')
      ?.terminalId,
    't-active',
  );
  assert.equal(findReusablePluginTerminal([activeTab], 'p.a', 'dev', 'packages/sub'), undefined);
});

test('TrustedHostPluginLoader workbench API enforces frozen surface, terminal permission, and unload abort', async () => {
  const capturedSdks: Record<string, any> = {};
  let inFlightSignal: AbortSignal | undefined;
  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal: async (_pluginId, _req, signal) => {
      inFlightSignal = signal;
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve({ ok: false, reason: 'aborted' }), {
          once: true,
        });
      });
    },
  });

  const loader = new TrustedHostPluginLoader({
    onRequestReload: () => {},
    importModule: async () => ({
      activate(sdk: any) {
        capturedSdks[sdk.pluginId] = sdk;
      },
    }),
  });

  const makeEntry = (id: string, perms: string[]) =>
    ({
      id,
      manifest: {
        id,
        name: id,
        description: 'Test trusted plugin',
        version: '1.0.0',
        apiVersion: 1 as const,
        trustLevel: 'trusted-host' as const,
        icon: 'puzzle' as const,
        defaultEnabled: true,
        permissions: perms,
        uiEntry: 'ui/index.html',
        uiBundle: 'dist/client/index.mjs',
        contributes: {},
      },
      source: { kind: 'local' as const, path: `/tmp/${id}` },
      packageDigest: 'a'.repeat(64),
      grantedPermissions: perms,
      trustLevel: 'trusted-host' as const,
      trustedApprovedAt: '2026-12-18T00:00:00Z',
      trustedApprovedDigest: 'a'.repeat(64),
      installedAt: '2026-12-18T00:00:00Z',
      updatedAt: '2026-12-18T00:00:00Z',
      assetBaseUrl: `/plugin-assets/${id}/local`,
      hasServerEntry: false,
    }) as any;

  try {
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [
        { plugin: makeEntry('community.no-perm', []), enabled: true },
        { plugin: makeEntry('community.with-perm', ['terminal']), enabled: true },
      ],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    const noPermSdk = capturedSdks['community.no-perm'];
    const withPermSdk = capturedSdks['community.with-perm'];
    assert.ok(Object.isFrozen(noPermSdk.workbench));
    assert.ok(Object.isFrozen(noPermSdk.workbench.terminal));
    assert.equal(noPermSdk.workbench.terminal.isAvailable(), false);
    assert.equal(withPermSdk.workbench.terminal.isAvailable(), true);

    const denied = await noPermSdk.workbench.terminal.runInTab({ command: 'echo hi' });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.reason, 'permission-denied');

    const pendingRun = withPermSdk.workbench.terminal.runInTab({ command: 'npm run dev' });
    assert.ok(inFlightSignal);
    assert.equal(inFlightSignal.aborted, false);

    // Unload plugin -> aborts in-flight runInTab and marks SDK inert
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    assert.equal(inFlightSignal.aborted, true);
    const abortedRun = await pendingRun;
    assert.deepEqual(abortedRun, { ok: false, reason: 'aborted' });
    assert.deepEqual(await withPermSdk.workbench.openPanel('atelier.terminal'), {
      ok: false,
      reason: 'aborted',
    });
  } finally {
    await loader.disposeAll();
    unregister();
  }
});

test('PluginSurfaceRegistry requestOpenSurface queues cold-start opens until registerSurface and clears on unregisterPlugin', () => {
  const surfaces = new PluginSurfaceRegistry();

  // Clicking rail icon before uiBundle activates queues the open without throwing
  const queued = surfaces.requestOpenSurface('community.api-studio', {
    surfaceId: 'api-studio',
    resourceKey: 'api-studio',
    title: 'API Studio',
  });
  assert.equal(queued, null);
  assert.equal(surfaces.getTabCount(), 0);

  // Once plugin activates and registers its surface, the pending open materializes immediately
  surfaces.registerSurface('community.api-studio', {
    id: 'api-studio',
    title: 'API Studio',
    singleton: true,
    render: () => null,
  });
  assert.equal(surfaces.getTabCount(), 1);
  assert.equal(
    surfaces.getSnapshot().activeTabKey,
    buildSurfaceTabKey('community.api-studio', 'api-studio', 'singleton'),
  );

  // Unregistering before activation discards any pending open
  surfaces.requestOpenSurface('community.other', {
    surfaceId: 'panel',
    resourceKey: 'panel',
    title: 'Other',
  });
  surfaces.unregisterPlugin('community.other');
  surfaces.registerSurface('community.other', {
    id: 'panel',
    title: 'Other',
    singleton: true,
    render: () => null,
  });
  assert.equal(surfaces.getTabCount(), 1);
});

test('TrustedPluginContributionRegistry snapshot and subscribe methods stay bound when detached for useSyncExternalStore', () => {
  const registry = new TrustedPluginContributionRegistry();
  const {
    subscribe,
    subscribeSlots,
    subscribeCommands,
    subscribeActiveProject,
    getVersion,
    getActiveProjectId,
    getSlotItems,
    getCommands,
  } = registry;

  assert.equal(getVersion(), 0);
  assert.equal(getActiveProjectId(), null);
  assert.equal(getCommands().length, 0);
  assert.equal(getSlotItems('status-bar').length, 0);

  let commandEvents = 0;
  let slotEvents = 0;
  let projectEvents = 0;
  let allEvents = 0;
  const unsubCommands = subscribeCommands(() => {
    commandEvents += 1;
  });
  const unsubSlots = subscribeSlots(() => {
    slotEvents += 1;
  });
  const unsubProject = subscribeActiveProject(() => {
    projectEvents += 1;
  });
  const unsubAll = subscribe(() => {
    allEvents += 1;
  });

  const disposeCmd = registry.registerCommand('community.demo', {
    id: 'run',
    title: 'Run Demo',
    run: () => undefined,
  });
  const snap1 = getCommands();
  assert.equal(snap1.length, 1);
  assert.equal(snap1[0]?.id, 'run');
  assert.equal(getCommands(), snap1);
  assert.equal(commandEvents, 1);
  assert.equal(allEvents, 1);

  const disposeSlot = registry.registerSlot('community.demo', {
    slot: 'status-bar',
    id: 'badge',
    render: () => null,
  });
  const slotSnap1 = getSlotItems('status-bar');
  assert.equal(slotSnap1.length, 1);
  assert.equal(getSlotItems('status-bar'), slotSnap1);
  assert.equal(slotEvents, 1);

  registry.setActiveProjectId('proj-1');
  assert.equal(getActiveProjectId(), 'proj-1');
  assert.equal(projectEvents, 1);
  assert.equal(getVersion(), 3);

  disposeCmd();
  disposeSlot();
  assert.equal(getCommands().length, 0);
  assert.equal(getSlotItems('status-bar').length, 0);

  unsubCommands();
  unsubSlots();
  unsubProject();
  unsubAll();
});

test('trusted-host surface with placement="route" derives a dedicated /plugins/$pluginId route and routes openSurface without docking', async () => {
  const digest = 'a'.repeat(64);
  const installed: InstalledExternalPlugin = {
    id: 'community.route-studio',
    source: { kind: 'local', path: '/tmp/route-studio' },
    installedAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    trustLevel: 'trusted-host',
    packageDigest: digest,
    trustedApprovedAt: '2026-12-19T00:00:00.000Z',
    trustedApprovedDigest: digest,
    grantedPermissions: ['storage'],
    manifest: {
      id: 'community.route-studio',
      name: 'Route Studio',
      description: 'Dedicated route plugin.',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'webhook',
      defaultEnabled: true,
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {
        rail: { group: 'tools', order: 65, icon: 'webhook', label: 'Route Studio' },
        surfaces: [
          {
            id: 'route-studio',
            title: 'Route Studio',
            singleton: true,
            supportsSplit: false,
            placement: 'route',
          },
        ],
      },
    },
  };

  const runtimeManifest = toRuntimePluginManifest(installed);
  assert.deepEqual(runtimeManifest.contributes.views, [
    { id: 'community.route-studio', path: '/plugins/community.route-studio' },
  ]);

  const resolved = resolveWorkbenchPlugins({
    preferences: { version: 1, global: {}, byProject: {}, allowTrustedHostPlugins: true },
    installed: [installed],
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
  });
  const groups = deriveRailPluginGroups(resolved);
  const entry = groups.tools.find((item) => item.pluginId === 'community.route-studio');
  assert.ok(entry);
  assert.equal(entry.kind, 'main-view');
  assert.equal(entry.viewPath, '/plugins/community.route-studio');

  const surfaces = new PluginSurfaceRegistry();
  let defEvents = 0;
  const unsubDefs = surfaces.subscribeDefinitions(() => {
    defEvents += 1;
  });
  const routeNavigations: string[] = [];
  const unsubRoute = surfaces.onOpenRouteSurface((pluginId, req) => {
    routeNavigations.push(`${pluginId}:${req.surfaceId}`);
  });

  const registry = new TrustedPluginContributionRegistry();
  const toastStore = new HostToastStore();
  let capturedSdk: AtelierHostSDK | null = null;
  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    toastStore,
    importModule: async () => ({
      activate: (sdk) => {
        capturedSdk = sdk;
        return sdk.ui.registerSurface({
          id: 'route-studio',
          title: 'Route Studio',
          singleton: true,
          render: () => null,
        });
      },
    }),
  });

  await loader.sync({
    allowTrustedHostPlugins: true,
    targets: [{ plugin: installed, enabled: true, enabledInAnyScope: true }],
    activeProjectId: 'proj-1',
    isStreamingRun: false,
  });
  assert.ok(capturedSdk);
  assert.equal(defEvents, 1);
  assert.ok(surfaces.getDefinition('community.route-studio', 'route-studio'));

  const key = (capturedSdk as AtelierHostSDK).ui.openSurface({
    surfaceId: 'route-studio',
    title: 'Route Studio',
  });
  assert.equal(key, 'community.route-studio::route-studio::route');
  assert.deepEqual(routeNavigations, ['community.route-studio:route-studio']);
  assert.equal(surfaces.getTabCount(), 0);

  await loader.disposeAll();
  assert.equal(surfaces.getDefinition('community.route-studio', 'route-studio'), undefined);
  assert.ok(defEvents >= 2);
  unsubDefs();
  unsubRoute();
});

test('project-switch regression: TrustedHostPluginLoader.setActiveProjectId updates active project synchronously before sync()', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const toasts = new HostToastStore();
  let capturedContext: { getActiveProjectId(): string | null } | null = null;
  const digest = 'a'.repeat(64);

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

  const plugin = {
    id: 'community.sync-proj-test',
    manifest: {
      id: 'community.sync-proj-test',
      name: 'Sync Proj Test',
      description: 'Tests synchronous activeProjectId sync',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'folder-git-2' as const,
      defaultEnabled: true,
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      permissions: [],
      contributes: {},
    },
    source: { kind: 'local' as const, path: '/tmp/sync-proj-test' },
    packageDigest: digest,
    grantedPermissions: [],
    trustLevel: 'trusted-host' as const,
    trustedApprovedAt: '2026-12-22T00:00:00Z',
    trustedApprovedDigest: digest,
    installedAt: '2026-12-22T00:00:00Z',
    updatedAt: '2026-12-22T00:00:00Z',
    assetBaseUrl: '/plugin-assets/community.sync-proj-test/local',
    hasServerEntry: false,
  };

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
