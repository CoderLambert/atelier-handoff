/**
 * @file 维护全屏工作台（WorkbenchShell）与会话页双向快切的状态机及四区布局状态。
 * @implementation 独立管理 mode（chat/workbench）、来源会话上下文、后台 AI 生成态与侧栏/底栏开关及尺寸，持久化与边界约束委托给 workbench-navigation-persistence。
 * @updated 2026-12-26T06:50:00-08:00
 */
import {
  buildSlotItemKey,
  clampWorkbenchAgentWidth,
  clampWorkbenchBottomHeight,
  clampWorkbenchBottomSplitRatio,
  clampWorkbenchSidebarWidth,
  DEFAULT_WORKBENCH_AGENT_WIDTH,
  DEFAULT_WORKBENCH_BOTTOM_HEIGHT,
  DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO,
  DEFAULT_WORKBENCH_SIDEBAR_WIDTH,
  MAX_WORKBENCH_AGENT_WIDTH,
  MAX_WORKBENCH_BOTTOM_HEIGHT,
  MAX_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MAX_WORKBENCH_SIDEBAR_WIDTH,
  MIN_WORKBENCH_AGENT_WIDTH,
  MIN_WORKBENCH_BOTTOM_HEIGHT,
  MIN_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MIN_WORKBENCH_SIDEBAR_WIDTH,
  readPersistedWorkbenchState,
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
  writePersistedWorkbenchState,
  type WorkbenchBackgroundAiState,
  type WorkbenchNavigationSnapshot,
  type WorkbenchOriginContext,
  type WorkbenchViewMode,
} from './workbench-navigation-persistence';

export {
  buildSlotItemKey,
  clampWorkbenchAgentWidth,
  clampWorkbenchBottomHeight,
  clampWorkbenchBottomSplitRatio,
  clampWorkbenchSidebarWidth,
  DEFAULT_WORKBENCH_AGENT_WIDTH,
  DEFAULT_WORKBENCH_BOTTOM_HEIGHT,
  DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO,
  DEFAULT_WORKBENCH_SIDEBAR_WIDTH,
  MAX_WORKBENCH_AGENT_WIDTH,
  MAX_WORKBENCH_BOTTOM_HEIGHT,
  MAX_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MAX_WORKBENCH_SIDEBAR_WIDTH,
  MIN_WORKBENCH_AGENT_WIDTH,
  MIN_WORKBENCH_BOTTOM_HEIGHT,
  MIN_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MIN_WORKBENCH_SIDEBAR_WIDTH,
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
};
export type {
  WorkbenchBackgroundAiState,
  WorkbenchNavigationSnapshot,
  WorkbenchOriginContext,
  WorkbenchViewMode,
};

export class WorkbenchNavigationStore {
  private snapshot: WorkbenchNavigationSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly persistEnabled: boolean;

  constructor(options?: { readonly persist?: boolean }) {
    this.persistEnabled = options?.persist ?? true;
    const persisted = this.persistEnabled ? readPersistedWorkbenchState() : {};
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
    this.update({ mode: 'chat', backgroundAiState: 'idle' });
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
    this.update({ originContext: Object.freeze({ ...origin, sessionTitle: trimmed }) });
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
      { secondaryBottomPanelKey: key, ...(key ? { bottomPanelOpen: true } : {}) },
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
    this.snapshot = Object.freeze({ ...this.snapshot, ...patch });
    if (persist && this.persistEnabled) writePersistedWorkbenchState(this.snapshot);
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
