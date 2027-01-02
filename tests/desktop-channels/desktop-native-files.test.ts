/**
 * @file 验证原生文件 IPC 在关停时拒绝工作台请求，并在目录选择完成后同步通知宿主授权本地插件扫描。
 * @implementation 替换 Electron 对话框和 IPC 注册，模拟可信主 frame 并验证目录选择回调时序与桌面私有 IPC 授权闭环。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { desktopFilesChannels } from '../../shared/desktop/files.js';
import { desktopHostVersion } from '../../shared/desktop/host.js';

const mockElectronUrl =
  'data:text/javascript,' +
  encodeURIComponent(`
  export const handlers = new Map();
  export const openCalls = [];
  export let nextDialogResult = { canceled: false, filePaths: ['/fixture'] };
  export function setNextDialogResult(value) { nextDialogResult = value; }
  export const app = {};
  export const shell = {};
  export const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
  };
  export const dialog = {
    showOpenDialog(owner) {
      openCalls.push(owner);
      return Promise.resolve(nextDialogResult);
    },
  };
`);

test('native directory picker rejects a trusted renderer when the host is stopping and awaits onDirectoryPicked', async () => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'electron') return { url: mockElectronUrl, shortCircuit: true };
      return next(specifier, context);
    },
  });
  try {
    const {
      handlers,
      openCalls,
      setNextDialogResult,
    }: {
      handlers: Map<string, (event: unknown) => Promise<unknown>>;
      openCalls: unknown[];
      setNextDialogResult: (value: { canceled: boolean; filePaths: string[] }) => void;
    } = await import(mockElectronUrl);
    const { createNativeFileActions } = await import('../../desktop/host/files/ipc.mjs');
    const connection = { origin: 'http://127.0.0.1:3000', pairing: 'fixture' };
    const mainFrame = { origin: connection.origin };
    const webContents = { mainFrame, isDestroyed: () => false };
    const owner = { webContents, isDestroyed: () => false };
    let stopping = false;
    const authorizedPaths: string[] = [];
    let authFinished = false;

    const actions = Reflect.apply(createNativeFileActions, undefined, [
      () => owner,
      () => connection,
      () => stopping,
      {
        onDirectoryPicked: async (dirPath: string) => {
          await new Promise((resolve) => setTimeout(resolve, 15));
          authorizedPaths.push(dirPath);
          authFinished = true;
        },
      },
    ]) as { unbind: () => void };

    const pickDirectory = handlers.get(desktopFilesChannels.pickDirectory);
    assert.ok(pickDirectory);
    const event = { sender: webContents, senderFrame: mainFrame };

    setNextDialogResult({ canceled: false, filePaths: ['/fixture'] });
    assert.equal(await pickDirectory(event), '/fixture');
    assert.equal(authFinished, true);
    assert.deepEqual(authorizedPaths, ['/fixture']);

    setNextDialogResult({ canceled: true, filePaths: [] });
    assert.equal(await pickDirectory(event), null);
    assert.deepEqual(authorizedPaths, ['/fixture']);

    setNextDialogResult({ canceled: false, filePaths: ['/fixture'] });
    await assert.rejects(pickDirectory({ ...event, senderFrame: { origin: connection.origin } }));
    const openBeforeShutdown = pickDirectory(event);
    stopping = true;
    await assert.rejects(openBeforeShutdown);
    await assert.rejects(pickDirectory(event));
    assert.deepEqual(openCalls, [owner, owner, owner]);
    actions.unbind();
  } finally {
    hooks.deregister();
  }
});

test('desktop host IPC authorize-local-plugin-dir authorizes picked directory for scan-local and sends ack', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-desktop-ipc-auth-'));
  const pickedDir = join(dir, 'picked-plugins');
  const unpickedDir = join(dir, 'unpicked-plugins');
  const prevFlag = process.env.ATELIER_ENABLE_LOCAL_PLUGINS;
  delete process.env.ATELIER_ENABLE_LOCAL_PLUGINS;

  try {
    await mkdir(join(pickedDir, 'demo', 'ui'), { recursive: true });
    await writeFile(
      join(pickedDir, 'demo', 'atelier-plugin.json'),
      JSON.stringify({
        id: 'community.desktop-ipc-demo',
        name: 'Desktop IPC Demo',
        description: 'Authorized via Electron native picker IPC',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      }),
    );
    await writeFile(join(pickedDir, 'demo', 'ui', 'index.html'), '<!doctype html><p>ok</p>');

    await mkdir(join(unpickedDir, 'other', 'ui'), { recursive: true });
    await writeFile(
      join(unpickedDir, 'other', 'atelier-plugin.json'),
      JSON.stringify({
        id: 'community.desktop-ipc-other',
        name: 'Other',
        description: 'Should remain blocked',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      }),
    );
    await writeFile(join(unpickedDir, 'other', 'ui', 'index.html'), '<!doctype html><p>no</p>');

    const { createApp } = await import('../../server/app.js');
    const hostModule = (await import('../../server/infra/desktop/host.js')) as {
      handleDesktopHostAuthorizeLocalPluginDir?: (
        message: unknown,
        authorize: (resolvedPath: string) => void,
        sendAck: (ack: unknown) => void,
      ) => Promise<boolean>;
    };
    assert.equal(typeof hostModule.handleDesktopHostAuthorizeLocalPluginDir, 'function');

    const app = await createApp({ data: join(dir, 'data'), root: dir });
    try {
      await assert.rejects(
        () => app.externalPluginInstaller.scanLocal(pickedDir),
        /ATELIER_ENABLE_LOCAL_PLUGINS=1/,
      );

      const acks: unknown[] = [];
      const reqId = randomUUID();
      const handled = await hostModule.handleDesktopHostAuthorizeLocalPluginDir!(
        {
          protocolVersion: desktopHostVersion,
          type: 'atelier-host:authorize-local-plugin-dir',
          id: reqId,
          path: pickedDir,
        },
        (resolvedPath) => app.externalPluginInstaller.authorizeLocalPath(resolvedPath),
        (ack) => acks.push(ack),
      );

      assert.equal(handled, true);
      assert.deepEqual(acks, [
        {
          protocolVersion: desktopHostVersion,
          type: 'atelier-host:authorize-local-plugin-dir-ack',
          id: reqId,
          ok: true,
        },
      ]);

      const scanned = await app.externalPluginInstaller.scanLocal(pickedDir);
      assert.equal(
        scanned.plugins.some((item) => item.id === 'community.desktop-ipc-demo'),
        true,
      );

      await assert.rejects(
        () => app.externalPluginInstaller.scanLocal(unpickedDir),
        /ATELIER_ENABLE_LOCAL_PLUGINS=1/,
      );
    } finally {
      await app.close();
    }
  } finally {
    if (prevFlag === undefined) delete process.env.ATELIER_ENABLE_LOCAL_PLUGINS;
    else process.env.ATELIER_ENABLE_LOCAL_PLUGINS = prevFlag;
    await rm(dir, { recursive: true, force: true });
  }
});
