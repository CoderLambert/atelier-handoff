/**
 * @file Code Explorer IDE 单实例多标签源码编辑器 Surface：集成 Monaco CodeEditor、多标签草稿保护、409 冲突恢复与宿主底部面板联动。
 * @implementation 组合单窗格与分屏布局及共享 Vim 速查；工具栏请求绑定原项目、组、文件和视图，内容就绪后交给宿主。
 * @updated 2027-01-01T21:50:41+08:00
 */
import type { ComponentType } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveMonacoLanguageId } from '@atelier/plugin-sdk';
import type {
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostFilePreviewProps,
  AtelierHostSplitPaneProps,
  AtelierHostSDK,
  LspDiagnostic,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { SinglePaneEditorShell } from './code-viewer/SinglePaneEditorShell';
import { SplitEditorLayout } from './code-viewer/SplitEditorLayout';
import {
  isDependencyReadOnlyPath,
  type ConflictState,
  type PendingHistoryNav,
} from './code-viewer/types';
import { useActiveTabLoader } from './code-viewer/useActiveTabLoader';
import { useAstInlineFix } from './code-viewer/useAstInlineFix';
import {
  useEditorClipboardActions,
  type EditorSelectionState,
} from './code-viewer/useEditorClipboardActions';
import { useEditorActionRequest } from './code-viewer/useEditorActionRequest';
import { useEditorExtensions } from './code-viewer/useEditorExtensions';
import { useEditorNavigation } from './code-viewer/useEditorNavigation';
import { useEditorParamSync } from './code-viewer/useEditorParamSync';
import { useEditorViewerState } from './code-viewer/useEditorViewerState';
import { useTabSaveLifecycle } from './code-viewer/useTabSaveLifecycle';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { isSplitLayout, listGroupLeaves } from './editor-groups-store';
import { getEditorTab } from './editor-tabs-store';
import { usePluginI18n } from './i18n';
import { useLspProgressState } from './LspProgressIndicator';
import { VimCheatsheetModal } from './VimCheatsheetModal';
import {
  CODE_EDITOR_RESOURCE_KEY,
  inferLanguage,
  type BottomDrawerTab,
  type CodeExplorerActions,
} from './types';

export interface CodeViewerSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function CodeViewerSurface({
  resourceKey,
  params,
  refreshSeq,
  projectId,
  sdk,
  actions,
}: CodeViewerSurfaceProps) {
  const CodeEditor = sdk.ui.components.CodeEditor as
    | ComponentType<AtelierHostCodeEditorProps>
    | undefined;
  const CodeViewer = sdk.ui.components.CodeViewer as ComponentType<AtelierHostCodeViewerProps>;
  const FilePreview = sdk.ui.components.FilePreview as
    | ComponentType<AtelierHostFilePreviewProps>
    | undefined;
  const SplitPane = sdk.ui.components.SplitPane as
    | ComponentType<AtelierHostSplitPaneProps>
    | undefined;
  const paramPath = String(
    params?.path || (resourceKey && resourceKey !== CODE_EDITOR_RESOURCE_KEY ? resourceKey : ''),
  );
  const paramHighlightLine = Number(params?.highlightLine) || 0;
  const paramHighlightColumn = Number(params?.highlightColumn) || 1;
  const editorTabs = actions.useEditorTabs(projectId);
  const navHistory = actions.useNavigationHistory(projectId);
  const { diagnostics, lspDiagnostics } = actions.useProjectDiagnostics(projectId);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const [streaming, setStreaming] = useState(false);
  const [statPending, setStatPending] = useState(false);
  const [readOnlyPaths, setReadOnlyPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [conflictsByPath, setConflictsByPath] = useState<Readonly<Record<string, ConflictState>>>(
    {},
  );
  const [pendingClosePath, setPendingClosePath] = useState<string | null>(null);
  const [pendingCloseGroupId, setPendingCloseGroupId] = useState<string | null>(null);
  const { locale, t } = usePluginI18n();
  const lspProgress = useLspProgressState(sdk, projectId);
  const [wrapLines, setWrapLines] = useState(false);
  const [vimCheatsheetOpen, setVimCheatsheetOpen] = useState(false);
  const [selection, setSelection] = useState<EditorSelectionState | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [mediaOversized, setMediaOversized] = useState(false);
  const [cursor, setCursor] = useState<{ readonly line: number; readonly column: number }>({
    line: paramHighlightLine > 0 ? paramHighlightLine : 1,
    column: paramHighlightColumn,
  });
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const activeFilePathRef = useRef('');
  const pendingHistoryNavRef = useRef<PendingHistoryNav | null>(null);
  const referencesPanel = actions.useReferencesPanel(projectId);
  const setDrawerTab = referencesPanel.setActiveTab;
  const referencesState = referencesPanel.referencesState;
  const closeConfirmRef = useRef<HTMLDivElement | null>(null);
  const loadGenRef = useRef(0);
  const refQueryGenRef = useRef(0);
  const savingRef = useRef(false);
  const savingAllRef = useRef(false);
  const savedInCurrentLoadRef = useRef(false);
  const lastReloadNonceRef = useRef(0);
  const prevProjectIdRef = useRef<string | null>(projectId);
  const lastSyncedParamRef = useRef<string>('');
  const sdkRef = useRef(sdk);
  sdkRef.current = sdk;
  const editorTabsRef = useRef(editorTabs);
  editorTabsRef.current = editorTabs;
  const handleDeletedHistoryTargetRef = useRef<((pending: PendingHistoryNav) => void) | null>(null);
  const focusBottomPanel = useCallback(
    (targetTab: BottomDrawerTab) => {
      setDrawerTab(targetTab);
      sdk.ui.focusSlot?.('ide-bottom-panel', 'problems');
    },
    [sdk, setDrawerTab],
  );
  const activeTab = getEditorTab(editorTabs.state, editorTabs.state.activePath);
  const filePath = activeTab?.path ?? '';
  activeFilePathRef.current = filePath;
  const viewer = useEditorViewerState({ sdk, projectId, filePath, reloadNonce, t });
  const activeGroupId = editorTabs.groupsState.activeGroupId;
  const split = isSplitLayout(editorTabs.groupsState);
  const { editorActionRequest, triggerEditorAction } = useEditorActionRequest(
    !split && viewer.isCodeEditorActive && filePath && !error
      ? JSON.stringify([projectId, activeGroupId, filePath, viewer.activeViewerId, reloadNonce])
      : null,
    Boolean(activeTab?.loaded && !streaming && !statPending),
  );
  const ext = useEditorExtensions({
    sdk,
    projectId,
    activePath: editorTabs.state.activePath,
    locale,
    t,
    triggerEditorAction,
  });
  const { copiedPath, handleCopyPath, handleQuoteToChat } = useEditorClipboardActions({
    sdk,
    activePath: editorTabs.state.activePath,
    filePath,
    selection,
    t,
  });

  useEditorParamSync({
    projectId,
    params,
    paramPath,
    paramHighlightLine,
    paramHighlightColumn,
    refreshSeq,
    editorTabs,
    navHistory,
    prevProjectIdRef,
    refQueryGenRef,
    lastSyncedParamRef,
    activeFilePathRef,
    cursorRef,
    pendingHistoryNavRef,
    resetTabViewerOverrides: viewer.resetTabViewerOverrides,
    setReadOnlyPaths,
    setPendingClosePath,
    setConflictsByPath,
    setError,
    setMediaError,
    setMediaLoading,
    setMediaOversized,
    setSelection,
    setStreaming,
    setStatPending,
  });

  useEffect(() => {
    if (pendingClosePath) closeConfirmRef.current?.focus();
  }, [pendingClosePath]);
  useEffect(() => {
    setSelection(null);
  }, [filePath]);
  const content = activeTab?.draftContent ?? '';
  const isDirty = activeTab?.isDirty ?? false;
  const mtimeMs = activeTab?.mtimeMs;
  const fileSize = activeTab?.fileSize ?? 0;
  const isLoaded = activeTab?.loaded ?? false;
  const isPinned = Boolean(filePath && pinned.includes(filePath));
  const activeConflict = filePath ? (conflictsByPath[filePath] ?? null) : null;
  const externalChange = !activeConflict ? activeTab?.externalChange : undefined;

  const astInlineFix = useAstInlineFix({
    projectId,
    sdk,
    actions,
    filePath,
    content,
    onApplyContent: (targetPath, nextContent) => editorTabs.updateDraft(targetPath, nextContent),
    t,
  });

  useActiveTabLoader({
    projectId,
    sdk,
    editorTabs,
    filePath,
    activeTab,
    binaryViewer: Boolean(viewer.activeViewer?.customViewer?.binary),
    paramPath,
    paramHighlightLine,
    paramHighlightColumn,
    refreshSeq,
    reloadNonce,
    isMediaPreviewActive: viewer.isMediaPreviewActive,
    isCustomViewerActive: viewer.isCustomViewerActive,
    isLoaded,
    isDirty,
    fileMeta: viewer.fileMeta,
    rawMediaUrl: viewer.rawMediaUrl,
    loadGenRef,
    lastReloadNonceRef,
    savingRef,
    savingAllRef,
    savedInCurrentLoadRef,
    pendingHistoryNavRef,
    handleDeletedHistoryTargetRef,
    setStreaming,
    setStatPending,
    setSaving,
    setError,
    setMediaLoading,
    setMediaError,
    setMediaOversized,
    setReadOnlyPaths,
    setConflictsByPath,
    t,
  });

  const diagSummary = useMemo(() => aggregateDiagnosticsByTreePath(diagnostics), [diagnostics]);
  const fileDiagnostics = useMemo(
    () => (filePath ? diagnostics.filter((item) => item.path === filePath) : []),
    [diagnostics, filePath],
  );
  const fileLspDiagnostics = useMemo(
    () => (filePath ? lspDiagnostics.filter((item) => item.path === filePath) : []),
    [lspDiagnostics, filePath],
  );
  const handleEditorMarkersChange = useCallback(
    (markers: readonly LspDiagnostic[]) => {
      if (!filePath) return;
      actions.reportEditorDiagnostics(projectId, filePath, markers);
    },
    [actions, filePath, projectId],
  );
  const lineCount = useMemo(() => {
    if (!content) return 0;
    let count = 1;
    for (let i = 0; i < content.length; i += 1) {
      if (content.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [content]);

  const lifecycle = useTabSaveLifecycle({
    projectId,
    sdk,
    editorTabs,
    filePath,
    streaming,
    statPending,
    readOnlyPaths,
    pendingClosePath,
    editorTabsRef,
    activeFilePathRef,
    cursorRef,
    loadGenRef,
    savingRef,
    savingAllRef,
    savedInCurrentLoadRef,
    prevProjectIdRef,
    setSaving,
    setError,
    setConflictsByPath,
    setPendingClosePath,
    t,
  });

  const handleRequestCloseTabRef = useRef(lifecycle.handleRequestCloseTab);
  handleRequestCloseTabRef.current = lifecycle.handleRequestCloseTab;
  const handleSaveAllDirtyTabsRef = useRef(lifecycle.handleSaveAllDirtyTabs);
  handleSaveAllDirtyTabsRef.current = lifecycle.handleSaveAllDirtyTabs;

  const nav = useEditorNavigation({
    projectId,
    sdk,
    actions,
    editorTabs,
    navHistory,
    referencesPanel,
    pendingClosePath,
    sdkRef,
    editorTabsRef,
    activeFilePathRef,
    cursorRef,
    pendingHistoryNavRef,
    handleDeletedHistoryTargetRef,
    handleRequestCloseTabRef,
    handleSaveAllDirtyTabsRef,
    refQueryGenRef,
    handleQuoteToChat,
    handleCopyPath,
    focusBottomPanel,
    setCursor,
    setWrapLines,
    t,
  });

  const isReadOnlyFile = Boolean(
    filePath && (isDependencyReadOnlyPath(filePath) || readOnlyPaths.has(filePath)),
  );
  const canSave = Boolean(
    !isReadOnlyFile &&
    !editorTabs.groupsState.buffers[filePath]?.binary?.readOnly &&
    typeof sdk.workbench?.files?.saveContent === 'function' &&
    CodeEditor &&
    filePath,
  );
  const canFindRefs = Boolean(
    sdk.workbench?.diagnostics && projectId && filePath && !filePath.startsWith('@external/'),
  );
  const inferredLanguage = filePath
    ? resolveMonacoLanguageId(filePath, undefined, {
        dynamicRules: ext.dynamicRules,
        fileAssociations: ext.fileAssociations,
      })
    : inferLanguage(filePath);
  const langOverrideKey = filePath ? `${projectId ?? ''}:${filePath}` : '';
  const explicitLanguageOverride = langOverrideKey
    ? ext.languageOverrides[langOverrideKey]
    : undefined;
  const language = explicitLanguageOverride ?? inferredLanguage;
  const dirtyInlineBytes = useMemo(() => {
    if (!viewer.isMediaPreviewActive || !viewer.fileMeta.supportsSourceToggle || !isDirty)
      return undefined;
    const encoded = new TextEncoder().encode(content);
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  }, [content, viewer.fileMeta.supportsSourceToggle, isDirty, viewer.isMediaPreviewActive]);
  const pendingCloseTab = pendingClosePath
    ? getEditorTab(editorTabs.state, pendingClosePath)
    : undefined;
  const pathSegments = useMemo(() => {
    if (filePath.startsWith('@external/')) {
      const rest = filePath
        .slice('@external/'.length)
        .replace(/\\/gu, '/')
        .split('/')
        .filter(Boolean);
      return [t('editor.externalReadOnly'), ...(rest.length > 4 ? ['…', ...rest.slice(-4)] : rest)];
    }
    return filePath.replace(/\\/gu, '/').split('/').filter(Boolean);
  }, [filePath, t]);

  const handleRequestCloseTabInSplit = useCallback((groupId: string, targetPath: string) => {
    const tabs = editorTabsRef.current;
    const leaves = listGroupLeaves(tabs.groupsState.root);
    const openGroupCount = leaves.filter((leaf) => leaf.tabs.includes(targetPath)).length;
    const buf = tabs.groupsState.buffers[targetPath];
    if (!buf?.isDirty || openGroupCount > 1) {
      tabs.closeTabInGroup(groupId, targetPath);
      return;
    }
    tabs.focusGroup(groupId);
    tabs.openTabInGroup(groupId, targetPath);
    setPendingCloseGroupId(groupId);
    setPendingClosePath(targetPath);
  }, []);
  const vimCheatsheet = vimCheatsheetOpen && (
    <VimCheatsheetModal
      snapshot={ext.editorExtSnapshot}
      onClose={() => setVimCheatsheetOpen(false)}
      onOpenVimExtensions={() => sdkRef.current.ui.focusSlot?.('ide-sidebar', 'extensions')}
    />
  );

  if (split) {
    return (
      <SplitEditorLayout
        vimCheatsheet={vimCheatsheet}
        projectId={projectId}
        sdk={sdk}
        actions={actions}
        editorTabs={editorTabs}
        CodeEditor={CodeEditor}
        CodeViewer={CodeViewer}
        SplitPane={SplitPane}
        lspDiagnostics={lspDiagnostics}
        fileDiagnostics={fileDiagnostics}
        diagSummary={diagSummary}
        activeGroupId={activeGroupId}
        pinned={pinned}
        wrapLines={wrapLines}
        editorActionRequest={editorActionRequest}
        isDirty={isDirty}
        cursor={cursor}
        lspProgress={lspProgress}
        pendingClosePath={pendingClosePath}
        pendingCloseGroupId={pendingCloseGroupId}
        closeConfirmRef={closeConfirmRef}
        sdkRef={sdkRef}
        editorTabsRef={editorTabsRef}
        handleSaveAllDirtyTabsRef={handleSaveAllDirtyTabsRef}
        setPendingClosePath={(next: string | null) => {
          if (next === null) setPendingCloseGroupId(null);
          setPendingClosePath(next);
        }}
        setWrapLines={setWrapLines}
        setSelection={setSelection}
        setVimCheatsheetOpen={setVimCheatsheetOpen}
        togglePin={togglePin}
        handleRequestCloseTabInSplit={handleRequestCloseTabInSplit}
        saveTabContent={lifecycle.saveTabContent}
        executeHistoryNavigation={nav.executeHistoryNavigation}
        handleOpenLocation={nav.handleOpenLocation}
        handleFindReferences={nav.handleFindReferences}
        focusBottomPanel={focusBottomPanel}
        setCursor={setCursor}
        t={t}
      />
    );
  }

  return (
    <SinglePaneEditorShell
      activeGroupId={activeGroupId}
      actions={actions}
      filePath={filePath}
      content={content}
      navHistory={navHistory}
      cursorRef={cursorRef}
      pendingHistoryNavRef={pendingHistoryNavRef}
      closeConfirmRef={closeConfirmRef}
      pendingCloseTabPath={pendingCloseTab?.path ?? null}
      externalChange={externalChange}
      diagnosticsByFile={diagSummary.byFile}
      vimCheatsheet={vimCheatsheet}
      langOverrideKey={langOverrideKey}
      canSave={canSave}
      saving={saving}
      handleFormatDocument={ext.handleFormatDocument}
      handleQuoteToChat={handleQuoteToChat}
      handleCopyPath={handleCopyPath}
      handleSaveAndClose={lifecycle.handleSaveAndClose}
      handleDiscardAndClose={lifecycle.handleDiscardAndClose}
      handleSaveAllDirtyTabs={lifecycle.handleSaveAllDirtyTabs}
      handleRequestCloseTab={(path) => void lifecycle.handleRequestCloseTab(path)}
      handleSelectLanguage={ext.handleSelectLanguage}
      handleSetFileAssociation={ext.handleSetFileAssociation}
      triggerEditorAction={triggerEditorAction}
      togglePin={togglePin}
      focusBottomPanel={focusBottomPanel}
      executeHistoryNavigation={nav.executeHistoryNavigation}
      setPendingClosePath={setPendingClosePath}
      setOpenWithOpen={viewer.setOpenWithOpen}
      setWrapLines={setWrapLines}
      setConflictsByPath={setConflictsByPath}
      t={t}
      toolbar={{
        filePath,
        pathSegments,
        fileMeta: viewer.fileMeta,
        fileExt: viewer.fileExt,
        fileSize,
        language,
        streaming,
        statPending,
        isDirty,
        saving,
        isPinned,
        copiedPath,
        wrapLines,
        canSave,
        canFindRefs,
        hasCodeEditor: Boolean(CodeEditor),
        isCodeEditorActive: viewer.isCodeEditorActive,
        isMediaPreviewActive: viewer.isMediaPreviewActive,
        isMarkdownPreviewActive: viewer.isMarkdownPreviewActive,
        isMarkdownSplitActive: viewer.isMarkdownSplitActive,
        availableViewers: viewer.availableViewers,
        activeViewerId: viewer.activeViewerId,
        preferredViewerId: viewer.preferredViewerId,
        openWithOpen: viewer.openWithOpen,
        openWithRef: viewer.openWithRef,
        openWithTriggerRef: viewer.openWithTriggerRef,
        selection,
        shortcutPrefs: ext.shortcutPrefs,
        canSetPreferredFileViewer: Boolean(sdk.ui.setPreferredFileViewer),
        getViewerDisplayLabel: viewer.getViewerDisplayLabel,
      }}
      saveTab={lifecycle.saveTabContent}
      mainContent={{
        projectId,
        sdk,
        sdkRef,
        editorTabs,
        editorTabsRef,
        activeGroupId,
        activeFilePathRef,
        handleSaveAllDirtyTabsRef,
        handleRequestCloseTabRef,
        filePath,
        fileMeta: viewer.fileMeta,
        fileSize,
        content,
        language,
        explicitLanguageOverride,
        error,
        isDirty,
        isLoaded,
        streaming,
        statPending,
        isReadOnlyFile,
        wrapLines,
        reloadNonce,
        isMediaPreviewActive: viewer.isMediaPreviewActive,
        isMarkdownPreviewActive: viewer.isMarkdownPreviewActive,
        isMarkdownSplitActive: viewer.isMarkdownSplitActive,
        isCustomViewerActive: viewer.isCustomViewerActive,
        activeViewer: viewer.activeViewer,
        mediaOversized,
        mediaError,
        mediaLoading,
        rawMediaUrl: viewer.rawMediaUrl,
        dirtyInlineBytes,
        activeConflict,
        lspProgressActive: lspProgress.isActive,
        fileLspDiagnostics,
        revealTarget: activeTab?.revealTarget,
        revealLine: activeTab?.revealLine,
        revealColumn: activeTab?.revealColumn,
        revealSeq: activeTab?.revealSeq,
        editorActionRequest,
        CodeEditor,
        CodeViewer,
        FilePreview,
        SplitPane,
        setReloadNonce,
        setMediaError,
        setConflictsByPath,
        setCursor,
        setSelection,
        setVimCheatsheetOpen,
        selectViewerForActiveTab: viewer.selectViewerForActiveTab,
        handleSave: lifecycle.handleSave,
        handleOpenLocation: nav.handleOpenLocation,
        handleNavigationJump: nav.handleNavigationJump,
        handleFindReferences: (...args) => void nav.handleFindReferences(...args),
        handleEditorMarkersChange,
        executeHistoryNavigation: nav.executeHistoryNavigation,
        ...astInlineFix,
        t,
      }}
      metaFooter={{
        filePath,
        fileMeta: viewer.fileMeta,
        fileSize,
        language,
        isLanguageOverridden: Boolean(explicitLanguageOverride),
        isMediaPreviewActive: viewer.isMediaPreviewActive,
        isDirty,
        mtimeMs,
        cursor,
        lineCount,
        fileDiagnosticsCount: fileDiagnostics.length,
        totalErrors: diagSummary.totalErrors,
        totalWarnings: diagSummary.totalWarnings,
        referencesCount: referencesState ? referencesState.locations.length : null,
        shortcutPrefs: ext.shortcutPrefs,
        editorExtSnapshot: ext.editorExtSnapshot,
        lspProgress,
        fileAssociations: ext.fileAssociations,
        dynamicRules: ext.dynamicRules,
      }}
    />
  );
}
