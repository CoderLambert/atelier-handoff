/**
 * @file 维护 Code Explorer IDE 的递归分屏编辑器组树（左右/上下任意嵌套）与共享文件缓冲区纯状态机入口。
 * @implementation 聚合 editor-groups/ 下的类型、树操作、标签操作、缓冲区操作与持久化模块，保持外部具名导入契约不变。
 * @updated 2026-12-26T19:10:00-08:00
 */
export {
  DEFAULT_GROUP_ID,
  MAX_EDITOR_GROUPS,
  type EditorGroupBranch,
  type EditorGroupLeaf,
  type EditorGroupNode,
  type EditorGroupsState,
  type PersistedEditorGroupsV2,
  type PersistedGroupBranch,
  type PersistedGroupLeaf,
  type PersistedGroupNode,
  type SharedFileBuffer,
  type SplitOrientation,
} from './editor-groups/types';
export {
  createEmptyBuffer,
  createEmptyEditorGroupsState,
  findGroupLeaf,
  getActiveGroup,
  getAllOpenPaths,
  getGroupTabEntries,
  isSplitLayout,
  listGroupLeaves,
} from './editor-groups/tree';
export {
  activateTabByIndexInActiveGroup,
  closeCleanTabsInGroup,
  closeGroup,
  closeOtherTabsInGroup,
  closeTabInGroup,
  closeTabsToRightInGroup,
  cycleTabInActiveGroup,
  focusAdjacentGroup,
  focusGroup,
  moveTabBetweenGroups,
  openFileInGroup,
  reopenLastClosedTabInActiveGroup,
  resizeBranch,
  splitGroup,
} from './editor-groups/tab-actions';
export {
  clearBufferExternalChange,
  closePathsByPrefixAcrossGroups,
  findDirtyBuffersByPrefix,
  getDirtyBuffers,
  markBufferExternalChange,
  markBufferLoaded,
  markBufferSaved,
  renamePathAcrossGroups,
  updateBufferDraft,
  updateBufferStat,
} from './editor-groups/buffer-actions';
export {
  editorGroupsPersistenceKey,
  hydrateEditorGroups,
  parsePersistedEditorGroups,
  serializeEditorGroups,
} from './editor-groups/persistence';
