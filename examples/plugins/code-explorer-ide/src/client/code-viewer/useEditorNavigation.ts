/**
 * @file 封装 CodeViewerSurface 的 LSP 位置跳转、前进/后退导航历史、Find References 与编辑器全局快捷键。
 * @implementation 处理 Alt+Left/Right、鼠标侧键、标签切换快捷键及跨文件引用查询面板联动。
 * @updated 2026-12-26T19:22:00-08:00
 */
import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type {
  AtelierEditorOpenLocationMeta,
  AtelierHostSDK,
  LspLocation,
} from '@atelier/plugin-sdk';
import { getEditorTab } from '../editor-tabs-store';
import type { PluginMessageKey } from '../i18n';
import {
  copyPathWithToast,
  isModalDialogOpenInDom,
  isNonEditorEditableTarget,
  isWorkbenchVisibleInDom,
  matchEditorTabShortcut,
  matchHistoryNavigationMouseButton,
  matchHistoryNavigationShortcut,
  type HistoryNavigationDirection,
} from '../keyboard-navigation';
import {
  basename,
  type BottomDrawerTab,
  type CodeExplorerActions,
  type EditorNavigationHistoryActions,
  type EditorTabsActions,
  type ReferencesPanelActions,
} from '../types';
import type { PendingHistoryNav } from './types';

