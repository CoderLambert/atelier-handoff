/**
 * @file 提供快捷动作执行反馈与定时任务元数据纯函数格式化工具。
 * @implementation 从 use-quick-actions.ts 拆分纯格式化函数与类型，保持主 Hook 低于 550 行软上限。
 * @updated 2026-12-29T05:13:00-08:00
 */
import type { ExternalPluginUpdateAllLocalResponse } from '@shared/plugins';
import type { RunStatus } from '@shared/types';

export interface QuickActionFeedback {
  kind: 'running' | 'success' | 'error';
  text: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export interface ScheduleRunEventDetail {
  taskId?: string;
  taskTitle?: string;
  status?: RunStatus;
  exitCode?: number | null;
  durationMs?: number | null;
  error?: string | null;
}

export function formatScheduleRunMeta(
  detail: ScheduleRunEventDetail,
  formatExitCode: (code: number) => string,
): string {
  const parts: string[] = [];
  if (typeof detail.exitCode === 'number') parts.push(formatExitCode(detail.exitCode));
  if (typeof detail.durationMs === 'number') {
    parts.push(
      detail.durationMs < 1000
        ? `${detail.durationMs}ms`
        : `${(detail.durationMs / 1000).toFixed(1)}s`,
    );
  }
  if (detail.error) parts.push(detail.error.slice(0, 80));
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

export function formatUpdateAllLocalFeedback(
  result: ExternalPluginUpdateAllLocalResponse,
  tPlugins: (key: string, params?: Record<string, string | number>) => string,
): QuickActionFeedback {
  const parts: string[] = [];
  if (
    result.updatedCount === 0 &&
    result.needsConfirmationCount === 0 &&
    result.failedCount === 0
  ) {
    parts.push(tPlugins('external.updateAllLocalAllUpToDate', { count: result.total }));
  } else {
    parts.push(
      tPlugins('external.updateAllLocalSummary', {
        updated: result.updatedCount,
        upToDate: result.upToDateCount,
      }),
    );
  }
  if (result.needsConfirmationCount > 0) {
    parts.push(
      tPlugins('external.updateAllLocalNeedsConfirm', {
        count: result.needsConfirmationCount,
      }),
    );
  }
  if (result.failedCount > 0) {
    parts.push(tPlugins('external.updateAllLocalFailed', { count: result.failedCount }));
  }
  return {
    kind: result.failedCount > 0 ? 'error' : 'success',
    text: parts.join(' '),
  };
}
