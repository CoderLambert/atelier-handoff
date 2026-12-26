/**
 * @file 封装 Monaco 导航快捷键注册、Vim 模式挂载与视图状态持久化 Hook。
 * @implementation 集中管理 LSP 跳转/诊断导航/QuickFix 快捷键、Vim 相对行号与状态栏挂载以及 viewStateKey 恢复保存。
 * @updated 2026-12-26T09:44:00-06:00
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import type { OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { AtelierEditorRevealTarget, AtelierHostCodeEditorProps } from '@shared/plugins';
import { getEditorShortcutBinding, type ShortcutPreferences } from '@shared/shortcuts';
import { shortcutPlatform } from '@features/shortcuts/shortcut-host';
import { getTranslator } from '@/i18n';
import { mountMonacoVimMode } from '../monaco-vim-mode';
import {
  defaultResolvedVimExtensionOptions,
  resolveVimExtensionOptionsFromSnapshot,
  type ResolvedVimExtensionOptions,
} from '../monaco-vim-extensions';
import {
  registerAutoFixAllAction,
  registerDiagnosticNavigationActions,
  registerGoToImplementationAction,
  registerGoToTypeDefinitionAction,
  registerQuickFixAction,
} from '../monaco-reveal';
import { getCachedViewState, saveCachedViewState } from './view-state-cache';

export interface UseMonacoVimAndNavParams {
  readonly editorMounted: boolean;
  readonly locale: string;
  readonly shortcutPrefs: ShortcutPreferences;
  readonly extensionsSnapshot: EditorExtensionsSnapshot | null;
  readonly viewStateKey: string | undefined;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly monacoRef: MutableRefObject<typeof Monaco | null>;
  readonly navActionDisposablesRef: MutableRefObject<Monaco.IDisposable[]>;
  readonly pendingRevealRef: MutableRefObject<AtelierEditorRevealTarget | null>;
  readonly vimStatusBarRef: MutableRefObject<HTMLDivElement | null>;
  readonly onVimCommandRef: MutableRefObject<AtelierHostCodeEditorProps['onVimCommand']>;
  readonly triggerSaveWithFormat: (editor: Parameters<OnMount>[0]) => Promise<boolean>;
  readonly triggerAutoFixAll: (editor: Parameters<OnMount>[0]) => void;
}

export function useMonacoVimAndNav({
  editorMounted,
  locale,
  shortcutPrefs,
  extensionsSnapshot,
  viewStateKey,
  editorRef,
  monacoRef,
  navActionDisposablesRef,
  pendingRevealRef,
  vimStatusBarRef,
  onVimCommandRef,
  triggerSaveWithFormat,
  triggerAutoFixAll,
}: UseMonacoVimAndNavParams): { readonly isVimMode: boolean } {
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editorMounted || !editor || !monaco) return;
    for (const disposable of navActionDisposablesRef.current) {
      disposable.dispose();
    }
    const platform = shortcutPlatform();
    const tPlugins = getTranslator('plugins');
    navActionDisposablesRef.current = [
      registerGoToImplementationAction(
        editor,
        monaco,
        tPlugins('code.goToImplementation'),
        getEditorShortcutBinding(shortcutPrefs, 'editor.goToImplementation', platform),
        platform,
      ),
      registerGoToTypeDefinitionAction(
        editor,
        monaco,
        tPlugins('code.goToTypeDefinition'),
        getEditorShortcutBinding(shortcutPrefs, 'editor.goToTypeDefinition', platform),
        platform,
      ),
      ...registerDiagnosticNavigationActions(
        editor,
        monaco,
        {
          nextLabel: tPlugins('code.nextProblem'),
          prevLabel: tPlugins('code.prevProblem'),
        },
        {
          next: getEditorShortcutBinding(shortcutPrefs, 'editor.nextDiagnostic', platform),
          prev: getEditorShortcutBinding(shortcutPrefs, 'editor.prevDiagnostic', platform),
        },
        platform,
      ),
      registerQuickFixAction(
        editor,
        monaco,
        tPlugins('code.quickFix'),
        getEditorShortcutBinding(shortcutPrefs, 'editor.quickFix', platform),
        platform,
      ),
      registerAutoFixAllAction(
        editor,
        monaco,
        tPlugins('code.autoFixAll'),
        (ed) => triggerAutoFixAll(ed as Parameters<OnMount>[0]),
        getEditorShortcutBinding(shortcutPrefs, 'editor.autoFixAll', platform),
        platform,
      ),
    ];
  }, [
    editorMounted,
    editorRef,
    locale,
    monacoRef,
    navActionDisposablesRef,
    shortcutPrefs,
    triggerAutoFixAll,
  ]);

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

  return { isVimMode };
}
