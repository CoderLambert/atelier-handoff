/**
 * @file 维护工作台插件统一布局治理状态（停靠方位 bottom/right/left、拖拽停靠会话、底部抽屉开关/激活标签、可拖拽尺寸、最大化与侧栏折叠态）。
 * @implementation 采用轻量发布-订阅 store 并安全持久化至 localStorage，协调多插件表面与底部抽屉在底部/左侧/右侧三区停靠、尺寸记忆与侧栏折叠，避免多插件同时堆叠遮挡主工作区。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
const STORAGE_KEY = STORAGE_KEYS.pluginLayout;

export type PluginDockPosition = 'bottom' | 'right' | 'left';

export const MIN_BOTTOM_DOCK_HEIGHT = 180;
export const DEFAULT_BOTTOM_DOCK_HEIGHT = 320;
export const MAX_BOTTOM_DOCK_HEIGHT = 720;

export const MIN_SIDE_DOCK_WIDTH = 320;
export const DEFAULT_SIDE_DOCK_WIDTH = 440;
export const MAX_SIDE_DOCK_WIDTH = 760;

export const SIDE_DOCK_MIN_VIEWPORT_WIDTH = 1024;

export interface PluginDockDragState {
  readonly label: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly target: PluginDockPosition | null;
}

export interface PluginLayoutSnapshot {
  readonly bottomDrawerOpen: boolean;
  readonly activeDrawerKey: string | null;
  readonly dockPosition: PluginDockPosition;
  readonly bottomDockHeightPx: number;
  readonly sideDockWidthPx: number;
  readonly bottomDockMaximized: boolean;
  readonly collapsedSidebarSections: Readonly<Record<string, boolean>>;
  readonly dragState: PluginDockDragState | null;
}

interface PersistedLayoutState {
  dockPosition?: PluginDockPosition;
  bottomDockHeightPx?: number;
  sideDockWidthPx?: number;
  collapsedSidebarSections?: Record<string, boolean>;
}

const DOCK_CYCLE_ORDER: readonly PluginDockPosition[] = ['bottom', 'right', 'left'];

function isDockPosition(value: unknown): value is PluginDockPosition {
  return value === 'bottom' || value === 'right' || value === 'left';
}

function clampHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_BOTTOM_DOCK_HEIGHT;
  return Math.max(MIN_BOTTOM_DOCK_HEIGHT, Math.min(MAX_BOTTOM_DOCK_HEIGHT, Math.round(height)));
}

function clampSideWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDE_DOCK_WIDTH;
  return Math.max(MIN_SIDE_DOCK_WIDTH, Math.min(MAX_SIDE_DOCK_WIDTH, Math.round(width)));
}

export function resolveDockDropZone(
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  clientX: number,
  clientY: number,
): PluginDockPosition | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const nx = (clientX - rect.left) / rect.width;
  const ny = (clientY - rect.top) / rect.height;
  if (nx < -0.05 || nx > 1.05 || ny < -0.05 || ny > 1.05) {
    return null;
  }
  if (ny >= 0.68) return 'bottom';
  if (nx <= 0.28) return 'left';
  if (nx >= 0.72) return 'right';
  return null;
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
    if (isDockPosition(record.dockPosition)) {
      result.dockPosition = record.dockPosition;
    }
    if (typeof record.bottomDockHeightPx === 'number') {
      result.bottomDockHeightPx = clampHeight(record.bottomDockHeightPx);
    }
    if (typeof record.sideDockWidthPx === 'number') {
      result.sideDockWidthPx = clampSideWidth(record.sideDockWidthPx);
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
      dockPosition: snapshot.dockPosition,
      bottomDockHeightPx: snapshot.bottomDockHeightPx,
      sideDockWidthPx: snapshot.sideDockWidthPx,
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
      dockPosition: persisted.dockPosition ?? 'bottom',
      bottomDockHeightPx: persisted.bottomDockHeightPx ?? DEFAULT_BOTTOM_DOCK_HEIGHT,
      sideDockWidthPx: persisted.sideDockWidthPx ?? DEFAULT_SIDE_DOCK_WIDTH,
      bottomDockMaximized: false,
      collapsedSidebarSections: Object.freeze(persisted.collapsedSidebarSections ?? {}),
      dragState: null,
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

  setDockPosition = (dockPosition: PluginDockPosition): void => {
    if (this.snapshot.dockPosition === dockPosition) return;
    this.update({ dockPosition, bottomDockMaximized: false }, true);
  };

  cycleDockPosition = (): void => {
    const currentIndex = DOCK_CYCLE_ORDER.indexOf(this.snapshot.dockPosition);
    const nextPosition = DOCK_CYCLE_ORDER[(currentIndex + 1) % DOCK_CYCLE_ORDER.length] ?? 'bottom';
    this.setDockPosition(nextPosition);
  };

  setBottomDockHeight = (heightPx: number): void => {
    const next = clampHeight(heightPx);
    if (this.snapshot.bottomDockHeightPx === next && !this.snapshot.bottomDockMaximized) return;
    this.update({ bottomDockHeightPx: next, bottomDockMaximized: false }, true);
  };

  setSideDockWidth = (widthPx: number): void => {
    const next = clampSideWidth(widthPx);
    if (this.snapshot.sideDockWidthPx === next && !this.snapshot.bottomDockMaximized) return;
    this.update({ sideDockWidthPx: next, bottomDockMaximized: false }, true);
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

  startDockDrag = (dragState: PluginDockDragState): void => {
    this.update({ dragState: Object.freeze({ ...dragState }) });
  };

  updateDockDrag = (patch: Partial<PluginDockDragState>): void => {
    if (!this.snapshot.dragState) return;
    this.update({
      dragState: Object.freeze({
        ...this.snapshot.dragState,
        ...patch,
      }),
    });
  };

  commitDockDrag = (): void => {
    const currentDrag = this.snapshot.dragState;
    if (!currentDrag) return;
    if (currentDrag.target && currentDrag.target !== this.snapshot.dockPosition) {
      this.update(
        {
          dockPosition: currentDrag.target,
          bottomDockMaximized: false,
          dragState: null,
        },
        true,
      );
      return;
    }
    this.update({ dragState: null });
  };

  cancelDockDrag = (): void => {
    if (!this.snapshot.dragState) return;
    this.update({ dragState: null });
  };

  private update(patch: Partial<PluginLayoutSnapshot>, persist = false): void {
    this.snapshot = Object.freeze({
      ...this.snapshot,
      ...patch,
    });
    if (persist) {
      writePersistedState(this.snapshot);
    }
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('[plugin-layout-store] listener threw:', error);
      }
    }
  }
}

export const pluginLayoutStore = new PluginLayoutStore();