export interface UseEditorNavigationOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly editorTabs: EditorTabsActions;
  readonly navHistory: EditorNavigationHistoryActions;
  readonly referencesPanel: ReferencesPanelActions;
  readonly pendingClosePath: string | null;
  readonly sdkRef: MutableRefObject<AtelierHostSDK>;
  readonly editorTabsRef: MutableRefObject<EditorTabsActions>;
  readonly activeFilePathRef: MutableRefObject<string>;
  readonly cursorRef: MutableRefObject<{ readonly line: number; readonly column: number }>;
  readonly pendingHistoryNavRef: MutableRefObject<PendingHistoryNav | null>;
  readonly handleDeletedHistoryTargetRef: MutableRefObject<
    ((pending: PendingHistoryNav) => void) | null
  >;
  readonly handleRequestCloseTabRef: MutableRefObject<(targetPath: string) => void>;
  readonly handleSaveAllDirtyTabsRef: MutableRefObject<() => Promise<void>>;
  readonly refQueryGenRef: MutableRefObject<number>;
  readonly handleQuoteToChat: () => Promise<void>;
  readonly handleCopyPath: () => Promise<boolean>;
  readonly focusBottomPanel: (tab: BottomDrawerTab) => void;
  readonly setCursor: Dispatch<SetStateAction<{ readonly line: number; readonly column: number }>>;
  readonly setWrapLines: Dispatch<SetStateAction<boolean>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useEditorNavigation(opts: UseEditorNavigationOptions) {
  const {
    projectId,
    sdk,
    actions,
    editorTabs,
    navHistory,
    referencesPanel,
    pendingClosePath,
    sdkRef,
    editorTabsRef,
    activeFilePathRef,
    cursorRef,
    pendingHistoryNavRef,
    handleDeletedHistoryTargetRef,
    handleRequestCloseTabRef,
    handleSaveAllDirtyTabsRef,
    refQueryGenRef,
    handleQuoteToChat,
    handleCopyPath,
    focusBottomPanel,
    setCursor,
    setWrapLines,
    t,
  } = opts;
  const { setReferencesState } = referencesPanel;

  const handleOpenLocation = useCallback(
    (location: LspLocation, meta?: AtelierEditorOpenLocationMeta) => {
      if (!location.path) return;
      const origin =
        meta?.origin ??
        (activeFilePathRef.current
          ? {
              path: activeFilePathRef.current,
              line: cursorRef.current.line,
              column: cursorRef.current.column,
            }
          : null);
      if (origin) {
        navHistory.recordOrigin(origin, {
          path: location.path,
          line: location.line,
          column: location.column,
        });
      }
      pendingHistoryNavRef.current = null;
      editorTabs.openTab(location.path, location.line, location.column, {
        endLine: location.endLine,
        endColumn: location.endColumn,
      });
      setCursor({ line: location.line, column: location.column });
    },
    [activeFilePathRef, cursorRef, editorTabs, navHistory, pendingHistoryNavRef, setCursor],
  );

  const handleNavigationJump = useCallback(
    (
      origin: { readonly path: string; readonly line: number; readonly column: number },
      target: { readonly path: string; readonly line: number; readonly column: number },
    ) => {
      navHistory.recordOrigin(origin, target);
    },
    [navHistory],
  );

  const executeHistoryNavigation = useCallback(
    (
      direction: HistoryNavigationDirection,
      continueContext?: { readonly previousPath: string; readonly remainingSteps: number },
    ) => {
      const previousPath = continueContext?.previousPath ?? activeFilePathRef.current;
      let remaining = continueContext?.remainingSteps ?? 50;
      const currentEntry =
        !continueContext && activeFilePathRef.current
          ? {
              path: activeFilePathRef.current,
              line: cursorRef.current.line,
              column: cursorRef.current.column,
            }
          : null;

      let stepCurrent = currentEntry;
      while (remaining > 0) {
        remaining -= 1;
        const target =
          direction === 'back' ? navHistory.goBack(stepCurrent) : navHistory.goForward(stepCurrent);
        stepCurrent = null;
        if (!target) {
          if (previousPath) {
            navHistory.rollbackOrigin(direction, previousPath);
          }
          if (
            continueContext?.previousPath &&
            getEditorTab(editorTabs.state, continueContext.previousPath)
          ) {
            navHistory.runWithoutRecording(() => {
              editorTabs.setActiveTab(continueContext.previousPath);
            });
          }
          return;
        }
        const existingTab = getEditorTab(editorTabs.state, target.path);
        if (existingTab?.externalChange === 'deleted' && !existingTab.isDirty) {
          navHistory.prunePath(target.path);
          sdk.ui.toast({
            message: t('editor.navTargetDeleted', { name: basename(target.path) }),
            tone: 'info',
            durationMs: 2400,
          });
          continue;
        }

        navHistory.runWithoutRecording(() => {
          pendingHistoryNavRef.current = existingTab?.loaded
            ? null
            : {
                direction,
                path: target.path,
                previousPath,
                remainingSteps: remaining,
              };
          editorTabs.openTab(target.path, target.line, target.column);
          setCursor({ line: target.line, column: target.column });
        });
        return;
      }
    },
    [activeFilePathRef, cursorRef, editorTabs, navHistory, pendingHistoryNavRef, sdk, setCursor, t],
  );

  handleDeletedHistoryTargetRef.current = (pending: PendingHistoryNav) => {
    editorTabs.closeByPrefix(pending.path);
    navHistory.prunePath(pending.path);
    sdk.ui.toast({
      message: t('editor.navTargetDeleted', { name: basename(pending.path) }),
      tone: 'info',
      durationMs: 2400,
    });
    executeHistoryNavigation(pending.direction, {
      previousPath: pending.previousPath,
      remainingSteps: pending.remainingSteps,
    });
  };

  const pendingClosePathRef = useRef(pendingClosePath);
  pendingClosePathRef.current = pendingClosePath;
  const handleQuoteToChatRef = useRef(handleQuoteToChat);
  handleQuoteToChatRef.current = handleQuoteToChat;
  const handleCopyPathRef = useRef(handleCopyPath);
  handleCopyPathRef.current = handleCopyPath;
  const revealPathInExplorerRef = useRef(actions.revealPathInExplorer);
  revealPathInExplorerRef.current = actions.revealPathInExplorer;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const currentShortcutPrefs = sdkRef.current.workbench.getShortcutPreferences?.();
      const dir = matchHistoryNavigationShortcut(event, undefined, currentShortcutPrefs);
      if (dir) {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        executeHistoryNavigation(dir);
        return;
      }
      const tabAction = matchEditorTabShortcut(event, undefined, currentShortcutPrefs);
      if (!tabAction) return;
      if (pendingClosePathRef.current || isModalDialogOpenInDom()) return;

      if (tabAction.type === 'save-all-tabs') {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleSaveAllDirtyTabsRef.current();
        return;
      }

      if (tabAction.type === 'quote-to-chat') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleQuoteToChatRef.current();
        return;
      }

      if (tabAction.type === 'close-active-tab') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        handleRequestCloseTabRef.current(activeFilePathRef.current);
        return;
      }

      if (tabAction.type === 'reopen-closed-tab') {
        if (isNonEditorEditableTarget(event)) return;
        const reopened = editorTabsRef.current.reopenLastClosedTab();
        if (!reopened) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (tabAction.type === 'cycle-tab') {
        if (isNonEditorEditableTarget(event) || editorTabsRef.current.state.tabs.length <= 1)
          return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.cycleTab(tabAction.direction);
        return;
      }

      if (tabAction.type === 'activate-tab-index') {
        if (isNonEditorEditableTarget(event)) return;
        if (tabAction.index > editorTabsRef.current.state.tabs.length) return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.activateTabByIndex(tabAction.index);
        return;
      }

      if (tabAction.type === 'toggle-word-wrap') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setWrapLines((v) => !v);
        return;
      }

      if (tabAction.type === 'reveal-in-explorer') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        revealPathInExplorerRef.current(activeFilePathRef.current);
        return;
      }

      if (tabAction.type === 'copy-relative-path') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void copyPathWithToast(
          () => handleCopyPathRef.current(),
          () => {
            sdkRef.current.ui.toast({
              message: tRef.current('explorer.menuCopiedRelativePath'),
              tone: 'info',
              durationMs: 1600,
            });
          },
        );
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
    };
    const onMouseUp = (event: MouseEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
      event.stopPropagation();
      executeHistoryNavigation(dir);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
    };
  }, [
    activeFilePathRef,
    editorTabsRef,
    executeHistoryNavigation,
    handleRequestCloseTabRef,
    handleSaveAllDirtyTabsRef,
    sdkRef,
    setWrapLines,
  ]);

  const handleFindReferences = useCallback(
    async (request: { readonly path: string; readonly line: number; readonly column: number }) => {
      const diagApi = sdk.workbench?.diagnostics;
      if (!diagApi || !projectId || !request.path) return;

      refQueryGenRef.current += 1;
      const queryGen = refQueryGenRef.current;

      focusBottomPanel('references');
      setReferencesState({
        path: request.path,
        line: request.line,
        column: request.column,
        loading: true,
        locations: [],
      });

      try {
        const res = await diagApi.getReferences({
          path: request.path,
          line: request.line,
          column: request.column,
          includeDeclaration: true,
          projectId,
        });
        if (refQueryGenRef.current !== queryGen) return;
        if (res.ok) {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            locations: res.data,
          });
        } else {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            error: res.message || 'Language server unavailable for references.',
            locations: [],
          });
        }
      } catch (err) {
        if (refQueryGenRef.current !== queryGen) return;
        setReferencesState({
          path: request.path,
          line: request.line,
          column: request.column,
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to fetch references.',
          locations: [],
        });
      }
    },
    [focusBottomPanel, projectId, refQueryGenRef, sdk, setReferencesState],
  );

  return {
    handleOpenLocation,
    handleNavigationJump,
    executeHistoryNavigation,
    handleFindReferences,
  };
}
