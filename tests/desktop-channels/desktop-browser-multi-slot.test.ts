/**
 * @file 验证多槽位并行实景视图（1×1 / 2×1 / 2×2）在 Electron 浏览器主进程控制器中的挂载、缩放定位、遮挡全隐藏、回退单槽与跨项目隔离。
 * @implementation 验证多槽挂载、单槽工具栏边界、遮挡、标签关闭回退与人工接管。覆盖后台页回收和固定视口。
 * @updated 2027-01-02T13:43:00+08:00
 */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createBrowserControllerCore,
  type BrowserDownloadsAdapter,
  type BrowserHost,
} from '../../desktop/browser/controller-core.mjs';
import {
  desktopBrowserProtocolVersion,
  desktopBrowserChannels,
  desktopBrowserLayoutSchema,
  extractCloudSessionShortId,
  resolveCloudSessionNavigationTarget,
  selectIdleDefaultTabIds,
  type DesktopBrowserState,
  selectLiveGridTabs,
  slotsEqual,
} from '../../shared/desktop/browser.js';

const projectA = '00000000-0000-4000-8000-000000000011';
const projectB = '00000000-0000-4000-8000-000000000022';

interface FakeViewRecord {
  emulation?: { scale: number; viewSize: { width: number; height: number } };
  bounds: Array<{ x: number; y: number; width: number; height: number }>;
  url: string;
  closed: boolean;
  focused: boolean;
  emit: (event: string, ...args: unknown[]) => void;
}

function createHarness(zoomFactor = 1, clip = false) {
  const states: DesktopBrowserState[] = [];
  const children: unknown[] = [];
  const viewRecords: FakeViewRecord[] = [];
  let hostFocusCount = 0;
  const ipcHandlers = new Map<string, (event: unknown, value: unknown) => Promise<unknown>>();
  const ipcListeners = new Map<string, (event: unknown, value: unknown) => void>();

  const ownerWindow = {
    isDestroyed: () => false,
    isFocused: () => true,
    getContentSize: () => [1600, 1000] as [number, number],
    contentView: {
      children,
      addChildView: (view: unknown) => {
        if (!children.includes(view)) children.push(view);
      },
      removeChildView: (view: unknown) => {
        const idx = children.indexOf(view);
        if (idx >= 0) children.splice(idx, 1);
      },
    },
    webContents: {
      isDestroyed: () => false,
      getZoomFactor: () => zoomFactor,
      focus: () => {
        hostFocusCount += 1;
      },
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
      const record: FakeViewRecord = {
        bounds: [],
        url: 'about:blank',
        closed: false,
        focused: false,
        emit: (event: string, ...args: unknown[]) => {
          for (const fn of [...(listeners.get(event) ?? [])]) fn(...args);
        },
      };
      this.record = record;
      viewRecords.push(record);
      this.webContents = {
        isDestroyed: () => record.closed,
        isCrashed: () => false,
        isFocused: () => record.focused,
        focus: () => {
          record.focused = true;
        },
        disableDeviceEmulation: () => {
          delete record.emulation;
        },
        enableDeviceEmulation: ({ scale, viewSize }: NonNullable<FakeViewRecord['emulation']>) => {
          record.emulation = { scale, viewSize };
        },
        getURL: () => record.url,
        getTitle: () => record.url,
        getZoomFactor: () => zoomFactor,
        setBackgroundThrottling: () => {},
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
          isAttached: () => false,
          attach: () => {},
          detach: () => {},
          sendCommand: async () => ({}),
          on: () => {},
          removeListener: () => {},
        },
      };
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
    View: clip
      ? class {
          bounds?: unknown;
          addChildView(_child: unknown) {}
          setBounds(bounds: unknown) {
            this.bounds = bounds;
          }
        }
      : undefined,
    WebContentsView: FakeWebContentsView,
    ipcMain: {
      handle: (channel: string, fn: (event: unknown, value: unknown) => Promise<unknown>) => {
        ipcHandlers.set(channel, fn);
      },
      removeHandler: (channel: string) => {
        ipcHandlers.delete(channel);
      },
      on: (channel: string, fn: (event: unknown, value: unknown) => void) => {
        ipcListeners.set(channel, fn);
      },
      removeListener: (channel: string) => {
        ipcListeners.delete(channel);
      },
    },
    shell: {
      openExternal: async () => {},
    },
    createDownloads: () => fakeDownloads,
  };

  const host: BrowserHost = {
    getWindow: () => ownerWindow as never,
    getOrigin: () => 'http://127.0.0.1:4173',
    isStopping: () => false,
    isTrustedSender: () => true,
  };

  const controller = createBrowserControllerCore(host, runtime as never);
  const unbind = controller.bindIpc();

  const fakeEvent = { sender: ownerWindow.webContents };

  return {
    controller,
    unbind,
    children,
    states,
    viewRecords,
    getHostFocusCount: () => hostFocusCount,
    sendLayout(payload: unknown) {
      const fn = ipcListeners.get(desktopBrowserChannels.layout);
      assert.ok(fn, 'layout listener must be registered');
      fn(fakeEvent, payload);
    },
    async sendCommand(payload: unknown) {
      const fn = ipcHandlers.get(desktopBrowserChannels.command);
      assert.ok(fn, 'command handler must be registered');
      return fn(fakeEvent, payload);
    },
  };
}

