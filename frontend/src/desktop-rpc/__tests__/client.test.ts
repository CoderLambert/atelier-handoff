/**
 * @file 验证前端 Typed Desktop RPC 客户端、纯 Web 降级及通知域传输适配器。
 * @implementation 覆盖无宿主环境安全降级、DesktopRpcUnavailableError 抛出、新 RPC 优先调用及旧桥接兼容回退。
 * @updated 2026-12-25T18:15:00+08:00
 */
import assert from 'node:assert/strict';
import { subscribeDesktopBrowserState } from '../browser';
import { test } from 'node:test';
import { defaultDesktopUiNotifications } from '@shared/desktop/ui-notifications';
import type { DesktopRpcBridge } from '@shared/desktop-rpc/types';
import {
  callDesktopRpc,
  DesktopRpcUnavailableError,
  isDesktopRpcAvailable,
  isDesktopRpcEventsAvailable,
  subscribeDesktopRpcEvent,
  tryCallDesktopRpc,
} from '../client';
import {
  canShowDesktopSystemNotification,
  desktopUiNotificationsClient,
  isDesktopUiNotificationsAvailable,
} from '../ui-notifications';
import { desktopUiLanguageClient, isDesktopUiLanguageAvailable } from '../ui-language';
import { desktopUiThemeClient, isDesktopUiThemeAvailable } from '../ui-theme';
import { desktopClipboardClient, isDesktopClipboardAvailable } from '../clipboard';
import { isDesktopFilesAvailable, resolveDesktopFilesBridge } from '../files';
import { isDesktopGitAvailable, resolveDesktopGitBridge } from '../git';
import { isDesktopChannelsAvailable, resolveDesktopChannelsBridge } from '../channels';
import {
  desktopBrowserExtensionsClient,
  isDesktopBrowserExtensionsAvailable,
} from '../browser-extensions';

function withWindow(
  value: Partial<Window> | undefined,
  run: () => Promise<void> | void,
): Promise<void> {
  const previous = (globalThis as { window?: unknown }).window;
  if (value === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = value;
  }
  return Promise.resolve(run()).finally(() => {
    if (previous === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previous;
    }
  });
}

test('desktop RPC client degrades safely in pure Web mode without window.atelierRpc', async () => {
  await withWindow(undefined, async () => {
    assert.equal(isDesktopRpcAvailable(), false);
    assert.equal(isDesktopUiNotificationsAvailable(), false);
    assert.equal(canShowDesktopSystemNotification(), false);
    assert.equal(await tryCallDesktopRpc('uiNotifications.get'), undefined);
    assert.equal(await desktopUiNotificationsClient.get(), undefined);
    await assert.rejects(
      () => callDesktopRpc('uiNotifications.focusWindow'),
      (error: unknown) =>
        error instanceof DesktopRpcUnavailableError &&
        error.method === 'uiNotifications.focusWindow',
    );
  });

  await withWindow({}, async () => {
    assert.equal(isDesktopRpcAvailable(), false);
    assert.equal(await tryCallDesktopRpc('uiNotifications.focusWindow'), undefined);
    assert.equal(
      await desktopUiNotificationsClient.showSystemNotification({ title: 'Hi', body: 'Web' }),
      undefined,
    );
  });
});

test('desktop RPC client invokes window.atelierRpc with runtime schema validation', async () => {
  const calls: { method: string; input: unknown }[] = [];
  const rpcBridge: DesktopRpcBridge = {
    async invoke(method, input) {
      calls.push({ method, input });
      if (method === 'uiNotifications.get') return defaultDesktopUiNotifications;
      if (method === 'uiNotifications.set') return input;
      if (method === 'uiNotifications.focusWindow') return { focused: true };
      if (method === 'uiNotifications.showSystemNotification') return { shown: true };
      throw new Error(`Unexpected method ${method}`);
    },
  };

  await withWindow({ atelierRpc: rpcBridge }, async () => {
    assert.equal(isDesktopRpcAvailable(), true);
    assert.equal(isDesktopUiNotificationsAvailable(), true);
    assert.equal(canShowDesktopSystemNotification(), true);

    const prefs = await callDesktopRpc('uiNotifications.get');
    assert.deepEqual(prefs, defaultDesktopUiNotifications);

    const updated = await callDesktopRpc('uiNotifications.set', {
      ...defaultDesktopUiNotifications,
      volume: 42,
    });
    assert.equal(updated.volume, 42);

    const focused = await desktopUiNotificationsClient.focusWindow();
    assert.deepEqual(focused, { focused: true });

    const shown = await desktopUiNotificationsClient.showSystemNotification({
      title: '  Done  ',
      body: 'Completed',
    });
    assert.deepEqual(shown, { shown: true });
    assert.deepEqual(calls.at(-1), {
      method: 'uiNotifications.showSystemNotification',
      input: { title: 'Done', body: 'Completed' },
    });
  });
});

