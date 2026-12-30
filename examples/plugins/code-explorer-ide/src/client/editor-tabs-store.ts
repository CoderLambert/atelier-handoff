/**
 * @file 维护 Code Explorer IDE 单实例编辑器的多标签页、最近关闭历史、同名消歧与未保存草稿纯状态机 barrel 入口。
 * @implementation 按职责聚合重导出 editor-tabs/ 下的类型、生命周期、关闭操作及导航/持久化/批量保存子模块，保持对外导出兼容。
 * @updated 2026-12-29T23:25:00-08:00
 */

export {
  EMPTY_EDITOR_TABS_STATE,
  MAX_OPEN_EDITOR_TABS,
  MAX_RECENTLY_CLOSED_TABS,
  type EditorTabEntry,
  type EditorTabRevealRange,
  type EditorTabRevealTarget,
  type EditorTabsState,
  type PersistedEditorTabs,
  type RecentlyClosedTabEntry,
  type SaveAllDirtyTabsOptions,
  type SaveAllDirtyTabsResult,
  isTransientExternalTabPath,
  matchesPathOrPrefix,
} from './editor-tabs/types.js';

export {
  clearTabExternalChange,
  getEditorTab,
  markTabExternalChange,
  markTabLoaded,
  markTabSaved,
  openOrActivateTab,
  updateTabDraft,
  updateTabStat,
} from './editor-tabs/lifecycle.js';

export {
  closeCleanTabs,
  closeEditorTab,
  closeOtherTabs,
  closeTabsByPrefix,
  closeTabsToRight,
  findDirtyTabsByPrefix,
  renameTabPath,
  reopenLastClosedTab,
} from './editor-tabs/close-ops.js';

export {
  activateTabByIndex,
  computeTabDisambiguation,
  cycleEditorTab,
  editorTabsPersistenceKey,
  hydrateEditorTabs,
  parsePersistedEditorTabs,
  runSaveAllDirtyTabs,
  serializeEditorTabs,
} from './editor-tabs/navigation.js';
