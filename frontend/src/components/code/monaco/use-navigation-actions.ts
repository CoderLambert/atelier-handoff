/**
 * @file 注册 Monaco LSP 跳转、诊断导航与 QuickFix/AutoFixAll 快捷键动作。
 * @implementation 监听快捷键偏好与语言切换，释放旧动作句柄并按当前平台快捷键重新注册导航与修复命令。
 * @updated 2026-12-26T10:02:00-06:00
 */
import { useEffect, type MutableRefObject } from 'react';
import type { DirectMonacoOnMount as OnMount } from './direct-monaco-editor';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco-runtime';
import { getEditorShortcutBinding, type ShortcutPreferences } from '@shared/shortcuts';
import { shortcutPlatform } from '@features/shortcuts/shortcut-host';
import { getTranslator } from '@/i18n';
import {
  registerAutoFixAllAction,
  registerDiagnosticNavigationActions,
  registerGoToImplementationAction,
  registerGoToTypeDefinitionAction,
  registerQuickFixAction,
} from '../monaco-reveal';

export interface UseNavigationActionsParams {
  readonly editorMounted: boolean;
  readonly locale: string;
  readonly shortcutPrefs: ShortcutPreferences;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly monacoRef: MutableRefObject<PrunedMonaco | null>;
  readonly navActionDisposablesRef: MutableRefObject<Monaco.IDisposable[]>;
  readonly triggerAutoFixAll: (editor: Parameters<OnMount>[0]) => void;
}

export function useNavigationActions({
  editorMounted,
  locale,
  shortcutPrefs,
  editorRef,
  monacoRef,
  navActionDisposablesRef,
  triggerAutoFixAll,
}: UseNavigationActionsParams): void {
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
}