test('ui-notifications adapter prefers atelierRpc and falls back to legacy atelierUiNotifications', async () => {
  let rpcCalls = 0;
  let legacyCalls = 0;

  await withWindow(
    {
      atelierRpc: {
        async invoke(method) {
          rpcCalls++;
          if (method === 'uiNotifications.focusWindow') return { focused: true };
          return defaultDesktopUiNotifications;
        },
      },
      atelierUiNotifications: {
        async get() {
          legacyCalls++;
          return defaultDesktopUiNotifications;
        },
        async set(value) {
          legacyCalls++;
          return value;
        },
        async focusWindow() {
          legacyCalls++;
          return { focused: true };
        },
      },
    },
    async () => {
      await desktopUiNotificationsClient.focusWindow();
      assert.equal(rpcCalls, 1);
      assert.equal(legacyCalls, 0);
    },
  );

  // Legacy-only environment (e.g. older test fixture or pre-migration mock).
  await withWindow(
    {
      atelierUiNotifications: {
        async get() {
          legacyCalls++;
          return { ...defaultDesktopUiNotifications, volume: 33 };
        },
        async set(value) {
          legacyCalls++;
          return value;
        },
        async focusWindow() {
          legacyCalls++;
          return { focused: true };
        },
      },
    },
    async () => {
      assert.equal(isDesktopRpcAvailable(), false);
      assert.equal(isDesktopUiNotificationsAvailable(), true);
      assert.equal(canShowDesktopSystemNotification(), false);
      const prefs = await desktopUiNotificationsClient.get();
      assert.equal(prefs?.volume, 33);
      assert.equal(legacyCalls, 1);
    },
  );
});

test('Phase 2 frontend adapters prefer atelierRpc, fall back to legacy bridges, and degrade in Web mode', async () => {
  // Pure Web mode
  await withWindow({}, async () => {
    assert.equal(isDesktopUiLanguageAvailable(), false);
    assert.equal(isDesktopUiThemeAvailable(), false);
    assert.equal(isDesktopClipboardAvailable(), false);
    assert.equal(isDesktopFilesAvailable(), false);
    assert.equal(await desktopUiLanguageClient.get(), undefined);
    assert.equal(await desktopUiThemeClient.get(), undefined);
    assert.equal(await desktopClipboardClient.writeText('x'), false);
    assert.equal(await desktopClipboardClient.readText(), null);
    assert.equal(resolveDesktopFilesBridge(), undefined);
  });

  // Typed RPC mode
  let clipboardText = '';
  await withWindow(
    {
      atelierRpc: {
        async invoke(method, input) {
          if (method === 'uiLanguage.get') return 'en';
          if (method === 'uiLanguage.set') return input;
          if (method === 'uiTheme.get') return 'midnight';
          if (method === 'uiTheme.set') return input;
          if (method === 'clipboard.writeText') {
            clipboardText = (input as { text: string }).text;
            return undefined;
          }
          if (method === 'clipboard.readText') {
            const selection = (input as { selection?: string }).selection;
            return selection === 'selection' ? 'primary-selected' : clipboardText;
          }
          if (method === 'files.pickDirectory') return '/workspace/demo';
          if (method === 'files.exportDiagnostics') return true;
          throw new Error(`Unexpected method ${method}`);
        },
      },
    },
    async () => {
      assert.equal(await desktopUiLanguageClient.get(), 'en');
      assert.equal(await desktopUiLanguageClient.set('zh-CN'), 'zh-CN');
      assert.equal(await desktopUiThemeClient.get(), 'midnight');
      assert.equal(await desktopUiThemeClient.set('nordic'), 'nordic');
      assert.equal(await desktopClipboardClient.writeText('copied'), true);
      assert.equal(clipboardText, 'copied');
      assert.equal(await desktopClipboardClient.readText(), 'copied');
      assert.equal(await desktopClipboardClient.readText('selection'), 'primary-selected');
      const files = resolveDesktopFilesBridge();
      assert.ok(files);
      assert.equal(await files.pickDirectory(), '/workspace/demo');
      assert.equal(await files.exportDiagnostics(), true);
    },
  );

  // Legacy-only fallback
  let legacyClipboard = '';
  await withWindow(
    {
      atelierUiLanguage: { get: async () => 'zh-CN', set: async (v) => v },
      atelierUiTheme: { get: async () => 'parchment', set: async (v) => v },
      atelierClipboard: {
        writeText: async (text) => {
          legacyClipboard = text;
        },
      },
      atelierDesktopFiles: {
        pickDirectory: async () => '/legacy',
        saveArtifact: async () => true,
        revealArtifact: async () => true,
        revealGitFile: async () => true,
        openGitWorktree: async () => true,
        exportDiagnostics: async () => true,
      },
    },
    async () => {
      assert.equal(await desktopUiLanguageClient.get(), 'zh-CN');
      assert.equal(await desktopUiThemeClient.get(), 'parchment');
      assert.equal(await desktopClipboardClient.writeText('legacy-copy'), true);
      assert.equal(legacyClipboard, 'legacy-copy');
      assert.equal(await resolveDesktopFilesBridge()?.pickDirectory(), '/legacy');
    },
  );
});