describe('Multi-slot parallel live WebContentsView layout', () => {
  test('desktopBrowserLayoutSchema accepts up to 9 live slots (3x3) and rejects >9 slots', () => {
    const validFive = desktopBrowserLayoutSchema.safeParse({
      projectId: projectA,
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      slots: [1, 2, 3, 4, 5].map((n) => ({
        tabId: `00000000-0000-4000-8000-00000000010${n}`,
        bounds: { x: 0, y: 0, width: 400, height: 400 },
      })),
    });
    assert.equal(validFive.success, true);

    const validNine = desktopBrowserLayoutSchema.safeParse({
      projectId: projectA,
      bounds: { x: 0, y: 0, width: 1200, height: 900 },
      slots: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
        tabId: `00000000-0000-4000-8000-00000000010${n}`,
        bounds: { x: 0, y: 0, width: 400, height: 300 },
      })),
    });
    assert.equal(validNine.success, true);

    const tooMany = desktopBrowserLayoutSchema.safeParse({
      projectId: projectA,
      bounds: { x: 0, y: 0, width: 1200, height: 900 },
      slots: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
        tabId: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
        bounds: { x: 0, y: 0, width: 200, height: 200 },
      })),
    });
    assert.equal(tooMany.success, false);
  });

  test('scroll clips the preview without resizing its page or expanding the only visible slot', async () => {
    const h = createHarness(1, true);
    try {
      for (const url of ['https://example.com/a', 'https://example.com/b'])
        await h.sendCommand({ projectId: projectA, action: 'open-tab', url });
      const tabs = h.states.at(-1)?.tabs;
      assert.ok(tabs?.length === 2);
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 0, y: 120, width: 1000, height: 360 },
        slots: tabs.map((t, i) => ({
          tabId: t.id,
          bounds: { x: 16, y: -40 + i * 636, width: 960, height: 600 },
        })),
      });
      assert.equal(h.children.length, 1);
      assert.deepEqual(h.viewRecords[0]?.bounds.at(-1), { x: 0, y: -160, width: 960, height: 600 });
      assert.deepEqual(Object.values(h.children[0] ?? {}), [
        { x: 16, y: 120, width: 960, height: 360 },
      ]);
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });

  test('background Gemini keeps the same viewport in narrow and wide slots', async () => {
    const h = createHarness();
    try {
      await h.controller.runTool({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: randomUUID(),
        projectId: projectA,
        runId: randomUUID(),
        name: 'browser_open_tab',
        allowedOrigins: ['https://gemini.google.com'],
        args: { url: 'https://gemini.google.com/app', activate: false },
      });
      const record = h.viewRecords[0];
      assert.ok(record);
      for (const [width, height, scale, x, y] of [
        [640, 600, 0.5, 0, 100],
        [1440, 800, 1, 80, 0],
      ] as const) {
        h.sendLayout({ projectId: projectA, bounds: { x: 0, y: 0, width, height } });
        assert.deepEqual(record.emulation, { scale, viewSize: { width: 1280, height: 800 } });
        assert.deepEqual(record.bounds.at(-1), { x, y, width: 1280 * scale, height: 800 * scale });
      }
      record.url = 'https://example.com/other';
      record.emit('did-navigate');
      assert.equal(record.emulation, undefined);
      assert.deepEqual(record.bounds.at(-1), { x: 0, y: 0, width: 1440, height: 800 });
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });

  test('release only an unchanged background Gemini session', async () => {
    const h = createHarness(1);
    try {
      const url = 'https://gemini.google.com/app/abcd1234';
      await h.sendCommand({ projectId: projectA, action: 'open-tab', url });
      const tab = h.states.at(-1)?.tabs.at(-1);
      assert.ok(tab);
      const release = (expected: string) =>
        h.sendCommand({
          projectId: projectA,
          action: 'release-wave-tab',
          tabId: tab.id,
          url: expected,
        });
      const present = () => h.states.at(-1)?.tabs.some((t) => t.id === tab.id);
      await release(url);
      assert.ok(present());
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/2',
      });
      await release(url);
      assert.ok(present());
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tab.id });
      await release(url + 'changed');
      assert.ok(present());
      await release(url);
      assert.equal(present(), false);
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });

  test('mounts multiple live WebContentsViews simultaneously, hides all on null bounds, and detaches cleanly on 1x1 switch', async () => {
    const h = createHarness(1);
    try {
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/1',
      });
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/2',
      });
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/3',
      });
      await h.sendCommand({
        projectId: projectB,
        action: 'open-tab',
        url: 'https://other.example/1',
      });

      const stateA = [...h.states].reverse().find((s) => s.projectId === projectA);
      const stateB = [...h.states].reverse().find((s) => s.projectId === projectB);
      assert.ok(stateA && stateA.tabs.length >= 3);
      assert.ok(stateB && stateB.tabs.length >= 1);

      const [t1, t2, t3] = stateA.tabs;
      const otherTab = stateB.tabs[0];
      assert.ok(t1 && t2 && t3 && otherTab);

      // Mount 3 projectA tabs + attempt to sneak in 1 projectB tab (must be ignored)
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 100, y: 50, width: 1000, height: 800 },
        slots: [
          { tabId: t1.id, bounds: { x: 100, y: 50, width: 500, height: 400 } },
          { tabId: t2.id, bounds: { x: 600, y: 50, width: 500, height: 400 } },
          { tabId: t3.id, bounds: { x: 100, y: 450, width: 500, height: 400 } },
          { tabId: otherTab.id, bounds: { x: 600, y: 450, width: 500, height: 400 } },
        ],
      });

      // Exactly 3 live views mounted (projectB tab rejected)
      assert.equal(h.children.length, 3);

      // Closing t2 detaches only t2; t1 and t3 remain mounted
      await h.sendCommand({ projectId: projectA, action: 'close-tab', tabId: t2.id });
      assert.equal(h.children.length, 2);

      // Sending bounds: null (overlay occlusion) hides ALL mounted views
      h.sendLayout({ projectId: projectA, bounds: null });
      assert.equal(h.children.length, 0);

      // Switching back to legacy single-slot 1x1 layout mounts only 1 view
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 100, y: 50, width: 1000, height: 800 },
      });
      assert.equal(h.children.length, 1);
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });

  test('scales multi-slot bounds with zoomFactor and shrinks mounted set when switching 3 -> 2 slots', async () => {
    const h = createHarness(1.5);
    try {
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/1',
      });
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/2',
      });
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/3',
      });

      const stateA = [...h.states].reverse().find((s) => s.projectId === projectA);
      assert.ok(stateA && stateA.tabs.length >= 3);
      const [t1, t2, t3] = stateA.tabs;
      assert.ok(t1 && t2 && t3);

      h.sendLayout({
        projectId: projectA,
        bounds: { x: 0, y: 0, width: 800, height: 600 },
        slots: [
          { tabId: t1.id, bounds: { x: 0, y: 0, width: 400, height: 300 } },
          { tabId: t2.id, bounds: { x: 400, y: 0, width: 400, height: 300 } },
          { tabId: t3.id, bounds: { x: 0, y: 300, width: 400, height: 300 } },
        ],
      });
      assert.equal(h.children.length, 3);

      // Verify zoomFactor 1.5 was applied to the first mounted view
      const firstView = h.children[0] as {
        getBounds: () => { x: number; y: number; width: number; height: number };
      };
      assert.deepEqual(firstView.getBounds(), { x: 0, y: 0, width: 600, height: 450 });

      // Shrink from 3 slots to 2 slots (plus duplicate tabId ignored)
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 0, y: 0, width: 800, height: 600 },
        slots: [
          { tabId: t1.id, bounds: { x: 0, y: 0, width: 400, height: 600 } },
          { tabId: t1.id, bounds: { x: 0, y: 0, width: 400, height: 600 } },
          { tabId: t2.id, bounds: { x: 400, y: 0, width: 400, height: 600 } },
        ],
      });
      assert.equal(h.children.length, 2);
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });

  test('permits input/mouse on a controlled non-active live tab, clips slots to parent bounds, handles empty slots:[], and preserves focus on release', async () => {
    const h = createHarness(1);
    try {
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/a',
      });
      await h.sendCommand({
        projectId: projectA,
        action: 'open-tab',
        url: 'https://example.com/b',
      });

      const stateA = [...h.states].reverse().find((s) => s.projectId === projectA);
      assert.ok(stateA && stateA.tabs.length === 2);
      const [tabA, tabB] = stateA.tabs;
      assert.ok(tabA && tabB);

      // Select tabB as active; release tabA first, then take control of tabA (non-active)
      await h.sendCommand({ projectId: projectA, action: 'select-tab', tabId: tabB.id });
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tabA.id });
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tabB.id });

      // Mount both tabs; deliberately give tabB bounds that overflow parent bounds
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 100, y: 100, width: 800, height: 400 },
        slots: [
          { tabId: tabA.id, bounds: { x: 100, y: 100, width: 400, height: 400 } },
          { tabId: tabB.id, bounds: { x: 500, y: 50, width: 600, height: 500 } },
        ],
      });
      assert.equal(h.children.length, 2);

      // Child slot B must be clipped strictly inside parent bounds [100..900, 100..500]
      const viewB = h.children[1] as {
        getBounds: () => { x: number; y: number; width: number; height: number };
      };
      assert.deepEqual(viewB.getBounds(), { x: 500, y: 100, width: 400, height: 400 });

      // Take control of NON-ACTIVE live tabA
      await h.sendCommand({ projectId: projectA, action: 'take', tabId: tabA.id });

      let keyPrevented = false;
      h.viewRecords[0]?.emit(
        'before-input-event',
        {
          preventDefault: () => {
            keyPrevented = true;
          },
        },
        { type: 'keyDown' },
      );
      assert.equal(
        keyPrevented,
        false,
        'controlled non-active visible tab must allow keyboard input',
      );

      let mousePrevented = false;
      h.viewRecords[0]?.emit(
        'before-mouse-event',
        {
          preventDefault: () => {
            mousePrevented = true;
          },
        },
        { type: 'mouseDown' },
      );
      assert.equal(
        mousePrevented,
        false,
        'controlled non-active visible tab must allow mouse input',
      );

      // Uncontrolled tabB must still block input
      let tabBKeyPrevented = false;
      h.viewRecords[1]?.emit(
        'before-input-event',
        {
          preventDefault: () => {
            tabBKeyPrevented = true;
          },
        },
        { type: 'keyDown' },
      );
      assert.equal(tabBKeyPrevented, true, 'uncontrolled live tab must still block keyboard input');

      // Releasing an unfocused tab must not steal host window focus
      if (h.viewRecords[0]) h.viewRecords[0].focused = true;
      if (h.viewRecords[1]) h.viewRecords[1].focused = false;
      await h.sendCommand({ projectId: projectA, action: 'take', tabId: tabB.id });
      if (h.viewRecords[1]) h.viewRecords[1].focused = false;
      const focusBefore = h.getHostFocusCount();
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tabB.id });
      assert.equal(
        h.getHostFocusCount(),
        focusBefore,
        'releasing unfocused live tab must not steal host focus',
      );

      // Empty slots: [] detaches all mounted views without auto-creating tabs
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 100, y: 100, width: 800, height: 400 },
        slots: [],
      });
      assert.equal(h.children.length, 0);

      // Re-mount and verify disposeByScope detaches all mounted views
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 100, y: 100, width: 800, height: 400 },
        slots: [
          { tabId: tabA.id, bounds: { x: 100, y: 100, width: 400, height: 400 } },
          { tabId: tabB.id, bounds: { x: 500, y: 100, width: 400, height: 400 } },
        ],
      });
      assert.equal(h.children.length, 2);
      h.controller.disposeByScope({ projectId: projectA });
      assert.equal(h.children.length, 0);
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });
});

