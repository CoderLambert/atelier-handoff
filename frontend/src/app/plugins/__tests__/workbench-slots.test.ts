/**
 * @file 验证插件三段式左栏派生、启动路由禁用回退、快捷入口过滤、Surface/Slot 注册表与三区停靠布局状态。
 * @implementation 覆盖 deriveRailPluginGroups、resolveInitialWorkspaceRoute、deriveStaticQuickActions、PluginSurfaceRegistry、PluginLayoutStore、resolveDockDropZone、TrustedPluginContributionRegistry 与 route placement 路由派生。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPluginPreferencePatch,
  defaultPluginPreferences,
  type AtelierHostSDK,
  toRuntimePluginManifest,
} from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { deriveRailPluginGroups, resolveWorkbenchPlugins } from '@/app/plugins/registry';
import { TrustedPluginContributionRegistry } from '@/app/plugins/host-sdk/slot-registry';
import { TrustedHostPluginLoader } from '@/app/plugins/host-sdk/trusted-loader';
import { PluginLayoutStore, resolveDockDropZone } from '@/app/plugins/slots/plugin-layout-store';
import { buildSurfaceTabKey, PluginSurfaceRegistry } from '@/app/plugins/surfaces/surface-store';
import { deriveStaticQuickActions } from '@/app/quick-actions/registry';
import {
  resolveInitialWorkspaceRoute,
  settingsPaths,
  settingsSection,
} from '@/app/workspace/state';
import { createTrustedHostPlugin, DESKTOP_PLUGIN_ENV } from './host-helpers';

test('deriveRailPluginGroups builds workspace, tools, and manage sections and filters disabled plugins', () => {
  const prefs = applyPluginPreferencePatch(defaultPluginPreferences, {
    pluginId: 'atelier.browser',
    enabled: false,
  });
  const resolved = resolveWorkbenchPlugins({
    preferences: prefs,
    environment: DESKTOP_PLUGIN_ENV,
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

  const enabledResolved = resolveWorkbenchPlugins({
    preferences: { version: 1, global: {}, byProject: {} },
    installed: [installedRecord],
    activeProjectId: 'proj-1',
    environment: DESKTOP_PLUGIN_ENV,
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
    environment: DESKTOP_PLUGIN_ENV,
  });
  const disabledGroups = deriveRailPluginGroups(disabledResolved);
  assert.equal(
    disabledGroups.tools.some((item) => item.pluginId === 'community.todo-kanban'),
    false,
  );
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
  const installed = createTrustedHostPlugin({
    id: 'community.route-studio',
    name: 'Route Studio',
    description: 'Dedicated route plugin.',
    icon: 'webhook',
    permissions: ['storage'],
    installedAt: '2026-12-19T00:00:00.000Z',
    includeAssetBaseUrl: false,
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
  });

  const runtimeManifest = toRuntimePluginManifest(installed);
  assert.deepEqual(runtimeManifest.contributes.views, [
    { id: 'community.route-studio', path: '/plugins/community.route-studio' },
  ]);

  const resolved = resolveWorkbenchPlugins({
    preferences: { version: 1, global: {}, byProject: {}, allowTrustedHostPlugins: true },
    installed: [installed],
    environment: DESKTOP_PLUGIN_ENV,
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
