/**
 * @file 验证原生浏览器按 tabId 隔离控制锁、后台离屏非零视口与不抢焦点建标签行为。
 * @implementation 通过向 createBrowserControllerCore 注入轻量桌面运行时替身，端到端覆盖单标签接管、并发后台工具执行、仅中止目标标签操作、下载链接标题按 tabId 判定、向后兼容缺省 tabId、初始离屏尺寸与关闭清理。
 * @updated 2026-12-23T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createBrowserControllerCore,
  defaultOffscreenBrowserBounds,
  type BrowserDownloadsAdapter,
  type BrowserHost,
} from '../desktop/browser/controller-core.mjs';
import {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  desktopBrowserProtocolVersion,
  desktopBrowserStateSchema,
  type DesktopBrowserState,
} from '../shared/desktop/browser.js';

const projectId = '00000000-0000-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';

interface FakeViewRecord {
  bounds: Array<{ x: number; y: number; width: number; height: number }>;
  backgroundThrottling: boolean[];
  url: string;
  title: string;
  focused: boolean;
  closed: boolean;
  cdpSendCalls: Array<{ method: string; params?: unknown }>;
  webContents: unknown;
  onCdpSend?: (method: string, params?: unknown) => Promise<unknown>;
}

function createFakeDesktopHarness() {
  const states: DesktopBrowserState[] = [];
  const children: unknown[] = [];
  const viewRecords: FakeViewRecord[] = [];
  const ipcHandlers = new Map<string, (event: unknown, value: unknown) => Promise<unknown>>();
  const ipcListeners = new Map<string, (event: unknown, value: unknown) => void>();
  let resolveDownloadOrigin:
    ((contents: unknown, url: string) => { projectId: string } | undefined) | undefined;

  const ownerWindow = {
    isDestroyed: () => false,
    isFocused: () => true,
    getContentSize: () => [1440, 900] as [number, number],
    contentView: {
      children,
      addChildView: (view: unknown) => {
        if (!children.includes(view)) children.push(view);
      },
      removeChildView: (view: unknown) => {
        const index = children.indexOf(view);
        if (index >= 0) children.splice(index, 1);
      },
    },
    webContents: {
      isDestroyed: () => false,
      getZoomFactor: () => 1,
      focus: () => {},
      send: (channel: string, payload: unknown) => {
        if (channel === desktopBrowserChannels.state) {
          states.push(payload as DesktopBrowserState);
        }
      },
    },
  };

  class FakeWebContentsView {
    record: FakeViewRecord;
    webContents: Record<string, unknown>;

    constructor() {
      const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
      let attached = false;
      const webContents: Record<string, unknown> = {
        isDestroyed: () => record.closed,
        isCrashed: () => false,
        isFocused: () => record.focused,
        focus: () => {
          record.focused = true;
        },
        getURL: () => record.url,
        getTitle: () => record.title,
        getZoomFactor: () => 1,
        setBackgroundThrottling: (allowed: boolean) => {
          record.backgroundThrottling.push(allowed);
        },
        loadURL: async (url: string) => {
          record.url = url;
          for (const fn of [...(listeners.get('dom-ready') ?? [])]) fn();
        },
        stop: () => {},
        close: () => {
          record.closed = true;
        },
        reload: () => {},
        navigationHistory: {
          canGoBack: () => false,
          canGoForward: () => false,
          goBack: () => {},
          goForward: () => {},
        },
        session: {
          setPermissionRequestHandler: () => {},
          setPermissionCheckHandler: () => {},
          on: () => {},
          removeListener: () => {},
        },
        setWindowOpenHandler: () => {},
        on: (event: string, fn: (...args: unknown[]) => void) => {
          const set = listeners.get(event) ?? new Set();
          set.add(fn);
          listeners.set(event, set);
        },
        once: (event: string, fn: (...args: unknown[]) => void) => {
          const wrapped = (...args: unknown[]) => {
            listeners.get(event)?.delete(wrapped);
            fn(...args);
          };
          const set = listeners.get(event) ?? new Set();
          set.add(wrapped);
          listeners.set(event, set);
        },
        removeListener: (event: string, fn: (...args: unknown[]) => void) => {
          listeners.get(event)?.delete(fn);
        },
        debugger: {
          isAttached: () => attached,
          attach: () => {
            attached = true;
          },
          detach: () => {
            attached = false;
          },
          on: () => {},
          sendCommand: async (method: string, params?: unknown) => {
            record.cdpSendCalls.push({ method, params });
            if (record.onCdpSend) return record.onCdpSend(method, params);
            if (method === 'Accessibility.getFullAXTree') {
              return {
                nodes: [
                  {
                    nodeId: 'n1',
                    role: { value: 'heading' },
                    name: { value: 'Ready' },
                    backendDOMNodeId: 10,
                  },
                ],
              };
            }
            if (method === 'Page.getLayoutMetrics') {
              return {
                cssVisualViewport: { pageY: 0, clientWidth: 1280, clientHeight: 800 },
                cssContentSize: { height: 800 },
              };
            }
            if (method === 'Page.captureScreenshot') {
              return { data: 'iVBORw0KGgo=' };
            }
            return {};
          },
        },
      };

      const record: FakeViewRecord = {
        bounds: [],
        backgroundThrottling: [],
        url: 'https://example.test/',
        title: 'Tab',
        focused: false,
        closed: false,
        cdpSendCalls: [],
        webContents,
      };
      this.record = record;
      this.webContents = webContents;
      viewRecords.push(record);
    }

    setBounds(rect: { x: number; y: number; width: number; height: number }) {
      this.record.bounds.push(rect);
    }

    getBounds() {
      return (
        this.record.bounds[this.record.bounds.length - 1] ?? { x: 0, y: 0, width: 0, height: 0 }
      );
    }
  }

  const fakeDownloads: BrowserDownloadsAdapter = {
    observe: () => {},
    list: () => [],
    directory: () => '/tmp/downloads',
    read: async () => ({ name: 'a.txt', mimeType: 'text/plain', bytes: new ArrayBuffer(0) }),
    cancel: () => {},
    reveal: async () => {},
    openFile: async () => {},
    openDirectory: async () => {},
    disposeByScope: () => {},
    reset: () => {},
  };

  const runtime = {
    BrowserWindow: {
      fromWebContents: () => ownerWindow,
    },
    WebContentsView: FakeWebContentsView,
    ipcMain: {
      on: (channel: string, listener: (event: unknown, value: unknown) => void) => {
        ipcListeners.set(channel, listener);
      },
      removeListener: (channel: string) => {
        ipcListeners.delete(channel);
      },
      handle: (channel: string, handler: (event: unknown, value: unknown) => Promise<unknown>) => {
        ipcHandlers.set(channel, handler);
      },
      removeHandler: (channel: string) => {
        ipcHandlers.delete(channel);
      },
    },
    shell: {
      openExternal: async () => {},
    },
    createDownloads: (
      _onChange: (pid: string) => void,
      resolveOrigin: (contents: unknown, url: string) => { projectId: string } | undefined,
    ) => {
      resolveDownloadOrigin = resolveOrigin;
      return fakeDownloads;
    },
  };

  const host: BrowserHost = {
    getWindow: () => ownerWindow as never,
    getOrigin: () => 'http://127.0.0.1:4100',
    isStopping: () => false,
    isTrustedSender: () => true,
  };

  const controller = createBrowserControllerCore(host, runtime as never);
  const unbind = controller.bindIpc();

  const command = async (payload: unknown) => {
    const handler = ipcHandlers.get(desktopBrowserChannels.command);
    assert.ok(handler, 'command handler must be bound');
    return handler({}, payload);
  };

  const lastState = () => {
    const latest = states[states.length - 1];
    assert.ok(latest, 'expected at least one emitted browser state');
    return latest;
  };

  return {
    controller,
    unbind,
    command,
    states,
    lastState,
    viewRecords,
    resolveDownloadOrigin: (contents: unknown, url: string) =>
      resolveDownloadOrigin?.(contents, url),
  };
}

describe('desktop browser protocol tabId control schemas', () => {
  test('accepts optional tabId on take/release commands and per-tab control flag in state', () => {
    const tabId = '00000000-0000-4000-8000-000000000010';
    assert.deepEqual(desktopBrowserCommandSchema.parse({ projectId, action: 'take' }), {
      projectId,
      action: 'take',
    });
    assert.deepEqual(desktopBrowserCommandSchema.parse({ projectId, action: 'take', tabId }), {
      projectId,
      action: 'take',
      tabId,
    });
    assert.deepEqual(desktopBrowserCommandSchema.parse({ projectId, action: 'release', tabId }), {
      projectId,
      action: 'release',
      tabId,
    });

    const state = desktopBrowserStateSchema.parse({
      projectId,
      tabs: [{ id: tabId, title: 'Gemini', url: 'https://gemini.google.com/app', control: true }],
      activeTabId: tabId,
      agentTabId: null,
      transferring: false,
      url: 'https://gemini.google.com/app',
      title: 'Gemini',
      control: true,
      busy: false,
    });
    assert.equal(state.tabs[0]?.control, true);
  });
});

describe('createBrowserControllerCore tabId-scoped control lock & offscreen bounds', () => {
  test('presets non-zero 1280x800 offscreen bounds and disables background throttling on createTab', async () => {
    const harness = createFakeDesktopHarness();
    try {
      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000101',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/bg', activate: false },
      });

      assert.equal(harness.viewRecords.length, 1);
      assert.deepEqual(harness.viewRecords[0]?.bounds[0], defaultOffscreenBrowserBounds);
      assert.deepEqual(harness.viewRecords[0]?.backgroundThrottling, [false]);
    } finally {
      harness.unbind();
      harness.controller.reset();
    }
  });

  test('taking control of tab A blocks only tab A while tab B runs CDP tools, checks download origin per tab, and background open_tab does not steal focus', async () => {
    const harness = createFakeDesktopHarness();
    try {
      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000201',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/a', activate: true },
      });
      const tabA = harness.lastState().tabs[0]?.id;
      assert.ok(tabA);

      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000202',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/b', activate: false },
      });
      const afterB = harness.lastState();
      const tabB = afterB.tabs.find((t) => t.id !== tabA)?.id;
      assert.ok(tabB);
      assert.equal(afterB.activeTabId, tabA, 'activate:false must keep tab A selected');

      // Take control of tab A without passing tabId (backward compatible default = activeTabId)
      await harness.command({ projectId, action: 'take' });
      const afterTakeA = harness.lastState();
      assert.equal(afterTakeA.control, true);
      assert.equal(afterTakeA.tabs.find((t) => t.id === tabA)?.control, true);
      assert.equal(afterTakeA.tabs.find((t) => t.id === tabB)?.control, false);

      // Download origin attribution is scoped per tabId
      assert.equal(
        harness.resolveDownloadOrigin(harness.viewRecords[0]?.webContents, 'https://example.test/f')
          ?.projectId,
        projectId,
      );
      assert.equal(
        harness.resolveDownloadOrigin(
          harness.viewRecords[1]?.webContents,
          'https://example.test/f',
        ),
        undefined,
      );

      // Tool call on tab A must be rejected
      await assert.rejects(
        () =>
          harness.controller.runTool({
            type: 'desktop-browser-call',
            protocolVersion: desktopBrowserProtocolVersion,
            id: '00000000-0000-4000-8000-000000000203',
            projectId,
            runId,
            tabId: tabA,
            name: 'browser_snapshot',
            args: {},
          }),
        /浏览器由用户控制/,
      );

      // Tool call on tab B must succeed while tab A is human-controlled
      const snapB = await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000204',
        projectId,
        runId,
        tabId: tabB,
        name: 'browser_snapshot',
        args: {},
      });
      assert.match(snapB.text ?? '', /heading "Ready"/);

      // Background screenshot on unmounted tab B succeeds cleanly
      const shotB = await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000206',
        projectId,
        runId,
        tabId: tabB,
        name: 'browser_take_screenshot',
        args: {},
      });
      assert.equal(shotB.png, 'iVBORw0KGgo=');

      // Opening tab C with activate:false while tab A is human-controlled must succeed and not steal focus
      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000205',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/c', activate: false },
      });
      assert.equal(harness.lastState().activeTabId, tabA);
      assert.equal(harness.lastState().tabs.length, 3);

      // Switching visible selection to tab B derives top-level control=false while tab A remains control=true
      await harness.command({ projectId, action: 'select-tab', tabId: tabB });
      const onTabB = harness.lastState();
      assert.equal(onTabB.activeTabId, tabB);
      assert.equal(onTabB.control, false);
      assert.equal(onTabB.tabs.find((t) => t.id === tabA)?.control, true);

      // Explicit release with tabId releases tab A cleanly
      await harness.command({ projectId, action: 'release', tabId: tabA });
      const afterRelease = harness.lastState();
      assert.equal(afterRelease.tabs.find((t) => t.id === tabA)?.control, false);
      assert.equal(harness.controller.blocksDevelopmentRestart(), false);
    } finally {
      harness.unbind();
      harness.controller.reset();
    }
  });

  test('taking control of tab A aborts only tab A operation and leaves tab B in-flight operation intact', async () => {
    const harness = createFakeDesktopHarness();
    try {
      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000401',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/a', activate: true },
      });
      const tabA = harness.lastState().tabs[0]?.id;
      assert.ok(tabA);

      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000402',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/b', activate: false },
      });
      const tabB = harness.lastState().tabs.find((t) => t.id !== tabA)?.id;
      assert.ok(tabB);

      // Stall tab A snapshot forever, delay tab B snapshot until manually resolved
      let releaseTabB: (() => void) | undefined;
      const recordA = harness.viewRecords[0];
      const recordB = harness.viewRecords[1];
      assert.ok(recordA && recordB);
      recordA.onCdpSend = () => new Promise(() => {});
      recordB.onCdpSend = (method) => {
        if (method === 'Accessibility.getFullAXTree') {
          return new Promise((resolve) => {
            releaseTabB = () =>
              resolve({
                nodes: [
                  {
                    nodeId: 'n1',
                    role: { value: 'heading' },
                    name: { value: 'TabB-Survived' },
                    backendDOMNodeId: 10,
                  },
                ],
              });
          });
        }
        if (method === 'Page.getLayoutMetrics') {
          return Promise.resolve({
            cssVisualViewport: { pageY: 0, clientWidth: 1280, clientHeight: 800 },
            cssContentSize: { height: 800 },
          });
        }
        return Promise.resolve({});
      };

      const pendingA = harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000403',
        projectId,
        runId,
        tabId: tabA,
        name: 'browser_snapshot',
        args: {},
      });
      const pendingB = harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000404',
        projectId,
        runId,
        tabId: tabB,
        name: 'browser_snapshot',
        args: {},
      });

      // Let both operations enter CDP send
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Take control of tab A: must abort tab A without touching tab B
      await harness.command({ projectId, action: 'take', tabId: tabA });
      await assert.rejects(() => pendingA, /网页操作已取消/);

      assert.ok(releaseTabB, 'tab B should still be awaiting its CDP response');
      releaseTabB();
      const resultB = await pendingB;
      assert.match(resultB.text ?? '', /heading "TabB-Survived"/);
    } finally {
      harness.unbind();
      harness.controller.reset();
    }
  });

  test('closing a human-controlled tab cleans up its control lock', async () => {
    const harness = createFakeDesktopHarness();
    try {
      await harness.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: '00000000-0000-4000-8000-000000000301',
        projectId,
        runId,
        name: 'browser_open_tab',
        args: { url: 'https://example.test/close-me', activate: true },
      });
      const tabId = harness.lastState().activeTabId;
      assert.ok(tabId);

      await harness.command({ projectId, action: 'take', tabId });
      assert.equal(harness.controller.blocksDevelopmentRestart(), true);

      await harness.command({ projectId, action: 'close-tab', tabId });
      assert.equal(harness.controller.blocksDevelopmentRestart(), false);
    } finally {
      harness.unbind();
      harness.controller.reset();
    }
  });
});
