/**
 * @file 维护工作台插件统一布局治理状态（底部抽屉开关/激活标签、可拖拽高度、最大化与侧栏折叠态）。
 * @implementation 采用轻量发布-订阅 store 并安全持久化至 localStorage，协调多插件底部面板与侧栏区块的互斥展开、折叠与关闭，避免多插件同时堆叠遮挡主工作区。
 * @updated 2026-12-18T13:10:00+08:00
 */
const STORAGE_KEY = 'atelier.pluginLayout.v1';

export const MIN_BOTTOM_DOCK_HEIGHT = 180;
export const DEFAULT_BOTTOM_DOCK_HEIGHT = 320;
export const MAX_BOTTOM_DOCK_HEIGHT = 720;

export interface PluginLayoutSnapshot {
  readonly bottomDrawerOpen: boolean;
  readonly activeDrawerKey: string | null;
  readonly bottomDockHeightPx: number;
  readonly bottomDockMaximized: boolean;
  readonly collapsedSidebarSections: Readonly<Record<string, boolean>>;
}

interface PersistedLayoutState {
  bottomDockHeightPx?: number;
  collapsedSidebarSections?: Record<string, boolean>;
}

function clampHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_BOTTOM_DOCK_HEIGHT;
  return Math.max(MIN_BOTTOM_DOCK_HEIGHT, Math.min(MAX_BOTTOM_DOCK_HEIGHT, Math.round(height)));
}

function readPersistedState(): PersistedLayoutState {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const record = parsed as Record<string, unknown>;
    const result: PersistedLayoutState = {};
    if (typeof record.bottomDockHeightPx === 'number') {
      result.bottomDockHeightPx = clampHeight(record.bottomDockHeightPx);
    }
    if (record.collapsedSidebarSections && typeof record.collapsedSidebarSections === 'object') {
      const clean: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(
        record.collapsedSidebarSections as Record<string, unknown>,
      )) {
        if (typeof value === 'boolean') clean[key] = value;
      }
      result.collapsedSidebarSections = clean;
    }
    return result;
  } catch {
    return {};
  }
}

function writePersistedState(snapshot: PluginLayoutSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: PersistedLayoutState = {
      bottomDockHeightPx: snapshot.bottomDockHeightPx,
      collapsedSidebarSections: { ...snapshot.collapsedSidebarSections },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export class PluginLayoutStore {
  private snapshot: PluginLayoutSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor() {
    const persisted = readPersistedState();
    this.snapshot = Object.freeze({
      bottomDrawerOpen: false,
      activeDrawerKey: null,
      bottomDockHeightPx: persisted.bottomDockHeightPx ?? DEFAULT_BOTTOM_DOCK_HEIGHT,
      bottomDockMaximized: false,
      collapsedSidebarSections: Object.freeze(persisted.collapsedSidebarSections ?? {}),
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PluginLayoutSnapshot => this.snapshot;

  openBottomDrawer = (drawerKey?: string): void => {
    const nextKey = drawerKey ?? this.snapshot.activeDrawerKey;
    if (this.snapshot.bottomDrawerOpen && this.snapshot.activeDrawerKey === nextKey) return;
    this.update({ bottomDrawerOpen: true, activeDrawerKey: nextKey });
  };

  closeBottomDrawer = (): void => {
    if (!this.snapshot.bottomDrawerOpen) return;
    this.update({ bottomDrawerOpen: false, bottomDockMaximized: false });
  };

  toggleBottomDrawer = (drawerKey?: string): void => {
    if (
      this.snapshot.bottomDrawerOpen &&
      (!drawerKey || this.snapshot.activeDrawerKey === drawerKey)
    ) {
      this.closeBottomDrawer();
      return;
    }
    this.openBottomDrawer(drawerKey);
  };

  setActiveDrawerKey = (drawerKey: string): void => {
    if (this.snapshot.activeDrawerKey === drawerKey && this.snapshot.bottomDrawerOpen) return;
    this.update({ activeDrawerKey: drawerKey, bottomDrawerOpen: true });
  };

  setBottomDockHeight = (heightPx: number): void => {
    const next = clampHeight(heightPx);
    if (this.snapshot.bottomDockHeightPx === next && !this.snapshot.bottomDockMaximized) return;
    this.update({ bottomDockHeightPx: next, bottomDockMaximized: false }, true);
  };

  toggleBottomDockMaximized = (): void => {
    this.update({ bottomDockMaximized: !this.snapshot.bottomDockMaximized });
  };

  toggleSidebarSection = (sectionKey: string): void => {
    const prev = this.snapshot.collapsedSidebarSections[sectionKey] === true;
    const nextMap = Object.freeze({
      ...this.snapshot.collapsedSidebarSections,
      [sectionKey]: !prev,
    });
    this.update({ collapsedSidebarSections: nextMap }, true);
  };

  private update(patch: Partial<PluginLayoutSnapshot>, persist = false): void {
    this.snapshot = Object.freeze({
      ...this.snapshot,
      ...patch,
    });
    if (persist) {
      writePersistedState(this.snapshot);
    }
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const pluginLayoutStore = new PluginLayoutStore();
