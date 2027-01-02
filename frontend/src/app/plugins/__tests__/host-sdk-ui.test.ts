/**
 * @file 验证受信宿主插件 React 运行时桥接、UI 原语暴露、Toast 队列、Diff 解析、焦点恢复与示例插件 M4 契约激活。
 * @implementation 覆盖 installAtelierPluginReactRuntime、HOST_UI_COMPONENTS、HostToastStore、parseUnifiedDiff、shouldRestoreSurfaceFocus、SDK UI 接线与 code-explorer-ide 真实构建产物激活校验。
 * @updated 2027-01-02T00:22:00-08:00
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseUnifiedDiff } from '@components/code/diff-block';
import { HostToastStore, MAX_HOST_TOASTS } from '@components/ui/toast-store';
import { installAtelierPluginReactRuntime } from '@/app/plugins/host-sdk/runtime-bridge';
import { TrustedPluginContributionRegistry } from '@/app/plugins/host-sdk/slot-registry';
import {
  TrustedHostPluginLoader,
  type TrustedModuleImporter,
} from '@/app/plugins/host-sdk/trusted-loader';
import { HOST_UI_COMPONENTS } from '@/app/plugins/host-sdk/ui-primitives';
import { shouldRestoreSurfaceFocus } from '@/app/plugins/surfaces/plugin-surface-tabs';
import {
  buildSurfaceTabKey,
  MAX_PLUGIN_SURFACE_TABS,
  PluginSurfaceRegistry,
} from '@/app/plugins/surfaces/surface-store';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
} from '@/app/plugins/workbench/workbench-navigation-store';
import { createTrustedHostPlugin } from './host-helpers';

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
  let capturedComponents: unknown = null;
  let capturedTabKey = '';

  const plugin = createTrustedHostPlugin({
    id: 'community.m2b-ide',
    name: 'M2b IDE',
    description: 'M2b full surface & slot test plugin',
    digest: 'c'.repeat(64),
    includeAssetBaseUrl: false,
  });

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

test('M4 hardening: examples/plugins/code-explorer-ide/dist/client/index.mjs activates cleanly against frozen AtelierHostSDK and passes contract props', async () => {
  const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    '..',
    '..',
  );
  const clientEntry = pathToFileURL(
    path.join(repoRoot, 'examples', 'plugins', 'code-explorer-ide', 'dist', 'client', 'index.mjs'),
  ).href;
  const clientMod = (await import(clientEntry)) as Awaited<ReturnType<TrustedModuleImporter>>;
  const registry = new TrustedPluginContributionRegistry();
  const surfaces = new PluginSurfaceRegistry();
  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry: surfaces,
    importModule: async () => clientMod,
    onRequestReload: () => undefined,
  });

  const plugin = createTrustedHostPlugin({
    id: 'community.code-explorer-ide',
    name: 'Code Explorer IDE',
    description: 'Reference IDE plugin',
    digest: 'c'.repeat(64),
    icon: 'folder-git-2',
    serverEntry: 'worker/index.mjs',
    permissions: ['backend-worker', 'workspace-fs:read', 'git:read'],
  });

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
  const SurfaceComponent: React.FunctionComponent<Parameters<typeof codeSurface.render>[0]> = (
    props,
  ) => codeSurface.render(props) as React.ReactNode;
  const html = renderToStaticMarkup(
    ReactMod.createElement(SurfaceComponent, {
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
