/**
 * @file 工作台导航状态机的常量边界、类型定义、槽位键解析与 localStorage 持久化辅助。
 * @implementation 集中管理四区尺寸限制、clamp 函数、槽位回退解析及浏览器持久化读写。
 * @updated 2026-12-26T06:50:00-08:00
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

export interface PersistedWorkbenchShellState {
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

export function readPersistedWorkbenchState(): PersistedWorkbenchShellState {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const record = parsed as Record<string, unknown>;
    const result: PersistedWorkbenchShellState = {};
    if (typeof record.sidebarOpen === 'boolean') result.sidebarOpen = record.sidebarOpen;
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

export function writePersistedWorkbenchState(snapshot: WorkbenchNavigationSnapshot): void {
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
