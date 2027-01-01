/**
 * @file 封装 Monaco 编辑器的保存格式化、手动格式化、自动修复全部与工具栏动作派发 Hook。
 * @implementation 按文件或模型锁定保存，回执复核当前文件和 LSP 句柄；仅在挂载确认后由 effect 消费工具栏请求。
 * @updated 2027-01-01T21:51:41+08:00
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

const inFlightSaves = new Map<
  string | Monaco.editor.ITextModel,
  { writing: boolean; isCurrent: () => boolean }
>();
// The same request survives lazy mounts and remounts. Sequence numbers are local to each producer.
const consumedActions = new WeakSet<
  NonNullable<AtelierHostCodeEditorProps['editorActionRequest']>
>();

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
  readonly editorMounted: boolean;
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
  editorMounted,
}: UseMonacoActionsParams) {
  const autoFixingRef = useRef(false);
  const lastActionSeqRef = useRef(0);

  const triggerSaveWithFormat = useCallback(
    (editor: Parameters<OnMount>[0]): Promise<boolean> => {
      const targetModel = editor.getModel();
      if (readOnlyRef.current || !targetModel || targetModel.isDisposed())
        return Promise.resolve(false);
      const activeProjectId = projectIdRef.current;
      const activeFilePath = filePathRef.current;
      const saveLockKey =
        activeProjectId && activeFilePath
          ? JSON.stringify([activeProjectId, activeFilePath])
          : targetModel;
      const previous = inFlightSaves.get(saveLockKey);
      // A disposed editor may still be waiting on LSP. Never supersede an actual write.
      if (previous && (previous.writing || previous.isCurrent())) return Promise.resolve(false);
      const lock = {
        writing: false,
        isCurrent: () =>
          editorRef.current === editor &&
          !readOnlyRef.current &&
          projectIdRef.current === activeProjectId &&
          filePathRef.current === activeFilePath &&
          !targetModel.isDisposed() &&
          editor.getModel() === targetModel,
      };
      if (!lock.isCurrent()) return Promise.resolve(false);
      inFlightSaves.set(saveLockKey, lock);
      const isCurrent = () => inFlightSaves.get(saveLockKey) === lock && lock.isCurrent();
      return (async (): Promise<boolean> => {
        try {
          let finalValue: string | null;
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
            if (!isCurrent()) return false;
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
          if (finalValue === null || !isCurrent()) return false;
          lock.writing = true;
          const handle = lspHandleRef.current;
          handle?.cancelSync();
          try {
            await onSaveRef.current?.(finalValue);
            return isCurrent();
          } catch {
            if (isCurrent() && lspHandleRef.current === handle)
              handle?.scheduleSync(editor.getValue());
            return false;
          }
        } finally {
          if (inFlightSaves.get(saveLockKey) === lock) inFlightSaves.delete(saveLockKey);
        }
      })();
    },
    [
      editorRef,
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
      const model = editor.getModel();
      if (!model || model.isDisposed()) return;
      const duplicate = lastActionSeqRef.current === req.seq || consumedActions.has(req);
      lastActionSeqRef.current = req.seq;
      consumedActions.add(req);
      if (duplicate) return;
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

  useEffect(() => {
    const editor = editorRef.current;
    // Wait for the committed editor, not the transient mount replayed by StrictMode.
    if (!editorMounted || !editor || !editorActionRequest) return;
    const model = editor.getModel();
    if (model && !model.isDisposed()) {
      runEditorActionIfPending(editor, editorActionRequest);
      return;
    }
    // A model may attach without a React render. Never forward a waiting action to another file.
    const projectId = projectIdRef.current;
    const filePath = filePathRef.current;
    const subscription = editor.onDidChangeModel(() => {
      const next = editor.getModel();
      if (!next || next.isDisposed()) return;
      subscription.dispose();
      if (
        editorRef.current === editor &&
        projectIdRef.current === projectId &&
        filePathRef.current === filePath
      ) {
        runEditorActionIfPending(editor, editorActionRequest);
      }
    });
    return () => subscription.dispose();
  }, [
    editorMounted,
    editorActionRequest,
    editorRef,
    filePathRef,
    projectIdRef,
    runEditorActionIfPending,
  ]);

  return {
    triggerSaveWithFormat,
    triggerManualFormat,
    triggerAutoFixAll,
  };
}
