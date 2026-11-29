/**
 * @file 在隔离 Electron 中验证项目浏览器扩展的运行时边界。
 * @implementation 多次启动共用测试 profile，验证合成 MV3 扩展的启用、项目覆盖和停用，并支持官方 Vimium 包的导入与重新读取。
 * @updated 2026-11-29T16:09:02+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app, BrowserWindow, session } from 'electron';
import { createBrowserController } from '../../desktop/browser/controller.mjs';
import { createBrowserExtensionStore } from '../../desktop/browser/extension-store.mjs';
import { createBrowserExtensions } from '../../desktop/browser/extensions.mjs';
import {
  desktopBrowserProtocolVersion,
  type DesktopBrowserCall,
} from '../../shared/desktop-browser.js';

const primary = '73b61d61-621a-4eed-b912-da5977abe2f4';
const excluded = 'a81968f8-b549-49d2-bbd6-ed78da085551';

async function serve() {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<title>Browser fixture</title><input aria-label="Reply">');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

void app
  .whenReady()
  .then(async () => {
    const step = process.env.ATELIER_EXTENSION_STEP;
    assert.ok(
      step === 'first' ||
        step === 'second' ||
        step === 'official-import' ||
        step === 'official-reopen',
    );
    const official = step === 'official-import' || step === 'official-reopen';
    const first = step === 'first';
    const root = join(app.getPath('userData'), 'browser-extensions');
    const store = createBrowserExtensionStore(root);
    if (first || step === 'official-import') {
      const source = process.env.ATELIER_EXTENSION_FIXTURE;
      assert.ok(source);
      assert.equal(await store.readVimium(), null);
      await store.importVimium(source);
    }
    assert.equal((await store.readPreferences()).defaultEnabled, false);
    if (first) {
      await store.setDefaultEnabled(true);
      await store.setProjectMode(excluded, 'off');
    }
    assert.equal((await store.readVimium())?.version, official ? '2.4.2' : '1.0.0');
    const [workbench, website] = await Promise.all([serve(), serve()]);
    const extensions = createBrowserExtensions(root, () => workbench);
    await extensions.initialize();
    const owner = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    await owner.loadURL(workbench);
    const browser = createBrowserController({
      getWindow: () => owner,
      getOrigin: () => workbench,
      isStopping: () => false,
      attachExtensions: (projectId, target) => extensions.attach(projectId, target),
    });
    async function snapshot(projectId: string, url: string) {
      const header: Omit<DesktopBrowserCall, 'name' | 'args' | 'id'> = {
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        projectId,
        runId: randomUUID(),
      };
      await browser.runTool({
        ...header,
        id: randomUUID(),
        name: 'browser_navigate',
        args: { url },
      });
      if (first && projectId === primary) await delay(200);
      return browser.runTool({
        ...header,
        id: randomUUID(),
        name: 'browser_snapshot',
        args: { find: { role: 'textbox' } },
      });
    }
    const [current, other] = await Promise.all([
      snapshot(primary, website),
      snapshot(excluded, website),
    ]);
    assert.match(current.text ?? '', first ? /textbox "Extension active"/ : /textbox "Reply"/);
    assert.match(other.text ?? '', /textbox "Reply"/);
    assert.equal(session.defaultSession.extensions.getAllExtensions().length, 0);
    assert.equal(
      await owner.webContents.executeJavaScript('document.querySelector("input").ariaLabel'),
      'Reply',
    );
    if (first) await store.setDefaultEnabled(false);
    browser.reset();
    owner.destroy();
    app.exit(0);
  })
  .catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });
