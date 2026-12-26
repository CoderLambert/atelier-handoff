/**
 * @file 验证 Phase 1 宿主工作台槽位混用底座的契约、状态生命周期、跨插件总线与静态守卫。
 * @implementation 覆盖 shared schema、CrossPluginBus 降级语义、atelier.terminal 内置适配器、WorkbenchNavigationStore 导航栈与热卸载回退、Surface hostGroup 分组，以及 CSS 类名/Token/表单控件静态守卫。
 * @updated 2026-12-26T04:19:00-08:00
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readResolvedCss } from '@/test-utils/read-resolved-css';
import { describe, it } from 'node:test';
import {
  allBuiltinPluginManifests,
  externalSlotSchema,
  externalSurfaceSchema,
  pluginIconNames,
  pluginSlotIds,
  pluginSurfaceHostGroups,
} from '@shared/plugins';
import { resources } from '@shared/i18n';
import {
  CrossPluginBus,
  PluginCommandUnavailableError,
  parseQualifiedPluginId,
} from '../host-sdk/cross-plugin-bus';
import { TrustedPluginContributionRegistry } from '../host-sdk/slot-registry';
import {
  disambiguateSurfaceTabs,
  PluginSurfaceRegistry,
  type PluginSurfaceTab,
} from '../surfaces/surface-store';
import {
  builtinPluginAdapters,
  resolveWorkbenchPlugins,
  syncBuiltinPluginSlots,
} from '../registry';
import {
  buildSlotItemKey,
  resolveActiveSlotKey,
  WorkbenchNavigationStore,
} from './workbench-navigation-store';
import { matchWorkbenchShortcut } from './use-workbench-keymap';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');

describe('Phase 1 shared plugin slot & surface contracts', () => {
  it('exposes the 4 new workbench host slots, icons, and ide-main hostGroup', () => {
    for (const slot of [
      'session-topbar',
      'ide-header-actions',
      'ide-sidebar',
      'ide-main',
      'ide-bottom-panel',
    ] as const) {
      assert.ok(pluginSlotIds.includes(slot), `missing slot ${slot}`);
    }
    for (const icon of ['code-2', 'search', 'git-branch', 'panel-bottom'] as const) {
      assert.ok(pluginIconNames.includes(icon), `missing icon ${icon}`);
    }
    assert.ok(pluginSurfaceHostGroups.includes('ide-main'));
  });

  it('validates extended slot metadata and surface hostGroup schemas', () => {
    const sidebarSlot = externalSlotSchema.safeParse({
      id: 'explorer',
      slot: 'ide-sidebar',
      label: 'Files',
      icon: 'code-2',
      order: 10,
      keepAlive: true,
      projectScoped: true,
    });
    assert.equal(sidebarSlot.success, true);

    const bottomSlot = externalSlotSchema.safeParse({
      id: 'problems',
      slot: 'ide-bottom-panel',
      label: 'Problems',
      icon: 'panel-bottom',
      order: 10,
      keepAlive: false,
    });
    assert.equal(bottomSlot.success, true);

    const topbarSlot = externalSlotSchema.safeParse({
      id: 'entry',
      slot: 'session-topbar',
      label: 'Workbench',
      icon: 'code-2',
      order: 10,
    });
    assert.equal(topbarSlot.success, true);

    const headerActionsSlot = externalSlotSchema.safeParse({
      id: 'quick-open',
      slot: 'ide-header-actions',
      title: 'Quick Open',
      order: 10,
    });
    assert.equal(headerActionsSlot.success, true);

    const ideSurface = externalSurfaceSchema.safeParse({
      id: 'editor',
      title: 'Editor',
      icon: 'code-2',
      hostGroup: 'ide-main',
    });
    assert.equal(ideSurface.success, true);

    const invalidHostGroup = externalSurfaceSchema.safeParse({
      id: 'editor',
      title: 'Editor',
      hostGroup: 'unknown-group',
    });
    assert.equal(invalidHostGroup.success, false);
  });
});

describe('CrossPluginBus cross-plugin read-only command & event bridge', () => {
  it('validates qualified plugin ids', () => {
    assert.deepEqual(parseQualifiedPluginId('atelier.git:openDiff'), {
      pluginId: 'atelier.git',
      localId: 'openDiff',
    });
    assert.equal(parseQualifiedPluginId('no-colon'), null);
    assert.equal(parseQualifiedPluginId(':missing-plugin'), null);
    assert.equal(parseQualifiedPluginId('missing-local:'), null);
    assert.equal(parseQualifiedPluginId('a:b:c'), null);
  });

  it('executes commands across plugins, supports lazy activation, and degrades to unavailable', async () => {
    const registry = new TrustedPluginContributionRegistry();
    const bus = new CrossPluginBus();
    const dispose = registry.registerCommand('plugin.alpha', {
      id: 'getCount',
      title: 'Get Count',
      run: (args) => {
        const base = typeof args === 'number' ? args : 0;
        return base + 42;
      },
    });

    assert.equal(bus.isCommandAvailable('plugin.alpha:getCount', { registry }), true);
    assert.deepEqual(
      bus.listAvailableCommands({ registry }).map((c) => c.qualifiedId),
      ['plugin.alpha:getCount'],
    );

    const ok = await bus.executeCommand<number>('plugin.alpha:getCount', 8, { registry });
    assert.deepEqual(ok, { ok: true, data: 50 });

    // Lazy activation path when command is not yet registered.
    let activatedEvents: string[] = [];
    const lazyResult = await bus.executeCommand<string>('plugin.lazy:ping', 'hi', {
      registry,
      activateByEvent: async (event, pluginId) => {
        activatedEvents.push(`${pluginId}|${event}`);
        registry.registerCommand('plugin.lazy', {
          id: 'ping',
          title: 'Ping',
          run: (arg) => `pong:${String(arg)}`,
        });
        return true;
      },
    });
    assert.deepEqual(activatedEvents, ['plugin.lazy|onCommand:ping']);
    assert.deepEqual(lazyResult, { ok: true, data: 'pong:hi' });

    // Missing plugin/command deterministically degrades to unavailable.
    const missing = await bus.executeCommand('plugin.beta:missing', undefined, { registry });
    assert.deepEqual(missing, { ok: false, reason: 'unavailable' });

    // Invalid id returns invalid-id.
    const invalid = await bus.executeCommand('invalid-command-id', undefined, { registry });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.reason, 'invalid-id');
    }

    // Throwing handler is isolated and returns execution-error.
    registry.registerCommand('plugin.alpha', {
      id: 'boom',
      title: 'Boom',
      run: () => {
        throw new Error('simulated failure');
      },
    });
    const failed = await bus.executeCommand('plugin.alpha:boom', undefined, { registry });
    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.reason, 'execution-error');
      assert.match(failed.message ?? '', /simulated failure/);
    }

    // After disposal, command degrades back to unavailable.
    dispose();
    assert.equal(bus.isCommandAvailable('plugin.alpha:getCount', { registry }), false);
    assert.deepEqual(await bus.executeCommand('plugin.alpha:getCount', undefined, { registry }), {
      ok: false,
      reason: 'unavailable',
    });
  });

  it('isolates event subscriber errors and cleans up on unsubscribe', () => {
    const bus = new CrossPluginBus();
    const received: Array<{ payload: unknown; sourcePluginId: string }> = [];
    const unsub1 = bus.onEvent('plugin.alpha:changed', () => {
      throw new Error('listener error');
    });
    const unsub2 = bus.onEvent('plugin.alpha:changed', (payload, meta) => {
      received.push({ payload, sourcePluginId: meta.sourcePluginId });
    });

    bus.emitEvent('plugin.alpha', 'changed', { count: 3 });
    assert.deepEqual(received, [{ payload: { count: 3 }, sourcePluginId: 'plugin.alpha' }]);

    unsub1();
    unsub2();
    bus.emitEvent('plugin.alpha', 'changed', { count: 4 });
    assert.equal(received.length, 1);
  });
});

describe('builtinPluginAdapters (atelier.terminal) & syncBuiltinPluginSlots', () => {
  it('bridges atelier.terminal into ide-bottom-panel with keepAlive=true when PTY is supported', () => {
    assert.ok(builtinPluginAdapters['atelier.terminal']);
    const slotRegistry = new TrustedPluginContributionRegistry();
    const env = {
      isDesktopHost: true,
      supportsPtyTerminal: true,
      supportsNativeBrowser: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    };
    const plugins = resolveWorkbenchPlugins({
      preferences: { version: 1, global: {}, byProject: {} },
      environment: env,
      installed: [],
    });
    assert.ok(allBuiltinPluginManifests.some((m) => m.id === 'atelier.terminal'));

    const cleanup = syncBuiltinPluginSlots({
      plugins,
      environment: env,
      registry: slotRegistry,
      terminalTabLabel: 'Terminal',
    });

    const items = slotRegistry.getSlotItems('ide-bottom-panel');
    assert.equal(items.length, 1);
    assert.equal(items[0]?.pluginId, 'atelier.terminal');
    assert.equal(items[0]?.id, 'terminal');
    assert.equal(items[0]?.keepAlive, true);
    assert.equal(items[0]?.projectScoped, true);
    assert.equal(items[0]?.icon, 'terminal-square');
    assert.equal(items[0]?.order, 30);

    cleanup();
    assert.equal(slotRegistry.getSlotItems('ide-bottom-panel').length, 0);
  });

  it('skips atelier.terminal registration when supportsPtyTerminal is false or plugin disabled', () => {
    const slotRegistry = new TrustedPluginContributionRegistry();
    const noPtyEnv = {
      isDesktopHost: false,
      supportsPtyTerminal: false,
      supportsNativeBrowser: false,
      supportsLocalGit: false,
      supportsSideChat: false,
    };
    const plugins = resolveWorkbenchPlugins({
      preferences: { version: 1, global: {}, byProject: {} },
      environment: noPtyEnv,
      installed: [],
    });
    const cleanup = syncBuiltinPluginSlots({
      plugins,
      environment: noPtyEnv,
      registry: slotRegistry,
      terminalTabLabel: 'Terminal',
    });
    assert.equal(slotRegistry.getSlotItems('ide-bottom-panel').length, 0);
    cleanup();
  });
});

describe('WorkbenchNavigationStore & keymap', () => {
  it('preserves origin session on lossless switch and tracks background AI status dot', () => {
    const store = new WorkbenchNavigationStore({ persist: false });
    assert.equal(store.getSnapshot().mode, 'chat');

    const origin = {
      sessionId: 'sess-1',
      projectId: 'proj-1',
      sessionTitle: 'Refactor auth middleware',
      returnPath: '/sessions/sess-1',
    };
    store.enterWorkbench(origin);
    assert.equal(store.getSnapshot().mode, 'workbench');
    assert.equal(store.getSnapshot().hasMountedWorkbench, true);
    assert.equal(store.getSnapshot().originContext?.sessionTitle, 'Refactor auth middleware');

    store.syncOriginSessionStatus(true);
    assert.equal(store.getSnapshot().backgroundAiState, 'streaming');

    store.syncOriginSessionStatus(false);
    assert.equal(store.getSnapshot().backgroundAiState, 'ready');

    store.returnToChat();
    assert.equal(store.getSnapshot().mode, 'chat');
    assert.equal(store.getSnapshot().backgroundAiState, 'idle');

    assert.equal(store.toggleWorkbench(origin), 'workbench');
    assert.equal(store.toggleWorkbench(origin), 'chat');
  });

  it('clamps sidebar and bottom panel dimensions and resolves hot-unload fallbacks deterministically', () => {
    const store = new WorkbenchNavigationStore({ persist: false });
    store.setSidebarWidth(50);
    assert.equal(store.getSnapshot().sidebarWidthPx, 200);
    store.setSidebarWidth(999);
    assert.equal(store.getSnapshot().sidebarWidthPx, 380);

    store.setBottomPanelHeight(40);
    assert.equal(store.getSnapshot().bottomPanelHeightPx, 140);
    store.setBottomPanelHeight(999);
    assert.equal(store.getSnapshot().bottomPanelHeightPx, 520);

    const items = [
      { pluginId: 'p1', id: 'files' },
      { pluginId: 'p2', id: 'search' },
    ];
    assert.equal(resolveActiveSlotKey(items, buildSlotItemKey('p2', 'search')), 'p2:search');
    assert.equal(resolveActiveSlotKey(items, 'unloaded:panel'), 'p1:files');
    assert.equal(resolveActiveSlotKey([], 'p1:files'), null);
  });

  it('matches Alt+\\ globally and Cmd/Ctrl+B, Ctrl+` only inside workbench', () => {
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backslash',
          key: '\\',
          altKey: true,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
        },
        'chat',
      ),
      'toggle-workbench',
    );

    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backslash',
          key: '\\',
          altKey: true,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          repeat: true,
          isComposing: false,
        },
        'chat',
      ),
      null,
    );

    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
        },
        'chat',
      ),
      null,
    );

    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
        },
        'workbench',
      ),
      'toggle-sidebar',
    );

    // Inside terminal, Ctrl+B must pass through to tmux/herdr/vim/readline, while Cmd+B still toggles sidebar
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
          inTerminal: true,
        },
        'workbench',
      ),
      null,
    );
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: false,
          ctrlKey: false,
          metaKey: true,
          shiftKey: false,
          repeat: false,
          isComposing: false,
          inTerminal: true,
        },
        'workbench',
      ),
      'toggle-sidebar',
    );
    // In terminal fullscreen mode, all workbench shortcuts pass straight through to the terminal
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backslash',
          key: '\\',
          altKey: true,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
          inTerminalFullscreen: true,
        },
        'workbench',
      ),
      null,
    );
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: false,
          ctrlKey: false,
          metaKey: true,
          shiftKey: false,
          repeat: false,
          isComposing: false,
          inTerminalFullscreen: true,
        },
        'workbench',
      ),
      null,
    );

    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backquote',
          key: '`',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
        },
        'workbench',
      ),
      'toggle-bottom-panel',
    );

    // Ctrl+` symmetrically toggles terminal in Agent chat mode too
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backquote',
          key: '`',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
        },
        'chat',
      ),
      'toggle-bottom-panel',
    );

    // Ctrl+` is bypassed during terminal immersion fullscreen
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'Backquote',
          key: '`',
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
          repeat: false,
          isComposing: false,
          inTerminalFullscreen: true,
        },
        'chat',
      ),
      null,
    );
  });
});

describe('PluginSurfaceRegistry hostGroup isolation & tab disambiguation', () => {
  it('separates ide-main surfaces from dock surfaces and scopes closeAll/closeOther', () => {
    const registry = new PluginSurfaceRegistry();
    const Dummy = () => null;
    registry.registerSurface('plugin.code', {
      id: 'editor',
      title: 'Editor',
      hostGroup: 'ide-main',
      render: Dummy,
    });
    registry.registerSurface('plugin.api', {
      id: 'studio',
      title: 'API Studio',
      render: Dummy,
    });

    const ide1 = registry.openSurface('plugin.code', {
      surfaceId: 'editor',
      title: 'a.ts',
      resourceKey: 'src/a.ts',
    });
    const ide2 = registry.openSurface('plugin.code', {
      surfaceId: 'editor',
      title: 'b.ts',
      resourceKey: 'src/b.ts',
    });
    const dock1 = registry.openSurface('plugin.api', {
      surfaceId: 'studio',
      title: 'Users API',
      resourceKey: 'users',
    });

    assert.equal(registry.getHostGroupSnapshot('ide-main').tabs.length, 2);
    assert.equal(registry.getDockSnapshot().tabs.length, 1);
    assert.equal(registry.getDockSnapshot().tabs[0]?.key, dock1);

    assert.ok(ide1 && ide2);
    registry.closeOtherTabs(ide1, 'ide-main');
    assert.equal(registry.getHostGroupSnapshot('ide-main').tabs.length, 1);
    assert.equal(registry.getHostGroupSnapshot('ide-main').tabs[0]?.key, ide1);
    assert.equal(registry.getDockSnapshot().tabs.length, 1);

    registry.closeAllTabs('ide-main');
    assert.equal(registry.getHostGroupSnapshot('ide-main').tabs.length, 0);
    assert.equal(registry.getDockSnapshot().tabs.length, 1);
  });

  it('disambiguates duplicate surface tab titles using parent path hints', () => {
    const tabs: PluginSurfaceTab[] = [
      {
        key: 't1',
        pluginId: 'p',
        surfaceId: 'editor',
        resourceKey: 'frontend/src/a/index.ts',
        title: 'index.ts',
        hostGroup: 'ide-main',
        refreshSeq: 0,
      },
      {
        key: 't2',
        pluginId: 'p',
        surfaceId: 'editor',
        resourceKey: 'frontend/src/b/index.ts',
        title: 'index.ts',
        hostGroup: 'ide-main',
        refreshSeq: 0,
      },
      {
        key: 't3',
        pluginId: 'p',
        surfaceId: 'editor',
        resourceKey: 'frontend/src/c/unique.ts',
        title: 'unique.ts',
        hostGroup: 'ide-main',
        refreshSeq: 0,
      },
    ];
    const resolved = disambiguateSurfaceTabs(tabs);
    assert.equal(resolved[0]?.parentHint, 'a');
    assert.equal(resolved[1]?.parentHint, 'b');
    assert.equal(resolved[2]?.parentHint, undefined);
  });
});

describe('Static guardrail contracts for workbench UI', () => {
  it('defines every referenced wb-* CSS class in workbench-shell.css', () => {
    const cssPath = path.join(REPO_ROOT, 'frontend/src/app/plugins/workbench/workbench-shell.css');
    const css = readResolvedCss(cssPath);
    const tsxFiles = [
      'frontend/src/app/plugins/workbench/workbench-shell.tsx',
      'frontend/src/app/plugins/workbench/shell/shell-helpers.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-header.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-sidebar.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-main-area.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-main-tabs-dropdown.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-bottom-panel.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-bottom-tabs.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-agent-sidebar.tsx',
      'frontend/src/app/plugins/workbench/session-topbar-entry.tsx',
      'frontend/src/app/plugins/builtin-terminal-adapter.tsx',
    ];
    const usedClasses = new Set<string>();
    for (const rel of tsxFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      for (const match of src.matchAll(/\bwb-[a-z0-9-]+/g)) {
        usedClasses.add(match[0]);
      }
    }
    assert.ok(usedClasses.size > 15, 'expected wb-* classes to be discovered');
    for (const cls of usedClasses) {
      assert.ok(
        new RegExp(`\\.${cls}(?![a-z0-9-])`).test(css),
        `CSS class .${cls} is used in TSX but missing in workbench-shell.css`,
      );
    }
  });

  it('uses only verified host tokens in workbench-shell.css', () => {
    const hostCss = readResolvedCss(path.join(REPO_ROOT, 'frontend/src/styles.css'));
    const wbCss = readResolvedCss(
      path.join(REPO_ROOT, 'frontend/src/app/plugins/workbench/workbench-shell.css'),
    );
    const definedHostTokens = new Set(
      [...hostCss.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
    );
    const definedLocalTokens = new Set(
      [...wbCss.matchAll(/(--wb-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
    );
    for (const match of wbCss.matchAll(/var\(\s*(--[a-z0-9-]+)\s*[,)]/g)) {
      const token = match[1];
      assert.ok(token, 'expected token match');
      if (token.startsWith('--wb-')) {
        assert.ok(
          definedLocalTokens.has(token),
          `Local token ${token} is not defined in workbench-shell.css`,
        );
      } else {
        assert.ok(
          definedHostTokens.has(token),
          `Token ${token} referenced in workbench-shell.css is not defined in frontend/src/styles.css`,
        );
      }
    }
  });

  it('contains zero raw browser-native select, radio, or file inputs in workbench UI', () => {
    const dirs = [
      path.join(REPO_ROOT, 'frontend/src/app/plugins/workbench'),
      path.join(REPO_ROOT, 'frontend/src/app/plugins/workbench/shell'),
    ];
    const files = dirs.flatMap((dir) =>
      fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => path.join(dir, f)),
    );
    files.push(path.join(REPO_ROOT, 'frontend/src/app/plugins/builtin-terminal-adapter.tsx'));
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(/<select\b/.test(src), false, `raw <select> found in ${file}`);
      assert.equal(/type=["']radio["']/.test(src), false, `raw radio input found in ${file}`);
      assert.equal(/type=["']file["']/.test(src), false, `raw file input found in ${file}`);
    }
  });
});

describe('Review regression guards (deferred stub, multi-segment disambiguation, keepAlive, i18n)', () => {
  it('maps PluginCommandUnavailableError from deferred command stubs to unavailable and forwards args/return', async () => {
    const registry = new TrustedPluginContributionRegistry();
    const bus = new CrossPluginBus();
    registry.registerCommand('plugin.deferred', {
      id: 'echo',
      title: 'Echo',
      run: async (args) => ({ echoed: args }),
    });
    const ok = await bus.executeCommand<{ echoed: unknown }>(
      'plugin.deferred:echo',
      { file: 'a.ts' },
      { registry },
    );
    assert.deepEqual(ok, { ok: true, data: { echoed: { file: 'a.ts' } } });

    registry.registerCommand('plugin.deferred', {
      id: 'inactive',
      title: 'Inactive',
      run: async () => {
        throw new PluginCommandUnavailableError('not activated');
      },
    });
    const unavail = await bus.executeCommand('plugin.deferred:inactive', undefined, { registry });
    assert.deepEqual(unavail, { ok: false, reason: 'unavailable' });
  });

  it('disambiguates duplicate tabs sharing the same immediate parent directory', () => {
    const tabs: PluginSurfaceTab[] = [
      {
        key: 't1',
        pluginId: 'p',
        surfaceId: 'editor',
        resourceKey: 'packages/a/src/index.ts',
        title: 'index.ts',
        hostGroup: 'ide-main',
        refreshSeq: 0,
      },
      {
        key: 't2',
        pluginId: 'p',
        surfaceId: 'editor',
        resourceKey: 'packages/b/src/index.ts',
        title: 'index.ts',
        hostGroup: 'ide-main',
        refreshSeq: 0,
      },
    ];
    const resolved = disambiguateSurfaceTabs(tabs);
    assert.equal(resolved[0]?.parentHint, 'a/src');
    assert.equal(resolved[1]?.parentHint, 'b/src');
  });

  it('updates originContext sessionTitle live without losing workbench mode', () => {
    const store = new WorkbenchNavigationStore({ persist: false });
    store.enterWorkbench({
      sessionId: 'sess-9',
      projectId: 'proj-1',
      sessionTitle: '',
      returnPath: '/sessions/sess-9',
    });
    store.syncOriginSessionTitle('sess-other', 'Wrong title');
    assert.equal(store.getSnapshot().originContext?.sessionTitle, '');
    store.syncOriginSessionTitle('sess-9', 'Loaded session title');
    assert.equal(store.getSnapshot().originContext?.sessionTitle, 'Loaded session title');
  });

  it('preserves literal Alt+\\ in plugins i18n accessibility labels and keeps collapsible panes hidden rather than unmounted', () => {
    for (const key of [
      'workbench.shortcutToggle',
      'workbench.openButtonAria',
      'workbench.returnToChatAria',
    ] as const) {
      const zh = resources['zh-CN'].plugins[key];
      const en = resources.en.plugins[key];
      assert.ok(zh.includes('Alt+\\'), `zh ${key} missing literal Alt+\\: ${zh}`);
      assert.ok(en.includes('Alt+\\'), `en ${key} missing literal Alt+\\: ${en}`);
    }
    const shellSrc = [
      'frontend/src/app/plugins/workbench/workbench-shell.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-sidebar.tsx',
      'frontend/src/app/plugins/workbench/shell/workbench-bottom-panel.tsx',
    ]
      .map((rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'))
      .join('\n');
    assert.ok(shellSrc.includes('hidden={!navState.sidebarOpen}'));
    assert.ok(shellSrc.includes('hidden={!navState.bottomPanelOpen}'));
  });

  it('isolates dock closeAllTabs and per-scope activeTabKey between dock and ide-main', () => {
    const surfaces = new PluginSurfaceRegistry();
    surfaces.registerSurface('atelier.code-explorer', {
      id: 'editor',
      title: 'Editor',
      hostGroup: 'ide-main',
      render: () => null,
    });
    surfaces.registerSurface('atelier.api-studio', {
      id: 'runner',
      title: 'API Studio',
      render: () => null,
    });

    const mainA = surfaces.openSurface('atelier.code-explorer', {
      surfaceId: 'editor',
      resourceKey: 'src/a.ts',
      title: 'a.ts',
    });
    const mainB = surfaces.openSurface('atelier.code-explorer', {
      surfaceId: 'editor',
      resourceKey: 'src/b.ts',
      title: 'b.ts',
    });
    assert.equal(surfaces.getHostGroupSnapshot('ide-main').activeTabKey, mainB);

    const dockA = surfaces.openSurface('atelier.api-studio', {
      surfaceId: 'runner',
      resourceKey: 'req-1',
      title: 'Req 1',
    });
    const dockB = surfaces.openSurface('atelier.api-studio', {
      surfaceId: 'runner',
      resourceKey: 'req-2',
      title: 'Req 2',
    });
    assert.equal(surfaces.getDockSnapshot().activeTabKey, dockB);
    // Opening dock tabs must NOT reset ide-main activeTabKey back to mainA.
    assert.equal(surfaces.getHostGroupSnapshot('ide-main').activeTabKey, mainB);

    // Closing all dock tabs must NOT touch ide-main tabs.
    surfaces.closeAllTabs('dock');
    assert.equal(surfaces.getDockSnapshot().tabs.length, 0);
    assert.deepEqual(
      surfaces.getHostGroupSnapshot('ide-main').tabs.map((tab) => tab.key),
      [mainA, mainB],
    );
    assert.equal(surfaces.getHostGroupSnapshot('ide-main').activeTabKey, mainB);
    assert.notEqual(dockA, dockB);
  });

  it('evicts MAX_PLUGIN_SURFACE_TABS per scope without evicting other hostGroups', () => {
    const surfaces = new PluginSurfaceRegistry();
    surfaces.registerSurface('atelier.code-explorer', {
      id: 'editor',
      title: 'Editor',
      hostGroup: 'ide-main',
      render: () => null,
    });
    surfaces.registerSurface('atelier.api-studio', {
      id: 'runner',
      title: 'API Studio',
      render: () => null,
    });

    const dockKey = surfaces.openSurface('atelier.api-studio', {
      surfaceId: 'runner',
      resourceKey: 'dock-keep',
      title: 'Keep Me',
    });
    for (let i = 0; i < 18; i++) {
      surfaces.openSurface('atelier.code-explorer', {
        surfaceId: 'editor',
        resourceKey: `src/file-${i}.ts`,
        title: `file-${i}.ts`,
      });
    }
    assert.equal(surfaces.getHostGroupSnapshot('ide-main').tabs.length, 16);
    assert.deepEqual(
      surfaces.getDockSnapshot().tabs.map((tab) => tab.key),
      [dockKey],
    );
  });
});

describe('Batch P0-1 generic host sdk.ui.focusSlot contract & business-agnostic redline', () => {
  it('wires generic focusSlot in trusted-loader without introducing domain-specific concepts in frontend/src/app/plugins/', () => {
    const loaderSrc = [
      'frontend/src/app/plugins/host-sdk/trusted-loader.ts',
      'frontend/src/app/plugins/host-sdk/trusted-loader/sdk-factory.ts',
    ]
      .map((rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'))
      .join('\n');
    assert.ok(
      loaderSrc.includes('focusSlot: (slot:'),
      'trusted-loader.ts must implement sdk.ui.focusSlot',
    );
    assert.ok(
      loaderSrc.includes('setBottomPanelOpen(true)'),
      'focusSlot must open ide-bottom-panel when focused',
    );
    assert.ok(
      loaderSrc.includes('setSidebarOpen(true)'),
      'focusSlot must expand ide-sidebar when focused',
    );
    // §5.1 host business-agnostic redline: no code-explorer or problems business names hardcoded in loader
    assert.equal(loaderSrc.includes('code-explorer-ide'), false);
    assert.equal(loaderSrc.includes("'problems'"), false);
  });

  it('activates ide-bottom-panel and ide-sidebar slots cleanly via WorkbenchNavigationStore', () => {
    const store = new WorkbenchNavigationStore({ persist: false });
    store.setBottomPanelOpen(false);
    store.setSidebarOpen(false);

    store.setActiveBottomPanelKey(buildSlotItemKey('community.sample', 'panel-a'));
    store.setBottomPanelOpen(true);
    assert.equal(store.getSnapshot().bottomPanelOpen, true);
    assert.equal(store.getSnapshot().activeBottomPanelKey, 'community.sample:panel-a');

    store.setActiveSidebarKey(buildSlotItemKey('community.sample', 'sidebar-a'));
    store.setSidebarOpen(true);
    assert.equal(store.getSnapshot().sidebarOpen, true);
    assert.equal(store.getSnapshot().activeSidebarKey, 'community.sample:sidebar-a');
  });
});

describe('resolveWorkbenchProjectSwitchTarget', () => {
  it('picks the latest non-archived session for target project or falls back to draft', async () => {
    const { resolveWorkbenchProjectSwitchTarget } = await import('./workbench-host-frame');
    const sessions = [
      {
        id: 's-archived',
        projectId: 'p2',
        status: 'archived' as const,
        updatedAt: '2026-12-22T05:00:00Z',
      },
      {
        id: 's-old',
        projectId: 'p2',
        status: 'active' as const,
        updatedAt: '2026-12-22T01:00:00Z',
      },
      {
        id: 's-new',
        projectId: 'p2',
        status: 'active' as const,
        updatedAt: '2026-12-22T04:00:00Z',
      },
      { id: 's-p1', projectId: 'p1', status: 'active' as const, updatedAt: '2026-12-22T06:00:00Z' },
    ];
    assert.deepEqual(resolveWorkbenchProjectSwitchTarget('p2', sessions), {
      kind: 'session',
      sessionId: 's-new',
    });
    assert.deepEqual(resolveWorkbenchProjectSwitchTarget('p3', sessions), {
      kind: 'draft',
      projectId: 'p3',
    });
  });
});

describe('Workbench right-side Agent chat sidebar state & shortcut', () => {
  it('manages agentSidebarOpen and clamped agentSidebarWidthPx in WorkbenchNavigationStore', async () => {
    const mod = await import('./workbench-navigation-store');
    const store = new mod.WorkbenchNavigationStore({ persist: false });
    assert.equal(store.getSnapshot().agentSidebarOpen, true);
    assert.equal(store.getSnapshot().agentSidebarWidthPx, mod.DEFAULT_WORKBENCH_AGENT_WIDTH);

    store.toggleAgentSidebar();
    assert.equal(store.getSnapshot().agentSidebarOpen, false);

    store.setAgentSidebarOpen(true);
    assert.equal(store.getSnapshot().agentSidebarOpen, true);

    store.setAgentSidebarWidth(120);
    assert.equal(store.getSnapshot().agentSidebarWidthPx, mod.MIN_WORKBENCH_AGENT_WIDTH);

    store.setAgentSidebarWidth(9999);
    assert.equal(store.getSnapshot().agentSidebarWidthPx, mod.MAX_WORKBENCH_AGENT_WIDTH);

    store.setAgentSidebarWidth(460);
    assert.equal(store.getSnapshot().agentSidebarWidthPx, 460);
  });

  it('matches Cmd/Ctrl+Alt+B to toggle-agent-sidebar only in workbench mode', async () => {
    const { matchWorkbenchShortcut } = await import('./use-workbench-keymap');
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: true,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
        },
        'workbench',
      ),
      'toggle-agent-sidebar',
    );
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: true,
          ctrlKey: false,
          metaKey: true,
          shiftKey: false,
        },
        'workbench',
      ),
      'toggle-agent-sidebar',
    );
    assert.equal(
      matchWorkbenchShortcut(
        {
          code: 'KeyB',
          key: 'b',
          altKey: true,
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
        },
        'chat',
      ),
      null,
    );
  });
});
