/**
 * @file 提供多宫格分支任务控制栏的状态推导、按项目隔离布局与未处理计数点格式化纯函数。
 * @implementation 按可用空间和活动标签划分波次任务页，保留手动网格、项目偏好与任务状态映射。
 * @updated 2027-01-02T13:10:26+08:00
 */
import type { ActiveWaveTaskSummary, BranchTaskStatus } from '@shared/branch-orchestration';
import {
  isIdleDefaultBrowserUrl,
  MAX_DESKTOP_BROWSER_LIVE_SLOTS,
  selectLiveGridTabs,
} from '@shared/desktop/browser';
import type { CloudSessionLaunchResultItem } from '@shared/desktop/cloud-sessions';

export type GridLayoutMode = '1x1' | '2x1' | '2x2' | 'all' | 'wave';

export interface LiveGridDimensions {
  readonly maxSlots: number;
  readonly cols: 1 | 2 | 3;
  readonly rows: 1 | 2 | 3;
}

export function resolveLiveGridDimensions(
  layout: GridLayoutMode,
  tabCount: number,
): LiveGridDimensions {
  if (layout === '1x1') return { maxSlots: 1, cols: 1, rows: 1 };
  if (layout === '2x1') return { maxSlots: 2, cols: 2, rows: 1 };
  if (layout === '2x2') return { maxSlots: 4, cols: 2, rows: 2 };
  const clamped = Math.max(1, Math.min(MAX_DESKTOP_BROWSER_LIVE_SLOTS, tabCount));
  if (clamped <= 2) return { maxSlots: clamped, cols: clamped === 1 ? 1 : 2, rows: 1 };
  if (clamped <= 4) return { maxSlots: clamped, cols: 2, rows: 2 };
  if (clamped <= 6) return { maxSlots: clamped, cols: 3, rows: 2 };
  return { maxSlots: clamped, cols: 3, rows: 3 };
}

export interface LiveGridPresentation<T extends { readonly id: string }> {
  readonly previousTabId?: string;
  readonly nextTabId?: string;
  readonly page?: number;
  readonly pages?: number;
  readonly isMaximized: boolean;
  readonly maximizedTabId: string | null;
  readonly liveGridTabs: readonly T[];
  readonly cols: 1 | 2 | 3;
  readonly rows: 1 | 2 | 3;
}

export function resolveLiveGridPresentation<T extends { readonly id: string }>(
  tabs: readonly T[],
  activeTabId: string | undefined,
  effectiveGridLayout: GridLayoutMode,
  maximizedTabId: string | null,
  viewport?: { width: number; height: number },
): LiveGridPresentation<T> {
  if (maximizedTabId && tabs.length >= 2) {
    const target = tabs.find((tab) => tab.id === maximizedTabId);
    if (target) {
      return {
        isMaximized: true,
        maximizedTabId: target.id,
        liveGridTabs: [target],
        cols: 1,
        rows: 1,
      };
    }
  }
  if (effectiveGridLayout === 'wave') {
    // Allow 700×520 per page, plus 2px border, 28px toolbar and 6px gutters.
    const columns = Math.max(1, Math.min(3, Math.floor(((viewport?.width ?? 0) - 6) / 708)));
    const rows = Math.max(1, Math.min(2, Math.floor(((viewport?.height ?? 0) - 6) / 556)));
    const capacity = columns * rows;
    const index = Math.max(
      0,
      tabs.findIndex((tab) => tab.id === activeTabId),
    );
    const start = Math.floor(index / capacity) * capacity;
    const liveGridTabs = tabs.slice(start, start + capacity);
    const cols = Math.min(columns, liveGridTabs.length);
    return {
      isMaximized: false,
      maximizedTabId: null,
      liveGridTabs,
      cols: cols === 3 ? 3 : cols === 2 ? 2 : 1,
      rows: liveGridTabs.length > columns ? 2 : 1,
      page: start / capacity + 1,
      pages: Math.ceil(tabs.length / capacity),
      previousTabId: tabs[start - capacity]?.id,
      nextTabId: tabs[start + capacity]?.id,
    };
  }
  const dims = resolveLiveGridDimensions(effectiveGridLayout, tabs.length);
  return {
    isMaximized: false,
    maximizedTabId: null,
    liveGridTabs:
      effectiveGridLayout === '1x1' ? [] : selectLiveGridTabs(tabs, activeTabId, dims.maxSlots),
    cols: dims.cols,
    rows: dims.rows,
  };
}

export const CLOUD_SESSION_STATUS_I18N_KEY = {
  prefilled: 'cloudSessions.status.prefilled',
  sent: 'cloudSessions.status.sent',
  needs_human_auth: 'cloudSessions.status.needsHumanAuth',
  fallback_clipboard: 'cloudSessions.status.fallbackClipboard',
  failed: 'cloudSessions.status.failed',
} as const satisfies Record<CloudSessionLaunchResultItem['status'], string>;

export const BRANCH_TASK_STATUS_I18N_KEY = {
  draft: 'branchWaves.status.draft',
  conflict_blocked: 'branchWaves.status.conflictBlocked',
  launching: 'branchWaves.status.launching',
  prefilled: 'branchWaves.status.prefilled',
  running: 'branchWaves.status.running',
  needs_human_auth: 'branchWaves.status.needsHumanAuth',
  needs_approval: 'branchWaves.status.needsApproval',
  fallback_clipboard: 'branchWaves.status.fallbackClipboard',
  ready_for_verify: 'branchWaves.status.readyForVerify',
  verifying: 'branchWaves.status.verifying',
  verified: 'branchWaves.status.verified',
  needs_human_review: 'branchWaves.status.needsHumanReview',
  merged: 'branchWaves.status.merged',
  closed: 'branchWaves.status.closed',
  failed: 'branchWaves.status.failed',
} as const satisfies Record<BranchTaskStatus, string>;

