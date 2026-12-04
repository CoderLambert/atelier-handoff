/**
 * @file 定义侧栏偏好设置的类型、默认值常量与可见条数边界裁剪。
 * @implementation 集中维护侧栏分组、排序、筛选与重排契约，供 storage、sort 与 reorder 子模块共享。
 * @updated 2026-12-04T06:42:00Z
 */

export const DEFAULT_SIDEBAR_VISIBLE_SESSIONS = 6;
export const MIN_SIDEBAR_VISIBLE_SESSIONS = 1;
export const MAX_SIDEBAR_VISIBLE_SESSIONS = 50;
export const VISIBLE_SESSION_PRESETS = [3, 6, 10] as const;

export type DropPosition = 'before' | 'after';
export type SidebarGroupBy = 'project' | 'status' | 'none';
export type SidebarSessionSort = 'updated' | 'created' | 'title' | 'manual';
export type SidebarProjectSort = 'custom' | 'recent' | 'name';

export interface SidebarFilterState {
  readonly running: boolean;
  readonly unread: boolean;
  readonly scheduled: boolean;
}

export interface SidebarPreferences {
  readonly defaultVisibleSessions: number;
  readonly showAllSessions: boolean;
  readonly groupBy: SidebarGroupBy;
  readonly sessionSort: SidebarSessionSort;
  readonly projectSort: SidebarProjectSort;
  readonly filters: SidebarFilterState;
  readonly showRelativeTime: boolean;
  readonly showProjectSubtitle: boolean;
  readonly autoPinActive: boolean;
  readonly archivedOnly: boolean;
  readonly pinnedSessionIds: readonly string[];
  readonly projectOrder: readonly string[];
  readonly sessionOrderByGroup: Readonly<Record<string, readonly string[]>>;
}

export const DEFAULT_FILTERS: SidebarFilterState = {
  running: false,
  unread: false,
  scheduled: false,
};

export const DEFAULT_SIDEBAR_PREFERENCES: SidebarPreferences = {
  defaultVisibleSessions: DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  showAllSessions: false,
  groupBy: 'project',
  sessionSort: 'created',
  projectSort: 'custom',
  filters: DEFAULT_FILTERS,
  showRelativeTime: true,
  showProjectSubtitle: true,
  autoPinActive: false,
  archivedOnly: false,
  pinnedSessionIds: [],
  projectOrder: [],
  sessionOrderByGroup: {},
};

export function clampVisibleSessionLimit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SIDEBAR_VISIBLE_SESSIONS;
  return Math.max(
    MIN_SIDEBAR_VISIBLE_SESSIONS,
    Math.min(MAX_SIDEBAR_VISIBLE_SESSIONS, Math.round(value)),
  );
}
