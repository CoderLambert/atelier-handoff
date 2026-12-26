/**
 * @file 编辑器位置导航历史纯状态模块（重导出自 shared/plugins/editor-navigation-history.ts）。
 * @implementation 保持前端代码目录入口稳定，底层由共享纯状态模块提供按 projectId 隔离的 backStack/forwardStack、50 条上限、同文件 <= 3 行合并去重与防反向污染能力。
 * @updated 2026-12-26T12:20:00-06:00
 */

export {
  createEditorNavigationHistoryStore,
  EMPTY_NAVIGATION_HISTORY,
  isSameFileNearby,
  MAX_NAVIGATION_HISTORY_ENTRIES,
  navigateBack,
  navigateForward,
  normalizeNavigationEntry,
  peekBackTarget,
  peekForwardTarget,
  pruneNavigationPath,
  recordNavigationOrigin,
  remapNavigationPath,
  rollbackNavigationOrigin,
  SAME_FILE_MERGE_LINE_THRESHOLD,
  type EditorNavigationEntry,
  type EditorNavigationHistoryStore,
  type NavigationStepResult,
  type ProjectNavigationHistoryState,
} from '@shared/plugins/editor-navigation-history';
