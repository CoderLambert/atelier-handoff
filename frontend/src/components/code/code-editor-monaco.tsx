/**
 * @file 基于原版 Monaco 同步直挂容器的懒加载可编辑代码编辑器组件。
 * @implementation 离线加载本地 Monaco，同步宿主主题与扩展宿主，并将模型/LSP 同步、保存格式化动作、Vim 与导航快捷键委托至 ./monaco/* 子模块。
 * @updated 2026-12-28T14:34:00-08:00
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DirectMonacoEditor,
  type DirectMonacoOnMount as OnMount,
} from './monaco/direct-monaco-editor';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco/monaco-runtime';
import type { AtelierEditorRevealTarget, AtelierHostCodeEditorProps } from '@shared/plugins';
import type { ShortcutPreferences } from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts/shortcut-preferences-runtime';
import { useUiTranslation } from '@/i18n';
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
import { readProjectFileContent } from '@/api/lsp';
import { registerAtelierTextModelServiceDelegate } from './monaco-peek-layout';
import { createAtelierTextModelService, parseAtelierModelUri } from './monaco-text-model-service';
import './monaco-vim-mode.css';
import './monaco-peek-view.css';
import {
  getCachedEditorExtensionsSnapshot,
  subscribeEditorExtensionsSnapshot,
} from '@/app/editor-extensions/store';
import {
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
import { buildMonacoEditorOptions, getCachedViewState } from './monaco/view-state-cache';
import { useMonacoActions } from './monaco/use-monaco-actions';
import { useMonacoModelSync } from './monaco/use-monaco-model-sync';
import { useNavigationActions } from './monaco/use-navigation-actions';
import { useViewState } from './monaco/use-view-state';
import { applyInlineDiffEdits, MonacoInlineDiffOverlay } from './monaco-inline-diff';
import { editorFileLoadPerf } from './monaco/file-load-perf';
import { useVimMode } from './monaco/use-vim-mode';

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
  inlineDiffPreview,
  onAcceptInlineDiff,
  onRejectInlineDiff,
  onRefineInlineDiff,
  onRegenerateInlineDiff,
  onEscalateInlineDiff,
}: AtelierHostCodeEditorProps) {
  const monacoRef = useRef<PrunedMonaco | null>(null);
  const [modelVersionId, setModelVersionId] = useState<number | null>(null);
  const [inlineApplyConflict, setInlineApplyConflict] = useState(false);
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
  const suppressExternalSyncRef = useRef(false);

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

  useEffect(() => observeAtelierMonacoTheme(monacoInstance), [monacoInstance]);
  useEffect(() => {
    setInlineApplyConflict(false);
    setModelVersionId(editorRef.current?.getModel()?.getVersionId() ?? null);
  }, [inlineDiffPreview]);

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

  useMonacoModelSync({
    monacoInstance,
    monacoRef,
    editorRef,
    lspHandleRef,
    hydratedModelsRef,
    suppressExternalSyncRef,
    readOnlyRef,
    onOpenLocationRef,
    onMarkersChangeRef,
    value,
    contentReady,
    modelUri,
    modelPath,
    projectId,
    filePath,
    resolvedLanguage,
    dynamicLspRules,
    diagnostics,
    hasControlledDiagnostics,
  });

  const { triggerSaveWithFormat, triggerAutoFixAll, runEditorActionIfPending } = useMonacoActions({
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
  });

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

  useNavigationActions({
    editorMounted,
    locale,
    shortcutPrefs,
    editorRef,
    monacoRef,
    navActionDisposablesRef,
    triggerAutoFixAll,
  });

  const { isVimMode } = useVimMode({
    editorMounted,
    shortcutPrefs,
    extensionsSnapshot,
    editorRef,
    vimStatusBarRef,
    onVimCommandRef,
    triggerSaveWithFormat,
  });

  useViewState({
    editorMounted,
    viewStateKey,
    editorRef,
    pendingRevealRef,
  });

  const handleMount: OnMount = (editor, monaco) => {
    setEditorMounted(true);
    editorRef.current = editor;
    monacoRef.current = monaco;

    ensureMonacoLspProviders(monaco);
    extEditorHandleRef.current?.dispose();
    extEditorHandleRef.current = getSharedMonacoExtensionHost().registerEditor(editor);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void triggerSaveWithFormat(editor);
    });

    editor.onDidChangeCursorPosition((ev) => {
      const nextPos = { line: ev.position.lineNumber, column: ev.position.column };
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
        lastCursorRef.current = { path: activePath, line: pos.lineNumber, column: pos.column };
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
      cb({ startLine: sel.startLineNumber, endLine: sel.endLineNumber, text: capped });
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
      isBackendLspFile(filePath, resolvedLanguage, dynamicLspRules) &&
      mountedModel &&
      !mountedModel.isDisposed()
    ) {
      lspHandleRef.current?.dispose();
      lspHandleRef.current = attachModelToBackendLsp(monaco, mountedModel, {
        projectId,
        filePath,
        editor,
        manageDiagnostics: !hasControlledDiagnostics,
        onOpenLocation: (loc, meta) => onOpenLocationRef.current?.(loc, meta),
      });
    }

    if (diagnostics && mountedModel && !mountedModel.isDisposed()) {
      monaco.editor.setModelMarkers(
        mountedModel,
        ATELIER_LSP_MARKER_OWNER,
        mapLspDiagnosticsToMarkers(monaco, diagnostics),
      );
    }

    if (
      filePath &&
      modelPath &&
      onMarkersChangeRef.current &&
      mountedModel &&
      !mountedModel.isDisposed() &&
      mountedModel.uri.toString() === (modelUri ? modelUri.toString() : '')
    ) {
      const markers = monaco.editor.getModelMarkers({ resource: mountedModel.uri });
      onMarkersChangeRef.current(mapMonacoMarkersToLspDiagnostics(monaco, filePath, markers));
    }

    runEditorActionIfPending(editor, editorActionRequest);

    if (
      effectiveRevealTarget &&
      effectiveRevealTarget.requestId !== lastAppliedRevealIdRef.current
    ) {
      pendingRevealRef.current = effectiveRevealTarget;
    }
    setModelVersionId(editor.getModel()?.getVersionId() ?? null);
    for (const d of focusDisposablesRef.current) d.dispose();
    focusDisposablesRef.current = [
      editor.onDidChangeModel(() => setModelVersionId(editor.getModel()?.getVersionId() ?? null)),
      editor.onDidChangeModelContent(() =>
        setModelVersionId(editor.getModel()?.getVersionId() ?? null),
      ),
      editor.onDidFocusEditorText(() => onFocusRef.current?.()),
      editor.onDidFocusEditorWidget(() => onFocusRef.current?.()),
    ];

    const initialViewKey = viewStateKeyRef.current;
    if (initialViewKey && !pendingRevealRef.current) {
      const saved = getCachedViewState(initialViewKey);
      if (saved) editor.restoreViewState(saved);
    }

    flushPendingReveal(editor);
  };

  useEffect(() => {
    return () => {
      modelChangeSubRef.current?.dispose();
      modelChangeSubRef.current = null;
      for (const disposable of navActionDisposablesRef.current) disposable.dispose();
      navActionDisposablesRef.current = [];
      for (const disposable of focusDisposablesRef.current) disposable.dispose();
      focusDisposablesRef.current = [];
      extEditorHandleRef.current?.dispose();
      extEditorHandleRef.current = null;
      lspHandleRef.current?.dispose();
      lspHandleRef.current = null;
    };
  }, []);

  const editorOptions = useMemo(
    () => buildMonacoEditorOptions({ readOnly, wrapLines, minimap }),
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

  const perfInstanceId = useId();
  const perfLoadKey = filePath ? `${perfInstanceId} ${projectId ?? ''} ${filePath}` : '';

  useEffect(() => {
    if (!filePath || !perfLoadKey) return;
    editorFileLoadPerf.beginLoad(filePath, perfLoadKey);
  }, [filePath, perfLoadKey]);

  useEffect(() => {
    if (!filePath || !perfLoadKey || !editorMounted || !contentReady) return;
    editorFileLoadPerf.markContentReady(perfLoadKey);
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      editorFileLoadPerf.markFirstPaint(perfLoadKey);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      editorFileLoadPerf.markFirstPaint(perfLoadKey);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [contentReady, editorMounted, filePath, perfLoadKey]);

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
        <DirectMonacoEditor
          monaco={monacoInstance}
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
            setModelVersionId(editorRef.current?.getModel()?.getVersionId() ?? null);
            if (suppressExternalSyncRef.current) return;
            const nextValue = next ?? '';
            onChange?.(nextValue);
            if (!readOnly) {
              lspHandleRef.current?.scheduleSync(nextValue);
            }
          }}
        />
      </div>
      {inlineDiffPreview ? (
        <MonacoInlineDiffOverlay
          preview={
            inlineApplyConflict ? { ...inlineDiffPreview, conflict: true } : inlineDiffPreview
          }
          currentModelVersion={modelVersionId}
          onAccept={() => {
            const res = applyInlineDiffEdits(editorRef.current, inlineDiffPreview);
            if (res.status === 'applied') {
              setInlineApplyConflict(false);
              onAcceptInlineDiff?.();
            } else if (res.status === 'conflict') {
              setInlineApplyConflict(true);
            }
          }}
          onReject={
            onRejectInlineDiff
              ? () => {
                  setInlineApplyConflict(false);
                  onRejectInlineDiff();
                }
              : undefined
          }
          onRefine={onRefineInlineDiff}
          onRegenerate={
            onRegenerateInlineDiff
              ? () => {
                  setInlineApplyConflict(false);
                  onRegenerateInlineDiff();
                }
              : undefined
          }
          onEscalate={onEscalateInlineDiff}
        />
      ) : null}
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
