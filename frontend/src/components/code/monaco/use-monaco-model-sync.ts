/**
 * @file 封装 Monaco 模型内容最小化同步、后端 LSP 桥接与诊断/Marker 双向同步 Hook。
 * @implementation 协调首次内容水合、行级最小差异编辑、LSP 会话挂载销毁、客户端 worker marker 上报以及受控 diagnostics 渲染。
 * @updated 2026-12-26T09:44:00-06:00
 */
import { useEffect, useRef, type MutableRefObject } from 'react';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco-runtime';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import {
  ensureDynamicMonacoLanguagesRegistered,
  type extractDynamicLspRulesFromSnapshot,
} from '../monaco-dynamic-languages';
import { isExternalVirtualPath } from '../monaco-uri';
import { computeMinimalLineEdits } from '../monaco-minimal-edit';
import {
  ATELIER_LSP_MARKER_OWNER,
  attachModelToBackendLsp,
  isBackendLspFile,
  mapLspDiagnosticsToMarkers,
  mapMonacoMarkersToLspDiagnostics,
  type AttachedModelLspHandle,
} from '../monaco-lsp-bridge';

export interface UseMonacoModelSyncParams {
  readonly monacoInstance: PrunedMonaco;
  readonly monacoRef: MutableRefObject<PrunedMonaco | null>;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly lspHandleRef: MutableRefObject<AttachedModelLspHandle | null>;
  readonly hydratedModelsRef: MutableRefObject<WeakSet<Monaco.editor.ITextModel>>;
  readonly suppressExternalSyncRef: MutableRefObject<boolean>;
  readonly readOnlyRef: MutableRefObject<boolean>;
  readonly onOpenLocationRef: MutableRefObject<AtelierHostCodeEditorProps['onOpenLocation']>;
  readonly onMarkersChangeRef: MutableRefObject<AtelierHostCodeEditorProps['onMarkersChange']>;
  readonly value: string;
  readonly contentReady: boolean;
  readonly modelUri: Monaco.Uri | undefined;
  readonly modelPath: string | undefined;
  readonly projectId: string | null | undefined;
  readonly filePath: string | undefined;
  readonly resolvedLanguage: string;
  readonly dynamicLspRules: ReturnType<typeof extractDynamicLspRulesFromSnapshot>;
  readonly diagnostics: AtelierHostCodeEditorProps['diagnostics'];
  readonly hasControlledDiagnostics: boolean;
}

export function useMonacoModelSync({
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
}: UseMonacoModelSyncParams): void {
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
  }, [
    contentReady,
    editorRef,
    hydratedModelsRef,
    lspHandleRef,
    modelUri,
    monacoInstance,
    monacoRef,
    readOnlyRef,
    suppressExternalSyncRef,
    value,
  ]);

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
    editorRef,
    filePath,
    hasControlledDiagnostics,
    lspHandleRef,
    monacoInstance,
    monacoRef,
    onOpenLocationRef,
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
  }, [filePath, modelUri, monacoInstance, monacoRef, onMarkersChangeRef]);

  const hadControlledDiagnosticsRef = useRef(false);
  const lastAppliedDiagnosticsRef = useRef<{
    readonly modelKey: string;
    readonly items: NonNullable<AtelierHostCodeEditorProps['diagnostics']>;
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
  }, [diagnostics, editorRef, modelPath, monacoInstance, monacoRef]);
}
