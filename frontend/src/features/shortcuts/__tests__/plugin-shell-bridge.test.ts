/**
 * @file 校验插件沙箱 iframe 快捷键与 Hint 协调注册表的注册、同步、可见性发现与清理语义。
 * @implementation 使用纯模拟 iframe 对象验证偏好记忆与广播、可见目标优先打开、关闭所有 Hint、事件订阅/退订及注销后无泄漏。
 * @updated 2026-12-29T09:40:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeAllPluginHints,
  dispatchPluginShellShortcut,
  getLastPluginShellPreferences,
  registerActivePluginShellTarget,
  resetPluginShellBridgeForTests,
  subscribePluginShellShortcut,
  syncPluginShellPreferences,
  tryOpenVisiblePluginHint,
  type PluginShellShortcutEvent,
} from '../plugin-shell-bridge';

function makeFakeIframe(options: { connected?: boolean; width?: number; height?: number } = {}) {
  const { connected = true, width = 800, height = 600 } = options;
  let focusCalls = 0;
  const iframe = {
    isConnected: connected,
    getBoundingClientRect: () => ({
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      width,
      height,
    }),
    focus: () => {
      focusCalls += 1;
    },
  } as unknown as HTMLIFrameElement;
  return {
    iframe,
    getFocusCalls: () => focusCalls,
  };
}

test('syncPluginShellPreferences broadcasts updates and replays last prefs to newly registered targets', () => {
  resetPluginShellBridgeForTests();
  const syncedA: Array<{ enabled: boolean; singleKeyLeaderEnabled: boolean }> = [];
  const syncedB: Array<{ enabled: boolean; singleKeyLeaderEnabled: boolean }> = [];
  const fakeA = makeFakeIframe();
  const fakeB = makeFakeIframe();

  const unregA = registerActivePluginShellTarget({
    iframe: fakeA.iframe,
    openHint: () => {},
    closeHint: () => {},
    syncPreferences: (prefs) => syncedA.push(prefs),
  });
  assert.deepEqual(syncedA, [{ enabled: true, singleKeyLeaderEnabled: true }]);

  syncPluginShellPreferences({ enabled: true, singleKeyLeaderEnabled: false });
  assert.deepEqual(getLastPluginShellPreferences(), {
    enabled: true,
    singleKeyLeaderEnabled: false,
  });
  assert.deepEqual(syncedA[syncedA.length - 1], { enabled: true, singleKeyLeaderEnabled: false });

  const unregB = registerActivePluginShellTarget({
    iframe: fakeB.iframe,
    openHint: () => {},
    closeHint: () => {},
    syncPreferences: (prefs) => syncedB.push(prefs),
  });
  assert.deepEqual(syncedB, [{ enabled: true, singleKeyLeaderEnabled: false }]);

  unregA();
  unregB();
  resetPluginShellBridgeForTests();
});

test('tryOpenVisiblePluginHint skips hidden/disconnected iframes and focuses the visible one', () => {
  resetPluginShellBridgeForTests();
  const hidden = makeFakeIframe({ width: 0, height: 0 });
  const disconnected = makeFakeIframe({ connected: false });
  const visible = makeFakeIframe({ connected: true, width: 640, height: 480 });
  const opened: string[] = [];

  const unreg1 = registerActivePluginShellTarget({
    iframe: hidden.iframe,
    openHint: () => opened.push('hidden'),
    closeHint: () => {},
    syncPreferences: () => {},
  });
  const unreg2 = registerActivePluginShellTarget({
    iframe: disconnected.iframe,
    openHint: () => opened.push('disconnected'),
    closeHint: () => {},
    syncPreferences: () => {},
  });

  assert.equal(tryOpenVisiblePluginHint(), false);
  assert.equal(opened.length, 0);

  const unreg3 = registerActivePluginShellTarget({
    iframe: visible.iframe,
    openHint: () => opened.push('visible'),
    closeHint: () => {},
    syncPreferences: () => {},
  });

  assert.equal(tryOpenVisiblePluginHint(), true);
  assert.deepEqual(opened, ['visible']);
  assert.equal(visible.getFocusCalls(), 1);
  assert.equal(hidden.getFocusCalls(), 0);

  unreg1();
  unreg2();
  unreg3();
  resetPluginShellBridgeForTests();
});

test('closeAllPluginHints invokes closeHint on every registered target', () => {
  resetPluginShellBridgeForTests();
  let closed = 0;
  const fakeA = makeFakeIframe();
  const fakeB = makeFakeIframe();

  const unregA = registerActivePluginShellTarget({
    iframe: fakeA.iframe,
    openHint: () => {},
    closeHint: () => {
      closed += 1;
    },
    syncPreferences: () => {},
  });
  const unregB = registerActivePluginShellTarget({
    iframe: fakeB.iframe,
    openHint: () => {},
    closeHint: () => {
      closed += 1;
    },
    syncPreferences: () => {},
  });

  closeAllPluginHints();
  assert.equal(closed, 2);

  unregA();
  unregB();
  assert.equal(closed, 2);
  resetPluginShellBridgeForTests();
});

test('subscribePluginShellShortcut receives dispatched actions and stops after unsubscribe', () => {
  resetPluginShellBridgeForTests();
  const fake = makeFakeIframe();
  const received: PluginShellShortcutEvent[] = [];

  const unsubscribe = subscribePluginShellShortcut((event) => {
    received.push(event);
  });

  dispatchPluginShellShortcut('leader-root', fake.iframe);
  dispatchPluginShellShortcut('quick-jump', null);
  unsubscribe();
  dispatchPluginShellShortcut('focus-composer', fake.iframe);

  assert.equal(received.length, 2);
  assert.equal(received[0]?.action, 'leader-root');
  assert.equal(received[0]?.sourceIframe, fake.iframe);
  assert.equal(received[1]?.action, 'quick-jump');
  assert.equal(received[1]?.sourceIframe, null);
  resetPluginShellBridgeForTests();
});

test('tryOpenVisiblePluginHint prioritizes preferredIframe when multiple visible targets exist', () => {
  resetPluginShellBridgeForTests();
  const first = makeFakeIframe({ connected: true, width: 640, height: 480 });
  const second = makeFakeIframe({ connected: true, width: 640, height: 480 });
  const opened: string[] = [];

  const unreg1 = registerActivePluginShellTarget({
    iframe: first.iframe,
    openHint: () => opened.push('first'),
    closeHint: () => {},
    syncPreferences: () => {},
  });
  const unreg2 = registerActivePluginShellTarget({
    iframe: second.iframe,
    openHint: () => opened.push('second'),
    closeHint: () => {},
    syncPreferences: () => {},
  });

  assert.equal(tryOpenVisiblePluginHint(second.iframe), true);
  assert.deepEqual(opened, ['second']);
  assert.equal(second.getFocusCalls(), 1);
  assert.equal(first.getFocusCalls(), 0);

  unreg1();
  unreg2();
  resetPluginShellBridgeForTests();
});

test('tryOpenVisiblePluginHint does not hijack focus when origin is a non-plugin host element', () => {
  resetPluginShellBridgeForTests();
  const pluginFrame = makeFakeIframe({ connected: true, width: 640, height: 480 });
  const hostButton = { tagName: 'BUTTON' } as unknown as Element;
  const bodyEl = { tagName: 'BODY' } as unknown as Element;
  let openCount = 0;

  const unreg = registerActivePluginShellTarget({
    iframe: pluginFrame.iframe,
    openHint: () => {
      openCount += 1;
    },
    closeHint: () => {},
    syncPreferences: () => {},
  });

  // Specific host element -> must return false so host Hint runs instead.
  assert.equal(tryOpenVisiblePluginHint(hostButton), false);
  assert.equal(openCount, 0);
  assert.equal(pluginFrame.getFocusCalls(), 0);

  // Document body / null -> falls back to visible plugin iframe.
  assert.equal(tryOpenVisiblePluginHint(bodyEl), true);
  assert.equal(openCount, 1);
  assert.equal(pluginFrame.getFocusCalls(), 1);

  unreg();
  resetPluginShellBridgeForTests();
});
