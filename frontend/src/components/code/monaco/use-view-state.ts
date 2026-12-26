/**
 * @file 维护 Monaco 编辑器按 viewStateKey 恢复与保存视图状态的生命周期 Hook。
 * @implementation 切换文件或标签时在无待执行跳转目标的前提下恢复缓存的滚动/光标/折叠状态，并在卸载或切换前写回缓存。
 * @updated 2026-12-26T10:02:00-06:00
 */
import { useEffect, type MutableRefObject } from 'react';
import type * as Monaco from 'monaco-editor';
import type { AtelierEditorRevealTarget } from '@shared/plugins';
import { getCachedViewState, saveCachedViewState } from './view-state-cache';

export interface UseViewStateParams {
  readonly editorMounted: boolean;
  readonly viewStateKey: string | undefined;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly pendingRevealRef: MutableRefObject<AtelierEditorRevealTarget | null>;
}

export function useViewState({
  editorMounted,
  viewStateKey,
  editorRef,
  pendingRevealRef,
}: UseViewStateParams): void {
  useEffect(() => {
    const editor = editorRef.current;
    if (!editorMounted || !editor || !viewStateKey) return;
    if (!pendingRevealRef.current) {
      const saved = getCachedViewState(viewStateKey);
      if (saved) {
        editor.restoreViewState(saved);
      }
    }
    return () => {
      const currentEditor = editorRef.current;
      if (currentEditor) {
        saveCachedViewState(viewStateKey, currentEditor.saveViewState());
      }
    };
  }, [editorMounted, editorRef, pendingRevealRef, viewStateKey]);
}
