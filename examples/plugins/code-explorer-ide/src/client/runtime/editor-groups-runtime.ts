/**
 * @file 管理 Code Explorer IDE 多编辑器组状态机、导航历史与磁盘外部变更同步运行时。
 * @implementation 负责 sdk.storage 持久化恢复、标签页与分屏操作 Hook、文件监听防抖同步及外部修改自动拉取。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { useEffect, useMemo, useState } from 'react';
import {
  createEditorNavigationHistoryStore,
  peekBackTarget,
  peekForwardTarget,
  type AtelierHostSDK,
  type ProjectNavigationHistoryState,
} from '@atelier/plugin-sdk';
import type { EditorTabEntry, EditorTabsState } from '../editor-tabs-store';
import {
  activateTabByIndexInActiveGroup,
  clearBufferExternalChange,
  closeCleanTabsInGroup,
  closeGroup,
  closeOtherTabsInGroup,
  closePathsByPrefixAcrossGroups,
  closeTabInGroup,
  closeTabsToRightInGroup,
  createEmptyEditorGroupsState,
  cycleTabInActiveGroup,
  editorGroupsPersistenceKey,
  findDirtyBuffersByPrefix,
  focusAdjacentGroup,
  focusGroup,
  getActiveGroup,
  getAllOpenPaths,
  getGroupTabEntries,
  hydrateEditorGroups,
  markBufferExternalChange,
  markBufferLoaded,
  markBufferSaved,
  moveTabBetweenGroups,
  openFileInGroup,
  parsePersistedEditorGroups,
  renamePathAcrossGroups,
  reopenLastClosedTabInActiveGroup,
  resizeBranch,
  serializeEditorGroups,
  splitGroup,
  updateBufferDraft,
  updateBufferStat,
  type EditorGroupsState,
} from '../editor-groups-store';
import {
  CODE_EDITOR_RESOURCE_KEY,
  OPEN_TABS_STORAGE_KEY,
  scopeKey,
  type EditorNavigationHistoryActions,
  type EditorTabsActions,
  type FileStatResponse,
  type ReadFileResponse,
} from '../types';

export interface EditorGroupsRuntime {
  readonly useEditorTabs: (projectId: string | null) => EditorTabsActions;
  readonly useNavigationHistory: (projectId: string | null) => EditorNavigationHistoryActions;
  readonly openFileInProjectGroup: (
    projectId: string | null,
    filePath: string,
    revealLine?: number,
    revealColumn?: number,
  ) => void;
  readonly syncOpenTabsFromDisk: (projectId: string | null, rawPaths: readonly string[]) => void;
  readonly dispose: () => void;
}

export function createEditorGroupsRuntime(
  sdk: AtelierHostSDK,
  onEnsureAiTouchedChannel: (projectId: string | null) => void,
): EditorGroupsRuntime {
  const MAX_AUTO_SYNC_FILE_BYTES = 2 * 1024 * 1024;
  const externalSyncGens = new Map<string, number>();
  const watchSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const groupsByProject = new Map<string, EditorGroupsState>();
  const tabsListeners = new Set<(changedScope: string, next: EditorGroupsState) => void>();
  const tabsHydratedScopes = new Set<string>();
  const tabsAutoOpenedScopes = new Set<string>();
  const tabsLoadPromises = new Map<string, Promise<void>>();
  let tabsStoreDisposed = false;

  function getGroupsState(projectId: string | null): EditorGroupsState {
    return groupsByProject.get(scopeKey(projectId)) ?? createEmptyEditorGroupsState();
  }

  function projectGroupsToTabsState(groupsState: EditorGroupsState): EditorTabsState {
    const activeGroup = getActiveGroup(groupsState);
    const tabs = getGroupTabEntries(groupsState, activeGroup);
    return groupsState.recentlyClosed && groupsState.recentlyClosed.length > 0
      ? { tabs, activePath: activeGroup.activePath, recentlyClosed: groupsState.recentlyClosed }
      : { tabs, activePath: activeGroup.activePath };
  }

  function persistGroupsState(scope: string, state: EditorGroupsState): void {
    if (tabsStoreDisposed) return;
    const payload = serializeEditorGroups(state);
    void Promise.resolve(sdk.storage?.put?.(OPEN_TABS_STORAGE_KEY, payload, scope)).catch(
      () => undefined,
    );
  }

  function loadPersistedTabs(projectId: string | null): Promise<void> {
    const scope = scopeKey(projectId);
    if (tabsHydratedScopes.has(scope)) return Promise.resolve();
    const existingPromise = tabsLoadPromises.get(scope);
    if (existingPromise) return existingPromise;

    const task = (async () => {
      try {
        const item = await sdk.storage?.get?.(OPEN_TABS_STORAGE_KEY, scope);
        if (tabsStoreDisposed) return;
        const persisted = parsePersistedEditorGroups(item?.value);
        tabsHydratedScopes.add(scope);
        const current = groupsByProject.get(scope) ?? createEmptyEditorGroupsState();
        const currentOpenPaths = getAllOpenPaths(current);
        if (persisted) {
          const merged = hydrateEditorGroups(current, persisted);
          const mergedOpenPaths = getAllOpenPaths(merged);
          if (merged !== current) {
            groupsByProject.set(scope, merged);
            for (const listener of tabsListeners) listener(scope, merged);
          }
          if (currentOpenPaths.length > 0) {
            persistGroupsState(scope, merged);
          } else {
            const activePath = getActiveGroup(merged).activePath;
            if (activePath && mergedOpenPaths.length > 0 && !tabsAutoOpenedScopes.has(scope)) {
              tabsAutoOpenedScopes.add(scope);
              sdk.ui.openSurface({
                surfaceId: 'code-viewer',
                resourceKey: CODE_EDITOR_RESOURCE_KEY,
                title: 'Code Editor',
                params: { path: activePath, ...(projectId ? { projectId } : {}) },
              });
            }
          }
        } else if (currentOpenPaths.length > 0) {
          persistGroupsState(scope, current);
        }
      } catch {
        tabsHydratedScopes.add(scope);
      } finally {
        tabsLoadPromises.delete(scope);
      }
    })();

    tabsLoadPromises.set(scope, task);
    return task;
  }

  function updateGroupsState(
    projectId: string | null,
    updater: (prev: EditorGroupsState) => EditorGroupsState,
  ): void {
    const scope = scopeKey(projectId);
    const prev = groupsByProject.get(scope) ?? createEmptyEditorGroupsState();
    const next = updater(prev);
    if (next === prev) return;
    groupsByProject.set(scope, next);
    for (const listener of tabsListeners) listener(scope, next);

    if (editorGroupsPersistenceKey(prev) !== editorGroupsPersistenceKey(next)) {
      scheduleWatchPathsSync(projectId, next);
      if (tabsHydratedScopes.has(scope)) {
        persistGroupsState(scope, next);
      } else {
        void loadPersistedTabs(projectId);
      }
    }
  }

  function useEditorTabs(projectId: string | null): EditorTabsActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({ scope, value: getGroupsState(projectId) }));
    const groupsState = entry.scope === scope ? entry.value : getGroupsState(projectId);
    const state = useMemo(() => projectGroupsToTabsState(groupsState), [groupsState]);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: getGroupsState(projectId) });
      const listener = (changedScope: string, next: EditorGroupsState) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      };
      tabsListeners.add(listener);
      void loadPersistedTabs(projectId);
      onEnsureAiTouchedChannel(projectId);
      scheduleWatchPathsSync(projectId, getGroupsState(projectId));
      return () => {
        alive = false;
        tabsListeners.delete(listener);
      };
    }, [projectId, scope]);

    return useMemo<EditorTabsActions>(
      () => ({
        state,
        groupsState,
        getBuffer: (path) => getGroupsState(projectId).buffers[path],
        updateBuffer: (path, change) =>
          updateGroupsState(projectId, (prev) => {
            const current = prev.buffers[path];
            if (!current) return prev;
            const next = change(current);
            return next === current
              ? prev
              : { ...prev, buffers: { ...prev.buffers, [path]: next } };
          }),
        openTab: (filePath, revealLine, revealColumn, range) =>
          updateGroupsState(projectId, (prev) =>
            openFileInGroup(prev, filePath, { revealLine, revealColumn, range }),
          ),
        setActiveTab: (filePath) =>
          updateGroupsState(projectId, (prev) => openFileInGroup(prev, filePath)),
        clearExternalChange: (filePath) =>
          updateGroupsState(projectId, (prev) => clearBufferExternalChange(prev, filePath)),
        markLoaded: (filePath, content, options) =>
          updateGroupsState(projectId, (prev) =>
            markBufferLoaded(prev, filePath, content, options),
          ),
        updateStat: (filePath, options) =>
          updateGroupsState(projectId, (prev) => updateBufferStat(prev, filePath, options)),
        updateDraft: (filePath, nextDraft) =>
          updateGroupsState(projectId, (prev) => updateBufferDraft(prev, filePath, nextDraft)),
        markSaved: (filePath, savedContent, options) =>
          updateGroupsState(projectId, (prev) =>
            markBufferSaved(prev, filePath, savedContent, options),
          ),
        closeTab: (filePath, cursor) =>
          updateGroupsState(projectId, (prev) =>
            closeTabInGroup(prev, prev.activeGroupId, filePath, cursor),
          ),
        reopenLastClosedTab: () => {
          let reopenedPath: string | null = null;
          updateGroupsState(projectId, (prev) => {
            const res = reopenLastClosedTabInActiveGroup(prev);
            reopenedPath = res.reopenedPath;
            return res.state;
          });
          return reopenedPath;
        },
        cycleTab: (direction) =>
          updateGroupsState(projectId, (prev) => cycleTabInActiveGroup(prev, direction)),
        activateTabByIndex: (oneBasedIndex) =>
          updateGroupsState(projectId, (prev) =>
            activateTabByIndexInActiveGroup(prev, oneBasedIndex),
          ),
        closeOtherTabs: (keepPath) =>
          updateGroupsState(projectId, (prev) =>
            closeOtherTabsInGroup(prev, prev.activeGroupId, keepPath),
          ),
        closeTabsToRight: (anchorPath) =>
          updateGroupsState(projectId, (prev) =>
            closeTabsToRightInGroup(prev, prev.activeGroupId, anchorPath),
          ),
        closeCleanTabs: () =>
          updateGroupsState(projectId, (prev) => closeCleanTabsInGroup(prev, prev.activeGroupId)),
        renamePath: (fromPath, toPath) => {
          updateGroupsState(projectId, (prev) => renamePathAcrossGroups(prev, fromPath, toPath));
          navHistoryStore.remapPath(projectId, fromPath, toPath);
        },
        closeByPrefix: (targetPath) => {
          updateGroupsState(projectId, (prev) => closePathsByPrefixAcrossGroups(prev, targetPath));
          navHistoryStore.prunePath(projectId, targetPath);
        },
        findDirtyByPrefix: (targetPath): readonly EditorTabEntry[] =>
          findDirtyBuffersByPrefix(getGroupsState(projectId), targetPath).map((buf) => ({
            ...buf,
            revealSeq: 0,
          })),
        focusGroup: (groupId) => updateGroupsState(projectId, (prev) => focusGroup(prev, groupId)),
        focusAdjacentGroup: (direction) =>
          updateGroupsState(projectId, (prev) => focusAdjacentGroup(prev, direction)),
        splitGroup: (groupId, orientation, filePath) =>
          updateGroupsState(projectId, (prev) => splitGroup(prev, groupId, orientation, filePath)),
        closeGroup: (groupId) => updateGroupsState(projectId, (prev) => closeGroup(prev, groupId)),
        openTabInGroup: (groupId, filePath, revealLine, revealColumn, range) =>
          updateGroupsState(projectId, (prev) =>
            openFileInGroup(prev, filePath, { groupId, revealLine, revealColumn, range }),
          ),
        closeTabInGroup: (groupId, filePath, cursor) =>
          updateGroupsState(projectId, (prev) => closeTabInGroup(prev, groupId, filePath, cursor)),
        closeOtherTabsInGroup: (groupId, keepPath) =>
          updateGroupsState(projectId, (prev) => closeOtherTabsInGroup(prev, groupId, keepPath)),
        closeTabsToRightInGroup: (groupId, anchorPath) =>
          updateGroupsState(projectId, (prev) =>
            closeTabsToRightInGroup(prev, groupId, anchorPath),
          ),
        closeCleanTabsInGroup: (groupId) =>
          updateGroupsState(projectId, (prev) => closeCleanTabsInGroup(prev, groupId)),
        moveTabBetweenGroups: (fromGroupId, toGroupId, filePath, targetIndex) =>
          updateGroupsState(projectId, (prev) =>
            moveTabBetweenGroups(prev, fromGroupId, toGroupId, filePath, targetIndex),
          ),
        resizeBranch: (branchId, sizes) =>
          updateGroupsState(projectId, (prev) => resizeBranch(prev, branchId, sizes)),
      }),
      [groupsState, projectId, state],
    );
  }

  /* ── Shared Project-Scoped Editor Navigation History Store ── */
  const navHistoryStore = createEditorNavigationHistoryStore();

  function useNavigationHistory(projectId: string | null): EditorNavigationHistoryActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState<{
      readonly scope: string;
      readonly value: ProjectNavigationHistoryState;
    }>(() => ({ scope, value: navHistoryStore.getState(projectId) }));
    const state = entry.scope === scope ? entry.value : navHistoryStore.getState(projectId);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: navHistoryStore.getState(projectId) });
      const unsub = navHistoryStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) {
          setEntry({ scope, value: next });
        }
      });
      return () => {
        alive = false;
        unsub();
      };
    }, [projectId, scope]);

    return useMemo<EditorNavigationHistoryActions>(
      () => ({
        state,
        backTarget: peekBackTarget(state),
        forwardTarget: peekForwardTarget(state),
        recordOrigin: (origin, target) => navHistoryStore.recordOrigin(projectId, origin, target),
        goBack: (current) => navHistoryStore.goBack(projectId, current),
        goForward: (current) => navHistoryStore.goForward(projectId, current),
        prunePath: (deletedPath) => navHistoryStore.prunePath(projectId, deletedPath),
        remapPath: (fromPath, toPath) => navHistoryStore.remapPath(projectId, fromPath, toPath),
        rollbackOrigin: (direction, originPath) =>
          navHistoryStore.rollbackOrigin(projectId, direction, originPath),
        isRecordingSuppressed: () => navHistoryStore.isRecordingSuppressed(),
        runWithoutRecording: (fn) => navHistoryStore.runWithoutRecording(fn),
      }),
      [projectId, state],
    );
  }

  const scheduleWatchPathsSync = (projectId: string | null, state: EditorGroupsState): void => {
    if (tabsStoreDisposed) return;
    const key = scopeKey(projectId);
    const prevTimer = watchSyncTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);
    const paths = getAllOpenPaths(state);
    const timer = setTimeout(() => {
      watchSyncTimers.delete(key);
      if (tabsStoreDisposed) return;
      void sdk.worker.call('fs.setWatchedFiles', { paths }, { projectId }).catch(() => undefined);
    }, 120);
    watchSyncTimers.set(key, timer);
  };

  const syncOpenTabsFromDisk = (projectId: string | null, rawPaths: readonly string[]): void => {
    if (tabsStoreDisposed || !Array.isArray(rawPaths) || rawPaths.length === 0) return;
    const key = scopeKey(projectId);
    const uniquePaths = new Set<string>();
    for (const raw of rawPaths) {
      if (typeof raw !== 'string') continue;
      const normalized = raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
      if (normalized) uniquePaths.add(normalized);
    }
    if (uniquePaths.size === 0) return;

    const currentGroups = getGroupsState(projectId);
    for (const filePath of uniquePaths) {
      const buf = currentGroups.buffers[filePath];
      if (!buf) continue;

      const genKey = `${key}::${filePath}`;
      const nextGen = (externalSyncGens.get(genKey) ?? 0) + 1;
      externalSyncGens.set(genKey, nextGen);

      // Stat first: detect external deletion, skip self-save echoes, and guard huge files before reading.
      void sdk.worker.call<FileStatResponse>('fs.stat', { path: filePath }, { projectId }).then(
        async (st) => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const liveBuf = getGroupsState(projectId).buffers[filePath];
          if (!liveBuf) return;

          const mtimeMs =
            typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs) ? st.mtimeMs : undefined;
          const fileSize = st?.size !== undefined ? Number(st.size) || 0 : 0;

          if (
            liveBuf.loaded &&
            mtimeMs !== undefined &&
            liveBuf.mtimeMs !== undefined &&
            Math.abs(mtimeMs - liveBuf.mtimeMs) < 1
          ) {
            return;
          }

          if (liveBuf.binary || liveBuf.isDirty || fileSize > MAX_AUTO_SYNC_FILE_BYTES) {
            updateGroupsState(projectId, (prev) =>
              markBufferExternalChange(prev, filePath, 'modified'),
            );
            return;
          }

          const readRes = await sdk.worker.call<ReadFileResponse>(
            'fs.readFile',
            { path: filePath },
            { projectId },
          );
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const freshContent = String(readRes?.content ?? '');
          updateGroupsState(projectId, (prev) => {
            const latest = prev.buffers[filePath];
            if (!latest) return prev;
            if (latest.binary || latest.isDirty) {
              return markBufferExternalChange(prev, filePath, 'modified');
            }
            if (
              latest.loaded &&
              latest.savedContent === freshContent &&
              mtimeMs === latest.mtimeMs
            ) {
              return prev;
            }
            return markBufferLoaded(prev, filePath, freshContent, {
              mtimeMs,
              fileSize,
              forceReload: false,
            });
          });
        },
        () => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          updateGroupsState(projectId, (prev) =>
            markBufferExternalChange(prev, filePath, 'deleted'),
          );
        },
      );
    }
  };

  return {
    useEditorTabs,
    useNavigationHistory,
    openFileInProjectGroup(projectId, filePath, revealLine, revealColumn) {
      updateGroupsState(projectId, (prev) =>
        openFileInGroup(prev, filePath, {
          revealLine,
          revealColumn,
        }),
      );
    },
    syncOpenTabsFromDisk,
    dispose() {
      tabsStoreDisposed = true;
      for (const timer of watchSyncTimers.values()) clearTimeout(timer);
      watchSyncTimers.clear();
      externalSyncGens.clear();
      groupsByProject.clear();
      tabsListeners.clear();
      tabsHydratedScopes.clear();
      tabsAutoOpenedScopes.clear();
      tabsLoadPromises.clear();
    },
  };
}
