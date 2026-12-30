/**
 * @file 封装 Monaco 编辑器的保存格式化、手动格式化、自动修复全部与工具栏动作派发 Hook。
 * @implementation 管理保存防重入锁、Format-on-Save、LSP 格式化/AutoFixAll 异步调用与 editorActionRequest 队列去重。
 * @updated 2026-12-30T05:25:00-08:00
 */
import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { DirectMonacoOnMount as OnMount } from './direct-monaco-editor';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco-runtime';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import { getTranslator } from '@/i18n';
import { getSharedMonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import {
  getCachedEditorExtensionsSnapshot,
  refreshEditorExtensionsSnapshot,
} from '@/app/editor-extensions/store';
import {
  applyLspWorkspaceEdit,
  executeLspCommand,
  formatLspDocument,
  getLspCodeActions,
} from '@/api/lsp';
import { hostToastStore } from '@components/ui/toast-store';
import { isExternalVirtualPath } from '../monaco-uri';
import { mapLspTextEditsToMonaco } from '../monaco-lsp-completion-mappers';
import { runSavePipeline } from '../monaco-mode-coordinator';
import { runLspAutoFixAll } from '../monaco-autofix';
import type { AttachedModelLspHandle } from '../monaco-lsp-bridge';

const inFlightSaves = new Set<string>();

export interface UseMonacoActionsParams {
  readonly monacoInstance: PrunedMonaco;
  readonly monacoRef: MutableRefObject<PrunedMonaco | null>;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly lspHandleRef: MutableRefObject<AttachedModelLspHandle | null>;
  readonly projectIdRef: MutableRefObject<string | null | undefined>;
  readonly filePathRef: MutableRefObject<string | undefined>;
  readonly resolvedLanguageRef: MutableRefObject<string>;
  readonly readOnlyRef: MutableRefObject<boolean>;
  readonly onSaveRef: MutableRefObject<AtelierHostCodeEditorProps['onSave']>;
  readonly editorActionRequest: AtelierHostCodeEditorProps['editorActionRequest'];
}

export function useMonacoActions({
  monacoInstance,
  monacoRef,
  editorRef,
  lspHandleRef,
  projectIdRef,
  filePathRef,
  resolvedLanguageRef,
  readOnlyRef,
  onSaveRef,
  editorActionRequest,
}: UseMonacoActionsParams) {
  const savingRef = useRef(false);
  const autoFixingRef = useRef(false);
  const lastActionSeqRef = useRef(0);

  const triggerSaveWithFormat = useCallback(
    (editor: Parameters<OnMount>[0]): Promise<boolean> => {
      if (readOnlyRef.current || savingRef.current) return Promise.resolve(false);
      const activeProjectId = projectIdRef.current;
      const activeFilePath = filePathRef.current;
      const saveLockKey =
        activeProjectId && activeFilePath ? `${activeProjectId}::${activeFilePath}` : null;
      if (saveLockKey && inFlightSaves.has(saveLockKey)) return Promise.resolve(false);
      savingRef.current = true;
      if (saveLockKey) inFlightSaves.add(saveLockKey);
      return (async (): Promise<boolean> => {
        try {
          const targetModel = editor.getModel();
          let finalValue: string;
          if (activeProjectId && activeFilePath) {
            let activeSnapshot =
              getCachedEditorExtensionsSnapshot(activeProjectId) ??
              getSharedMonacoExtensionHost().getLatestSnapshot();
            if (!activeSnapshot) {
              activeSnapshot = await Promise.race([
                refreshEditorExtensionsSnapshot(activeProjectId),
                new Promise<null>((resolve) => {
                  setTimeout(() => resolve(null), 600);
                }),
              ]);
            }
            const monaco = monacoRef.current ?? monacoInstance;
            finalValue = await runSavePipeline({
              editor,
              projectId: activeProjectId,
              filePath: activeFilePath,
              snapshot: activeSnapshot,
              monacoLanguage: resolvedLanguageRef.current,
              flushSyncNow: () => lspHandleRef.current?.flushSyncNow() ?? Promise.resolve(),
              autoFixDeps: isExternalVirtualPath(activeFilePath)
                ? undefined
                : {
                    flushSyncNow: async () => {
                      await Promise.resolve(lspHandleRef.current?.flushSyncNow()).catch(
                        () => undefined,
                      );
                    },
                    getModelMarkers: () =>
                      monaco && typeof monaco.editor.getModelMarkers === 'function' && targetModel
                        ? monaco.editor.getModelMarkers({ resource: targetModel.uri })
                        : [],
                    getCodeActions: (pid, req, signal) => getLspCodeActions(pid, req, signal),
                    applyClosedEdits: async (pid, changes) => {
                      await applyLspWorkspaceEdit(pid, { changes: [...changes] });
                    },
                    executeCommand: (pid, req, signal) => executeLspCommand(pid, req, signal),
                  },
              onFormatError: ({ formatterId, message }) => {
                console.warn('[atelier-format-on-save]', formatterId ?? 'formatter', message);
                hostToastStore.show({
                  message: `${formatterId ?? 'Formatter'}: ${message}`,
                  tone: 'warning',
                });
              },
            });
          } else {
            finalValue = editor.getValue();
          }
          if (
            projectIdRef.current !== activeProjectId ||
            filePathRef.current !== activeFilePath ||
            editor.getModel() !== targetModel
          ) {
            return false;
          }
          lspHandleRef.current?.cancelSync();
          try {
            await onSaveRef.current?.(finalValue);
            return true;
          } catch {
            lspHandleRef.current?.scheduleSync(finalValue);
            return false;
          }
        } finally {
          savingRef.current = false;
          if (saveLockKey) inFlightSaves.delete(saveLockKey);
        }
      })();
    },
    [
      filePathRef,
      lspHandleRef,
      monacoInstance,
      monacoRef,
      onSaveRef,
      projectIdRef,
      readOnlyRef,
      resolvedLanguageRef,
    ],
  );

  const triggerManualFormat = useCallback(
    (editor: Parameters<OnMount>[0]) => {
      if (readOnlyRef.current) return;
      const activeProjectId = projectIdRef.current;
      const activeFilePath = filePathRef.current;
      const model = editor.getModel();
      if (!model || model.isDisposed()) return;
      if (!activeProjectId || !activeFilePath || isExternalVirtualPath(activeFilePath)) {
        editor.focus();
        const action = editor.getAction('editor.action.formatDocument');
        if (action) {
          void action.run();
        } else {
          editor.trigger('atelier', 'editor.action.formatDocument', null);
        }
        return;
      }

      const versionBefore = model.getVersionId();
      const opts = model.getOptions();
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 6500);
      editor.focus();
      void (async () => {
        try {
          void Promise.resolve(lspHandleRef.current?.flushSyncNow()).catch(() => undefined);
          const result = await formatLspDocument(
            activeProjectId,
            {
              path: activeFilePath,
              content: model.getValue(),
              tabSize: opts.tabSize,
              insertSpaces: opts.insertSpaces,
            },
            ac.signal,
          );
          if (result.error) {
            console.warn('[atelier-format]', result.formatterId ?? 'formatter', result.error);
            hostToastStore.show({
              message: `${result.formatterId ?? 'Formatter'}: ${result.error}`,
              tone: 'warning',
            });
            return;
          }
          if (
            model.isDisposed() ||
            editor.getModel() !== model ||
            model.getVersionId() !== versionBefore ||
            !result.edits.length
          ) {
            return;
          }
          const monacoEdits = mapLspTextEditsToMonaco(result.edits);
          if (!monacoEdits || monacoEdits.length === 0) return;
          editor.pushUndoStop();
          editor.executeEdits(
            'atelier.format',
            monacoEdits.map((edit) => ({
              range: edit.range,
              text: edit.text,
              forceMoveMarkers: true,
            })),
          );
          editor.pushUndoStop();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn('[atelier-format] manual format failed', error);
          hostToastStore.show({
            message: `Format failed: ${message}`,
            tone: 'warning',
          });
        } finally {
          clearTimeout(timer);
        }
      })();
    },
    [filePathRef, lspHandleRef, projectIdRef, readOnlyRef],
  );

  const triggerAutoFixAll = useCallback(
    (editor: Parameters<OnMount>[0]) => {
      if (readOnlyRef.current || autoFixingRef.current) return;
      const activeProjectId = projectIdRef.current;
      const activeFilePath = filePathRef.current;
      const model = editor.getModel();
      const monaco = monacoRef.current ?? monacoInstance;
      if (!model || model.isDisposed()) return;
      editor.focus();
      if (!activeProjectId || !activeFilePath || isExternalVirtualPath(activeFilePath)) {
        editor.trigger('atelier.lsp', 'editor.action.sourceAction', {
          kind: 'source.fixAll',
          apply: 'ifSingle',
        });
        return;
      }

      autoFixingRef.current = true;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 6500);
      const tPlugins = getTranslator('plugins');
      void (async () => {
        try {
          const result = await runLspAutoFixAll(
            {
              projectId: activeProjectId,
              filePath: activeFilePath,
              editor,
              model,
              signal: ac.signal,
            },
            {
              flushSyncNow: async () => {
                await Promise.resolve(lspHandleRef.current?.flushSyncNow()).catch(() => undefined);
              },
              getModelMarkers: () =>
                monaco && typeof monaco.editor.getModelMarkers === 'function'
                  ? monaco.editor.getModelMarkers({ resource: model.uri })
                  : [],
              getCodeActions: (pid, req, signal) => getLspCodeActions(pid, req, signal),
              applyClosedEdits: async (pid, changes) => {
                await applyLspWorkspaceEdit(pid, { changes: [...changes] });
              },
              executeCommand: (pid, req) => executeLspCommand(pid, req, ac.signal),
            },
          );
          if (result.status === 'applied') {
            hostToastStore.show({
              message: tPlugins('code.autoFixAllApplied', { count: result.appliedCount }),
              tone: 'success',
            });
          } else if (result.status === 'noop') {
            hostToastStore.show({
              message: tPlugins('code.autoFixAllNoop'),
              tone: 'info',
            });
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn('[atelier-autofix] auto fix all failed', error);
          hostToastStore.show({
            message: tPlugins('code.autoFixAllFailed', { message }),
            tone: 'warning',
          });
        } finally {
          clearTimeout(timer);
          autoFixingRef.current = false;
        }
      })();
    },
    [filePathRef, lspHandleRef, monacoInstance, monacoRef, projectIdRef, readOnlyRef],
  );

  const runEditorActionIfPending = useCallback(
    (editor: Parameters<OnMount>[0], req: AtelierHostCodeEditorProps['editorActionRequest']) => {
      if (!req || req.seq <= 0) return;
      if (lastActionSeqRef.current === req.seq) return;
      lastActionSeqRef.current = req.seq;
      if (req.action === 'save') {
        void triggerSaveWithFormat(editor);
        return;
      }
      if (req.action === 'format') {
        triggerManualFormat(editor);
        return;
      }
      if (req.action === 'quickFix') {
        if (readOnlyRef.current) return;
        editor.focus();
        editor.trigger('atelier.lsp', 'editor.action.quickFix', null);
        return;
      }
      if (req.action === 'autoFixAll') {
        triggerAutoFixAll(editor);
        return;
      }
      if (req.action === 'replace' && readOnlyRef.current) return;
      const actionId =
        req.action === 'replace' ? 'editor.action.startFindReplaceAction' : 'actions.find';
      editor.focus();
      const action = editor.getAction(actionId);
      if (action) {
        void action.run();
      } else {
        editor.trigger('atelier', actionId, null);
      }
    },
    [readOnlyRef, triggerAutoFixAll, triggerManualFormat, triggerSaveWithFormat],
  );

  // Trigger built-in Monaco find / replace widget on demand from toolbar controls.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    runEditorActionIfPending(editor, editorActionRequest);
  }, [editorActionRequest, editorRef, runEditorActionIfPending]);

  return {
    triggerSaveWithFormat,
    triggerManualFormat,
    triggerAutoFixAll,
    runEditorActionIfPending,
  };
}
