/**
 * @file 维护全屏工作台（WorkbenchShell）与会话页双向快切的状态机及四区布局尺寸持久化。
 * @implementation 独立管理 mode（chat/workbench）、来源会话上下文、后台 AI 生成态、侧栏/底栏开关与拖拽尺寸、热卸载确定性回退与按项目隔离重置；零 UI 依赖便于纯函数单测。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
const STORAGE_KEY = STORAGE_KEYS.workbenchShell;

export type WorkbenchViewMode = 'chat' | 'workbench';
export type WorkbenchBackgroundAiState = 'idle' | 'streaming' | 'ready';

export const MIN_WORKBENCH_SIDEBAR_WIDTH = 200;
export const DEFAULT_WORKBENCH_SIDEBAR_WIDTH = 264;
export const MAX_WORKBENCH_SIDEBAR_WIDTH = 380;

export const MIN_WORKBENCH_BOTTOM_HEIGHT = 140;
export const DEFAULT_WORKBENCH_BOTTOM_HEIGHT = 240;
export const MAX_WORKBENCH_BOTTOM_HEIGHT = 520;

export const MIN_WORKBENCH_BOTTOM_SPLIT_RATIO = 20;
export const DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO = 50;
export const MAX_WORKBENCH_BOTTOM_SPLIT_RATIO = 80;

export const MIN_WORKBENCH_AGENT_WIDTH = 320;
export const DEFAULT_WORKBENCH_AGENT_WIDTH = 420;
export const MAX_WORKBENCH_AGENT_WIDTH = 640;

export interface WorkbenchOriginContext {
  readonly sessionId: string | null;
  readonly projectId: string | null;
  readonly sessionTitle: string;
  readonly returnPath: string;
}

export interface WorkbenchNavigationSnapshot {
  readonly mode: WorkbenchViewMode;
  readonly hasMountedWorkbench: boolean;
  readonly originContext: WorkbenchOriginContext | null;
  readonly backgroundAiState: WorkbenchBackgroundAiState;
  readonly sidebarOpen: boolean;
  readonly sidebarWidthPx: number;
  readonly activeSidebarKey: string | null;
  readonly bottomPanelOpen: boolean;
  readonly bottomPanelHeightPx: number;
  readonly bottomPanelMaximized: boolean;
  readonly activeBottomPanelKey: string | null;
  readonly secondaryBottomPanelKey: string | null;
  readonly bottomSplitRatio: number;
  readonly activeMainSlotKey: string | null;
  readonly agentSidebarOpen: boolean;
  readonly agentSidebarWidthPx: number;
}

interface PersistedWorkbenchShellState {
  sidebarOpen?: boolean;
  sidebarWidthPx?: number;
  bottomPanelOpen?: boolean;
  bottomPanelHeightPx?: number;
  bottomSplitRatio?: number;
  agentSidebarOpen?: boolean;
  agentSidebarWidthPx?: number;
}

export function clampWorkbenchSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_WORKBENCH_SIDEBAR_WIDTH;
  return Math.max(
    MIN_WORKBENCH_SIDEBAR_WIDTH,
    Math.min(MAX_WORKBENCH_SIDEBAR_WIDTH, Math.round(width)),
  );
}

export function clampWorkbenchBottomHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_WORKBENCH_BOTTOM_HEIGHT;
  return Math.max(
    MIN_WORKBENCH_BOTTOM_HEIGHT,
    Math.min(MAX_WORKBENCH_BOTTOM_HEIGHT, Math.round(height)),
  );
}

export function clampWorkbenchBottomSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO;
  return Math.max(
    MIN_WORKBENCH_BOTTOM_SPLIT_RATIO,
    Math.min(MAX_WORKBENCH_BOTTOM_SPLIT_RATIO, Math.round(ratio)),
  );
}

export function clampWorkbenchAgentWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_WORKBENCH_AGENT_WIDTH;
  return Math.max(
    MIN_WORKBENCH_AGENT_WIDTH,
    Math.min(MAX_WORKBENCH_AGENT_WIDTH, Math.round(width)),
  );
}

/**
 * Deterministically resolves the active contribution key for a slot.
 * Falls back to the first available item when the preferred key is absent or hot-unloaded.
 */
