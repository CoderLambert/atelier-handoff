/**
 * @file 验证桌面浏览器状态推导与原生槽位几何遮挡监听边界。
 * @implementation 覆盖 deriveDesktopBrowserStatus 全部状态分支、boundsEqual 去重、rectsIntersect 矩形相交以及 observeNativeBrowserSlot 浮层重定位与兄弟滚动容器响应。
 * @updated 2026-12-25T19:30:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveDesktopBrowserStatus,
  type DeriveDesktopBrowserStatusInput,
} from '@/app/browser/desktop-browser-status';
import {
  boundsEqual,
  isOverlayOccludingSlot,
  nativeBrowserOverlaySelector,
  observeNativeBrowserSlot,
  rectsIntersect,
  type BrowserBounds,
  type RectLike,
} from '@/app/browser/use-native-browser-slot';
import type { DesktopBrowserState } from '@shared/desktop/browser';

function sampleState(overrides: Partial<DesktopBrowserState> = {}): DesktopBrowserState {
  return {
    projectId: 'proj-1',
    tabs: [{ id: 'tab-1', title: 'Example', url: 'https://example.test' }],
    activeTabId: 'tab-1',
    agentTabId: 'tab-1',
    transferring: false,
    url: 'https://example.test',
    title: 'Example',
    control: false,
    busy: false,
    downloads: [],
    downloadDirectory: '/tmp/downloads',
    ...overrides,
  };
}

function baseInput(
  overrides: Partial<DeriveDesktopBrowserStatusInput> = {},
): DeriveDesktopBrowserStatusInput {
  return {
    state: sampleState(),
    hasError: false,
    transferring: false,
    accessPending: false,
    agentAvailable: true,
    agentEnabled: true,
    hasAgentTab: true,
    differentAgentTab: false,
    ...overrides,
  };
}

test('boundsEqual distinguishes null, identical, and differing slot coordinates', () => {
  assert.equal(boundsEqual(undefined, null), false);
  assert.equal(boundsEqual(null, null), true);
  assert.equal(boundsEqual(null, { x: 10, y: 20, width: 300, height: 400 }), false);
  assert.equal(
    boundsEqual(
      { x: 10, y: 20, width: 300, height: 400 },
      { x: 10, y: 20, width: 300, height: 400 },
    ),
    true,
  );
  assert.equal(
    boundsEqual(
      { x: 10, y: 20, width: 300, height: 400 },
      { x: 10, y: 20, width: 301, height: 400 },
    ),
    false,
  );
});

test('deriveDesktopBrowserStatus resolves priority order and tones accurately across all branches', () => {
  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ hasError: true, transferring: true })), {
    tone: 'error',
    key: null,
    showAgentTarget: false,
  });

  assert.deepEqual(
    deriveDesktopBrowserStatus(baseInput({ transferring: true, differentAgentTab: true })),
    { tone: 'busy', key: 'status.transferring', showAgentTarget: false },
  );

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ state: undefined })), {
    tone: 'idle',
    key: 'status.connecting',
    showAgentTarget: false,
  });

  assert.deepEqual(
    deriveDesktopBrowserStatus(
      baseInput({ state: sampleState({ control: true, busy: true }), differentAgentTab: true }),
    ),
    { tone: 'control', key: 'status.paused', showAgentTarget: false },
  );

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ accessPending: true })), {
    tone: 'idle',
    key: 'status.readingAccess',
    showAgentTarget: false,
  });

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ agentAvailable: false })), {
    tone: 'notice',
    key: 'status.unavailable',
    showAgentTarget: false,
  });

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ agentEnabled: false })), {
    tone: 'notice',
    key: 'status.disabled',
    showAgentTarget: false,
  });

  assert.deepEqual(
    deriveDesktopBrowserStatus(baseInput({ state: sampleState({ tabs: [] }), hasAgentTab: false })),
    { tone: 'idle', key: 'status.noTabs', showAgentTarget: false },
  );

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ differentAgentTab: true })), {
    tone: 'notice',
    key: 'status.otherTab',
    showAgentTarget: true,
  });

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ state: sampleState({ busy: true }) })), {
    tone: 'busy',
    key: 'status.busy',
    showAgentTarget: false,
  });

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ hasAgentTab: true })), {
    tone: 'idle',
    key: 'status.agentTab',
    showAgentTarget: false,
  });

  assert.deepEqual(deriveDesktopBrowserStatus(baseInput({ hasAgentTab: false })), {
    tone: 'idle',
    key: 'status.waiting',
    showAgentTarget: false,
  });
});

test('rectsIntersect and isOverlayOccludingSlot hide native view only when an overlay intersects the browser slot', () => {
  const rightSlot = { x: 800, y: 80, width: 640, height: 820 };

  assert.equal(
    rectsIntersect(rightSlot, { x: 750, y: 120, width: 120, height: 200 }),
    true,
    'partially overlapping overlay must intersect',
  );
  assert.equal(
    rectsIntersect(rightSlot, { x: 0, y: 0, width: 1440, height: 900 }),
    true,
    'fullscreen dialog overlay must intersect',
  );
  assert.equal(
    rectsIntersect(rightSlot, { x: 40, y: 120, width: 420, height: 260 }),
    false,
    'left-pane inline confirm or popover must not intersect right browser slot',
  );
  assert.equal(
    rectsIntersect(rightSlot, { x: 400, y: 80, width: 400, height: 820 }),
    false,
    'adjacent non-overlapping edge must not intersect',
  );
  assert.equal(
    rectsIntersect(rightSlot, { x: 900, y: 120, width: 0, height: 100 }),
    false,
    'zero-width hidden overlay must not intersect',
  );

  assert.match(nativeBrowserOverlaySelector, /\[role="dialog"\]/);
  assert.match(nativeBrowserOverlaySelector, /\[role="alertdialog"\]/);
  assert.match(nativeBrowserOverlaySelector, /\[data-slot="dialog-overlay"\]/);
  assert.match(nativeBrowserOverlaySelector, /\[data-radix-popper-content-wrapper\]/);

  const leftPopover = { x: 100, y: 100, width: 320, height: 180 };
  const hiddenDialog = { x: 0, y: 0, width: 0, height: 0 };
  const crossingMenu = { x: 760, y: 120, width: 200, height: 240 };

  assert.equal(isOverlayOccludingSlot(rightSlot, [leftPopover, hiddenDialog]), false);
  assert.equal(isOverlayOccludingSlot(rightSlot, [leftPopover, crossingMenu]), true);
});

test('observeNativeBrowserSlot reacts to overlay style repositioning and sibling scroll containers', () => {
  class FakeNode {
    contains(_other: unknown): boolean {
      return false;
    }
  }

  class FakeElement extends FakeNode {
    rect: RectLike;
    parentElement: FakeElement | null = null;
    isOverlay: boolean;

    constructor(rect: RectLike, isOverlay = false) {
      super();
      this.rect = rect;
      this.isOverlay = isOverlay;
    }

    getBoundingClientRect(): RectLike {
      return this.rect;
    }

    matches(_selector: string): boolean {
      return this.isOverlay;
    }

    querySelector(_selector: string): FakeElement | null {
      return null;
    }

    querySelectorAll(_selector: string): FakeElement[] {
      return [];
    }
  }

  const slot = new FakeElement({ x: 800, y: 80, width: 640, height: 820 });
  const popper = new FakeElement({ x: 0, y: 0, width: 200, height: 120 }, true);
  const siblingScroller = new FakeElement({ x: 0, y: 0, width: 780, height: 900 }, false);

  const mutationInstances: Array<{
    callback: (records: Array<Record<string, unknown>>) => void;
    observed: Array<{ target: unknown; options: Record<string, unknown> }>;
  }> = [];

  class FakeMutationObserver {
    callback: (records: Array<Record<string, unknown>>) => void;
    observed: Array<{ target: unknown; options: Record<string, unknown> }> = [];
    constructor(callback: (records: Array<Record<string, unknown>>) => void) {
      this.callback = callback;
      mutationInstances.push(this);
    }
    observe(target: unknown, options: Record<string, unknown>) {
      this.observed.push({ target, options });
    }
    disconnect() {
      this.observed = [];
    }
  }

  class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const windowListeners = new Map<string, Set<(event: unknown) => void>>();
  const docListeners = new Map<string, Set<(event: unknown) => void>>();
  let rafQueue: Array<() => void> = [];
  let rafId = 0;

  const originalGlobals = {
    Node: globalThis.Node,
    Element: globalThis.Element,
    MutationObserver: globalThis.MutationObserver,
    ResizeObserver: globalThis.ResizeObserver,
    document: globalThis.document,
    window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };

  Object.assign(globalThis, {
    Node: FakeNode,
    Element: FakeElement,
    MutationObserver: FakeMutationObserver,
    ResizeObserver: FakeResizeObserver,
    document: {
      hidden: false,
      body: new FakeElement({ x: 0, y: 0, width: 1440, height: 900 }),
      querySelectorAll: () => [popper],
      addEventListener: (name: string, fn: (event: unknown) => void) => {
        if (!docListeners.has(name)) docListeners.set(name, new Set());
        docListeners.get(name)?.add(fn);
      },
      removeEventListener: (name: string, fn: (event: unknown) => void) => {
        docListeners.get(name)?.delete(fn);
      },
    },
    window: {
      addEventListener: (name: string, fn: (event: unknown) => void) => {
        if (!windowListeners.has(name)) windowListeners.set(name, new Set());
        windowListeners.get(name)?.add(fn);
      },
      removeEventListener: (name: string, fn: (event: unknown) => void) => {
        windowListeners.get(name)?.delete(fn);
      },
    },
    requestAnimationFrame: (cb: () => void) => {
      rafId += 1;
      rafQueue.push(cb);
      return rafId;
    },
    cancelAnimationFrame: () => {
      rafQueue = [];
    },
  });

  const flushRaf = () => {
    const callbacks = rafQueue;
    rafQueue = [];
    for (const cb of callbacks) cb();
  };

  const published: BrowserBounds[] = [];
  try {
    const stop = observeNativeBrowserSlot(slot as unknown as HTMLDivElement, (bounds) => {
      published.push(bounds);
    });

    // Initial mount: popper is at (0,0), does not intersect right slot.
    flushRaf();
    assert.deepEqual(published, [{ x: 800, y: 80, width: 640, height: 820 }]);

    // Radix Popper repositions via inline style transform into the browser slot.
    popper.rect = { x: 760, y: 100, width: 200, height: 120 };
    for (const observer of mutationInstances) {
      const watchesPopperStyle = observer.observed.some(
        (entry) =>
          (entry.target === popper || entry.target === globalThis.document.body) &&
          Array.isArray(entry.options.attributeFilter) &&
          entry.options.attributeFilter.includes('style'),
      );
      if (watchesPopperStyle) {
        observer.callback([{ type: 'attributes', target: popper, attributeName: 'style' }]);
      }
    }
    flushRaf();
    assert.deepEqual(
      published.at(-1),
      null,
      'repositioned popper overlapping slot must hide native view',
    );

    // Sibling scroll container scrolls popper back away from the slot.
    popper.rect = { x: 120, y: 100, width: 200, height: 120 };
    for (const listener of windowListeners.get('scroll') ?? []) {
      listener({ target: siblingScroller });
    }
    flushRaf();
    assert.deepEqual(
      published.at(-1),
      { x: 800, y: 80, width: 640, height: 820 },
      'sibling scroll moving overlay out of slot must restore native view',
    );

    stop();
  } finally {
    Object.assign(globalThis, originalGlobals);
  }
});
