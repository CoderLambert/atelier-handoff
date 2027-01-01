/**
 * @file 验证主进程声明式 Desktop RPC 守卫链、Zod 校验、双语错误与对称清理。
 * @implementation 在纯 Node 环境下使用可注入 IPC 适配器覆盖非法来源、连接切换、关停态、入参出参校验、preload 桥接白名单与 unbind 清理。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import {
  defaultDesktopUiNotifications,
  desktopUiNotificationChannels,
} from '../../shared/desktop/ui-notifications.js';
import { createDesktopRpcBridge } from '../../shared/desktop-rpc/bridge.js';
import { uiNotificationsRpcContract } from '../../shared/desktop-rpc/domains/ui/notifications.js';
import {
  browserExtensionsRpcContract,
  channelsRpcContract,
  clipboardRpcContract,
  defineRpcProcedure,
  desktopRpcContract,
  desktopRpcEventNames,
  desktopRpcEvents,
  desktopRpcMethods,
  filesRpcContract,
  gitRpcContract,
  uiLanguageRpcContract,
  uiThemeRpcContract,
} from '../../shared/desktop-rpc/index.js';
import { desktopFilesChannels } from '../../shared/desktop/files.js';
import { bindRpcProcedures, type TrustedRpcIpcAdapter } from '../../desktop/host/rpc/core.mjs';
import { desktopI18n, desktopT } from '../../desktop/host/i18n.mjs';

type Connection = { origin: string; id: number };
type IpcHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown> | unknown;

function createMockIpc(): {
  ipc: TrustedRpcIpcAdapter;
  handlers: Map<string, IpcHandler>;
  removed: string[];
} {
  const handlers = new Map<string, IpcHandler>();
  const removed: string[] = [];
  return {
    handlers,
    removed,
    ipc: {
      handle(channel, listener) {
        handlers.set(channel, listener);
      },
      removeHandler(channel) {
        handlers.delete(channel);
        removed.push(channel);
      },
    },
  };
}

function createWindowFixture(origin: string) {
  let windowDestroyed = false;
  let contentsDestroyed = false;
  const mainFrame = { origin };
  const webContents = {
    mainFrame,
    isDestroyed: () => contentsDestroyed,
  };
  const owner = {
    webContents,
    isDestroyed: () => windowDestroyed,
  } as unknown as BrowserWindow;

  const makeEvent = (overrides?: {
    sender?: unknown;
    senderFrame?: { origin: string } | null;
  }): IpcMainInvokeEvent =>
    ({
      sender: overrides && 'sender' in overrides ? overrides.sender : webContents,
      senderFrame: overrides && 'senderFrame' in overrides ? overrides.senderFrame : mainFrame,
    }) as unknown as IpcMainInvokeEvent;

  return {
    owner,
    makeEvent,
    destroyWindow: () => {
      windowDestroyed = true;
    },
    destroyContents: () => {
      contentsDestroyed = true;
    },
  };
}

test('createDesktopRpcBridge enforces method whitelist and validates input/output', async () => {
  const seen: { channel: string; input: unknown }[] = [];
  const bridge = createDesktopRpcBridge(async (channel, input) => {
    seen.push({ channel, input });
    if (channel === desktopUiNotificationChannels.focusWindow) return { focused: true };
    if (channel === desktopUiNotificationChannels.showSystemNotification) return { shown: true };
    return defaultDesktopUiNotifications;
  });

  const focusResult = await bridge.invoke('uiNotifications.focusWindow');
  assert.deepEqual(focusResult, { focused: true });
  assert.deepEqual(seen[0], {
    channel: desktopUiNotificationChannels.focusWindow,
    input: undefined,
  });

  const showResult = await bridge.invoke('uiNotifications.showSystemNotification', {
    title: '  Task Done  ',
    body: 'All checks passed',
  });
  assert.deepEqual(showResult, { shown: true });
  assert.deepEqual(seen[1], {
    channel: desktopUiNotificationChannels.showSystemNotification,
    input: { title: 'Task Done', body: 'All checks passed' },
  });

  // Unknown and prototype-property methods must be rejected before invoking IPC.
  await assert.rejects(() => bridge.invoke('unknown.method'), /Unknown desktop RPC method/);
  await assert.rejects(() => bridge.invoke('toString'), /Unknown desktop RPC method/);
  await assert.rejects(() => bridge.invoke('constructor'), /Unknown desktop RPC method/);

  // Invalid input fails Zod validation before reaching invokeChannel.
  const countBefore = seen.length;
  await assert.rejects(() =>
    bridge.invoke('uiNotifications.showSystemNotification', { title: '   ', body: 'empty title' }),
  );
  assert.equal(seen.length, countBefore);

  // Invalid response fails Zod output validation.
  const badBridge = createDesktopRpcBridge(async () => ({ focused: 'yes' }));
  await assert.rejects(() => badBridge.invoke('uiNotifications.focusWindow'));
});

test('bindRpcProcedures rejects untrusted senders, subframes, wrong origins, and stopping state', async () => {
  const { ipc, handlers } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  let connection: Connection | undefined = { origin: 'http://127.0.0.1:4312', id: 1 };
  let stopping = false;

  const { unbind } = bindRpcProcedures({
    ipc,
    contract: uiNotificationsRpcContract,
    getWindow: () => fixture.owner,
    getConnection: () => connection,
    isStopping: () => stopping,
    handlers: {
      'uiNotifications.get': () => defaultDesktopUiNotifications,
      'uiNotifications.set': (input) => input,
      'uiNotifications.focusWindow': () => ({ focused: true }),
      'uiNotifications.showSystemNotification': () => ({ shown: true }),
    },
  });

  const getHandler = handlers.get(desktopUiNotificationChannels.get);
  assert.ok(getHandler);

  // Trusted call succeeds.
  assert.deepEqual(await getHandler(fixture.makeEvent(), undefined), defaultDesktopUiNotifications);

  // Wrong sender, null senderFrame, subframe, wrong origin.
  await assert.rejects(
    () => Promise.resolve(getHandler(fixture.makeEvent({ sender: {} }), undefined)),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );
  await assert.rejects(
    () => Promise.resolve(getHandler(fixture.makeEvent({ senderFrame: null }), undefined)),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        getHandler(
          fixture.makeEvent({ senderFrame: { origin: 'http://127.0.0.1:4312' } }),
          undefined,
        ),
      ),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        getHandler(
          fixture.makeEvent({ senderFrame: { origin: 'https://evil.example' } }),
          undefined,
        ),
      ),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );

  // Stopping state blocks requests.
  stopping = true;
  await assert.rejects(
    () => Promise.resolve(getHandler(fixture.makeEvent(), undefined)),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );
  stopping = false;

  // Missing connection blocks requests.
  connection = undefined;
  await assert.rejects(
    () => Promise.resolve(getHandler(fixture.makeEvent(), undefined)),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );
  connection = { origin: 'http://127.0.0.1:4312', id: 1 };

  // Destroyed window blocks requests.
  fixture.destroyWindow();
  await assert.rejects(
    () => Promise.resolve(getHandler(fixture.makeEvent(), undefined)),
    (error: Error) => error.message === desktopT('host.rpc.invalidSource'),
  );

  unbind();
});

test('bindRpcProcedures intercepts connectionChanged during async execution', async () => {
  const { ipc, handlers } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  let connection: Connection = { origin: 'http://127.0.0.1:4312', id: 1 };
  let midFlightChecked = false;

  const { unbind } = bindRpcProcedures({
    ipc,
    contract: uiNotificationsRpcContract,
    getWindow: () => fixture.owner,
    getConnection: () => connection,
    isStopping: () => false,
    handlers: {
      'uiNotifications.get': () => defaultDesktopUiNotifications,
      'uiNotifications.set': async (input, ctx) => {
        // Simulate runtime reconnect with same origin but new connection object.
        connection = { origin: 'http://127.0.0.1:4312', id: 2 };
        midFlightChecked = true;
        ctx.assertCurrentConnection();
        return input;
      },
      'uiNotifications.focusWindow': () => ({ focused: true }),
      'uiNotifications.showSystemNotification': async () => {
        // Even if handler forgets to call assertCurrentConnection, post-await guard catches it.
        connection = { origin: 'http://127.0.0.1:4312', id: 3 };
        return { shown: true };
      },
    },
  });

  const setHandler = handlers.get(desktopUiNotificationChannels.set);
  const showHandler = handlers.get(desktopUiNotificationChannels.showSystemNotification);
  assert.ok(setHandler && showHandler);

  await assert.rejects(
    () => Promise.resolve(setHandler(fixture.makeEvent(), defaultDesktopUiNotifications)),
    (error: Error) => error.message === desktopT('host.rpc.connectionChanged'),
  );
  assert.equal(midFlightChecked, true);

  await assert.rejects(
    () => Promise.resolve(showHandler(fixture.makeEvent(), { title: 'Hi', body: 'Test' })),
    (error: Error) => error.message === desktopT('host.rpc.connectionChanged'),
  );

  unbind();
});

test('bindRpcProcedures validates Zod input/output with bilingual errors and unbinds symmetrically', async () => {
  const { ipc, handlers, removed } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  const connection: Connection = { origin: 'http://127.0.0.1:4312', id: 1 };

  const { unbind } = bindRpcProcedures({
    ipc,
    contract: uiNotificationsRpcContract,
    getWindow: () => fixture.owner,
    getConnection: () => connection,
    isStopping: () => false,
    handlers: {
      'uiNotifications.get': () => defaultDesktopUiNotifications,
      'uiNotifications.set': (input) => input,
      // Intentionally return malformed output to verify output schema guard.
      'uiNotifications.focusWindow': () =>
        ({ focused: 'invalid' }) as unknown as { focused: boolean },
      'uiNotifications.showSystemNotification': () => ({ shown: true }),
    },
  });

  const showHandler = handlers.get(desktopUiNotificationChannels.showSystemNotification);
  const focusHandler = handlers.get(desktopUiNotificationChannels.focusWindow);
  assert.ok(showHandler && focusHandler);

  const previousLanguage = desktopI18n.resolvedLanguage ?? 'zh-CN';
  try {
    await desktopI18n.changeLanguage('en-US');
    await assert.rejects(
      () => Promise.resolve(showHandler(fixture.makeEvent(), { title: '', body: 'bad' })),
      (error: Error) => error.message === 'The desktop RPC request input is invalid.',
    );
    await assert.rejects(
      () => Promise.resolve(focusHandler(fixture.makeEvent(), undefined)),
      (error: Error) => error.message === 'The desktop RPC response payload is invalid.',
    );

    await desktopI18n.changeLanguage('zh-CN');
    await assert.rejects(
      () => Promise.resolve(showHandler(fixture.makeEvent(), { title: '', body: 'bad' })),
      (error: Error) => error.message === '桌面 RPC 请求参数无效。',
    );
  } finally {
    await desktopI18n.changeLanguage(previousLanguage);
  }

  // End-to-end bridge -> IPC -> bindRpcProcedures check.
  const bridge = createDesktopRpcBridge(async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, `Missing handler for ${channel}`);
    return handler(fixture.makeEvent(), input);
  });
  assert.deepEqual(await bridge.invoke('uiNotifications.get'), defaultDesktopUiNotifications);

  // Symmetric and idempotent unbind.
  assert.equal(handlers.size, 4);
  unbind();
  assert.equal(handlers.size, 0);
  assert.deepEqual([...removed].sort(), Object.values(desktopUiNotificationChannels).sort());
  unbind();
  assert.equal(removed.length, 4);
});

test('Phase 2 contracts (uiLanguage, uiTheme, clipboard, files) validate payloads and unbind cleanly', async () => {
  const { ipc, handlers, removed } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  const connection: Connection = { origin: 'http://127.0.0.1:4312', id: 1 };

  const phase2Contract = {
    ...uiLanguageRpcContract,
    ...uiThemeRpcContract,
    ...clipboardRpcContract,
    ...filesRpcContract,
  } as const;

  let writtenClipboard = '';
  const { unbind } = bindRpcProcedures({
    ipc,
    contract: phase2Contract,
    getWindow: () => fixture.owner,
    getConnection: () => connection,
    isStopping: () => false,
    handlers: {
      'uiLanguage.get': () => 'zh-CN' as const,
      'uiLanguage.set': (locale) => locale,
      'uiTheme.get': () => 'obsidian' as const,
      'uiTheme.set': (theme) => theme,
      'clipboard.writeText': (input) => {
        writtenClipboard = input.text;
        return undefined;
      },
      'clipboard.readText': (input) => {
        return input.selection === 'selection' ? 'primary-selection' : writtenClipboard;
      },
      'files.pickDirectory': () => '/tmp/demo',
      'files.saveArtifact': () => true,
      'files.revealArtifact': () => false,
      'files.revealGitFile': () => true,
      'files.openGitWorktree': () => true,
      'files.exportDiagnostics': () => true,
    },
  });

  const bridge = createDesktopRpcBridge(async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, `Missing handler for ${channel}`);
    return handler(fixture.makeEvent(), input);
  });

  assert.equal(await bridge.invoke('uiLanguage.get'), 'zh-CN');
  assert.equal(await bridge.invoke('uiLanguage.set', 'en'), 'en');
  assert.equal(await bridge.invoke('uiTheme.get'), 'obsidian');
  assert.equal(await bridge.invoke('uiTheme.set', 'midnight'), 'midnight');
  assert.equal(await bridge.invoke('clipboard.writeText', { text: 'hello rpc' }), undefined);
  assert.equal(writtenClipboard, 'hello rpc');
  assert.equal(await bridge.invoke('clipboard.readText', {}), 'hello rpc');
  assert.equal(
    await bridge.invoke('clipboard.readText', { selection: 'selection' }),
    'primary-selection',
  );
  assert.equal(await bridge.invoke('files.pickDirectory'), '/tmp/demo');
  assert.equal(
    await bridge.invoke('files.saveArtifact', {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'report.md',
    }),
    true,
  );
  assert.equal(
    await bridge.invoke('files.openGitWorktree', {
      projectId: '11111111-1111-4111-8111-111111111111',
      worktreeId: '22222222-2222-4222-8222-222222222222',
    }),
    true,
  );
  assert.equal(await bridge.invoke('files.exportDiagnostics'), true);

  // Reject path traversal filename in files.saveArtifact via Zod.
  await assert.rejects(() =>
    bridge.invoke('files.saveArtifact', {
      id: '11111111-1111-4111-8111-111111111111',
      name: '../escape.md',
    }),
  );

  // Reject arbitrary path as worktreeId in files.openGitWorktree via Zod.
  await assert.rejects(() =>
    bridge.invoke('files.openGitWorktree', {
      projectId: '11111111-1111-4111-8111-111111111111',
      worktreeId: '/etc/passwd',
    }),
  );

  // Symmetric unbind clears all 12 Phase 2 channels including all 6 files channels.
  assert.equal(handlers.size, 12);
  unbind();
  assert.equal(handlers.size, 0);
  for (const ch of Object.values(desktopFilesChannels)) {
    assert.ok(removed.includes(ch), `Expected ${ch} to be unbound`);
  }
});

test('Phase 3 contracts (git 23, channels 8, browserExtensions 1) enforce Zod schemas and unbind cleanly', async () => {
  assert.equal(Object.keys(gitRpcContract).length, 23);
  assert.equal(Object.keys(channelsRpcContract).length, 8);
  assert.equal(Object.keys(browserExtensionsRpcContract).length, 1);
  assert.equal(desktopRpcMethods.length, 48);

  const { ipc, handlers, removed } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  const connection: Connection = { origin: 'http://127.0.0.1:4312', id: 1 };

  const okOp = { success: true, stdout: '', stderr: '' };
  const { unbind } = bindRpcProcedures({
    ipc,
    contract: {
      'git.status': gitRpcContract['git.status'],
      'git.reset': gitRpcContract['git.reset'],
      'browserExtensions.vimium': browserExtensionsRpcContract['browserExtensions.vimium'],
    },
    getWindow: () => fixture.owner,
    getConnection: () => connection,
    isStopping: () => false,
    handlers: {
      'git.status': () => ({
        currentBranch: 'feat/desktop-typed-rpc',
        upstream: 'origin/feat/desktop-typed-rpc',
        ahead: 1,
        behind: 0,
        isDirty: false,
        repoState: 'NORMAL' as const,
        conflictFiles: [],
      }),
      'git.reset': () => okOp,
      'browserExtensions.vimium': () => ({
        version: '2.1.2',
        defaultEnabled: true,
        projectMode: 'inherit' as const,
        startupEnabled: true,
        restartRequired: false,
        runtime: 'loaded' as const,
      }),
    },
  });

  const bridge = createDesktopRpcBridge(async (channel, input) => {
    const handler = handlers.get(channel);
    assert.ok(handler, `Missing handler for ${channel}`);
    return handler(fixture.makeEvent(), input);
  });

  const status = await bridge.invoke('git.status', { cwd: '/repo' });
  assert.equal((status as { currentBranch: string }).currentBranch, 'feat/desktop-typed-rpc');
  assert.deepEqual(
    await bridge.invoke('git.reset', { cwd: '/repo', hash: 'abc1234', mode: 'mixed' }),
    okOp,
  );
  // Reject invalid git reset mode via Zod.
  await assert.rejects(() =>
    bridge.invoke('git.reset', { cwd: '/repo', hash: 'abc1234', mode: 'invalid-mode' }),
  );
  // Reject empty cwd via Zod.
  await assert.rejects(() => bridge.invoke('git.status', { cwd: '' }));

  const vimium = await bridge.invoke('browserExtensions.vimium', {
    projectId: '11111111-1111-4111-8111-111111111111',
    action: 'get',
  });
  assert.equal((vimium as { version: string | null }).version, '2.1.2');

  unbind();
  assert.equal(handlers.size, 0);
  assert.equal(removed.length, 3);
});

test('createDesktopRpcBridge enforces event whitelist, validates payloads, and unsubscribes idempotently', () => {
  assert.equal(desktopRpcEventNames.length, 4);

  const listeners = new Map<string, (payload: unknown) => void>();
  let unsubCount = 0;

  const bridge = createDesktopRpcBridge(
    async () => undefined,
    (channel, listener) => {
      listeners.set(channel, listener);
      return () => {
        unsubCount++;
        listeners.delete(channel);
      };
    },
  );

  assert.ok(bridge.subscribe);

  // Unknown & prototype-property events rejected before subscribing.
  assert.throws(
    () => bridge.subscribe!('unknown.event', () => undefined),
    /Unknown desktop RPC event/,
  );
  assert.throws(() => bridge.subscribe!('toString', () => undefined), /Unknown desktop RPC event/);

  // Valid subscription filters malformed payloads and forwards valid ones.
  const received: unknown[] = [];
  const unsubscribe = bridge.subscribe('shortcuts.command', (payload) => {
    received.push(payload);
  });

  const emit = listeners.get('atelier-shortcuts:command');
  assert.ok(emit);
  emit({ invalid: true });
  assert.equal(received.length, 0);

  emit({ revision: 'rev-1', commandId: 'navigation.back' });
  assert.deepEqual(received, [{ revision: 'rev-1', commandId: 'navigation.back' }]);

  // Idempotent unsubscribe.
  unsubscribe();
  unsubscribe();
  assert.equal(unsubCount, 1);
  assert.equal(listeners.size, 0);
});

test('desktopRpcContract and desktopRpcEvents have globally unique channels and bindRpcProcedures rejects duplicates', () => {
  const rpcChannels = Object.values(desktopRpcContract).map((p) => p.channel);
  const eventChannels = Object.values(desktopRpcEvents).map((e) => e.channel);
  const allChannels = [...rpcChannels, ...eventChannels];
  assert.equal(new Set(allChannels).size, allChannels.length);

  const { ipc } = createMockIpc();
  const fixture = createWindowFixture('http://127.0.0.1:4312');
  const dupContract = {
    'dup.a': defineRpcProcedure({
      channel: 'dup:channel',
      input: z.undefined(),
      output: z.undefined(),
    }),
    'dup.b': defineRpcProcedure({
      channel: 'dup:channel',
      input: z.undefined(),
      output: z.undefined(),
    }),
  } as const;
  assert.throws(
    () =>
      bindRpcProcedures({
        ipc,
        contract: dupContract,
        getWindow: () => fixture.owner,
        getConnection: () => ({ origin: 'http://127.0.0.1:4312', id: 1 }),
        isStopping: () => false,
        handlers: { 'dup.a': () => undefined, 'dup.b': () => undefined },
      }),
    /Duplicate desktop RPC channel registration/,
  );
});
