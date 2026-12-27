/**
 * @file 同步外部 openSurface 路由参数至多标签存储并处理项目切换时的编辑器状态重置。
 * @implementation 在 projectId 切换时清空冲突、媒体错误、只读集合与选区；在同项目内去重 syncKey 并记录导航历史起点。
 * @updated 2026-12-27T02:40:00-06:00
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect } from 'react';
import type { CodeExplorerActions } from '../types';
import type { ConflictState, PendingHistoryNav } from './types';

type EditorTabsHandle = ReturnType<CodeExplorerActions['useEditorTabs']>;
type NavHistoryHandle = ReturnType<CodeExplorerActions['useNavigationHistory']>;

export interface UseEditorParamSyncOptions {
  readonly projectId: string | null;
  readonly params?: Record<string, unknown>;
  readonly paramPath: string;
  readonly paramHighlightLine: number;
  readonly paramHighlightColumn: number;
  readonly refreshSeq: number;
  readonly editorTabs: EditorTabsHandle;
  readonly navHistory: NavHistoryHandle;
  readonly prevProjectIdRef: MutableRefObject<string | null>;
  readonly refQueryGenRef: MutableRefObject<number>;
  readonly lastSyncedParamRef: MutableRefObject<string>;
  readonly activeFilePathRef: MutableRefObject<string>;
  readonly cursorRef: MutableRefObject<{ readonly line: number; readonly column: number }>;
  readonly pendingHistoryNavRef: MutableRefObject<PendingHistoryNav | null>;
  readonly resetTabViewerOverrides: () => void;
  readonly setReadOnlyPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setPendingClosePath: Dispatch<SetStateAction<string | null>>;
  readonly setConflictsByPath: Dispatch<SetStateAction<Readonly<Record<string, ConflictState>>>>;
  readonly setError: Dispatch<SetStateAction<string>>;
  readonly setMediaError: Dispatch<SetStateAction<string>>;
  readonly setMediaLoading: Dispatch<SetStateAction<boolean>>;
  readonly setMediaOversized: Dispatch<SetStateAction<boolean>>;
  readonly setSelection: Dispatch<
    SetStateAction<{
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string;
    } | null>
  >;
  readonly setStreaming: Dispatch<SetStateAction<boolean>>;
  readonly setStatPending: Dispatch<SetStateAction<boolean>>;
}

export function useEditorParamSync({
  projectId,
  params,
  paramPath,
  paramHighlightLine,
  paramHighlightColumn,
  refreshSeq,
  editorTabs,
  navHistory,
  prevProjectIdRef,
  refQueryGenRef,
  lastSyncedParamRef,
  activeFilePathRef,
  cursorRef,
  pendingHistoryNavRef,
  resetTabViewerOverrides,
  setReadOnlyPaths,
  setPendingClosePath,
  setConflictsByPath,
  setError,
  setMediaError,
  setMediaLoading,
  setMediaOversized,
  setSelection,
  setStreaming,
  setStatPending,
}: UseEditorParamSyncOptions) {
  useEffect(() => {
    const projectSwitched = prevProjectIdRef.current !== projectId;
    prevProjectIdRef.current = projectId;
    if (projectSwitched) {
      refQueryGenRef.current += 1;
      lastSyncedParamRef.current = '';
      pendingHistoryNavRef.current = null;
      setReadOnlyPaths(new Set());
      setPendingClosePath(null);
      setConflictsByPath({});
      setError('');
      setMediaError('');
      setMediaLoading(false);
      setMediaOversized(false);
      resetTabViewerOverrides();
      setSelection(null);
      setStreaming(false);
      setStatPending(false);
      return;
    }
    const paramProjectId =
      typeof params?.projectId === 'string' && params.projectId.trim()
        ? params.projectId.trim()
        : null;
    if (paramProjectId && projectId && paramProjectId !== projectId) return;
    if (!paramPath) return;
    const syncKey = `${paramPath}:${paramHighlightLine}:${paramHighlightColumn}:${refreshSeq}`;
    if (lastSyncedParamRef.current === syncKey) return;
    lastSyncedParamRef.current = syncKey;
    const currentPath = activeFilePathRef.current;
    if (currentPath && !navHistory.isRecordingSuppressed()) {
      navHistory.recordOrigin(
        { path: currentPath, line: cursorRef.current.line, column: cursorRef.current.column },
        {
          path: paramPath,
          line: paramHighlightLine > 0 ? paramHighlightLine : 1,
          column: paramHighlightColumn > 0 ? paramHighlightColumn : 1,
        },
      );
    }
    pendingHistoryNavRef.current = null;
    editorTabs.openTab(
      paramPath,
      paramHighlightLine > 0 ? paramHighlightLine : undefined,
      paramHighlightColumn > 0 ? paramHighlightColumn : undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramPath, paramHighlightLine, paramHighlightColumn, refreshSeq, projectId]);
}
