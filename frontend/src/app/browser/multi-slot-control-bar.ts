/**
 * @file 提供多宫格分支任务控制栏的状态推导、按项目隔离布局与未处理计数点格式化纯函数。
 * @implementation 按 projectId 隔离 1×1/2×1/2×2 网格布局；按 cloudBinding.tabId 映射任务状态与运行时元数据（tabDetached/pausedByHuman/stalled）为语义徽章色调，未绑定标签平滑回退普通浏览器标题。
 * @updated 2026-12-23T05:59:00-08:00
 */
import type { ActiveWaveTaskSummary, BranchTaskStatus } from '@shared/branch-orchestration';
import type { CloudSessionLaunchResultItem } from '@shared/desktop/cloud-sessions';

export type GridLayoutMode = '1x1' | '2x1' | '2x2';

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
  'running' | 'attention' | 'ready' | 'paused' | 'detached' | 'neutral';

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

export function readProjectGridLayout(
  layoutsByProject: Readonly<Record<string, GridLayoutMode>>,
  projectId: string,
): GridLayoutMode {
  return layoutsByProject[projectId] ?? '1x1';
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
