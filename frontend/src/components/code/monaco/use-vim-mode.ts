/**
 * @file 管理 Monaco 编辑器的 Vim 键位模式、相对行号与状态栏挂载。
 * @implementation 根据快捷键偏好与扩展快照解析 Vim 配置，动态切换相对行号并维护 mountMonacoVimMode 的挂载与卸载生命周期。
 * @updated 2026-12-26T10:02:00-06:00
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import type { DirectMonacoOnMount as OnMount } from './direct-monaco-editor';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import type { ShortcutPreferences } from '@shared/shortcuts';
import { mountMonacoVimMode } from '../monaco-vim-mode';
import {
  defaultResolvedVimExtensionOptions,
  resolveVimExtensionOptionsFromSnapshot,
  type ResolvedVimExtensionOptions,
} from '../monaco-vim-extensions';

export interface UseVimModeParams {
  readonly editorMounted: boolean;
  readonly shortcutPrefs: ShortcutPreferences;
  readonly extensionsSnapshot: EditorExtensionsSnapshot | null;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly vimStatusBarRef: MutableRefObject<HTMLDivElement | null>;
  readonly onVimCommandRef: MutableRefObject<AtelierHostCodeEditorProps['onVimCommand']>;
  readonly triggerSaveWithFormat: (editor: Parameters<OnMount>[0]) => Promise<boolean>;
}

export function useVimMode({
  editorMounted,
  shortcutPrefs,
  extensionsSnapshot,
  editorRef,
  vimStatusBarRef,
  onVimCommandRef,
  triggerSaveWithFormat,
}: UseVimModeParams): { readonly isVimMode: boolean } {
  const isVimMode = shortcutPrefs.editorKeymapMode === 'vim';
  const vimOptions = useMemo<ResolvedVimExtensionOptions>(() => {
    return extensionsSnapshot
      ? resolveVimExtensionOptionsFromSnapshot(extensionsSnapshot)
      : defaultResolvedVimExtensionOptions;
  }, [extensionsSnapshot]);
  const vimOptionsRef = useRef(vimOptions);
  vimOptionsRef.current = vimOptions;

  useEffect(() => {
    const editor = editorRef.current;
    if (!editorMounted || !editor) return;
    editor.updateOptions({
      lineNumbers: isVimMode && vimOptions.relativeLineNumbers ? 'relative' : 'on',
    });
  }, [editorMounted, editorRef, isVimMode, vimOptions.relativeLineNumbers]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editorMounted || !isVimMode || !editor) return;
    const handle = mountMonacoVimMode({
      editor,
      statusBarNode: vimStatusBarRef.current,
      getCallbacks: () => ({
        onSave: () => triggerSaveWithFormat(editor),
        onVimCommand: (cmd) => onVimCommandRef.current?.(cmd),
      }),
      getVimOptions: () => vimOptionsRef.current,
    });
    return () => {
      handle.dispose();
    };
  }, [
    editorMounted,
    editorRef,
    isVimMode,
    onVimCommandRef,
    triggerSaveWithFormat,
    vimOptions.insertEscapeSequence,
    vimStatusBarRef,
  ]);

  return { isVimMode };
}
