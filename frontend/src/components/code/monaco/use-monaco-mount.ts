/**
 * @file 封装 Monaco 编辑器挂载初始化、事件订阅清理、跨文件文本模型服务与首屏加载性能上报。
 * @implementation 集中管理 handleMount、资源释放、AtelierTextModelService 委托注册以及 editorFileLoadPerf 指标打点。
 * @updated 2026-12-29T04:10:00-08:00
 */
import {
  useEffect,
  useId,
  useMemo,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type * as Monaco from 'monaco-editor';
import type { AtelierEditorRevealTarget, AtelierHostCodeEditorProps } from '@shared/plugins';
import type { LspDiagnostic } from '@shared/lsp';
import { getSharedMonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import { readProjectFileContent } from '@/api/lsp';
import {
  ensureDynamicMonacoLanguagesRegistered,
  type extractDynamicLspRulesFromSnapshot,
} from '../monaco-dynamic-languages';

type DynamicMonacoLspRules = ReturnType<typeof extractDynamicLspRulesFromSnapshot>;
import { isExternalVirtualPath } from '../monaco-uri';
import { ensureShikiLanguageHighlighter, isShikiFallbackLanguage } from '../shiki-monaco';
import { registerAtelierTextModelServiceDelegate } from '../monaco-peek-layout';
import { createAtelierTextModelService, parseAtelierModelUri } from '../monaco-text-model-service';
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
} from '../monaco-lsp-bridge';
import type { DirectMonacoOnMount } from './direct-monaco-editor';
import type { PrunedMonaco } from './monaco-runtime';
import { getCachedViewState } from './view-state-cache';
import { editorFileLoadPerf } from './file-load-perf';

export interface UseMonacoMountParams {
  monacoInstance: PrunedMonaco;
  monacoRef: RefObject<PrunedMonaco | null>;
  editorRef: RefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  lspHandleRef: RefObject<AttachedModelLspHandle | null>;
  extEditorHandleRef: RefObject<Monaco.IDisposable | null>;
  navActionDisposablesRef: RefObject<Monaco.IDisposable[]>;
  focusDisposablesRef: RefObject<Monaco.IDisposable[]>;
  modelChangeSubRef: RefObject<Monaco.IDisposable | null>;
  hydratedModelsRef: RefObject<WeakSet<Monaco.editor.ITextModel>>;
  pendingRevealRef: RefObject<AtelierEditorRevealTarget | null>;
  lastAppliedRevealIdRef: RefObject<number>;
  applyingRevealRef: RefObject<boolean>;
  lastCursorRef: RefObject<{ path: string; line: number; column: number } | null>;
  filePathRef: RefObject<string | undefined>;
  contentReadyRef: RefObject<boolean>;
  viewStateKeyRef: RefObject<string | undefined>;
  dynamicLspRulesRef: RefObject<DynamicMonacoLspRules>;
  fileAssociationsRef: RefObject<Record<string, string> | undefined>;
  onOpenLocationRef: RefObject<AtelierHostCodeEditorProps['onOpenLocation']>;
  onNavigationJumpRef: RefObject<AtelierHostCodeEditorProps['onNavigationJump']>;
  onCursorChangeRef: RefObject<AtelierHostCodeEditorProps['onCursorChange']>;
  onSelectionChangeRef: RefObject<AtelierHostCodeEditorProps['onSelectionChange']>;
  onScrollLineChangeRef?: RefObject<AtelierHostCodeEditorProps['onScrollLineChange']>;
  onMarkersChangeRef: RefObject<AtelierHostCodeEditorProps['onMarkersChange']>;
  onFocusRef: RefObject<AtelierHostCodeEditorProps['onFocus']>;
  setEditorMounted: Dispatch<SetStateAction<boolean>>;
  setModelVersionId: Dispatch<SetStateAction<number | null>>;
  editorMounted: boolean;
  contentReady: boolean;
  projectId?: string | null;
  filePath?: string | null;
  modelPath?: string | null;
  modelUri?: Monaco.Uri | null;
  resolvedLanguage: string;
  dynamicLspRules: DynamicMonacoLspRules;
  diagnostics?: readonly LspDiagnostic[];
  hasControlledDiagnostics: boolean;
  editorActionRequest?: AtelierHostCodeEditorProps['editorActionRequest'];
  effectiveRevealTarget: AtelierEditorRevealTarget | null;
  triggerSaveWithFormat: (editor: Monaco.editor.IStandaloneCodeEditor) => Promise<boolean | void>;
  runEditorActionIfPending: (
    editor: Monaco.editor.IStandaloneCodeEditor,
    request?: AtelierHostCodeEditorProps['editorActionRequest'],
  ) => void;
  flushPendingReveal: (editor?: Monaco.editor.IStandaloneCodeEditor | null) => void;
}

export function useMonacoMountAndServices(params: UseMonacoMountParams) {
  const {
    monacoInstance,
    monacoRef,
    editorRef,
    lspHandleRef,
    extEditorHandleRef,
    navActionDisposablesRef,
    focusDisposablesRef,
    modelChangeSubRef,
    hydratedModelsRef,
    pendingRevealRef,
    lastAppliedRevealIdRef,
    applyingRevealRef,
    lastCursorRef,
    filePathRef,
    contentReadyRef,
    viewStateKeyRef,
    dynamicLspRulesRef,
    fileAssociationsRef,
    onOpenLocationRef,
    onNavigationJumpRef,
    onCursorChangeRef,
    onSelectionChangeRef,
    onScrollLineChangeRef,
    onMarkersChangeRef,
    onFocusRef,
    setEditorMounted,
    setModelVersionId,
    editorMounted,
    contentReady,
    projectId,
    filePath,
    modelPath,
    modelUri,
    resolvedLanguage,
    dynamicLspRules,
    diagnostics,
    hasControlledDiagnostics,
    editorActionRequest,
    effectiveRevealTarget,
    triggerSaveWithFormat,
    runEditorActionIfPending,
    flushPendingReveal,
  } = params;

  const handleMount: DirectMonacoOnMount = (editor, monaco) => {
    setEditorMounted(true);
    editorRef.current = editor;
    monacoRef.current = monaco;

    ensureMonacoLspProviders(monaco);
    extEditorHandleRef.current?.dispose();
    extEditorHandleRef.current = getSharedMonacoExtensionHost().registerEditor(editor);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void triggerSaveWithFormat(editor);
    });

    const cursorPosDisposable = editor.onDidChangeCursorPosition((ev) => {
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
      setModelVersionId(editor.getModel()?.getVersionId() ?? null);
      flushPendingReveal(editor);
    });

    const scrollDisposable = editor.onDidScrollChange((ev) => {
      if (!ev.scrollTopChanged) return;
      const cb = onScrollLineChangeRef?.current;
      if (!cb) return;
      const visible = editor.getVisibleRanges();
      const topLine = visible[0]?.startLineNumber;
      if (typeof topLine === 'number' && topLine >= 1) {
        cb(topLine);
      }
    });

    const cursorSelectionDisposable = editor.onDidChangeCursorSelection((ev) => {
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
      cursorPosDisposable,
      cursorSelectionDisposable,
      scrollDisposable,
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
  }, [
    extEditorHandleRef,
    focusDisposablesRef,
    lspHandleRef,
    modelChangeSubRef,
    navActionDisposablesRef,
  ]);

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
  }, [dynamicLspRulesRef, editorRef, fileAssociationsRef, monacoInstance, monacoRef]);

  useEffect(
    () => registerAtelierTextModelServiceDelegate(editorOverrideServices.textModelService),
    [editorOverrideServices],
  );

  const perfInstanceId = useId();
  const perfLoadKey = filePath ? `${perfInstanceId}\u0000${projectId ?? ''}\u0000${filePath}` : '';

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

  return { handleMount, editorOverrideServices };
}