export function resolveActiveSlotKey<T extends { readonly pluginId: string; readonly id: string }>(
  items: readonly T[],
  preferredKey: string | null,
): string | null {
  if (items.length === 0) return null;
  if (preferredKey) {
    const exists = items.some((item) => `${item.pluginId}:${item.id}` === preferredKey);
    if (exists) return preferredKey;
  }
  const first = items[0];
  return first ? `${first.pluginId}:${first.id}` : null;
}

export function resolveSecondaryBottomSlotKey<
  T extends { readonly pluginId: string; readonly id: string },
>(
  items: readonly T[],
  primaryKey: string | null,
  preferredSecondaryKey: string | null | undefined,
): string | null {
  if (!preferredSecondaryKey || !primaryKey || preferredSecondaryKey === primaryKey) return null;
  const exists = items.some((item) => `${item.pluginId}:${item.id}` === preferredSecondaryKey);
  return exists ? preferredSecondaryKey : null;
}

export function buildSlotItemKey(pluginId: string, contributionId: string): string {
  return `${pluginId}:${contributionId}`;
}

function readPersistedState(): PersistedWorkbenchShellState {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const record = parsed as Record<string, unknown>;
    const result: PersistedWorkbenchShellState = {};
    if (typeof record.sidebarOpen === 'boolean') {
      result.sidebarOpen = record.sidebarOpen;
    }
    if (typeof record.sidebarWidthPx === 'number') {
      result.sidebarWidthPx = clampWorkbenchSidebarWidth(record.sidebarWidthPx);
    }
    if (typeof record.bottomPanelOpen === 'boolean') {
      result.bottomPanelOpen = record.bottomPanelOpen;
    }
    if (typeof record.bottomPanelHeightPx === 'number') {
      result.bottomPanelHeightPx = clampWorkbenchBottomHeight(record.bottomPanelHeightPx);
    }
    if (typeof record.bottomSplitRatio === 'number') {
      result.bottomSplitRatio = clampWorkbenchBottomSplitRatio(record.bottomSplitRatio);
    }
    if (typeof record.agentSidebarOpen === 'boolean') {
      result.agentSidebarOpen = record.agentSidebarOpen;
    }
    if (typeof record.agentSidebarWidthPx === 'number') {
      result.agentSidebarWidthPx = clampWorkbenchAgentWidth(record.agentSidebarWidthPx);
    }
    return result;
  } catch {
    return {};
  }
}

function writePersistedState(snapshot: WorkbenchNavigationSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: PersistedWorkbenchShellState = {
      sidebarOpen: snapshot.sidebarOpen,
      sidebarWidthPx: snapshot.sidebarWidthPx,
      bottomPanelOpen: snapshot.bottomPanelOpen,
      bottomPanelHeightPx: snapshot.bottomPanelHeightPx,
      bottomSplitRatio: snapshot.bottomSplitRatio,
      agentSidebarOpen: snapshot.agentSidebarOpen,
      agentSidebarWidthPx: snapshot.agentSidebarWidthPx,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* Ignore storage quota or private-mode errors. */
  }
}

export class WorkbenchNavigationStore {
  private snapshot: WorkbenchNavigationSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly persistEnabled: boolean;

