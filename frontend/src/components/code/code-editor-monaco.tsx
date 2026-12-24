/**
 * @file 基于原版 Monaco 与 @monaco-editor/react 的懒加载可编辑代码编辑器实现。
 * @implementation 离线加载本地 Monaco，同步宿主 6 套主题，接入后端多 LSP 诊断/定义/引用/Hover/补全桥接、MonacoExtensionHost 前端扩展热插拔以及 Cmd/Ctrl+S 只读保护保存。
 * @updated 2026-12-23T20:14:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import type { AtelierEditorRevealTarget, AtelierHostCodeEditorProps } from '@shared/plugins';
import { getEditorShortcutBinding, type ShortcutPreferences } from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts/shortcut-preferences-runtime';
import { shortcutPlatform } from '@features/shortcuts/shortcut-host';
import { getTranslator, useUiTranslation } from '@/i18n';
import { getSharedMonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { resolveShebangLanguageId } from '@shared/lsp';
import {
  ensureDynamicMonacoLanguagesRegistered,
  extractDynamicLspRulesFromSnapshot,
} from './monaco-dynamic-languages';
import { ensureMonacoConfigured } from './monaco-setup';
import { ATELIER_MONACO_THEME_NAME, observeAtelierMonacoTheme } from './monaco-theme-sync';
import { buildAtelierModelUri, isExternalVirtualPath } from './monaco-uri';
import { ensureShikiLanguageHighlighter, isShikiFallbackLanguage } from './shiki-monaco';
import {
  applyLspWorkspaceEdit,
  executeLspCommand,
  formatLspDocument,
  getLspCodeActions,
  readProjectFileContent,
} from '@/api/lsp';
import { registerAtelierTextModelServiceDelegate } from './monaco-peek-layout';
import { createAtelierTextModelService, parseAtelierModelUri } from './monaco-text-model-service';
import { hostToastStore } from '@components/ui/toast-store';
import { mapLspTextEditsToMonaco } from './monaco-lsp-completion-mappers';
import { runFormatOnSave } from './monaco-mode-coordinator';
import { runLspAutoFixAll } from './monaco-autofix';
import { computeMinimalLineEdits } from './monaco-minimal-edit';
import './monaco-vim-mode.css';
import './monaco-peek-view.css';
import { mountMonacoVimMode } from './monaco-vim-mode';
import {
  defaultResolvedVimExtensionOptions,
  resolveVimExtensionOptionsFromSnapshot,
  type ResolvedVimExtensionOptions,
} from './monaco-vim-extensions';
import {
  getCachedEditorExtensionsSnapshot,
  refreshEditorExtensionsSnapshot,
  subscribeEditorExtensionsSnapshot,
} from '@/app/editor-extensions/store';
import {
  registerDiagnosticNavigationActions,
  registerAutoFixAllAction,
  registerGoToImplementationAction,
  registerGoToTypeDefinitionAction,
  registerQuickFixAction,
  resolveEffectiveRevealTarget,
  resolvePreloadedModelValue,
  tryApplyPendingReveal,
} from './monaco-reveal';
import {
  ATELIER_LSP_MARKER_OWNER,
  attachModelToBackendLsp,
  ensureMonacoLspProviders,
  getModelLspContext,
  isBackendLspFile,
  mapFilePathToMonacoLanguage,
  mapLspDiagnosticsToMarkers,
  mapMonacoMarkersToLspDiagnostics,
  type AttachedModelLspHandle,
} from './monaco-lsp-bridge';

const inFlightSaves = new Set<string>();
const MAX_CACHED_VIEW_STATES = 120;
const viewStateByKey = new Map<string, Monaco.editor.ICodeEditorViewState>();

function saveCachedViewState(key: string, state: Monaco.editor.ICodeEditorViewState | null): void {
  if (!key || !state) return;
  if (viewStateByKey.has(key)) {
    viewStateByKey.delete(key);
  }
  viewStateByKey.set(key, state);
  if (viewStateByKey.size > MAX_CACHED_VIEW_STATES) {
    const oldest = viewStateByKey.keys().next().value;
    if (oldest !== undefined) viewStateByKey.delete(oldest);
  }
}

export default function CodeEditorMonaco({
  value,
  filePath,
  language,
  projectId,
  readOnly = false,
  wrapLines = false,
  minimap = false,
  height = '100%',
  className,
  revealTarget,
  contentReady = true,
  revealLine,
  revealColumn,
  revealSeq,
  diagnostics,
  onChange,
  onSave,
  onOpenLocation,
  onNavigationJump,
  onCursorChange,
  onSelectionChange,
  onFindReferences: _onFindReferences,
  onMarkersChange,
  editorActionRequest,
  onVimCommand,
  keepCurrentModel = true,
  viewStateKey,
  onFocus,
}: AtelierHostCodeEditorProps) {
  const monacoRef = useRef<typeof Monaco | null>(null);
  const { locale } = useUiTranslation('plugins');
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const lspHandleRef = useRef<AttachedModelLspHandle | null>(null);
  const extEditorHandleRef = useRef<Monaco.IDisposable | null>(null);
  const navActionDisposablesRef = useRef<Monaco.IDisposable[]>([]);
  const vimStatusBarRef = useRef<HTMLDivElement | null>(null);
  const [editorMounted, setEditorMounted] = useState(false);
  const [shortcutPrefs, setShortcutPrefs] = useState<ShortcutPreferences>(() =>
    getRuntimeShortcutPreferences(),
  );
  useEffect(() => subscribeRuntimeShortcutPreferences(setShortcutPrefs), []);
  const onSaveRef = useRef(onSave);
  const onOpenLocationRef = useRef(onOpenLocation);
  const onNavigationJumpRef = useRef(onNavigationJump);
  const onCursorChangeRef = useRef(onCursorChange);
  const pendingRevealRef = useRef<AtelierEditorRevealTarget | null>(null);
  const lastAppliedRevealIdRef = useRef(0);
  const applyingRevealRef = useRef(false);
  const contentReadyRef = useRef(contentReady);
  const expectedModelUriRef = useRef<string | undefined>(undefined);
  const modelChangeSubRef = useRef<Monaco.IDisposable | null>(null);
  const lastCursorRef = useRef<{
    readonly path: string;
    readonly line: number;
    readonly column: number;
  } | null>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const onMarkersChangeRef = useRef(onMarkersChange);
  const onVimCommandRef = useRef(onVimCommand);
  const onFocusRef = useRef(onFocus);
  const viewStateKeyRef = useRef(viewStateKey);
  const focusDisposablesRef = useRef<Monaco.IDisposable[]>([]);
  const filePathRef = useRef(filePath);
  const projectIdRef = useRef(projectId);
  const resolvedLanguageRef = useRef<string>('');
  const readOnlyRef = useRef(readOnly);
  const savingRef = useRef(false);
  const autoFixingRef = useRef(false);
  const suppressExternalSyncRef = useRef(false);
  const lastActionSeqRef = useRef(0);

  onSaveRef.current = onSave;
  onOpenLocationRef.current = onOpenLocation;
  onNavigationJumpRef.current = onNavigationJump;
  onCursorChangeRef.current = onCursorChange;
  contentReadyRef.current = contentReady;
  onSelectionChangeRef.current = onSelectionChange;
  onMarkersChangeRef.current = onMarkersChange;
  onVimCommandRef.current = onVimCommand;
  onFocusRef.current = onFocus;
  viewStateKeyRef.current = viewStateKey;
  filePathRef.current = filePath;
  projectIdRef.current = projectId;
  readOnlyRef.current = readOnly;

  const hasControlledDiagnostics = diagnostics !== undefined;
  const monacoInstance = useMemo(() => ensureMonacoConfigured(), []);
  const [extensionsSnapshot, setExtensionsSnapshot] = useState<EditorExtensionsSnapshot | null>(
    () => getCachedEditorExtensionsSnapshot(projectId) ?? null,
  );

  useEffect(() => {
    setExtensionsSnapshot(getCachedEditorExtensionsSnapshot(projectId) ?? null);
    return subscribeEditorExtensionsSnapshot(projectId, (snap) => {
      setExtensionsSnapshot(snap);
    });
  }, [projectId]);

  const dynamicLspRules = useMemo(
    () => extractDynamicLspRulesFromSnapshot(extensionsSnapshot),
    [extensionsSnapshot],
  );
  const dynamicLspRulesRef = useRef(dynamicLspRules);
  dynamicLspRulesRef.current = dynamicLspRules;
  const fileAssociationsRef = useRef(extensionsSnapshot?.fileAssociations);
  fileAssociationsRef.current = extensionsSnapshot?.fileAssociations;
  const hydratedModelsRef = useRef(new WeakSet<Monaco.editor.ITextModel>());

  useEffect(() => {
    ensureDynamicMonacoLanguagesRegistered(monacoRef.current ?? monacoInstance, dynamicLspRules);
  }, [dynamicLspRules, monacoInstance]);

  const firstLineForShebang = useMemo(() => {
    if (!value || !value.startsWith('#!')) return '';
    const nl = value.indexOf('\n');
    return nl >= 0 ? value.slice(0, Math.min(nl, 128)) : value.slice(0, 128);
  }, [value]);

  const fileAssociations = extensionsSnapshot?.fileAssociations;

  const resolvedLanguage = useMemo(() => {
    const mapped = mapFilePathToMonacoLanguage(filePath, language, {
      dynamicRules: dynamicLspRules,
      fileAssociations,
    });
    if (mapped !== 'plaintext') return mapped;
    const explicitLower = (language ?? '').trim().toLowerCase();
    if (explicitLower === 'plaintext' || explicitLower === 'text') return 'plaintext';
    return firstLineForShebang
      ? (resolveShebangLanguageId(firstLineForShebang) ?? 'plaintext')
      : 'plaintext';
  }, [dynamicLspRules, fileAssociations, filePath, firstLineForShebang, language]);
  resolvedLanguageRef.current = resolvedLanguage;
  const modelUri = useMemo(
    () =>
      filePath ? buildAtelierModelUri(monacoInstance, projectId ?? undefined, filePath) : undefined,
    [filePath, monacoInstance, projectId],
  );
  const modelPath = useMemo(() => modelUri?.toString(), [modelUri]);
  expectedModelUriRef.current = modelPath;

  const effectiveRevealTarget = useMemo(
    () =>
      resolveEffectiveRevealTarget({
        filePath,
        revealTarget,
        revealLine,
        revealColumn,
        revealSeq,
      }),
    [filePath, revealColumn, revealLine, revealSeq, revealTarget],
  );

  const editorValue = useMemo(
    () =>
      resolvePreloadedModelValue(
        monacoRef.current ?? monacoInstance,
        modelUri,
        value,
        contentReady,
      ),
    [contentReady, modelUri, monacoInstance, value],
  );

  useEffect(() => {
    return observeAtelierMonacoTheme(monacoInstance);
  }, [monacoInstance]);

  useEffect(() => {
    const host = getSharedMonacoExtensionHost();
    const binding = host.bindProject(monacoInstance, projectId);
    return () => {
      binding.dispose();
    };
  }, [monacoInstance, projectId]);

  // Lazily load pure-JS shiki/core grammar for niche languages without downgrading model languageId.
  useEffect(() => {
    if (!isShikiFallbackLanguage(resolvedLanguage)) return;
    const monaco = monacoRef.current ?? monacoInstance;
    const model =
      editorRef.current?.getModel() ?? (modelUri ? monaco.editor.getModel(modelUri) : null);
    if (!model || model.isDisposed()) return;
    void ensureShikiLanguageHighlighter(monaco, resolvedLanguage, model);
  }, [modelUri, monacoInstance, resolvedLanguage]);

  // Hydrate initial model content BEFORE attaching LSP so lastSyncedContent & altVersionId match the real file.
  // Subsequent external value updates apply minimal line-level edits so cursor, scroll, and undo history stay intact.
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current ?? monacoInstance;
    if (!editor || !modelUri) return;
    const model = editor.getModel();
    if (!model || model.isDisposed()) return;
    const expectedUri = modelUri.toString();
    if (model.uri.toString() !== expectedUri) return;
    if (!contentReady && value.length === 0) return;

    if (contentReady && !hydratedModelsRef.current.has(model)) {
      hydratedModelsRef.current.add(model);
      if (model.getValue() !== value) {
        suppressExternalSyncRef.current = true;
        try {
          model.setValue(value);
        } finally {
          suppressExternalSyncRef.current = false;
        }
      }
      return;
    }

    const currentText = model.getValue();
    if (currentText === value) return;

    const edits = computeMinimalLineEdits(currentText, value);
    if (edits.length === 0) return;

    const scrollTop = editor.getScrollTop();
    const scrollLeft = editor.getScrollLeft();
    const selections = editor.getSelections() ?? [];

    suppressExternalSyncRef.current = true;
    try {
      model.pushStackElement();
      model.pushEditOperations(
        selections,
        edits.map((edit) => ({
          range: new monaco.Range(
            edit.startLineNumber,
            edit.startColumn,
            edit.endLineNumber,
            edit.endColumn,
          ),
          text: edit.text,
          forceMoveMarkers: true,
        })),
        () => selections,
      );
      model.pushStackElement();
      editor.setScrollTop(scrollTop);
      editor.setScrollLeft(scrollLeft);
    } finally {
      suppressExternalSyncRef.current = false;
    }

    if (!readOnlyRef.current) {
      lspHandleRef.current?.scheduleSync(value);
    }
  }, [contentReady, modelPath, monacoInstance, value]);

  // Attach / re-attach backend LSP bridge AFTER content hydration whenever projectId, filePath, language, or diagnostics ownership changes.
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current ?? monacoInstance;
    lspHandleRef.current?.dispose();
    lspHandleRef.current = null;

    if (
      !editor ||
      !contentReady ||
      !projectId ||
      !filePath ||
      isExternalVirtualPath(filePath) ||
      !isBackendLspFile(filePath, resolvedLanguage, dynamicLspRules)
    ) {
      return;
    }
    const model = editor.getModel();
    if (!model || model.isDisposed()) return;

    ensureDynamicMonacoLanguagesRegistered(monaco, dynamicLspRules);
    const handle = attachModelToBackendLsp(monaco, model, {
      projectId,
      filePath,
      editor,
      manageDiagnostics: !hasControlledDiagnostics,
      onOpenLocation: (loc, meta) => onOpenLocationRef.current?.(loc, meta),
    });
    lspHandleRef.current = handle;

    return () => {
      handle.dispose();
      if (lspHandleRef.current === handle) {
        lspHandleRef.current = null;
      }
    };
  }, [
    contentReady,
    dynamicLspRules,
    filePath,
    hasControlledDiagnostics,
    monacoInstance,
    projectId,
    resolvedLanguage,
  ]);

  // Bridge client-side Monaco markers (JSON/CSS/HTML workers) up to host Problems/status bar.
  useEffect(() => {
    const monaco = monacoRef.current ?? monacoInstance;
    if (!filePath || !modelUri) return;
    const expectedUri = modelUri.toString();
    const emitCurrentMarkers = () => {
      const cb = onMarkersChangeRef.current;
      if (!cb) return;
      const model = monaco.editor.getModel(modelUri);
      if (!model || model.isDisposed()) return;
      const markers = monaco.editor.getModelMarkers({ resource: model.uri });
      cb(mapMonacoMarkersToLspDiagnostics(monaco, filePath, markers));
    };
    emitCurrentMarkers();
    const sub = monaco.editor.onDidChangeMarkers((uris) => {
      if (uris.some((uri) => uri.toString() === expectedUri)) {
        emitCurrentMarkers();
      }
    });
    return () => {
      sub.dispose();
    };
  }, [filePath, modelUri, monacoInstance]);

  const hadControlledDiagnosticsRef = useRef(false);
  const lastAppliedDiagnosticsRef = useRef<{
    readonly modelKey: string;
    readonly items: NonNullable<typeof diagnostics>;
  } | null>(null);

  // Apply explicit diagnostics prop if caller passes diagnostics directly.
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current ?? monacoInstance;
    const model = editor?.getModel();
    if (!model || model.isDisposed()) return;
    const currentModelKey = model.uri.toString();
    if (modelPath && currentModelKey !== modelPath) return;
    if (!diagnostics) {
      lastAppliedDiagnosticsRef.current = null;
      if (hadControlledDiagnosticsRef.current) {
        hadControlledDiagnosticsRef.current = false;
        monaco.editor.setModelMarkers(model, ATELIER_LSP_MARKER_OWNER, []);
      }
      return;
    }
    const prev = lastAppliedDiagnosticsRef.current;
    if (
      prev &&
      prev.modelKey === currentModelKey &&
      prev.items.length === diagnostics.length &&
      prev.items.every((item, idx) => {
        const next = diagnostics[idx];
        return (
          next !== undefined &&
          item.line === next.line &&
          item.column === next.column &&
          item.endLine === next.endLine &&
          item.endColumn === next.endColumn &&
          item.severity === next.severity &&
          item.message === next.message &&
          item.code === next.code &&
          item.source === next.source
        );
      })
    ) {
      return;
    }
    hadControlledDiagnosticsRef.current = true;
    lastAppliedDiagnosticsRef.current = { modelKey: currentModelKey, items: diagnostics };
    monaco.editor.setModelMarkers(
      model,
      ATELIER_LSP_MARKER_OWNER,
      mapLspDiagnosticsToMarkers(monaco, diagnostics),
    );
  }, [diagnostics, modelPath, monacoInstance]);

  const triggerSaveWithFormat = useCallback((editor: Parameters<OnMount>[0]): Promise<boolean> => {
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
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
            ]);
          }
          finalValue = await runFormatOnSave({
            editor,
            projectId: activeProjectId,
            filePath: activeFilePath,
            snapshot: activeSnapshot,
            monacoLanguage: resolvedLanguageRef.current,
            flushSyncNow: () => lspHandleRef.current?.flushSyncNow() ?? Promise.resolve(),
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
  }, []);

  const triggerManualFormat = useCallback((editor: Parameters<OnMount>[0]) => {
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
  }, []);

  const triggerAutoFixAll = useCallback((editor: Parameters<OnMount>[0]) => {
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
  }, []);

  const runEditorActionIfPending = useCallback(
    (editor: Parameters<OnMount>[0], req: AtelierHostCodeEditorProps['editorActionRequest']) => {
      if (!req || req.seq <= 0) return;
      if (lastActionSeqRef.current === req.seq) return;
      lastActionSeqRef.current = req.seq;
      if (req.action === 'save') {
        triggerSaveWithFormat(editor);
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
    [triggerAutoFixAll, triggerManualFormat, triggerSaveWithFormat],
  );

  // Trigger built-in Monaco find / replace widget on demand from toolbar controls.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    runEditorActionIfPending(editor, editorActionRequest);
  }, [editorActionRequest, runEditorActionIfPending]);

  const flushPendingReveal = useCallback(
    (editorOverride?: Monaco.editor.IStandaloneCodeEditor | null) => {
      const editor = editorOverride ?? editorRef.current;
      const monaco = monacoRef.current ?? monacoInstance;
      if (!editor || !pendingRevealRef.current) return;
      applyingRevealRef.current = true;
      try {
        const result = tryApplyPendingReveal({
          monaco,
          editor,
          pending: pendingRevealRef.current,
          expectedModelUri: expectedModelUriRef.current,
          currentFilePath: filePathRef.current,
          contentReady: contentReadyRef.current,
          lastAppliedRequestId: lastAppliedRevealIdRef.current,
        });
        if (result.applied) {
          lastAppliedRevealIdRef.current = result.appliedRequestId;
          pendingRevealRef.current = null;
        }
      } finally {
        applyingRevealRef.current = false;
      }
    },
    [monacoInstance],
  );

  // Queue & apply unified reveal target once target model and content are ready.
  useEffect(() => {
    const normalizePath = (p: string | undefined): string =>
      (p ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      pendingRevealRef.current?.path &&
      filePath &&
      normalizePath(pendingRevealRef.current.path) !== normalizePath(filePath)
    ) {
      pendingRevealRef.current = null;
    }
    if (
      effectiveRevealTarget &&
      effectiveRevealTarget.requestId !== lastAppliedRevealIdRef.current
    ) {
      pendingRevealRef.current = effectiveRevealTarget;
    }
    flushPendingReveal();
  }, [contentReady, effectiveRevealTarget, filePath, flushPendingReveal, modelPath, value]);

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
  }, [editorMounted, locale, shortcutPrefs, triggerAutoFixAll]);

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
  }, [editorMounted, isVimMode, vimOptions.relativeLineNumbers]);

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
  }, [editorMounted, isVimMode, vimOptions.insertEscapeSequence, triggerSaveWithFormat]);

  const handleMount: OnMount = (editor, monaco) => {
    setEditorMounted(true);
    editorRef.current = editor;
    monacoRef.current = monaco;

    ensureMonacoLspProviders(monaco);
    extEditorHandleRef.current?.dispose();
    extEditorHandleRef.current = getSharedMonacoExtensionHost().registerEditor(editor);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      triggerSaveWithFormat(editor);
    });

    editor.onDidChangeCursorPosition((ev) => {
      const nextPos = {
        line: ev.position.lineNumber,
        column: ev.position.column,
      };
      const activePath = filePathRef.current;
      const prevCursor = lastCursorRef.current;
      if (
        activePath &&
        prevCursor &&
        prevCursor.path === activePath &&
        !applyingRevealRef.current &&
        contentReadyRef.current &&
        ev.reason === monaco.editor.CursorChangeReason.Explicit &&
        Math.abs(nextPos.line - prevCursor.line) > 3
      ) {
        onNavigationJumpRef.current?.(prevCursor, { path: activePath, ...nextPos });
      }
      if (activePath) {
        lastCursorRef.current = { path: activePath, ...nextPos };
      }
      onCursorChangeRef.current?.(nextPos);
    });

    modelChangeSubRef.current?.dispose();
    modelChangeSubRef.current = editor.onDidChangeModel(() => {
      const activePath = filePathRef.current;
      const pos = editor.getPosition();
      if (activePath && pos) {
        lastCursorRef.current = {
          path: activePath,
          line: pos.lineNumber,
          column: pos.column,
        };
      }
      flushPendingReveal(editor);
    });

    editor.onDidChangeCursorSelection((ev) => {
      const cb = onSelectionChangeRef.current;
      if (!cb) return;
      const sel = ev.selection;
      if (!sel || sel.isEmpty()) {
        cb(null);
        return;
      }
      const model = editor.getModel();
      const rawText = model && !model.isDisposed() ? model.getValueInRange(sel) : '';
      const capped = rawText.length > 4000 ? rawText.slice(0, 4000) : rawText;
      cb({
        startLine: sel.startLineNumber,
        endLine: sel.endLineNumber,
        text: capped,
      });
    });

    const mountedModel = editor.getModel();
    if (mountedModel && !mountedModel.isDisposed() && isShikiFallbackLanguage(resolvedLanguage)) {
      void ensureShikiLanguageHighlighter(monaco, resolvedLanguage, mountedModel);
    }

    if (mountedModel && !mountedModel.isDisposed() && contentReady) {
      hydratedModelsRef.current.add(mountedModel);
    }

    ensureDynamicMonacoLanguagesRegistered(monaco, dynamicLspRules);
    if (
      contentReady &&
      projectId &&
      filePath &&
      !isExternalVirtualPath(filePath) &&
      isBackendLspFile(filePath, resolvedLanguage, dynamicLspRules)
    ) {
      const model = editor.getModel();
      if (model && !model.isDisposed()) {
        lspHandleRef.current?.dispose();
        lspHandleRef.current = attachModelToBackendLsp(monaco, model, {
          projectId,
          filePath,
          editor,
          manageDiagnostics: !hasControlledDiagnostics,
          onOpenLocation: (loc, meta) => onOpenLocationRef.current?.(loc, meta),
        });
      }
    }

    if (diagnostics) {
      const model = editor.getModel();
      if (model && !model.isDisposed()) {
        monaco.editor.setModelMarkers(
          model,
          ATELIER_LSP_MARKER_OWNER,
          mapLspDiagnosticsToMarkers(monaco, diagnostics),
        );
      }
    }

    if (filePath && modelPath && onMarkersChangeRef.current) {
      const model = editor.getModel();
      if (
        model &&
        !model.isDisposed() &&
        model.uri.toString() === (modelUri ? modelUri.toString() : '')
      ) {
        const markers = monaco.editor.getModelMarkers({ resource: model.uri });
        onMarkersChangeRef.current(mapMonacoMarkersToLspDiagnostics(monaco, filePath, markers));
      }
    }

    runEditorActionIfPending(editor, editorActionRequest);

    if (
      effectiveRevealTarget &&
      effectiveRevealTarget.requestId !== lastAppliedRevealIdRef.current
    ) {
      pendingRevealRef.current = effectiveRevealTarget;
    }
    for (const d of focusDisposablesRef.current) d.dispose();
    focusDisposablesRef.current = [
      editor.onDidFocusEditorText(() => onFocusRef.current?.()),
      editor.onDidFocusEditorWidget(() => onFocusRef.current?.()),
    ];

    const initialViewKey = viewStateKeyRef.current;
    if (initialViewKey && !pendingRevealRef.current) {
      const saved = viewStateByKey.get(initialViewKey);
      if (saved) {
        editor.restoreViewState(saved);
      }
    }

    flushPendingReveal(editor);
  };

  useEffect(() => {
    const editor = editorRef.current;
    if (!editorMounted || !editor || !viewStateKey) return;
    if (!pendingRevealRef.current) {
      const saved = viewStateByKey.get(viewStateKey);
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
  }, [editorMounted, viewStateKey]);

  useEffect(() => {
    return () => {
      modelChangeSubRef.current?.dispose();
      modelChangeSubRef.current = null;
      for (const disposable of navActionDisposablesRef.current) {
        disposable.dispose();
      }
      navActionDisposablesRef.current = [];
      for (const disposable of focusDisposablesRef.current) {
        disposable.dispose();
      }
      focusDisposablesRef.current = [];
      extEditorHandleRef.current?.dispose();
      extEditorHandleRef.current = null;
      lspHandleRef.current?.dispose();
      lspHandleRef.current = null;
    };
  }, []);

  const editorOptions = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      readOnly,
      wordWrap: wrapLines ? 'on' : 'off',
      minimap: { enabled: minimap },
      automaticLayout: true,
      fontSize: 13,
      lineHeight: 20,
      fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace)",
      fontLigatures: false,
      tabSize: 2,
      scrollBeyondLastLine: false,
      smoothScrolling: false,
      renderLineHighlight: 'line',
      bracketPairColorization: { enabled: true },
      padding: { top: 8, bottom: 12 },
      quickSuggestions: { other: 'on', comments: 'off', strings: 'on' },
      colorDecorators: true,
      suggest: { showColors: true, preview: true, showStatusBar: true },
      wordBasedSuggestions: 'currentDocument',
      fixedOverflowWidgets: true,
      hover: { enabled: 'on', sticky: true, above: true, delay: 250 },
      unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: true },
    }),
    [minimap, readOnly, wrapLines],
  );

  const editorOverrideServices = useMemo(() => {
    const monaco = monacoRef.current ?? monacoInstance;
    return {
      textModelService: createAtelierTextModelService<Monaco.Uri, Monaco.editor.ITextModel>({
        getModel: (uri) => monaco.editor.getModel(uri) ?? null,
        createModel: (text, lang, uri) => monaco.editor.createModel(text, lang, uri),
        readProjectFile: (projId, relPath) => readProjectFileContent(projId, { path: relPath }),
        resolveLanguageId: (relPath) =>
          mapFilePathToMonacoLanguage(relPath, undefined, {
            dynamicRules: dynamicLspRulesRef.current,
            fileAssociations: fileAssociationsRef.current,
          }),
        parseAtelierUri: parseAtelierModelUri,
        isModelInUse: (model) =>
          editorRef.current?.getModel() === model || Boolean(getModelLspContext(model)),
      }),
    };
  }, [monacoInstance]);

  useEffect(
    () => registerAtelierTextModelServiceDelegate(editorOverrideServices.textModelService),
    [editorOverrideServices],
  );

  return (
    <div
      className={className ? `flex flex-col ${className}` : 'flex flex-col'}
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        minHeight: height === '100%' ? 0 : '240px',
        position: 'relative',
      }}
    >
      <div className="min-h-0 flex-1">
        <Editor
          defaultValue={editorValue}
          path={modelPath}
          keepCurrentModel={keepCurrentModel}
          language={resolvedLanguage}
          theme={ATELIER_MONACO_THEME_NAME}
          height="100%"
          overrideServices={editorOverrideServices}
          options={editorOptions}
          onMount={handleMount}
          onChange={(next) => {
            if (suppressExternalSyncRef.current) return;
            const nextValue = next ?? '';
            onChange?.(nextValue);
            if (!readOnly) {
              lspHandleRef.current?.scheduleSync(nextValue);
            }
          }}
        />
      </div>
      {isVimMode ? (
        <div
          ref={vimStatusBarRef}
          data-testid="monaco-vim-statusbar"
          className="atelier-vim-statusbar"
        />
      ) : null}
    </div>
  );
}