test('Phase 3 frontend adapters (git, channels, browserExtensions) route RPC and degrade safely', async () => {
  await withWindow({}, async () => {
    assert.equal(isDesktopGitAvailable(), false);
    assert.equal(isDesktopChannelsAvailable(), false);
    assert.equal(isDesktopBrowserExtensionsAvailable(), false);
    assert.equal(resolveDesktopGitBridge(), undefined);
    assert.equal(resolveDesktopChannelsBridge(), undefined);
    assert.equal(
      await desktopBrowserExtensionsClient.vimium({
        action: 'get',
        projectId: '11111111-1111-4111-8111-111111111111',
      }),
      undefined,
    );
  });

  let subscribed = 0;
  await withWindow(
    {
      atelierRpc: {
        async invoke(method, payload) {
          if (method === 'git.status') {
            if (
              typeof payload === 'object' &&
              payload !== null &&
              (payload as { cwd?: string }).cwd === '/not-a-repo'
            ) {
              return null;
            }
            return {
              currentBranch: 'main',
              upstream: null,
              ahead: 0,
              behind: 0,
              isDirty: false,
              repoState: 'NORMAL',
              conflictFiles: [],
            };
          }
          if (method === 'browserExtensions.vimium') {
            return {
              version: '2.1.2',
              defaultEnabled: true,
              projectMode: 'on',
              startupEnabled: true,
              restartRequired: false,
              runtime: 'loaded',
            };
          }
          if (method === 'channels.testConnection') {
            return { ok: true, botUsername: 'atelier_bot', error: null };
          }
          throw new Error(`Unexpected method ${method}`);
        },
      },
      atelierChannels: {
        getState: async () => {
          throw new Error('legacy should not be called');
        },
        saveConfig: async () => {
          throw new Error('legacy should not be called');
        },
        testConnection: async () => {
          throw new Error('legacy should not be called');
        },
        toggle: async () => {
          throw new Error('legacy should not be called');
        },
        approvePairing: async () => {
          throw new Error('legacy should not be called');
        },
        rejectPairing: async () => {
          throw new Error('legacy should not be called');
        },
        unbind: async () => {
          throw new Error('legacy should not be called');
        },
        setSession: async () => {
          throw new Error('legacy should not be called');
        },
        onStatusChanged: () => {
          subscribed++;
          return () => undefined;
        },
        onPairingRequested: () => {
          subscribed++;
          return () => undefined;
        },
      },
    },
    async () => {
      const git = resolveDesktopGitBridge();
      assert.ok(git);
      const status = await git.getStatus('/repo');
      assert.ok(status);
      assert.equal(status.currentBranch, 'main');
      assert.equal(await git.getStatus('/not-a-repo'), null);

      const channels = resolveDesktopChannelsBridge();
      assert.ok(channels);
      const testRes = await channels.testConnection({ channel: 'telegram', token: '123:abc' });
      assert.equal(testRes.ok, true);
      channels.onStatusChanged(() => undefined)();
      channels.onPairingRequested(() => undefined)();
      assert.equal(subscribed, 2);

      const ext = await desktopBrowserExtensionsClient.vimium({
        action: 'get',
        projectId: '11111111-1111-4111-8111-111111111111',
      });
      assert.equal(ext?.version, '2.1.2');
    },
  );
});

