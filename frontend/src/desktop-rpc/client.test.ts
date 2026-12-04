/**
 * @file 验证前端 Typed Desktop RPC 客户端、纯 Web 降级及通知域传输适配器。
 * @implementation 覆盖无宿主环境安全降级、DesktopRpcUnavailableError 抛出、新 RPC 优先调用及旧桥接兼容回退。
 * @updated 2026-12-03T22:12:00-06:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultDesktopUiNotifications } from '@shared/desktop-ui-notifications';
import type { DesktopRpcBridge } from '@shared/desktop-rpc/types';
import {
  callDesktopRpc,
  DesktopRpcUnavailableError,
  isDesktopRpcAvailable,
  tryCallDesktopRpc,
} from './client';
import {
  canShowDesktopSystemNotification,
  desktopUiNotificationsClient,
  isDesktopUiNotificationsAvailable,
} from './ui-notifications';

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