  constructor(options?: { readonly persist?: boolean }) {
    this.persistEnabled = options?.persist ?? true;
    const persisted = this.persistEnabled ? readPersistedState() : {};
    this.snapshot = Object.freeze({
      mode: 'chat',
      hasMountedWorkbench: false,
      originContext: null,
      backgroundAiState: 'idle',
      sidebarOpen: persisted.sidebarOpen ?? true,
      sidebarWidthPx: persisted.sidebarWidthPx ?? DEFAULT_WORKBENCH_SIDEBAR_WIDTH,
      activeSidebarKey: null,
      bottomPanelOpen: persisted.bottomPanelOpen ?? true,
      bottomPanelHeightPx: persisted.bottomPanelHeightPx ?? DEFAULT_WORKBENCH_BOTTOM_HEIGHT,
      bottomPanelMaximized: false,
      activeBottomPanelKey: null,
      secondaryBottomPanelKey: null,
      bottomSplitRatio: persisted.bottomSplitRatio ?? DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO,
      activeMainSlotKey: null,
      agentSidebarOpen: persisted.agentSidebarOpen ?? true,
      agentSidebarWidthPx: persisted.agentSidebarWidthPx ?? DEFAULT_WORKBENCH_AGENT_WIDTH,
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): WorkbenchNavigationSnapshot => this.snapshot;

  enterWorkbench = (
    origin: WorkbenchOriginContext,
    options?: { readonly isStreaming?: boolean },
  ): void => {
    const frozenOrigin: WorkbenchOriginContext = Object.freeze({
      sessionId: origin.sessionId,
      projectId: origin.projectId,
      sessionTitle: origin.sessionTitle.trim(),
      returnPath: origin.returnPath,
    });
    const nextAiState: WorkbenchBackgroundAiState = options?.isStreaming ? 'streaming' : 'idle';
    this.update({
      mode: 'workbench',
      hasMountedWorkbench: true,
      originContext: frozenOrigin,
      backgroundAiState: nextAiState,
    });
  };

  returnToChat = (): WorkbenchOriginContext | null => {
    const origin = this.snapshot.originContext;
    if (this.snapshot.mode === 'chat') return origin;
    this.update({
      mode: 'chat',
      backgroundAiState: 'idle',
    });
    return origin;
  };

  toggleWorkbench = (
    origin: WorkbenchOriginContext,
    options?: { readonly isStreaming?: boolean },
  ): WorkbenchViewMode => {
    if (this.snapshot.mode === 'workbench') {
      this.returnToChat();
      return 'chat';
    }
    this.enterWorkbench(origin, options);
    return 'workbench';
  };

  syncOriginSessionTitle = (sessionId: string | null, sessionTitle: string): void => {
    const origin = this.snapshot.originContext;
    if (!origin || !sessionId || origin.sessionId !== sessionId) return;
    const trimmed = sessionTitle.trim();
    if (!trimmed || origin.sessionTitle === trimmed) return;
    this.update({
      originContext: Object.freeze({
        ...origin,
        sessionTitle: trimmed,
      }),
    });
  };

  syncOriginSessionStatus = (isStreaming: boolean): void => {
    if (this.snapshot.mode !== 'workbench') return;
    if (isStreaming) {
      if (this.snapshot.backgroundAiState !== 'streaming') {
        this.update({ backgroundAiState: 'streaming' });
      }
      return;
    }
    if (this.snapshot.backgroundAiState === 'streaming') {
      this.update({ backgroundAiState: 'ready' });
    }
  };

  setSidebarOpen = (open: boolean): void => {
    if (this.snapshot.sidebarOpen === open) return;
    this.update({ sidebarOpen: open }, true);
  };

  toggleSidebar = (): void => {
    this.setSidebarOpen(!this.snapshot.sidebarOpen);
  };

  setSidebarWidth = (widthPx: number): void => {
    const next = clampWorkbenchSidebarWidth(widthPx);
    if (this.snapshot.sidebarWidthPx === next) return;
    this.update({ sidebarWidthPx: next }, true);
  };

  setAgentSidebarOpen = (open: boolean): void => {
    if (this.snapshot.agentSidebarOpen === open) return;
    this.update({ agentSidebarOpen: open }, true);
  };

  toggleAgentSidebar = (): void => {
    this.setAgentSidebarOpen(!this.snapshot.agentSidebarOpen);
  };

  setAgentSidebarWidth = (widthPx: number): void => {
    const next = clampWorkbenchAgentWidth(widthPx);
    if (this.snapshot.agentSidebarWidthPx === next) return;
    this.update({ agentSidebarWidthPx: next }, true);
  };

  setActiveSidebarKey = (key: string | null): void => {
    if (this.snapshot.activeSidebarKey === key && this.snapshot.sidebarOpen) return;
    const openChanged = !this.snapshot.sidebarOpen;
    this.update({ activeSidebarKey: key, sidebarOpen: true }, openChanged);
  };

  setBottomPanelOpen = (open: boolean): void => {
    if (this.snapshot.bottomPanelOpen === open) return;
    this.update({ bottomPanelOpen: open, ...(open ? {} : { bottomPanelMaximized: false }) }, true);
  };

  toggleBottomPanel = (): void => {
    this.setBottomPanelOpen(!this.snapshot.bottomPanelOpen);
  };

  setBottomPanelHeight = (heightPx: number): void => {
    const next = clampWorkbenchBottomHeight(heightPx);
    if (this.snapshot.bottomPanelHeightPx === next && !this.snapshot.bottomPanelMaximized) return;
    this.update({ bottomPanelHeightPx: next, bottomPanelMaximized: false }, true);
  };

  toggleBottomPanelMaximized = (): void => {
    if (!this.snapshot.bottomPanelOpen) {
      this.update({ bottomPanelOpen: true, bottomPanelMaximized: true }, true);
      return;
    }
    this.update({ bottomPanelMaximized: !this.snapshot.bottomPanelMaximized });
  };

  setActiveBottomPanelKey = (key: string | null): void => {
    if (this.snapshot.activeBottomPanelKey === key && this.snapshot.bottomPanelOpen) return;
    const openChanged = !this.snapshot.bottomPanelOpen;
    if (key && this.snapshot.secondaryBottomPanelKey === key) {
      this.update(
        {
          activeBottomPanelKey: key,
          secondaryBottomPanelKey: this.snapshot.activeBottomPanelKey,
          bottomPanelOpen: true,
        },
        openChanged,
      );
      return;
    }
    this.update({ activeBottomPanelKey: key, bottomPanelOpen: true }, openChanged);
  };

  setSecondaryBottomPanelKey = (key: string | null): void => {
    if (key && key === this.snapshot.activeBottomPanelKey) return;
    if (this.snapshot.secondaryBottomPanelKey === key && (!key || this.snapshot.bottomPanelOpen)) {
      return;
    }
    const openChanged = Boolean(key && !this.snapshot.bottomPanelOpen);
    this.update(
      {
        secondaryBottomPanelKey: key,
        ...(key ? { bottomPanelOpen: true } : {}),
      },
      openChanged,
    );
  };

  openBottomSplit = (
    preferredSecondaryKey?: string | null,
    availableKeys: readonly string[] = [],
    resolvedPrimaryKey?: string | null,
  ): void => {
    const primaryKey =
      resolvedPrimaryKey ?? this.snapshot.activeBottomPanelKey ?? availableKeys[0] ?? null;
    if (!primaryKey) return;
    const candidate =
      preferredSecondaryKey && preferredSecondaryKey !== primaryKey
        ? preferredSecondaryKey
        : (availableKeys.find((k) => k !== primaryKey) ?? null);
    if (!candidate) return;
    const openChanged = !this.snapshot.bottomPanelOpen;
    this.update(
      {
        activeBottomPanelKey: primaryKey,
        secondaryBottomPanelKey: candidate,
        bottomPanelOpen: true,
      },
      openChanged,
    );
  };

  closeBottomSplit = (): void => {
    if (this.snapshot.secondaryBottomPanelKey === null) return;
    this.update({ secondaryBottomPanelKey: null });
  };

  setBottomSplitRatio = (ratio: number): void => {
    const next = clampWorkbenchBottomSplitRatio(ratio);
    if (this.snapshot.bottomSplitRatio === next) return;
    this.update({ bottomSplitRatio: next }, true);
  };

  setActiveMainSlotKey = (key: string | null): void => {
    if (this.snapshot.activeMainSlotKey === key) return;
    this.update({ activeMainSlotKey: key });
  };

  private update(patch: Partial<WorkbenchNavigationSnapshot>, persist = false): void {
    this.snapshot = Object.freeze({
      ...this.snapshot,
      ...patch,
    });
    if (persist && this.persistEnabled) {
      writePersistedState(this.snapshot);
    }
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const workbenchNavigationStore = new WorkbenchNavigationStore();