export type SlotStatusBadgeKey =
  | (typeof BRANCH_TASK_STATUS_I18N_KEY)[BranchTaskStatus]
  | 'branchWaves.slot.pausedByHuman'
  | 'branchWaves.slot.stalled'
  | 'branchWaves.slot.tabDetached';

export type SlotStatusBadgeTone =
  | 'running'
  | 'attention'
  | 'ready'
  | 'paused'
  | 'detached'
  | 'neutral';

export type SlotControlBarModel =
  | {
      readonly kind: 'browser';
      readonly primaryLabel: string;
      readonly tooltip: string;
    }
  | {
      readonly kind: 'branch-task';
      readonly task: ActiveWaveTaskSummary;
      readonly primaryLabel: string;
      readonly tooltip: string;
      readonly badgeTone: SlotStatusBadgeTone;
      readonly badgeKey: SlotStatusBadgeKey;
      readonly needsAttention: boolean;
    };

export function resolveWaveGridTabs<T extends { id: string; url: string; control?: boolean }>(
  projectId: string,
  allTabs: readonly T[],
  activeTabId: string | undefined,
  tasksByTabId: Readonly<Record<string, ActiveWaveTaskSummary>>,
  launches: readonly (readonly string[] | undefined)[],
) {
  const activeTab = allTabs.find((tab) => tab.id === activeTabId);
  const availableTabs = allTabs.filter(
    (tab) =>
      tab.control ||
      tasksByTabId[tab.id] ||
      !isIdleDefaultBrowserUrl(tab.url) ||
      !launches.some((ids) => ids && !ids.includes(tab.id)),
  );
  const staging = Boolean(activeTab && !availableTabs.includes(activeTab));
  const waveId = activeTab && tasksByTabId[activeTab.id]?.waveId;
  const waveTabs = waveId
    ? availableTabs.filter((tab) => tasksByTabId[tab.id]?.waveId === waveId)
    : [];
  const tabs = staging ? [] : availableTabs;
  const hasWave = waveTabs.length > 1;
  const layoutKey = hasWave ? projectId + '/' + waveId : projectId;
  return { tabs, waveTabs, staging, hasWave, layoutKey };
}

export function readProjectGridLayout(
  layoutsByProject: Readonly<Record<string, GridLayoutMode>>,
  projectId: string,
  hasWave = false,
): GridLayoutMode {
  return layoutsByProject[projectId] ?? (hasWave ? 'wave' : '1x1');
}

export function writeProjectGridLayout(
  layoutsByProject: Readonly<Record<string, GridLayoutMode>>,
  projectId: string,
  layout: GridLayoutMode,
): Record<string, GridLayoutMode> {
  return {
    ...layoutsByProject,
    [projectId]: layout,
  };
}

export function formatAttentionBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 9 ? '9+' : String(Math.floor(count));
}

const ATTENTION_TASK_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'needs_approval',
  'needs_human_auth',
  'failed',
  'needs_human_review',
  'conflict_blocked',
]);

const READY_TASK_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'ready_for_verify',
  'verified',
  'merged',
]);

export function resolveSlotControlBarModel(
  tab: { readonly id: string; readonly title?: string; readonly url?: string },
  boundTask: ActiveWaveTaskSummary | undefined,
  fallbackUntitled = '',
): SlotControlBarModel {
  const browserLabel = tab.title || tab.url || fallbackUntitled;
  if (!boundTask) {
    return {
      kind: 'browser',
      primaryLabel: browserLabel,
      tooltip: tab.url || browserLabel,
    };
  }

  let badgeTone: SlotStatusBadgeTone = 'neutral';
  let badgeKey: SlotStatusBadgeKey = BRANCH_TASK_STATUS_I18N_KEY[boundTask.status];

  if (boundTask.tabDetached) {
    badgeTone = 'detached';
    badgeKey = 'branchWaves.slot.tabDetached';
  } else if (boundTask.pausedByHuman) {
    badgeTone = 'paused';
    badgeKey = 'branchWaves.slot.pausedByHuman';
  } else if (boundTask.stalled) {
    badgeTone = 'attention';
    badgeKey = 'branchWaves.slot.stalled';
  } else if (ATTENTION_TASK_STATUSES.has(boundTask.status)) {
    badgeTone = 'attention';
  } else if (READY_TASK_STATUSES.has(boundTask.status)) {
    badgeTone = 'ready';
  } else if (
    boundTask.status === 'running' ||
    boundTask.status === 'launching' ||
    boundTask.status === 'verifying'
  ) {
    badgeTone = 'running';
  }

  const tooltipLines = [boundTask.title, boundTask.branchName, tab.url].filter(Boolean);
  return {
    kind: 'branch-task',
    task: boundTask,
    primaryLabel: boundTask.branchName,
    tooltip: tooltipLines.join('\n'),
    badgeTone,
    badgeKey,
    needsAttention: boundTask.needsAttention || boundTask.stalled,
  };
}
