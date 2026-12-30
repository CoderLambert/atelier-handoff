/**
 * @file 基于原版 Monaco 同步直挂容器的懒加载可编辑代码编辑器组件。
 * @implementation 离线加载本地 Monaco，同步宿主主题与扩展宿主，并将模型/LSP 同步、保存格式化动作、Vim 与导航快捷键委托至 ./monaco/* 子模块。
 * @updated 2026-12-28T14:34:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DirectMonacoEditor } from './monaco/direct-monaco-editor';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco/monaco-runtime';
import type { AtelierEditorRevealTarget, AtelierHostCodeEditorProps } from '@shared/plugins';
import type { ShortcutPreferences } from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts/shortcut-preferences-runtime';
import { useUiTranslation } from '@/i18n';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { resolveShebangLanguageId } from '@shared/lsp';
import { getSharedMonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import {
  ensureDynamicMonacoLanguagesRegistered,
  extractDynamicLspRulesFromSnapshot,
} from './monaco-dynamic-languages';
import { ensureShikiLanguageHighlighter, isShikiFallbackLanguage } from './shiki-monaco';
import { ensureMonacoConfigured } from './monaco-setup';
import { ATELIER_MONACO_THEME_NAME, observeAtelierMonacoTheme } from './monaco-theme-sync';
import { buildAtelierModelUri } from './monaco-uri';
import './monaco-vim-mode.css';
import './monaco-peek-view.css';
import './monaco-suggest-widget.css';
import {
  getCachedEditorExtensionsSnapshot,
  subscribeEditorExtensionsSnapshot,
} from '@/app/editor-extensions/store';
import {
  resolveEffectiveRevealTarget,
  resolvePreloadedModelValue,
  tryApplyPendingReveal,
} from './monaco-reveal';
import { mapFilePathToMonacoLanguage, type AttachedModelLspHandle } from './monaco-lsp-bridge';
import { buildMonacoEditorOptions } from './monaco/view-state-cache';
import { useMonacoActions } from './monaco/use-monaco-actions';
import { useMonacoModelSync } from './monaco/use-monaco-model-sync';
import { useNavigationActions } from './monaco/use-navigation-actions';
import { useViewState } from './monaco/use-view-state';
import { applyInlineDiffEdits, MonacoInlineDiffOverlay } from './monaco-inline-diff';
import { useMonacoMountAndServices } from './monaco/use-monaco-mount';
import { useVimMode } from './monaco/use-vim-mode';
import { useMonacoImagePaste } from './monaco/use-image-paste';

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
  onScrollLineChange,
  scrollToLineRequest,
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
  onPasteImage,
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
  const onScrollLineChangeRef = useRef(onScrollLineChange);
  const onMarkersChangeRef = useRef(onMarkersChange);
  const onVimCommandRef = useRef(onVimCommand);
  const onFocusRef = useRef(onFocus);
  const onPasteImageRef = useRef(onPasteImage);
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
  onScrollLineChangeRef.current = onScrollLineChange;
  onMarkersChangeRef.current = onMarkersChange;
  onVimCommandRef.current = onVimCommand;
  onFocusRef.current = onFocus;
  onPasteImageRef.current = onPasteImage;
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

  const { handleMount, editorOverrideServices } = useMonacoMountAndServices({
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
  });

  const lastScrollToSeqRef = useRef(0);
  useEffect(() => {
    if (!scrollToLineRequest || scrollToLineRequest.seq === lastScrollToSeqRef.current) return;
    const editor = editorRef.current;
    if (!editor) return;
    lastScrollToSeqRef.current = scrollToLineRequest.seq;
    const model = editor.getModel();
    const maxLine = model && !model.isDisposed() ? model.getLineCount() : scrollToLineRequest.line;
    const targetLine = Math.max(1, Math.min(maxLine, Math.round(scrollToLineRequest.line)));
    editor.revealLineNearTop(targetLine);
  }, [editorMounted, scrollToLineRequest]);

  useMonacoImagePaste({
    editorMounted,
    editorRef,
    monacoRef,
    readOnlyRef,
    onPasteImageRef,
  });

  const editorOptions = useMemo(
    () => buildMonacoEditorOptions({ readOnly, wrapLines, minimap }),
    [minimap, readOnly, wrapLines],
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
