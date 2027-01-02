/**
 * @file 验证单源 URL 安全守卫、浏览器分区端口隔离、Agent Origin 收口与下载安全边界。
 * @implementation 覆盖 Loopback/IPv6/云元数据对抗矩阵、无扩展分区的常驻 onBeforeRequest 拦截、browser_open_tab 预检与 window.open/will-navigate 间隙防护、browser_handle_dialog Origin 校验，以及下载危险扩展名、disposeByScope 异步竞态与 EEXIST 重试上限。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { BrowserWindow, DownloadItem, Session, WebContents, WebContentsView } from 'electron';
import {
  isCloudMetadataIpOrHost,
  isLoopbackOrLocalhostHost,
  isWorkbenchAdminTarget,
  tryParseUrl,
} from '../../shared/security/url-guard.js';
import { isTrustedOriginUrl } from '../../desktop/host/lifecycle/window-permissions.mjs';
import { createBrowserExtensions } from '../../desktop/browser/extensions.mjs';
import {
  createBrowserControllerCore,
  type BrowserControllerRuntime,
  type BrowserDownloadsAdapter,
  type BrowserHost,
} from '../../desktop/browser/controller-core.mjs';
import { executeBrowserTool } from '../../desktop/browser/tool-executor.mjs';
import {
  createBrowserDownloads,
  isDangerousDownloadPath,
  MAX_DOWNLOAD_SAVE_RETRIES,
} from '../../desktop/browser/downloads.mjs';

const TEST_PROJECT_ID = '00000000-0000-4000-8000-000000000001';

describe('shared/security/url-guard', () => {
  test('tryParseUrl parses valid URLs and returns null for malformed inputs', () => {
    const parsed = tryParseUrl('https://example.com/path?q=1');
    assert.ok(parsed instanceof URL);
    assert.equal(parsed.origin, 'https://example.com');

    assert.equal(tryParseUrl(''), null);
    assert.equal(tryParseUrl('   '), null);
    assert.equal(tryParseUrl('not a url'), null);
    assert.equal(tryParseUrl('http://[::1'), null);
  });

  test('isLoopbackOrLocalhostHost detects all loopback, localhost, and IPv6-mapped forms', () => {
    const loopbackHosts = [
      'localhost',
      'LOCALHOST',
      'localhost.',
      'sub.localhost',
      'a.b.localhost',
      'a.b.localhost.',
      '127.0.0.1',
      '127.0.0.2',
      '127.12.34.56',
      '127.255.255.254',
      '127.1',
      '0.0.0.0',
      '0.0.0.1',
      '0.1.2.3',
      '[::ffff:0.0.0.1]',
      '2130706433',
      '0x7f000001',
      '::1',
      '[::1]',
      '0:0:0:0:0:0:0:1',
      '[0000:0000:0000:0000:0000:0000:0000:0001]',
      '[::1%lo0]',
      '::',
      '[::]',
      '::ffff:127.0.0.1',
      '[::ffff:127.0.0.1]',
      '[::ffff:127.255.255.254]',
      '[::ffff:7f00:1]',
      '[::ffff:7f00:0001]',
      '[::ffff:7fff:ffff]',
      '[0:0:0:0:0:ffff:127.0.0.1]',
      '[0:0:0:0:0:ffff:7f00:1]',
      '[::ffff:0.0.0.0]',
      '[::ffff:0:0]',
      '[::127.0.0.1]',
      '[::ffff:0:127.0.0.1]',
    ];
    for (const host of loopbackHosts) {
      assert.equal(isLoopbackOrLocalhostHost(host), true, `expected loopback: ${host}`);
    }

    const nonLoopbackHosts = [
      '',
      'example.com',
      'localhost.evil.com',
      'notlocalhost',
      '128.0.0.1',
      '192.168.1.1',
      '10.0.0.1',
      '8.8.8.8',
      '169.254.169.254',
      '[::2]',
      '[2001:db8::1]',
      '[::ffff:8.8.8.8]',
      '[::ffff:192.168.1.1]',
      '[::ffff:169.254.169.254]',
    ];
    for (const host of nonLoopbackHosts) {
      assert.equal(isLoopbackOrLocalhostHost(host), false, `expected non-loopback: ${host}`);
    }
  });

  test('isCloudMetadataIpOrHost blocks all IPv4, IPv6, and embedded cloud metadata forms', () => {
    const metadataTargets = [
      'metadata.google.internal',
      'metadata.google.internal.',
      'sub.metadata.google.internal',
      'metadata.goog',
      'metadata',
      'instance-data',
      'instance-data.ec2.internal',
      '169.254.169.254',
      '169.254.170.2',
      '169.254.0.1',
      '169.254.255.254',
      '100.100.100.200',
      '2852039166',
      '0xa9fea9fe',
      'fd00:ec2::254',
      '[fd00:ec2::254]',
      'fe80::1',
      '[fe80::1%eth0]',
      'febf::1',
      '[::ffff:169.254.169.254]',
      '[::ffff:a9fe:a9fe]',
      '[0:0:0:0:0:ffff:a9fe:a9fe]',
      '[::ffff:100.100.100.200]',
      '[::ffff:6464:64c8]',
      '[::ffff:0:169.254.169.254]',
      '[::ffff:0:a9fe:a9fe]',
      '[::169.254.169.254]',
      '[::a9fe:a9fe]',
      '[64:ff9b::169.254.169.254]',
      '[64:ff9b::a9fe:a9fe]',
      '[64:ff9b:1::169.254.169.254]',
      '[2002:a9fe:a9fe::1]',
      '[2002:6464:64c8::1]',
    ];
    for (const target of metadataTargets) {
      assert.equal(isCloudMetadataIpOrHost(target), true, `expected metadata: ${target}`);
    }

    const safeTargets = [
      '',
      'example.com',
      '127.0.0.1',
      '10.0.0.1',
      '192.168.1.1',
      '169.253.169.254',
      '100.100.100.201',
      'fc00::1',
      '[2001:db8::1]',
      '[::1]',
      '[::ffff:127.0.0.1]',
      '[::ffff:8.8.8.8]',
    ];
    for (const target of safeTargets) {
      assert.equal(isCloudMetadataIpOrHost(target), false, `expected non-metadata: ${target}`);
    }
  });

  test('isWorkbenchAdminTarget blocks loopback variants on workbench port and allows other ports/hosts', () => {
    const workbench = 'http://127.0.0.1:4321';
    const blockedUrls = [
      'http://127.0.0.1:4321/api/projects',
      'http://localhost:4321/api/projects',
      'http://localhost.:4321/',
      'http://evil.localhost:4321/',
      'http://127.0.0.2:4321/',
      'http://0.0.0.0:4321/',
      'http://[::1]:4321/',
      'http://[::ffff:127.0.0.1]:4321/',
      'ws://127.0.0.1:4321/ws',
      'wss://localhost:4321/ws',
    ];
    for (const url of blockedUrls) {
      assert.equal(isWorkbenchAdminTarget(url, workbench), true, `expected blocked: ${url}`);
    }

    const allowedUrls = [
      'http://127.0.0.1:3000/',
      'http://localhost:5173/app',
      'https://example.com:4321/',
      'https://example.com/',
      'not-a-url',
      'file:///etc/passwd',
    ];
    for (const url of allowedUrls) {
      assert.equal(isWorkbenchAdminTarget(url, workbench), false, `expected allowed: ${url}`);
    }

    assert.equal(isWorkbenchAdminTarget('http://127.0.0.1:4321/', undefined), false);
    assert.equal(isWorkbenchAdminTarget('http://localhost:80/', 'http://127.0.0.1'), true);
    assert.equal(isWorkbenchAdminTarget('http://localhost/', 'http://127.0.0.1:80'), true);
  });
});

describe('window-permissions isTrustedOriginUrl', () => {
  test('handles undefined trustedOrigin and malformed URLs without throwing', () => {
    assert.equal(isTrustedOriginUrl('http://127.0.0.1:4321/app', undefined), false);
    assert.equal(isTrustedOriginUrl('not-a-valid-url', 'http://127.0.0.1:4321'), false);
    assert.equal(isTrustedOriginUrl('http://127.0.0.1:4321/app', 'http://127.0.0.1:4321'), true);
  });

  test('api-studio ssrf cloud-metadata matrix stays equivalent to shared/security/url-guard', async () => {
    const { validateRequestUrlSafety } =
      await import('../../examples/plugins/api-studio/src/shared/ssrf.js');
    const matrix = [
      '169.254.169.254',
      '169.254.0.1',
      '100.100.100.200',
      '2852039166',
      '0xa9fea9fe',
      'metadata.google.internal',
      'metadata.goog',
      'instance-data',
      '[fd00:ec2::254]',
      '[fe80::1]',
      '[::ffff:169.254.169.254]',
      '[::ffff:0:169.254.169.254]',
      '[::169.254.169.254]',
      '[64:ff9b::169.254.169.254]',
      '[2002:a9fe:a9fe::1]',
      'example.com',
      '8.8.8.8',
      '1.1.1.1',
    ];
    for (const host of matrix) {
      const guardBlocked = isCloudMetadataIpOrHost(host);
      const pluginResult = validateRequestUrlSafety(`http://${host}/`, {
        blockCloudMetadata: true,
      });
      assert.equal(
        !pluginResult.allowed,
        guardBlocked,
        `mismatch between url-guard (${guardBlocked}) and api-studio ssrf (${!pluginResult.allowed}) for ${host}`,
      );
    }
  });
});

describe('desktop/browser/extensions always-on workbench port isolation', () => {
  test('installs onBeforeRequest port guard even when Vimium is not installed or enabled', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'atelier-ext-guard-'));
    try {
      const extensions = createBrowserExtensions(tempDir, () => 'http://127.0.0.1:4321');
      await extensions.initialize();

      const listeners: Array<
        (details: { url: string }, callback: (resp: { cancel?: boolean }) => void) => void
      > = [];
      const mockSession = {
        webRequest: {
          onBeforeRequest(
            listener: (
              details: { url: string },
              callback: (resp: { cancel?: boolean }) => void,
            ) => void,
          ) {
            listeners.push(listener);
          },
        },
        extensions: {
          loadExtension: async () => {
            throw new Error('should not load Vimium when not installed');
          },
        },
      } as unknown as Session;

      // Calling attach twice on the same session should install the guard exactly once.
      extensions.attach(TEST_PROJECT_ID, mockSession);
      extensions.attach(TEST_PROJECT_ID, mockSession);
      assert.equal(listeners.length, 1);

      const check = (url: string): boolean => {
        let canceled: boolean | undefined;
        listeners[0]?.({ url }, (resp) => {
          canceled = resp.cancel;
        });
        assert.equal(typeof canceled, 'boolean', `callback not invoked for ${url}`);
        return canceled === true;
      };

      assert.equal(check('http://127.0.0.1:4321/api/projects'), true);
      assert.equal(check('http://localhost.:4321/api/projects'), true);
      assert.equal(check('http://evil.localhost:4321/api/projects'), true);
      assert.equal(check('http://127.0.0.2:4321/api/projects'), true);
      assert.equal(check('http://0.0.0.0:4321/api/projects'), true);
      assert.equal(check('http://[::1]:4321/api/projects'), true);
      assert.equal(check('http://[::ffff:127.0.0.1]:4321/api/projects'), true);
      assert.equal(check('ws://127.0.0.1:4321/ws'), true);

      assert.equal(check('http://127.0.0.1:3000/app'), false);
      assert.equal(check('https://example.com:4321/'), false);
      assert.equal(check('malformed://[bad-url'), false);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('desktop/browser/controller-core and tool-executor security guards', () => {
  interface FakeViewState {
    loadedUrls: string[];
    windowOpenHandler?: (details: {
      url: string;
      disposition: string;
      features?: string;
      postBody?: unknown;
      referrer?: { url: string; policy: string };
    }) => { action: 'deny' | 'allow' };
    wc: EventEmitter & {
      currentUrl: string;
      getURL: () => string;
      getTitle: () => string;
      loadURL: (url: string) => Promise<void>;
      isDestroyed: () => boolean;
      isCrashed: () => boolean;
      isFocused: () => boolean;
      close: () => void;
      stop: () => void;
      focus: () => void;
      setWindowOpenHandler: (
        handler: (details: {
          url: string;
          disposition: string;
          features?: string;
          postBody?: unknown;
          referrer?: { url: string; policy: string };
        }) => { action: 'deny' | 'allow' },
      ) => void;
      session: {
        setPermissionRequestHandler: () => void;
        setPermissionCheckHandler: () => void;
      };
      debugger: EventEmitter & {
        isAttached: () => boolean;
        attach: () => void;
        detach: () => void;
        sendCommand: () => Promise<unknown>;
      };
      navigationHistory: {
        canGoBack: () => boolean;
        canGoForward: () => boolean;
        goBack: () => void;
        goForward: () => void;
      };
    };
  }

  function createHarness() {
    const createdViews: FakeViewState[] = [];
    const ownerWindow = {
      isDestroyed: () => false,
      isFocused: () => true,
      getContentSize: () => [1280, 800],
      contentView: {
        children: [] as WebContentsView[],
        addChildView(view: WebContentsView) {
          this.children.push(view);
        },
        removeChildView(view: WebContentsView) {
          const idx = this.children.indexOf(view);
          if (idx >= 0) this.children.splice(idx, 1);
        },
      },
      webContents: {
        isDestroyed: () => false,
        getZoomFactor: () => 1,
        send: () => {},
        focus: () => {},
        mainFrame: { origin: 'http://127.0.0.1:4321' },
      },
    } as unknown as BrowserWindow;

    class FakeWebContentsView {
      webContents: FakeViewState['wc'];
      constructor() {
        const loadedUrls: string[] = [];
        const dbg = Object.assign(new EventEmitter(), {
          isAttached: () => false,
          attach: () => {},
          detach: () => {},
          sendCommand: async () => ({}),
        });
        const emitter = new EventEmitter();
        const wc = Object.assign(emitter, {
          currentUrl: 'about:blank',
          getURL() {
            return this.currentUrl;
          },
          getTitle: () => 'Test',
          async loadURL(url: string) {
            loadedUrls.push(url);
            this.currentUrl = url;
            queueMicrotask(() => {
              emitter.emit('dom-ready');
              emitter.emit('did-finish-load');
            });
          },
          isDestroyed: () => false,
          isCrashed: () => false,
          isFocused: () => false,
          close: () => {},
          stop: () => {},
          focus: () => {},
          setWindowOpenHandler(handler: NonNullable<FakeViewState['windowOpenHandler']>) {
            viewState.windowOpenHandler = handler;
          },
          session: {
            setPermissionRequestHandler: () => {},
            setPermissionCheckHandler: () => {},
          },
          debugger: dbg,
          navigationHistory: {
            canGoBack: () => false,
            canGoForward: () => false,
            goBack: () => {},
            goForward: () => {},
          },
        });
        const viewState: FakeViewState = { loadedUrls, wc };
        createdViews.push(viewState);
        this.webContents = wc;
      }
      setBounds() {}
      getBounds() {
        return { x: 0, y: 0, width: 1280, height: 800 };
      }
    }

    const downloads: BrowserDownloadsAdapter = {
      observe: () => {},
      list: () => [],
      directory: () => '/tmp',
      read: async () => ({ name: 'a.txt', mimeType: 'text/plain', bytes: new ArrayBuffer(0) }),
      cancel: () => {},
      reveal: async () => {},
      openFile: async () => {},
      openDirectory: async () => {},
      disposeByScope: () => {},
      reset: () => {},
    };

    const host: BrowserHost = {
      getWindow: () => ownerWindow,
      getOrigin: () => 'http://127.0.0.1:4321',
      isStopping: () => false,
    };

    const runtime: BrowserControllerRuntime = {
      BrowserWindow: {
        fromWebContents: () => ownerWindow,
      },
      WebContentsView:
        FakeWebContentsView as unknown as BrowserControllerRuntime['WebContentsView'],
      ipcMain: {
        on: () => {},
        removeListener: () => {},
        handle: () => {},
        removeHandler: () => {},
      },
      shell: {
        openExternal: async () => {},
      },
      createDownloads: () => downloads,
    };

    const controller = createBrowserControllerCore(host, runtime);
    return { controller, createdViews };
  }

  test('browser_open_tab validates URL and allowedOrigins before creating a WebContentsView', async () => {
    const { controller, createdViews } = createHarness();

    await assert.rejects(
      () =>
        controller.runTool({
          type: 'desktop-browser-call',
          protocolVersion: 2,
          runId: 'run-1',
          id: 'call-1',
          projectId: TEST_PROJECT_ID,
          name: 'browser_open_tab',
          args: { url: 'http://evil.localhost:4321/api/projects' },
          allowedOrigins: ['http://evil.localhost:4321'],
        }),
      /原生浏览器不能打开工作台管理地址/,
    );
    assert.equal(createdViews.length, 0, 'workbench admin URL must not allocate WebContentsView');

    await assert.rejects(
      () =>
        controller.runTool({
          type: 'desktop-browser-call',
          protocolVersion: 2,
          runId: 'run-1',
          id: 'call-2',
          projectId: TEST_PROJECT_ID,
          name: 'browser_open_tab',
          args: { url: 'https://unauthorized.example/page' },
          allowedOrigins: ['https://allowed.example'],
        }),
      /未在项目的浏览器授权范围内/,
    );
    assert.equal(createdViews.length, 0, 'disallowed origin must not allocate WebContentsView');
  });

  test('Agent tab blocks window.open and will-navigate to unauthorized origin between tool calls', async () => {
    const { controller, createdViews } = createHarness();

    await controller.runTool({
      type: 'desktop-browser-call',
      protocolVersion: 2,
      runId: 'run-1',
      id: 'call-open',
      projectId: TEST_PROJECT_ID,
      name: 'browser_open_tab',
      args: { url: 'https://allowed.example/start', waitUntil: 'load' },
      allowedOrigins: ['https://allowed.example'],
    });

    assert.equal(createdViews.length, 1);
    const view = createdViews[0];
    assert.ok(view?.windowOpenHandler);

    // After runTool completes, simulate a delayed window.open to an unauthorized origin.
    view.windowOpenHandler({
      url: 'https://evil.example/phish',
      disposition: 'foreground-tab',
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(view.loadedUrls, ['https://allowed.example/start']);

    // Also verify will-navigate on the idle Agent tab prevents cross-origin escape.
    let prevented = false;
    view.wc.emit(
      'will-navigate',
      {
        preventDefault() {
          prevented = true;
        },
      },
      'https://evil.example/redirect',
    );
    assert.equal(prevented, true);
  });

  test('browser_handle_dialog enforces allowedOrigins before handling dialog', async () => {
    const sentCommands: string[] = [];
    const wc = {
      getURL: () => 'https://unauthorized.example/page',
      getTitle: () => 'Unauthorized',
      debugger: {
        isAttached: () => true,
        attach: () => {},
        on: () => {},
        sendCommand: async (name: string) => {
          sentCommands.push(name);
          return {};
        },
      },
    } as unknown as WebContents;

    await assert.rejects(
      () =>
        executeBrowserTool({
          tab: {
            id: 'tab-1',
            owner: {} as BrowserWindow,
            view: {} as WebContentsView,
            refs: new Map(),
            cdpBound: true,
            pageEnabled: true,
            pendingDialog: {
              type: 'alert',
              message: 'hi',
              url: 'https://unauthorized.example/page',
            },
          },
          wc,
          request: {
            type: 'desktop-browser-call',
            protocolVersion: 2,
            runId: 'run-1',
            id: 'call-dialog',
            projectId: TEST_PROJECT_ID,
            name: 'browser_handle_dialog',
            args: { accept: true },
            allowedOrigins: ['https://allowed.example'],
          },
          context: {
            signal: new AbortController().signal,
            waitForNative: async (p) => p,
            markInputDispatched: () => {},
          },
          siteUrl: (value) => value,
          isVisible: () => true,
          assertOwned: () => {},
          nextRevision: () => 1,
        }),
      /未在项目的浏览器授权范围内/,
    );
    assert.deepEqual(sentCommands, []);
  });
});

describe('desktop/browser/downloads security and bounds', () => {
  test('isDangerousDownloadPath blocks all Windows script and executable extensions', () => {
    const dangerous = [
      'installer.exe',
      'run.com',
      'script.bat',
      'script.cmd',
      'app.desktop',
      'tool.AppImage',
      'setup.msi',
      'shortcut.lnk',
      'screen.scr',
      'payload.jar',
      'script.ps1',
      'macro.vbs',
      'macro.VBE',
      'dropper.js',
      'dropper.jse',
      'script.wsf',
      'script.wsh',
      'app.hta',
      'keys.reg',
      'console.msc',
      'old.pif',
      'help.chm',
      'trailing-dot.vbs.',
      'trailing-space.hta ',
    ];
    for (const file of dangerous) {
      assert.equal(isDangerousDownloadPath(file), true, `expected dangerous: ${file}`);
    }

    const safe = ['report.pdf', 'photo.png', 'notes.txt', 'data.json', 'table.csv', 'README.md'];
    for (const file of safe) {
      assert.equal(isDangerousDownloadPath(file), false, `expected safe: ${file}`);
    }
  });

  test('MAX_DOWNLOAD_SAVE_RETRIES is a bounded positive integer', () => {
    assert.ok(Number.isInteger(MAX_DOWNLOAD_SAVE_RETRIES));
    assert.ok(MAX_DOWNLOAD_SAVE_RETRIES >= 10 && MAX_DOWNLOAD_SAVE_RETRIES <= 500);
  });

  test('disposeByScope prevents late save when download completes during async rename', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-dl-race-'));
    try {
      const session = new EventEmitter() as unknown as Session;
      let resolveTitle: ((title: string | undefined) => void) | undefined;
      const titlePromise = new Promise<string | undefined>((resolve) => {
        resolveTitle = resolve;
      });
      const opaqueName = 'a'.repeat(32) + '.txt';
      const downloadUrl = `https://cdn.example/${opaqueName}`;

      const downloads = createBrowserDownloads(
        () => {},
        () => ({
          projectId: TEST_PROJECT_ID,
          findLinkTitle: () => titlePromise,
        }),
        { getDownloadsDirectory: () => dir },
      );
      downloads.observe(session);

      let savePath = '';
      const item = Object.assign(new EventEmitter(), {
        getURL: () => downloadUrl,
        getURLChain: () => [downloadUrl],
        getFilename: () => opaqueName,
        getTotalBytes: () => 5,
        getReceivedBytes: () => 5,
        setSavePath(path: string) {
          savePath = path;
        },
        cancel: () => {},
      }) as unknown as DownloadItem;

      session.emit(
        'will-download',
        { preventDefault: () => {} },
        item,
        {} as unknown as WebContents,
      );
      assert.ok(savePath.length > 0);
      await writeFile(savePath, 'hello', 'utf8');

      // Download finishes and begins awaiting nameReady.
      item.emit('done', {}, 'completed');

      // Dispose project scope before nameReady resolves.
      downloads.disposeByScope((id) => id === TEST_PROJECT_ID);
      resolveTitle?.('Final Report');

      await new Promise((resolve) => setTimeout(resolve, 40));

      const remaining = await readdir(dir);
      assert.deepEqual(remaining, [], 'disposed download must not save file or leak temp dir');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('saveCompleted stops after maxSaveRetries on persistent EEXIST', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-dl-eexist-'));
    try {
      const session = new EventEmitter() as unknown as Session;
      let linkAttempts = 0;
      const downloads = createBrowserDownloads(
        () => {},
        () => ({
          projectId: TEST_PROJECT_ID,
          findLinkTitle: async () => undefined,
        }),
        {
          getDownloadsDirectory: () => dir,
          maxSaveRetries: 4,
          linkFile: async () => {
            linkAttempts += 1;
            const err = Object.assign(new Error('File exists'), { code: 'EEXIST' });
            throw err;
          },
        },
      );
      downloads.observe(session);

      let savePath = '';
      const item = Object.assign(new EventEmitter(), {
        getURL: () => 'https://example.com/report.pdf',
        getURLChain: () => ['https://example.com/report.pdf'],
        getFilename: () => 'report.pdf',
        getTotalBytes: () => 4,
        getReceivedBytes: () => 4,
        setSavePath(path: string) {
          savePath = path;
        },
        cancel: () => {},
      }) as unknown as DownloadItem;

      session.emit(
        'will-download',
        { preventDefault: () => {} },
        item,
        {} as unknown as WebContents,
      );
      await writeFile(savePath, 'data', 'utf8');

      item.emit('done', {}, 'completed');
      await new Promise((resolve) => setTimeout(resolve, 40));

      assert.equal(linkAttempts, 4);
      const list = downloads.list(TEST_PROJECT_ID);
      assert.equal(list.length, 1);
      assert.equal(list[0]?.status, 'interrupted');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