describe('Multi-slot frontend slot selection & equality helpers', () => {
  test('selectLiveGridTabs keeps stable order when active tab is within grid and pulls active tab into last slot otherwise', () => {
    const tabs = [{ id: 't1' }, { id: 't2' }, { id: 't3' }, { id: 't4' }, { id: 't5' }];

    // Active tab inside first 2 -> stable order [t1, t2]
    assert.deepEqual(
      selectLiveGridTabs(tabs, 't2', 2).map((t) => t.id),
      ['t1', 't2'],
    );

    // Active tab outside first 2 -> [t1, t4]
    assert.deepEqual(
      selectLiveGridTabs(tabs, 't4', 2).map((t) => t.id),
      ['t1', 't4'],
    );

    // 2x2 grid with active tab t5 -> [t1, t2, t3, t5]
    assert.deepEqual(
      selectLiveGridTabs(tabs, 't5', 4).map((t) => t.id),
      ['t1', 't2', 't3', 't5'],
    );

    // Fewer tabs than maxSlots -> returns all available tabs
    assert.deepEqual(
      selectLiveGridTabs(tabs.slice(0, 2), 't1', 4).map((t) => t.id),
      ['t1', 't2'],
    );
  });

  test('slotsEqual detects tabId, count, and coordinate changes', () => {
    const a = [
      { tabId: 't1', bounds: { x: 0, y: 0, width: 400, height: 300 } },
      { tabId: 't2', bounds: { x: 400, y: 0, width: 400, height: 300 } },
    ];
    const b = [
      { tabId: 't1', bounds: { x: 0, y: 0, width: 400, height: 300 } },
      { tabId: 't2', bounds: { x: 400, y: 0, width: 400, height: 300 } },
    ];
    const moved = [
      { tabId: 't1', bounds: { x: 0, y: 0, width: 400, height: 300 } },
      { tabId: 't2', bounds: { x: 401, y: 0, width: 400, height: 300 } },
    ];
    assert.equal(slotsEqual(undefined, undefined), true);
    assert.equal(slotsEqual(a, undefined), false);
    assert.equal(slotsEqual(a, b), true);
    assert.equal(slotsEqual(a, moved), false);
    assert.equal(slotsEqual(a, a.slice(0, 1)), false);
  });
});

