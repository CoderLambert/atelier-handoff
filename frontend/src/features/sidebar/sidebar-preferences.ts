/**
 * @file 侧栏偏好设置模块的聚合导出门面。
 * @implementation 复导出 types、storage、sort 与 reorder 子模块，保持既有调用方路径稳定。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  clampVisibleSessionLimit,
  DEFAULT_FILTERS,
  DEFAULT_SIDEBAR_PREFERENCES,
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  MAX_SIDEBAR_VISIBLE_SESSIONS,
  MIN_SIDEBAR_VISIBLE_SESSIONS,
  VISIBLE_SESSION_PRESETS,
  type DropPosition,
  type SidebarFilterState,
  type SidebarGroupBy,
  type SidebarPreferences,
  type SidebarProjectSort,
  type SidebarSessionSort,
} from './types';
export {
  clearSidebarFilters,
  hasActiveSidebarFilters,
  hasCustomSidebarPreferences,
  parseSidebarPreferences,
  readPreferencesSnapshot,
  resetSidebarPreferences,
  setSidebarArchivedOnly,
  setSidebarAutoPinActive,
  setSidebarGroupBy,
  setSidebarProjectSort,
  setSidebarSessionSort,
  setSidebarShowAllSessions,
  setSidebarShowProjectSubtitle,
  setSidebarShowRelativeTime,
  setSidebarVisibleSessionLimit,
  toggleSidebarFilter,
  useSidebarPreferences,
  writePreferences,
} from './storage';
export {
  applyProjectOrder,
  applySessionOrder,
  sliceVisibleSessionNodes,
  sortProjectGroups,
  sortSessionNodes,
} from './sort';
export {
  computeNextGroupSessionOrder,
  moveIdByStep,
  moveSidebarPinnedSession,
  moveSidebarProject,
  moveSidebarSession,
  pinSidebarSession,
  reorderIdList,
  resetAllSidebarOrders,
  resetSidebarGroupOrder,
  unpinSidebarSession,
  updateSidebarPinnedOrder,
  updateSidebarProjectOrder,
  updateSidebarSessionOrder,
} from './reorder';