test('Phase 4 typed event subscriptions validate payloads and degrade safely in pure Web mode', async () => {
  // Pure Web mode returns no-op unsubscribe.
  await withWindow({}, () => {
    assert.equal(isDesktopRpcEventsAvailable(), false);
    const unsub = subscribeDesktopRpcEvent('shortcuts.command', () => {
      throw new Error('should not fire in Web mode');
    });
    unsub();
  });

  // Desktop mode delivers validated events and filters malformed ones.
  let handler: ((payload: unknown) => void) | undefined;
  let unsubCalls = 0;
  await withWindow(
    {
      atelierRpc: {
        invoke: async () => undefined,
        subscribe: (_event, listener) => {
          handler = listener;
          return () => {
            unsubCalls++;
            handler = undefined;
          };
        },
      },
    },
    () => {
      assert.equal(isDesktopRpcEventsAvailable(), true);
      const received: unknown[] = [];
      const channels = resolveDesktopChannelsBridge();
      assert.ok(channels);
      const unsub = channels.onStatusChanged((status) => received.push(status));
      assert.ok(handler);
      handler({ bad: 'payload' });
      assert.equal(received.length, 0);
      handler({
        channel: 'telegram',
        state: 'connected',
        botUsername: 'atelier_bot',
        error: null,
        updatedAt: '2026-12-03T22:00:00.000Z',
      });
      assert.equal(received.length, 1);
      unsub();
      assert.equal(unsubCalls, 1);
    },
  );
});

test('subscribeDesktopBrowserState prefers Typed RPC, falls back to legacy atelierDesktop, and degrades in Web mode', async () => {
  await withWindow({}, () => {
    const unsub = subscribeDesktopBrowserState(() => {
      throw new Error('should not fire in Web mode');
    });
    unsub();
  });

  let legacySubscribed = 0;
  await withWindow(
    {
      atelierDesktop: {
        layout: () => undefined,
        command: async () => undefined,
        readDownload: async () => ({}) as never,
        subscribe: (cb) => {
          legacySubscribed++;
          cb({
            projectId: '11111111-1111-4111-8111-111111111111',
            tabs: [],
            activeTabId: null,
            agentTabId: null,
            transferring: false,
            url: 'https://example.com',
            title: 'Example',
            control: false,
            busy: false,
          });
          return () => undefined;
        },
      },
    },
    () => {
      const states: unknown[] = [];
      const unsub = subscribeDesktopBrowserState((state) => states.push(state));
      assert.equal(legacySubscribed, 1);
      assert.equal(states.length, 1);
      unsub();
    },
  );

  let rpcHandler: ((payload: unknown) => void) | undefined;
  let rpcEventName: string | undefined;
  await withWindow(
    {
      atelierRpc: {
        invoke: async () => undefined,
        subscribe: (event, listener) => {
          rpcEventName = event;
          rpcHandler = listener;
          return () => {
            rpcHandler = undefined;
          };
        },
      },
      atelierDesktop: {
        layout: () => undefined,
        command: async () => undefined,
        readDownload: async () => ({}) as never,
        subscribe: () => {
          throw new Error('legacy subscribe should not be called when atelierRpc.subscribe exists');
        },
      },
    },
    () => {
      const states: unknown[] = [];
      const unsub = subscribeDesktopBrowserState((state) => states.push(state));
      assert.equal(rpcEventName, 'browser.state');
      assert.ok(rpcHandler);
      rpcHandler({ invalid: true });
      assert.equal(states.length, 0);
      rpcHandler({
        projectId: '11111111-1111-4111-8111-111111111111',
        tabs: [],
        activeTabId: null,
        agentTabId: null,
        transferring: false,
        url: 'https://example.com',
        title: 'Example',
        control: false,
        busy: false,
      });
      assert.equal(states.length, 1);
      unsub();
      assert.equal(rpcHandler, undefined);
    },
  );
});