describe('UT-01: release does not hijack unrelated agentTarget and removeTab prunes publishedLayout.slots', () => {
  test('releasing slot B keeps agentTarget pinned to slot A, and closing slot B prunes stale slot', async () => {
    const h = createHarness();
    const projectA = randomUUID();
    try {
      await h.sendCommand({ projectId: projectA, action: 'new-tab' });
      await h.sendCommand({ projectId: projectA, action: 'new-tab' });
      const tabs = h.states.at(-1)!.tabs;
      const tabA = tabs[0]!;
      const tabB = tabs[1]!;

      // Pin agentTarget to tabA by invoking a read-only tool on tabA
      // Explicitly verify agentTarget is tabA
      await h.sendCommand({ projectId: projectA, action: 'select-tab', tabId: tabA.id });
      await h.sendCommand({ projectId: projectA, action: 'take', tabId: tabA.id });
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tabA.id });
      assert.equal(h.states.at(-1)!.agentTabId, tabA.id);

      // An explicit single slot still has a toolbar above the native page.
      const body = { x: 6, y: 36, width: 788, height: 358 };
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 0, y: 0, width: 800, height: 400 },
        slots: [{ tabId: tabA.id, bounds: body }],
      });
      assert.deepEqual(h.viewRecords[0]?.bounds.at(-1), body);

      // Mount 2x1 grid
      h.sendLayout({
        projectId: projectA,
        bounds: { x: 0, y: 0, width: 800, height: 400 },
        slots: [
          { tabId: tabA.id, bounds: { x: 0, y: 0, width: 400, height: 400 } },
          { tabId: tabB.id, bounds: { x: 400, y: 0, width: 400, height: 400 } },
        ],
      });
      assert.equal(h.children.length, 2);

      // Human takes and releases tabB -> must NOT hijack agentTarget from tabA!
      await h.sendCommand({ projectId: projectA, action: 'take', tabId: tabB.id });
      await h.sendCommand({ projectId: projectA, action: 'release', tabId: tabB.id });
      assert.equal(
        h.states.at(-1)!.agentTabId,
        tabA.id,
        'releasing slot B must not overwrite unrelated agentTarget pinned to slot A',
      );

      // Close tabB -> remaining 1 slot falls back to full container width (no half-width residue)
      await h.sendCommand({ projectId: projectA, action: 'close-tab', tabId: tabB.id });
      assert.equal(h.children.length, 1);
      assert.deepEqual(h.viewRecords[0]!.bounds.at(-1), { x: 0, y: 0, width: 800, height: 400 });
    } finally {
      h.unbind();
      h.controller.reset();
    }
  });
});

