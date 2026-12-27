/**
 * @file Code Explorer IDE 单实例多标签源码编辑器 Surface：集成 Monaco CodeEditor、多标签草稿保护、409 冲突恢复与宿主底部面板联动。
 * @implementation 通过 singleton surface + EditorTabBar + 紧凑面包屑工具栏消除层级重叠，移除重复内嵌 ProblemsDrawer，统一通过 sdk.ui.focusSlot 聚焦宿主 ide-bottom-panel。
 * @updated 2026-12-26T11:54:00-06:00
 */
import type { ComponentType, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveExtensionLanguageId, resolveMonacoLanguageId } from '@atelier/plugin-sdk';
import type {
  AtelierEditorOpenLocationMeta,
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostFilePreviewProps,
  AtelierHostSplitPaneProps,
  AtelierHostSDK,
  EditorExtensionsSnapshot,
  AtelierHostWorkerStreamSubscription,
  DynamicLspLanguageRule,
  LspDiagnostic,
  LspLocation,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { PLUGIN_I18N_DICTIONARIES, usePluginI18n, type PluginMessageKey } from './i18n';
import { getEditorTab, runSaveAllDirtyTabs } from './editor-tabs-store';
import {
  copyPathWithToast,
  detectMacPlatform,
  isModalDialogOpenInDom,
  isNonEditorEditableTarget,
  isWorkbenchVisibleInDom,
  matchEditorTabShortcut,
  matchHistoryNavigationMouseButton,
  matchHistoryNavigationShortcut,
  type HistoryNavigationDirection,
} from './keyboard-navigation';
import { EditorTabBar } from './EditorTabBar';
import { EditorGroupGrid } from './EditorGroupGrid';
import { SplitLeafPane } from './SplitLeafPane';
import { isSplitLayout, listGroupLeaves } from './editor-groups-store';
import { LspProgressBar, LspProgressPill, useLspProgressState } from './LspProgressIndicator';
import { VimCheatsheetModal } from './VimCheatsheetModal';
import { EditorMediaPreview } from './code-viewer/EditorMediaPreview';
import { EditorMetaFooter } from './code-viewer/EditorMetaFooter';
import { EditorStatusBanners } from './code-viewer/EditorStatusBanners';
import { EditorToolbar } from './code-viewer/EditorToolbar';
import { SplitEditorLayout } from './code-viewer/SplitEditorLayout';
import { isDependencyReadOnlyPath, type ConflictState } from './code-viewer/types';
import { useActiveTabLoader } from './code-viewer/useActiveTabLoader';
import { useEditorNavigation } from './code-viewer/useEditorNavigation';
import { useTabSaveLifecycle } from './code-viewer/useTabSaveLifecycle';
import {
  buildRawProjectFileUrl,
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MEDIA,
  classifyEditorFile,
  extractFileExtension,
  isOversizedMediaFile,
  resolveActiveViewerId,
  resolveAvailableViewers,
  type EditorViewerOption,
} from './media-preview-utils';
import {
  basename,
  CODE_EDITOR_RESOURCE_KEY,
  copyText,
  inferLanguage,
  PLUGIN_ID,
  resolvePlatformInstallHint,
  type BottomDrawerTab,
  type CodeExplorerActions,
  type FileStatResponse,
  type ReadFileResponse,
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
    ComponentType<AtelierHostCodeEditorProps> | undefined;
  const CodeViewer = sdk.ui.components.CodeViewer as ComponentType<AtelierHostCodeViewerProps>;
  const FilePreview = sdk.ui.components.FilePreview as
    ComponentType<AtelierHostFilePreviewProps> | undefined;
  const SplitPane = sdk.ui.components.SplitPane as
    ComponentType<AtelierHostSplitPaneProps> | undefined;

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
  const { locale, t } = usePluginI18n();
  const lspProgress = useLspProgressState(sdk, projectId);
  const [wrapLines, setWrapLines] = useState(false);
  const [shortcutPrefs, setShortcutPrefs] = useState(() =>
    sdk.workbench.getShortcutPreferences?.(),
  );
  useEffect(() => {
    setShortcutPrefs(sdk.workbench.getShortcutPreferences?.());
    return sdk.workbench.onDidChangeShortcutPreferences?.((next) => {
      setShortcutPrefs(next);
    });
  }, [sdk]);
  const [vimCheatsheetOpen, setVimCheatsheetOpen] = useState(false);
  const [editorExtSnapshot, setEditorExtSnapshot] = useState<EditorExtensionsSnapshot | null>(null);
  const [languageOverrides, setLanguageOverrides] = useState<Readonly<Record<string, string>>>({});
  const [dynamicRules, setDynamicRules] = useState<readonly DynamicLspLanguageRule[]>([]);
  const [fileAssociations, setFileAssociations] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    const extApi = sdk.workbench?.editorExtensions;
    if (!extApi) {
      setEditorExtSnapshot(null);
      setDynamicRules([]);
      return;
    }
    let active = true;
    const refresh = () => {
      void extApi
        .list({ projectId: projectId ?? null })
        .then((res) => {
          if (!active || !res.ok) return;
          setEditorExtSnapshot(res.data);
          const nextRules: DynamicLspLanguageRule[] = [];
          for (const item of res.data.items) {
            if (!item.manifest.custom || !item.effectiveEnabled) continue;
            const spec = item.manifest.launchSpec;
            const langId = item.manifest.languages[0];
            if (!langId || !spec) continue;
            nextRules.push({
              languageId: langId,
              languageIdByExtension: spec.languageIdByExtension,
              extensions: spec.extensions ?? [],
              filenames: spec.filenames ?? [],
            });
          }
          setDynamicRules(nextRules);
          setFileAssociations(res.data.fileAssociations ?? {});
        })
        .catch(() => {
          /* ignore transient extension snapshot errors */
        });
    };
    refresh();
    const unsub = extApi.onDidChange?.(() => refresh(), { projectId: projectId ?? null });
    return () => {
      active = false;
      unsub?.();
    };
  }, [projectId, sdk]);
  const [selection, setSelection] = useState<{
    readonly startLine: number;
    readonly endLine: number;
    readonly text: string;
  } | null>(null);
  const [editorActionRequest, setEditorActionRequest] = useState<
    | {
        readonly action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll';
        readonly seq: number;
      }
    | undefined
  >(undefined);
  const triggerEditorAction = useCallback(
    (action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll') => {
      setEditorActionRequest((prev) => ({ action, seq: (prev?.seq ?? 0) + 1 }));
    },
    [],
  );

  const handleFormatDocument = useCallback(() => {
    triggerEditorAction('format');
    const activePath = editorTabs.state.activePath;
    const extApi = sdk.workbench?.editorExtensions;
    if (!activePath || !extApi) return;
    const extLang = resolveExtensionLanguageId(activePath);
    if (!extLang) return;
    const requestedPath = activePath;
    void extApi
      .list({ projectId: projectId ?? null })
      .then((res) => {
        if (!res.ok || editorTabs.state.activePath !== requestedPath) return;
        const matching = res.data.items.filter(
          (item) =>
            item.manifest.kind === 'formatter' &&
            item.effectiveEnabled &&
            item.manifest.languages.includes(extLang),
        );
        if (matching.length === 0) return;
        const hasInstalled = matching.some(
          (item) => item.installState === 'installed' || item.installState === 'workspace-local',
        );
        if (hasInstalled) return;
        const missing = matching.find((item) => item.installState === 'not-installed');
        if (!missing) return;
        const dict = PLUGIN_I18N_DICTIONARIES[locale];
        const nameKey = missing.manifest.nameKey;
        const displayName = Object.prototype.hasOwnProperty.call(dict, nameKey)
          ? t(nameKey as PluginMessageKey)
          : nameKey;
        if (missing.manifest.installable) {
          sdk.ui.toast({
            message: t('editor.formatMissingInstallable', { name: displayName }),
            tone: 'warning',
            durationMs: 4200,
          });
          return;
        }
        const cmd = resolvePlatformInstallHint(missing.manifest.installHints);
        if (cmd) {
          sdk.ui.toast({
            message: t('editor.formatMissingCli', { name: displayName, cmd }),
            tone: 'warning',
            durationMs: 4800,
          });
        }
      })
      .catch(() => undefined);
  }, [editorTabs.state.activePath, locale, projectId, sdk, t, triggerEditorAction]);
  const [copiedPath, setCopiedPath] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [mediaOversized, setMediaOversized] = useState(false);
  const [tabViewerOverrides, setTabViewerOverrides] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const [viewerRegistrySeq, setViewerRegistrySeq] = useState(0);
  const [openWithOpen, setOpenWithOpen] = useState(false);
  const openWithRef = useRef<HTMLDivElement | null>(null);
  const openWithTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const unsub = sdk.ui.subscribeFileViewers?.(() => {
      setViewerRegistrySeq((n) => n + 1);
    });
    return () => {
      unsub?.();
    };
  }, [sdk]);

  useEffect(() => {
    if (!openWithOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (openWithRef.current && !openWithRef.current.contains(event.target as Node)) {
        setOpenWithOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenWithOpen(false);
        openWithTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openWithOpen]);
  const [cursor, setCursor] = useState<{ readonly line: number; readonly column: number }>({
    line: paramHighlightLine > 0 ? paramHighlightLine : 1,
    column: paramHighlightColumn,
  });
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const activeFilePathRef = useRef('');
  const pendingHistoryNavRef = useRef<{
    readonly direction: HistoryNavigationDirection;
    readonly path: string;
    readonly previousPath: string;
    readonly remainingSteps: number;
  } | null>(null);

  const handleQuoteToChat = useCallback(async () => {
    const active = editorTabs.state.activePath;
    if (!active) return;
    const selectedSnippet = selection?.text?.replace(/\r\n?/gu, '\n').trimEnd() ?? '';
    const insertRequest =
      selection && selectedSnippet.trim()
        ? {
            quote: {
              path: active,
              startLine: selection.startLine,
              endLine: selection.endLine,
              text: selectedSnippet,
              version: 'worktree' as const,
            },
            focus: true,
          }
        : {
            contextPaths: [active],
            focus: true,
          };
    try {
      const res = await sdk.workbench.chat.insertToComposer(insertRequest);
      if (res.ok) {
        sdk.ui.toast({ message: t('editor.quoteInserted'), tone: 'success', durationMs: 2000 });
      } else {
        sdk.ui.toast({
          message: res.message || t('editor.quoteFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      }
    } catch {
      sdk.ui.toast({
        message: t('editor.quoteFailed'),
        tone: 'warning',
        durationMs: 2600,
      });
    }
  }, [editorTabs.state.activePath, sdk, selection, t]);

  const referencesPanel = actions.useReferencesPanel(projectId);
  const setDrawerTab = referencesPanel.setActiveTab;
  const referencesState = referencesPanel.referencesState;
  const setReferencesState = referencesPanel.setReferencesState;

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const handleDeletedHistoryTargetRef = useRef<
    ((pending: import('./code-viewer/types').PendingHistoryNav) => void) | null
  >(null);

  const focusBottomPanel = useCallback(
    (targetTab: BottomDrawerTab) => {
      setDrawerTab(targetTab);
      sdk.ui.focusSlot?.('ide-bottom-panel', 'problems');
    },
    [sdk, setDrawerTab],
  );

  // Sync incoming openSurface params into the multi-tab store without wiping dirty drafts
  // or re-opening a previous project's path when projectId switches.
  useEffect(() => {
    const projectSwitched = prevProjectIdRef.current !== projectId;
    prevProjectIdRef.current = projectId;
    if (projectSwitched) {
      refQueryGenRef.current += 1;
      lastSyncedParamRef.current = '';
      pendingHistoryNavRef.current = null;
      setReadOnlyPaths(new Set());
      setPendingClosePath(null);
      setConflictsByPath({});
      setError('');
      setMediaError('');
      setMediaLoading(false);
      setMediaOversized(false);
      setTabViewerOverrides({});
      setSelection(null);
      setStreaming(false);
      setStatPending(false);
      return;
    }
    const paramProjectId =
      typeof params?.projectId === 'string' && params.projectId.trim()
        ? params.projectId.trim()
        : null;
    if (paramProjectId && projectId && paramProjectId !== projectId) return;
    if (!paramPath) return;
    const syncKey = `${paramPath}:${paramHighlightLine}:${paramHighlightColumn}:${refreshSeq}`;
    if (lastSyncedParamRef.current === syncKey) return;
    lastSyncedParamRef.current = syncKey;
    const currentPath = activeFilePathRef.current;
    if (currentPath && !navHistory.isRecordingSuppressed()) {
      navHistory.recordOrigin(
        { path: currentPath, line: cursorRef.current.line, column: cursorRef.current.column },
        {
          path: paramPath,
          line: paramHighlightLine > 0 ? paramHighlightLine : 1,
          column: paramHighlightColumn > 0 ? paramHighlightColumn : 1,
        },
      );
    }
    pendingHistoryNavRef.current = null;
    editorTabs.openTab(
      paramPath,
      paramHighlightLine > 0 ? paramHighlightLine : undefined,
      paramHighlightColumn > 0 ? paramHighlightColumn : undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramPath, paramHighlightLine, paramHighlightColumn, refreshSeq, projectId]);

  useEffect(() => {
    if (pendingClosePath) {
      closeConfirmRef.current?.focus();
    }
  }, [pendingClosePath]);

  const activeTab = getEditorTab(editorTabs.state, editorTabs.state.activePath);
  const filePath = activeTab?.path ?? '';
  activeFilePathRef.current = filePath;
  const fileMeta = useMemo(() => classifyEditorFile(filePath), [filePath]);
  const fileExt = useMemo(() => extractFileExtension(filePath), [filePath]);
  const customViewers = useMemo(() => {
    void viewerRegistrySeq;
    return filePath ? (sdk.ui.getFileViewers?.(filePath) ?? []) : [];
  }, [filePath, sdk, viewerRegistrySeq]);
  const availableViewers = useMemo(
    () => resolveAvailableViewers(filePath, customViewers),
    [filePath, customViewers],
  );
  const preferredViewerId = useMemo(() => {
    void viewerRegistrySeq;
    return fileExt ? (sdk.ui.getPreferredFileViewer?.(fileExt) ?? null) : null;
  }, [fileExt, sdk, viewerRegistrySeq]);
  const activeViewerId = useMemo(
    () =>
      resolveActiveViewerId({
        availableViewers,
        tabOverrideId: filePath ? tabViewerOverrides[filePath] : null,
        preferredViewerId,
      }),
    [availableViewers, filePath, tabViewerOverrides, preferredViewerId],
  );
  const activeViewer: EditorViewerOption | undefined = useMemo(
    () => availableViewers.find((viewer) => viewer.id === activeViewerId) ?? availableViewers[0],
    [availableViewers, activeViewerId],
  );
  const isMediaPreviewActive = activeViewer?.kind === 'media';
  const isMarkdownPreviewActive = activeViewer?.kind === 'markdown';
  const isCustomViewerActive = activeViewer?.kind === 'custom';
  const isCodeEditorActive = !activeViewer || activeViewer.kind === 'code';

  const selectViewerForActiveTab = useCallback(
    (viewerId: string) => {
      if (!filePath) return;
      setTabViewerOverrides((prev) => ({ ...prev, [filePath]: viewerId }));
      setOpenWithOpen(false);
    },
    [filePath],
  );

  const getViewerDisplayLabel = useCallback(
    (viewer: EditorViewerOption): string => {
      if (viewer.kind === 'media') return t('editor.viewerMediaPreview');
      if (viewer.kind === 'markdown') return t('editor.viewerMarkdownPreview');
      if (viewer.kind === 'code') return t('editor.viewerCodeEditor');
      return viewer.customLabel || viewer.id;
    },
    [t],
  );

  const rawMediaUrl = useMemo(() => {
    if (!filePath || (!isMediaPreviewActive && !isCustomViewerActive)) return null;
    const fromSdk = sdk.workbench?.files?.getRawUrl?.({
      path: filePath,
      projectId,
      ...(reloadNonce > 0 ? { cacheBust: reloadNonce } : {}),
    });
    if (fromSdk !== undefined) return fromSdk;
    return buildRawProjectFileUrl(projectId, filePath, reloadNonce);
  }, [filePath, isMediaPreviewActive, isCustomViewerActive, projectId, reloadNonce, sdk]);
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

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useActiveTabLoader({
    projectId,
    sdk,
    editorTabs,
    filePath,
    activeTab,
    paramPath,
    paramHighlightLine,
    paramHighlightColumn,
    refreshSeq,
    reloadNonce,
    isMediaPreviewActive,
    isCustomViewerActive,
    isLoaded,
    isDirty,
    fileMeta,
    rawMediaUrl,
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

  const {
    saveTabContent,
    handleSave,
    handleSaveAllDirtyTabs,
    handleRequestCloseTab,
    handleSaveAndClose,
    handleDiscardAndClose,
  } = useTabSaveLifecycle({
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

  const handleRequestCloseTabRef = useRef(handleRequestCloseTab);
  handleRequestCloseTabRef.current = handleRequestCloseTab;
  const handleSaveAllDirtyTabsRef = useRef(handleSaveAllDirtyTabs);
  handleSaveAllDirtyTabsRef.current = handleSaveAllDirtyTabs;

  const handleCopyPath = async (): Promise<boolean> => {
    if (!filePath) return false;
    try {
      await copyText(filePath);
      setCopiedPath(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1600);
      return true;
    } catch {
      return false;
    }
  };

  const {
    handleOpenLocation,
    handleNavigationJump,
    executeHistoryNavigation,
    handleFindReferences,
  } = useEditorNavigation({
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
    typeof sdk.workbench?.files?.saveContent === 'function' &&
    CodeEditor &&
    filePath,
  );
  const canFindRefs = Boolean(
    sdk.workbench?.diagnostics && projectId && filePath && !filePath.startsWith('@external/'),
  );
  const inferredLanguage = filePath
    ? resolveMonacoLanguageId(filePath, undefined, { dynamicRules, fileAssociations })
    : inferLanguage(filePath);
  const langOverrideKey = filePath ? `${projectId ?? ''}:${filePath}` : '';
  const explicitLanguageOverride = langOverrideKey ? languageOverrides[langOverrideKey] : undefined;
  const language = explicitLanguageOverride ?? inferredLanguage;
  const dirtyInlineBytes = useMemo(() => {
    if (!isMediaPreviewActive || !fileMeta.supportsSourceToggle || !isDirty) return undefined;
    const encoded = new TextEncoder().encode(content);
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  }, [content, fileMeta.supportsSourceToggle, isDirty, isMediaPreviewActive]);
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
      const compact = rest.length > 4 ? ['…', ...rest.slice(-4)] : rest;
      return [t('editor.externalReadOnly'), ...compact];
    }
    return filePath.replace(/\\/gu, '/').split('/').filter(Boolean);
  }, [filePath, t]);

  const isSplit = isSplitLayout(editorTabs.groupsState);
  const activeGroupId = editorTabs.groupsState.activeGroupId;

  const handleRequestCloseTabInSplit = useCallback(
    (groupId: string, targetPath: string) => {
      const leaves = listGroupLeaves(editorTabs.groupsState.root);
      const openGroupCount = leaves.filter((l) => l.tabs.includes(targetPath)).length;
      const buf = editorTabs.groupsState.buffers[targetPath];
      // If the file is clean or still open in another split pane, close immediately without prompting.
      if (!buf?.isDirty || openGroupCount > 1) {
        editorTabs.closeTabInGroup(groupId, targetPath);
        return;
      }
      editorTabs.focusGroup(groupId);
      editorTabs.openTabInGroup(groupId, targetPath);
      setPendingClosePath(targetPath);
    },
    [editorTabs],
  );

  if (isSplit) {
    return (
      <SplitEditorLayout
        projectId={projectId}
        sdk={sdk}
        actions={actions}
        editorTabs={editorTabs}
        CodeEditor={CodeEditor}
        CodeViewer={CodeViewer}
        FilePreview={FilePreview}
        SplitPane={SplitPane}
        diagnostics={diagnostics}
        lspDiagnostics={lspDiagnostics}
        fileDiagnostics={fileDiagnostics}
        diagSummary={diagSummary}
        activeGroupId={activeGroupId}
        pinned={pinned}
        dynamicRules={dynamicRules}
        fileAssociations={fileAssociations}
        languageOverrides={languageOverrides}
        wrapLines={wrapLines}
        editorKeymapMode={shortcutPrefs?.editorKeymapMode}
        editorActionRequest={editorActionRequest}
        refreshSeq={refreshSeq}
        reloadNonce={reloadNonce}
        isDirty={isDirty}
        cursor={cursor}
        lspProgress={lspProgress}
        pendingClosePath={pendingClosePath}
        pendingCloseTab={pendingCloseTab}
        saving={saving}
        closeConfirmRef={closeConfirmRef}
        sdkRef={sdkRef}
        editorTabsRef={editorTabsRef}
        activeFilePathRef={activeFilePathRef}
        handleSaveAllDirtyTabsRef={handleSaveAllDirtyTabsRef}
        handleSaveAndClose={handleSaveAndClose}
        handleDiscardAndClose={handleDiscardAndClose}
        setPendingClosePath={setPendingClosePath}
        setWrapLines={setWrapLines}
        setSelection={setSelection}
        setVimCheatsheetOpen={setVimCheatsheetOpen}
        togglePin={togglePin}
        handleRequestCloseTabInSplit={handleRequestCloseTabInSplit}
        saveTabContent={saveTabContent}
        executeHistoryNavigation={executeHistoryNavigation}
        handleOpenLocation={handleOpenLocation}
        handleFindReferences={handleFindReferences}
        handleQuoteToChat={handleQuoteToChat}
        focusBottomPanel={focusBottomPanel}
        setCursor={setCursor}
        t={t}
      />
    );
  }

  return (
    <div className="ce-surface ce-surface--editor" data-plugin-id={PLUGIN_ID}>
      <EditorTabBar
        groupId={activeGroupId}
        isSplit={false}
        isActiveGroup={true}
        tabs={editorTabs.state.tabs}
        activePath={editorTabs.state.activePath}
        onSplitRight={(targetPath) =>
          editorTabs.splitGroup(activeGroupId, 'horizontal', targetPath)
        }
        onSplitDown={(targetPath) => editorTabs.splitGroup(activeGroupId, 'vertical', targetPath)}
        onMoveTab={(fromGroupId, targetPath, targetIndex) =>
          editorTabs.moveTabBetweenGroups(fromGroupId, activeGroupId, targetPath, targetIndex)
        }
        diagnosticsByFile={diagSummary.byFile}
        backTarget={navHistory.backTarget}
        forwardTarget={navHistory.forwardTarget}
        onNavigateBack={() => executeHistoryNavigation('back')}
        onNavigateForward={() => executeHistoryNavigation('forward')}
        onSelectTab={(targetPath) => {
          setPendingClosePath(null);
          if (filePath && targetPath !== filePath) {
            navHistory.recordOrigin(
              { path: filePath, line: cursorRef.current.line, column: cursorRef.current.column },
              { path: targetPath, line: 1, column: 1 },
            );
          }
          pendingHistoryNavRef.current = null;
          editorTabs.setActiveTab(targetPath);
        }}
        onRequestCloseTab={handleRequestCloseTab}
        onCloseOtherTabs={(keepPath) => {
          setPendingClosePath(null);
          editorTabs.closeOtherTabs(keepPath);
        }}
        onCloseCleanTabs={() => {
          setPendingClosePath(null);
          editorTabs.closeCleanTabs();
        }}
        recentlyClosedCount={editorTabs.state.recentlyClosed?.length ?? 0}
        onReopenLastClosedTab={() => {
          editorTabs.reopenLastClosedTab();
        }}
        dirtyCount={editorTabs.state.tabs.filter((tab) => tab.isDirty).length}
        onSaveAllDirtyTabs={() => {
          void handleSaveAllDirtyTabs();
        }}
      />

      {!filePath ? (
        <div className="ce-empty-editor">{t('editor.empty')}</div>
      ) : (
        <>
          <EditorToolbar
            filePath={filePath}
            pathSegments={pathSegments}
            fileMeta={fileMeta}
            fileExt={fileExt}
            fileSize={fileSize}
            language={language}
            streaming={streaming}
            statPending={statPending}
            isDirty={isDirty}
            saving={saving}
            isPinned={isPinned}
            copiedPath={copiedPath}
            wrapLines={wrapLines}
            canSave={canSave}
            canFindRefs={canFindRefs}
            hasCodeEditor={Boolean(CodeEditor)}
            isCodeEditorActive={isCodeEditorActive}
            isMediaPreviewActive={isMediaPreviewActive}
            isMarkdownPreviewActive={isMarkdownPreviewActive}
            availableViewers={availableViewers}
            activeViewerId={activeViewerId}
            preferredViewerId={preferredViewerId}
            openWithOpen={openWithOpen}
            openWithRef={openWithRef}
            openWithTriggerRef={openWithTriggerRef}
            selection={selection}
            shortcutPrefs={shortcutPrefs}
            canSetPreferredFileViewer={Boolean(sdk.ui.setPreferredFileViewer)}
            getViewerDisplayLabel={getViewerDisplayLabel}
            onSelectViewer={selectViewerForActiveTab}
            onToggleOpenWith={() => setOpenWithOpen((prev) => !prev)}
            onSetPreferredViewer={(ext, viewerId) => {
              sdk.ui.setPreferredFileViewer?.(ext, viewerId);
              setOpenWithOpen(false);
            }}
            onSave={() => {
              if (CodeEditor) {
                triggerEditorAction('save');
              } else {
                void handleSave(content, false);
              }
            }}
            onFormat={handleFormatDocument}
            onAutoFixAll={() => triggerEditorAction('autoFixAll')}
            onFindReferences={() =>
              void handleFindReferences({
                path: filePath,
                line: cursor.line,
                column: cursor.column,
              })
            }
            onFind={() => triggerEditorAction('find')}
            onReplace={() => triggerEditorAction('replace')}
            onToggleWrap={() => setWrapLines((v) => !v)}
            onOpenDiff={() => actions.openDiffSurface(filePath)}
            onQuoteToChat={() => void handleQuoteToChat()}
            onTogglePin={() => togglePin(filePath)}
            onCopyPath={handleCopyPath}
            onOpenPreview={() =>
              void sdk.workbench.files.openPreview({
                path: filePath,
                line: cursor.line,
              })
            }
            onReload={() => setReloadNonce((n) => n + 1)}
            t={t}
          />

          <EditorStatusBanners
            pendingCloseTabPath={pendingCloseTab?.path ?? null}
            closeConfirmRef={closeConfirmRef}
            externalChange={externalChange}
            activeConflict={activeConflict}
            canSave={canSave}
            saving={saving}
            onCancelClose={() => setPendingClosePath(null)}
            onSaveAndClose={() => void handleSaveAndClose()}
            onDiscardAndClose={handleDiscardAndClose}
            onReloadExternalChange={() => {
              editorTabs.clearExternalChange(filePath);
              setReloadNonce((n) => n + 1);
            }}
            onKeepExternalDraft={() => editorTabs.clearExternalChange(filePath)}
            onSaveToRestoreDeleted={() => void handleSave(content, true)}
            onCloseDeletedTab={() => editorTabs.closeTab(filePath)}
            onReloadConflict={() => {
              setConflictsByPath((prev) => {
                if (!filePath || !(filePath in prev)) return prev;
                const next = { ...prev };
                delete next[filePath];
                return next;
              });
              setReloadNonce((n) => n + 1);
            }}
            onOverwriteConflict={() => void handleSave(content, true)}
            onDismissConflict={() =>
              setConflictsByPath((prev) => {
                if (!filePath || !(filePath in prev)) return prev;
                const next = { ...prev };
                delete next[filePath];
                return next;
              })
            }
            t={t}
          />

          {isMediaPreviewActive || isMarkdownPreviewActive ? (
            <EditorMediaPreview
              mode={isMediaPreviewActive ? 'media' : 'markdown'}
              projectId={projectId}
              filePath={filePath}
              fileMeta={fileMeta}
              fileSize={fileSize}
              content={content}
              error={error}
              isDirty={isDirty}
              reloadNonce={reloadNonce}
              mediaOversized={mediaOversized}
              mediaError={mediaError}
              mediaLoading={mediaLoading}
              rawMediaUrl={rawMediaUrl}
              dirtyInlineBytes={dirtyInlineBytes}
              FilePreview={FilePreview}
              onOpenExternal={() => void sdk.workbench.files.openPreview({ path: filePath })}
              onSwitchToSource={() => selectViewerForActiveTab(BUILTIN_VIEWER_CODE)}
              onRetryMedia={() => {
                setMediaError('');
                setReloadNonce((n) => n + 1);
              }}
              onMediaError={setMediaError}
              t={t}
            />
          ) : isCustomViewerActive && activeViewer?.customViewer ? (
            <div className="ce-custom-viewer-shell">
              {
                activeViewer.customViewer.render({
                  filePath,
                  fileName: basename(filePath),
                  projectId: projectId ?? null,
                  rawUrl: rawMediaUrl,
                  mimeType: fileMeta.mimeType,
                  sizeBytes: fileSize,
                  content: fileMeta.isMedia ? undefined : content,
                  onReload: () => setReloadNonce((n) => n + 1),
                }) as ReactNode
              }
            </div>
          ) : error ? (
            <div className="ce-error-box">{error}</div>
          ) : (
            <div className="ce-editor-shell">
              <LspProgressBar active={lspProgress.isActive} />
              {CodeEditor ? (
                <CodeEditor
                  value={content}
                  filePath={filePath}
                  keepCurrentModel={true}
                  viewStateKey={`${activeGroupId}::${filePath}`}
                  language={explicitLanguageOverride}
                  projectId={projectId}
                  readOnly={streaming || statPending || isReadOnlyFile}
                  wrapLines={wrapLines}
                  minimap={false}
                  height="100%"
                  revealTarget={activeTab?.revealTarget}
                  contentReady={isLoaded}
                  revealLine={activeTab?.revealLine}
                  revealColumn={activeTab?.revealColumn}
                  revealSeq={activeTab?.revealSeq}
                  editorActionRequest={editorActionRequest}
                  diagnostics={fileLspDiagnostics}
                  onChange={(nextValue) => {
                    editorTabs.updateDraft(filePath, nextValue);
                    if (activeConflict && filePath) {
                      setConflictsByPath((prev) => {
                        if (!(filePath in prev)) return prev;
                        const next = { ...prev };
                        delete next[filePath];
                        return next;
                      });
                    }
                  }}
                  onSave={(nextValue) => handleSave(nextValue, false)}
                  onOpenLocation={handleOpenLocation}
                  onNavigationJump={handleNavigationJump}
                  onCursorChange={setCursor}
                  onSelectionChange={setSelection}
                  onFindReferences={(req) => void handleFindReferences(req)}
                  onMarkersChange={handleEditorMarkersChange}
                  onVimCommand={(command) => {
                    if (command === 'save-all') {
                      void handleSaveAllDirtyTabsRef.current();
                    } else if (command === 'close-tab') {
                      if (activeFilePathRef.current) {
                        handleRequestCloseTabRef.current(activeFilePathRef.current);
                      }
                    } else if (command === 'nav-back') {
                      executeHistoryNavigation('back');
                    } else if (command === 'nav-forward') {
                      executeHistoryNavigation('forward');
                    } else if (command === 'quick-open') {
                      void sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`);
                    } else if (command === 'workspace-search') {
                      void sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`);
                    } else if (command === 'focus-explorer') {
                      sdkRef.current.ui.focusSlot?.('ide-sidebar', 'file-tree');
                    } else if (command === 'next-tab') {
                      editorTabsRef.current.cycleTab('next');
                    } else if (command === 'prev-tab') {
                      editorTabsRef.current.cycleTab('prev');
                    } else if (command === 'open-vim-cheatsheet') {
                      setVimCheatsheetOpen(true);
                    }
                  }}
                />
              ) : (
                <CodeViewer
                  code={content}
                  language={language}
                  filePath={filePath}
                  showLineNumbers
                  wrapLines={wrapLines}
                  maxHeightClassName="max-h-full"
                />
              )}
            </div>
          )}

          <EditorMetaFooter
            filePath={filePath}
            fileMeta={fileMeta}
            fileSize={fileSize}
            language={language}
            isLanguageOverridden={Boolean(explicitLanguageOverride)}
            isMediaPreviewActive={isMediaPreviewActive}
            isDirty={isDirty}
            mtimeMs={mtimeMs}
            cursor={cursor}
            lineCount={lineCount}
            fileDiagnosticsCount={fileDiagnostics.length}
            totalErrors={diagSummary.totalErrors}
            totalWarnings={diagSummary.totalWarnings}
            referencesCount={referencesState ? referencesState.locations.length : null}
            shortcutPrefs={shortcutPrefs}
            editorExtSnapshot={editorExtSnapshot}
            lspProgress={lspProgress}
            fileAssociations={fileAssociations}
            dynamicRules={dynamicRules}
            onFocusProblems={() => focusBottomPanel('problems')}
            onFocusReferences={() => focusBottomPanel('references')}
            onToggleVimMode={() => {
              const next =
                (shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim' ? 'default' : 'vim';
              void sdk.workbench.setEditorKeymapMode?.(next);
            }}
            onOpenVimCheatsheet={() => setVimCheatsheetOpen(true)}
            onSelectLanguage={(nextLang) => {
              if (!langOverrideKey) return;
              setLanguageOverrides((prev) => {
                const next = { ...prev };
                if (nextLang) {
                  next[langOverrideKey] = nextLang;
                } else {
                  delete next[langOverrideKey];
                }
                return next;
              });
            }}
            onSetFileAssociation={async (pattern, nextLang) => {
              const extApi = sdk.workbench?.editorExtensions;
              if (!extApi?.setFileAssociation) return;
              const res = await extApi.setFileAssociation({
                pattern,
                languageId: nextLang,
                scope: 'global',
                projectId: projectId ?? null,
              });
              if (res.ok) {
                setFileAssociations(res.data);
                if (langOverrideKey) {
                  setLanguageOverrides((prev) => {
                    const next = { ...prev };
                    delete next[langOverrideKey];
                    return next;
                  });
                }
                sdk.ui.toast({
                  message: nextLang
                    ? t('editor.languageAssociationSaved', { pattern, lang: nextLang })
                    : t('editor.languageAssociationCleared', { pattern }),
                  tone: 'success',
                  durationMs: 2600,
                });
              }
            }}
            t={t}
          />
        </>
      )}
      {vimCheatsheetOpen && (
        <VimCheatsheetModal
          snapshot={editorExtSnapshot}
          onClose={() => setVimCheatsheetOpen(false)}
          onOpenVimExtensions={() => {
            sdkRef.current.ui.focusSlot?.('ide-sidebar', 'extensions');
          }}
        />
      )}
    </div>
  );
}