test('selectIdleDefaultTabIds closes only unbound, non-human-controlled blank/home tabs', () => {
  const tabs = [
    { id: 't-home', url: 'https://gemini.google.com/app' },
    { id: 't-blank', url: 'about:blank' },
    { id: 't-session', url: 'https://gemini.google.com/app/abc12345' },
    { id: 't-bound', url: 'https://gemini.google.com/app' },
    { id: 't-human', url: 'https://gemini.google.com/app', control: true },
  ];
  const ids = selectIdleDefaultTabIds(tabs, new Set(['t-bound']));
  assert.deepEqual(ids, ['t-home', 't-blank']);
});

test('resolveCloudSessionNavigationTarget prefers live tabId, matches open tab by sessionUrl, and falls back to open-tab', () => {
  const openTabs = [
    { id: 'tab-1', url: 'https://gemini.google.com/app/7d9dfc0f13c722e3?hl=zh' },
    { id: 'tab-2', url: 'https://gemini.google.com/app' },
  ];
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'tab-1',
      sessionUrl: 'https://gemini.google.com/app/7d9dfc0f13c722e3',
      openTabs,
    }),
    { kind: 'select-tab', tabId: 'tab-1' },
  );
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'stale-tab-after-restart',
      sessionUrl: 'https://gemini.google.com/app/7d9dfc0f13c722e3',
      openTabs,
    }),
    { kind: 'select-tab', tabId: 'tab-1' },
  );
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'stale-tab-after-restart',
      sessionUrl: 'https://gemini.google.com/app/9999aaaa1111bbbb',
      openTabs,
    }),
    { kind: 'open-tab', url: 'https://gemini.google.com/app/9999aaaa1111bbbb' },
  );
  // If bound tab navigated away to a different session, prefer opening exact sessionUrl instead of jumping to wrong conversation.
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'tab-1',
      sessionUrl: 'https://gemini.google.com/app/9999aaaa1111bbbb',
      openTabs,
    }),
    { kind: 'open-tab', url: 'https://gemini.google.com/app/9999aaaa1111bbbb' },
  );
  // If sessionUrl is not minted yet (prefill on /app), fall back to live bound tabId.
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'tab-2',
      sessionUrl: undefined,
      openTabs,
    }),
    { kind: 'select-tab', tabId: 'tab-2' },
  );
  assert.deepEqual(
    resolveCloudSessionNavigationTarget({
      tabId: 'stale-tab-after-restart',
      sessionUrl: undefined,
      openTabs,
    }),
    { kind: 'none' },
  );
  assert.equal(
    extractCloudSessionShortId('https://gemini.google.com/app/7d9dfc0f13c722e3'),
    '7d9dfc0f',
  );
  assert.equal(extractCloudSessionShortId('https://gemini.google.com/app'), null);
});
