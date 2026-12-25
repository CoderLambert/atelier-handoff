/**
 * @file Code Explorer IDE 单实例多标签源码编辑器 Surface：集成 Monaco CodeEditor、多标签草稿保护、409 冲突恢复与宿主底部面板联动。
 * @implementation 通过 singleton surface + EditorTabBar + 紧凑面包屑工具栏消除层级重叠，移除重复内嵌 ProblemsDrawer，统一通过 sdk.ui.focusSlot 聚焦宿主 ide-bottom-panel。
 * @updated 2026-12-25T15:40:00+08:00
 */
import type { ComponentType, ReactNode } from 'react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Code2,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  FileDiff,
  MessageSquarePlus,
  Pin,
  RefreshCw,
  Replace,
  Save,
  Search,
  Sparkles,
  Wand2,
  WrapText,
} from 'lucide-react';
import { formatCodeReferenceForChat } from './ai-link-utils';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { PLUGIN_I18N_DICTIONARIES, usePluginI18n, type PluginMessageKey } from './i18n';
import { getEditorTab, runSaveAllDirtyTabs } from './editor-tabs-store';
import {
  copyPathWithToast,
  detectMacPlatform,
  formatEditorShortcutHint,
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
import { LanguagePickerPopover } from './LanguagePickerPopover';
import { LspProgressBar, LspProgressPill, useLspProgressState } from './LspProgressIndicator';
import { VimCheatsheetModal } from './VimCheatsheetModal';
import {
  buildRawProjectFileUrl,
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MEDIA,
  classifyEditorFile,
  extractFileExtension,
  isOversizedMediaFile,
  MAX_INLINE_MEDIA_PREVIEW_BYTES,
  resolveActiveViewerId,
  resolveAvailableViewers,
  type EditorViewerOption,
} from './media-preview-utils';
import {
  basename,
  CODE_EDITOR_RESOURCE_KEY,
  copyText,
  formatBytes,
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

interface ConflictState {
  readonly path: string;
  readonly message: string;
  readonly currentMtimeMs?: number;
}

function isDependencyReadOnlyPath(filePath: string): boolean {
  if (filePath.startsWith('@external/')) return true;
  return /(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu, '/'));
}

function isNotFoundFileError(message: string, reason?: string): boolean {
  if (reason === 'not_found') return true;
  return /\b(?:enoent|404)\b|not\s+found|no\s+such\s+file/iu.test(message);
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
            text: formatCodeReferenceForChat({
              path: active,
              startLine: cursor.line,
              language: inferLanguage(active),
            }),
            mode: 'append' as const,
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
  }, [cursor.line, editorTabs.state.activePath, sdk, selection, t]);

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

  const isLoadedRef = useRef(isLoaded);
  isLoadedRef.current = isLoaded;

  // Load file content from disk only when the active tab is not yet loaded or explicitly reloaded.
  useEffect(() => {
    const isExplicitReload = reloadNonce !== lastReloadNonceRef.current;
    lastReloadNonceRef.current = reloadNonce;

    if (!filePath) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      setMediaLoading(false);
      setMediaError('');
      setMediaOversized(false);
      return;
    }

    const shouldSkipTextLoad =
      isMediaPreviewActive ||
      (isCustomViewerActive && fileMeta.isMedia && !fileMeta.supportsSourceToggle);
    if (shouldSkipTextLoad) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      setMediaError('');
      setMediaOversized(false);

      if (fileMeta.supportsSourceToggle && isDirty) {
        setMediaLoading(false);
        return;
      }

      if (!rawMediaUrl) {
        setMediaLoading(false);
        setMediaError(t('editor.mediaLoadFailed'));
        return;
      }

      loadGenRef.current += 1;
      const currentGen = loadGenRef.current;
      const abortController = new AbortController();
      setMediaLoading(true);

      void fetch(rawMediaUrl, { method: 'HEAD', signal: abortController.signal })
        .then((headRes) => {
          if (abortController.signal.aborted || loadGenRef.current !== currentGen) return;
          if (headRes.status === 413) {
            if (!fileMeta.exemptFromSizeLimit) {
              setMediaOversized(true);
            }
            setMediaLoading(false);
            return;
          }
          if (!headRes.ok) {
            setMediaError(
              `HTTP ${headRes.status}${headRes.statusText ? ` ${headRes.statusText}` : ''}`,
            );
            setMediaLoading(false);
            return;
          }
          const lenHeader = headRes.headers.get('content-length');
          const parsedSize = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
          const lastModified = headRes.headers.get('last-modified');
          const parsedMtime = lastModified ? Date.parse(lastModified) : NaN;
          if (Number.isFinite(parsedSize) && parsedSize >= 0) {
            editorTabs.updateStat(filePath, {
              fileSize: parsedSize,
              mtimeMs: Number.isFinite(parsedMtime) ? parsedMtime : undefined,
            });
            if (!fileMeta.exemptFromSizeLimit && isOversizedMediaFile(parsedSize)) {
              setMediaOversized(true);
              setMediaLoading(false);
              return;
            }
          }
          if (headRes.headers.get('x-atelier-read-only') === '1') {
            setReadOnlyPaths((prev) => {
              if (prev.has(filePath)) return prev;
              const next = new Set(prev);
              next.add(filePath);
              return next;
            });
          }
          setMediaLoading(false);
        })
        .catch((err) => {
          if (abortController.signal.aborted || loadGenRef.current !== currentGen) return;
          setMediaError(err instanceof Error ? err.message : String(err));
          setMediaLoading(false);
        });

      return () => {
        abortController.abort();
      };
    }

    setMediaLoading(false);
    setMediaError('');
    setMediaOversized(false);

    if (isLoadedRef.current && !isExplicitReload) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      return;
    }

    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    if (!savingAllRef.current) {
      savingRef.current = false;
      setSaving(false);
    }

    let alive = true;
    let subscription: AtelierHostWorkerStreamSubscription | null = null;
    const chunks: string[] = [];
    setConflictsByPath((prev) => {
      if (!(filePath in prev)) return prev;
      const next = { ...prev };
      delete next[filePath];
      return next;
    });
    setError('');
    setStreaming(true);
    setStatPending(true);

    const directReadFn = sdk.workbench?.files?.readContent;

    const load = async () => {
      // Fast path: direct HTTP GET /api/projects/:id/file via Host SDK (~2-5ms, never blocked by worker IPC queue).
      if (typeof directReadFn === 'function') {
        try {
          const res = await directReadFn({ path: filePath, projectId });
          if (!alive || loadGenRef.current !== currentGen) return;
          if (res.ok && res.data) {
            const text = String(res.data.text ?? '');
            const byteSize = new TextEncoder().encode(text).byteLength;
            if (pendingHistoryNavRef.current?.path === filePath) {
              pendingHistoryNavRef.current = null;
            }
            editorTabs.markLoaded(filePath, text, { forceReload: true });
            if (!savedInCurrentLoadRef.current) {
              editorTabs.updateStat(filePath, {
                fileSize: byteSize,
                mtimeMs:
                  typeof res.data.mtimeMs === 'number' && Number.isFinite(res.data.mtimeMs)
                    ? res.data.mtimeMs
                    : undefined,
              });
            }
            if (res.data.readOnly) {
              setReadOnlyPaths((prev) => {
                if (prev.has(filePath)) return prev;
                const next = new Set(prev);
                next.add(filePath);
                return next;
              });
            }
            setStreaming(false);
            setStatPending(false);
            return;
          }
          if (!res.ok) {
            if (res.reason === 'aborted') return;
            const errMsg = res.message || 'Failed to read file';
            if (
              pendingHistoryNavRef.current?.path === filePath &&
              isNotFoundFileError(errMsg, res.reason)
            ) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              setStatPending(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setStatPending(false);
            setError(errMsg);
            return;
          }
        } catch (err) {
          if (!alive || loadGenRef.current !== currentGen) return;
          const errMsg = err instanceof Error ? err.message : String(err);
          if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
            const pending = pendingHistoryNavRef.current;
            pendingHistoryNavRef.current = null;
            setStreaming(false);
            setStatPending(false);
            handleDeletedHistoryTargetRef.current?.(pending);
            return;
          }
          setStreaming(false);
          setStatPending(false);
          setError(errMsg);
          return;
        }
      }

      // Fallback path for older hosts without sdk.workbench.files.readContent.
      void sdk.worker
        .call<FileStatResponse>('fs.stat', { path: filePath }, { projectId })
        .then((st) => {
          if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
          editorTabs.updateStat(filePath, {
            fileSize: st?.size !== undefined ? Number(st.size) || 0 : undefined,
            mtimeMs:
              typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)
                ? st.mtimeMs
                : undefined,
          });
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive && loadGenRef.current === currentGen) setStatPending(false);
        });

      try {
        const sub = await sdk.worker.openStream<string>(
          'stream.readFileChunks',
          { path: filePath },
          {
            onChunk: (chunk) => {
              if (!alive) return;
              chunks.push(String(chunk));
            },
            onEnd: () => {
              if (!alive) return;
              editorTabs.markLoaded(filePath, chunks.join(''), { forceReload: true });
              setStreaming(false);
            },
            onError: (err) => {
              if (alive) {
                setStreaming(false);
                setError(err?.message || 'Stream error');
              }
            },
          },
          { projectId },
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call<ReadFileResponse>(
            'fs.readFile',
            { path: filePath },
            { projectId },
          );
          if (alive) {
            editorTabs.markLoaded(filePath, String(fallback?.content ?? ''), { forceReload: true });
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            const errMsg = err instanceof Error ? err.message : String(err);
            if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setError(errMsg);
          }
        }
      }
    };
    void load();
    return () => {
      alive = false;
      subscription?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filePath,
    isMediaPreviewActive,
    isCustomViewerActive,
    fileMeta.isMedia,
    fileMeta.supportsSourceToggle,
    rawMediaUrl,
    reloadNonce,
    projectId,
    sdk,
  ]);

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

  const saveTabContent = useCallback(
    async (
      targetPath: string,
      textToSave: string,
      forceOverwrite = false,
      silent = false,
    ): Promise<boolean> => {
      const saveFn = sdk.workbench?.files?.saveContent;
      const targetTab = getEditorTab(editorTabsRef.current.state, targetPath);
      if (
        !saveFn ||
        !targetPath ||
        savingRef.current ||
        isDependencyReadOnlyPath(targetPath) ||
        readOnlyPaths.has(targetPath)
      )
        return false;
      if (targetPath === filePath && (streaming || statPending)) return false;

      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflictsByPath((prev) => {
        if (!(targetPath in prev)) return prev;
        const next = { ...prev };
        delete next[targetPath];
        return next;
      });
      try {
        const res = await saveFn({
          path: targetPath,
          content: textToSave,
          ...(forceOverwrite || targetTab?.mtimeMs === undefined
            ? {}
            : { expectedMtimeMs: targetTab.mtimeMs }),
          projectId,
        });
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        if (res.ok) {
          if (targetPath === filePath) savedInCurrentLoadRef.current = true;
          editorTabs.markSaved(targetPath, textToSave, {
            mtimeMs: res.data.mtimeMs,
            fileSize: res.data.bytesWritten,
          });
          if (!silent) {
            sdk.ui.toast({
              message: `Saved ${basename(targetPath)}`,
              tone: 'info',
              durationMs: 1800,
            });
          }
          return true;
        }
        if (res.reason === 'conflict') {
          setConflictsByPath((prev) => ({
            ...prev,
            [targetPath]: {
              path: targetPath,
              message:
                res.message ||
                'File was modified on disk (for example by an Agent or external tool).',
              currentMtimeMs:
                typeof res.details?.currentMtimeMs === 'number'
                  ? res.details.currentMtimeMs
                  : undefined,
            },
          }));
          return false;
        }
        sdk.ui.toast({
          message: res.message || `Failed to save ${basename(targetPath)}`,
          tone: 'error',
          durationMs: 3200,
        });
        return false;
      } catch (err) {
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to save file',
          tone: 'error',
          durationMs: 3200,
        });
        return false;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [editorTabs, filePath, projectId, readOnlyPaths, sdk, statPending, streaming],
  );

  const handleSave = useCallback(
    async (textToSave: string, forceOverwrite = false) => {
      if (!filePath) return;
      await saveTabContent(filePath, textToSave, forceOverwrite);
    },
    [filePath, saveTabContent],
  );

  const handleSaveAllDirtyTabs = useCallback(async () => {
    if (savingAllRef.current || savingRef.current) return;
    const dirtyPaths = editorTabsRef.current.state.tabs
      .filter(
        (tab) => tab.isDirty && !isDependencyReadOnlyPath(tab.path) && !readOnlyPaths.has(tab.path),
      )
      .map((tab) => tab.path);
    if (dirtyPaths.length === 0) {
      sdk.ui.toast({
        message: t('editor.noDirtyTabsToSave'),
        tone: 'info',
        durationMs: 1800,
      });
      return;
    }
    const startProjectId = projectId;
    savingAllRef.current = true;
    let result: Awaited<ReturnType<typeof runSaveAllDirtyTabs>>;
    try {
      result = await runSaveAllDirtyTabs({
        dirtyPaths,
        startProjectId,
        getCurrentProjectId: () => prevProjectIdRef.current,
        getLatestTab: (targetPath) => getEditorTab(editorTabsRef.current.state, targetPath),
        isReadOnlyPath: (targetPath) =>
          isDependencyReadOnlyPath(targetPath) || readOnlyPaths.has(targetPath),
        saveTab: (targetPath, draftContent) =>
          saveTabContent(targetPath, draftContent, false, true),
      });
    } finally {
      savingAllRef.current = false;
    }
    if (result.abortedByProjectSwitch) return;
    if (result.failedCount === 0 && result.savedCount > 0) {
      sdk.ui.toast({
        message: t('editor.savedAllCount', { count: result.savedCount }),
        tone: 'info',
        durationMs: 2000,
      });
    } else if (result.failedCount > 0) {
      if (result.firstFailedPath && result.firstFailedPath !== activeFilePathRef.current) {
        editorTabsRef.current.setActiveTab(result.firstFailedPath);
      }
      sdk.ui.toast({
        message: t('editor.savedAllPartial', {
          saved: result.savedCount,
          failed: result.failedCount,
        }),
        tone: 'warning',
        durationMs: 3200,
      });
    }
  }, [projectId, readOnlyPaths, saveTabContent, sdk, t]);

  const handleRequestCloseTab = useCallback(
    (targetPath: string) => {
      const targetTab = getEditorTab(editorTabs.state, targetPath);
      if (targetTab?.isDirty) {
        setPendingClosePath(targetPath);
        if (targetPath !== filePath) {
          editorTabs.setActiveTab(targetPath);
        }
        return;
      }
      if (pendingClosePath === targetPath) setPendingClosePath(null);
      editorTabs.closeTab(targetPath, targetPath === filePath ? cursorRef.current : undefined);
    },
    [editorTabs, filePath, pendingClosePath],
  );

  const handleSaveAndClose = useCallback(async () => {
    if (!pendingClosePath) return;
    const targetTab = getEditorTab(editorTabs.state, pendingClosePath);
    if (!targetTab) {
      setPendingClosePath(null);
      return;
    }
    const ok = await saveTabContent(pendingClosePath, targetTab.draftContent, false);
    if (ok) {
      editorTabs.closeTab(
        pendingClosePath,
        pendingClosePath === filePath ? cursorRef.current : undefined,
      );
      setPendingClosePath(null);
    }
  }, [editorTabs, filePath, pendingClosePath, saveTabContent]);

  const handleDiscardAndClose = useCallback(() => {
    if (!pendingClosePath) return;
    editorTabs.closeTab(
      pendingClosePath,
      pendingClosePath === filePath ? cursorRef.current : undefined,
    );
    setPendingClosePath(null);
  }, [editorTabs, filePath, pendingClosePath]);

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

  const handleOpenLocation = useCallback(
    (location: LspLocation, meta?: AtelierEditorOpenLocationMeta) => {
      if (!location.path) return;
      const origin =
        meta?.origin ??
        (activeFilePathRef.current
          ? {
              path: activeFilePathRef.current,
              line: cursorRef.current.line,
              column: cursorRef.current.column,
            }
          : null);
      if (origin) {
        navHistory.recordOrigin(origin, {
          path: location.path,
          line: location.line,
          column: location.column,
        });
      }
      pendingHistoryNavRef.current = null;
      editorTabs.openTab(location.path, location.line, location.column, {
        endLine: location.endLine,
        endColumn: location.endColumn,
      });
      setCursor({ line: location.line, column: location.column });
    },
    [editorTabs, navHistory],
  );

  const handleNavigationJump = useCallback(
    (
      origin: { readonly path: string; readonly line: number; readonly column: number },
      target: { readonly path: string; readonly line: number; readonly column: number },
    ) => {
      navHistory.recordOrigin(origin, target);
    },
    [navHistory],
  );

  const executeHistoryNavigation = useCallback(
    (
      direction: HistoryNavigationDirection,
      continueContext?: { readonly previousPath: string; readonly remainingSteps: number },
    ) => {
      const previousPath = continueContext?.previousPath ?? activeFilePathRef.current;
      let remaining = continueContext?.remainingSteps ?? 50;
      const currentEntry =
        !continueContext && activeFilePathRef.current
          ? {
              path: activeFilePathRef.current,
              line: cursorRef.current.line,
              column: cursorRef.current.column,
            }
          : null;

      let stepCurrent = currentEntry;
      while (remaining > 0) {
        remaining -= 1;
        const target =
          direction === 'back' ? navHistory.goBack(stepCurrent) : navHistory.goForward(stepCurrent);
        stepCurrent = null;
        if (!target) {
          if (previousPath) {
            navHistory.rollbackOrigin(direction, previousPath);
          }
          if (
            continueContext?.previousPath &&
            getEditorTab(editorTabs.state, continueContext.previousPath)
          ) {
            navHistory.runWithoutRecording(() => {
              editorTabs.setActiveTab(continueContext.previousPath);
            });
          }
          return;
        }
        const existingTab = getEditorTab(editorTabs.state, target.path);
        if (existingTab?.externalChange === 'deleted' && !existingTab.isDirty) {
          navHistory.prunePath(target.path);
          sdk.ui.toast({
            message: t('editor.navTargetDeleted', { name: basename(target.path) }),
            tone: 'info',
            durationMs: 2400,
          });
          continue;
        }

        navHistory.runWithoutRecording(() => {
          pendingHistoryNavRef.current = existingTab?.loaded
            ? null
            : {
                direction,
                path: target.path,
                previousPath,
                remainingSteps: remaining,
              };
          editorTabs.openTab(target.path, target.line, target.column);
          setCursor({ line: target.line, column: target.column });
        });
        return;
      }
    },
    [editorTabs, navHistory, sdk, t],
  );

  const handleDeletedHistoryTargetRef = useRef<
    | ((pending: {
        readonly direction: HistoryNavigationDirection;
        readonly path: string;
        readonly previousPath: string;
        readonly remainingSteps: number;
      }) => void)
    | null
  >(null);
  handleDeletedHistoryTargetRef.current = (pending) => {
    editorTabs.closeByPrefix(pending.path);
    navHistory.prunePath(pending.path);
    sdk.ui.toast({
      message: t('editor.navTargetDeleted', { name: basename(pending.path) }),
      tone: 'info',
      durationMs: 2400,
    });
    executeHistoryNavigation(pending.direction, {
      previousPath: pending.previousPath,
      remainingSteps: pending.remainingSteps,
    });
  };

  const pendingClosePathRef = useRef(pendingClosePath);
  pendingClosePathRef.current = pendingClosePath;
  const handleRequestCloseTabRef = useRef(handleRequestCloseTab);
  handleRequestCloseTabRef.current = handleRequestCloseTab;
  const handleSaveAllDirtyTabsRef = useRef(handleSaveAllDirtyTabs);
  handleSaveAllDirtyTabsRef.current = handleSaveAllDirtyTabs;
  const handleQuoteToChatRef = useRef(handleQuoteToChat);
  handleQuoteToChatRef.current = handleQuoteToChat;
  const editorTabsRef = useRef(editorTabs);
  editorTabsRef.current = editorTabs;
  const handleCopyPathRef = useRef(handleCopyPath);
  handleCopyPathRef.current = handleCopyPath;
  const revealPathInExplorerRef = useRef(actions.revealPathInExplorer);
  revealPathInExplorerRef.current = actions.revealPathInExplorer;
  const sdkRef = useRef(sdk);
  sdkRef.current = sdk;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const currentShortcutPrefs = sdkRef.current.workbench.getShortcutPreferences?.();
      const dir = matchHistoryNavigationShortcut(event, undefined, currentShortcutPrefs);
      if (dir) {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        executeHistoryNavigation(dir);
        return;
      }
      const tabAction = matchEditorTabShortcut(event, undefined, currentShortcutPrefs);
      if (!tabAction) return;
      if (pendingClosePathRef.current || isModalDialogOpenInDom()) return;

      if (tabAction.type === 'save-all-tabs') {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleSaveAllDirtyTabsRef.current();
        return;
      }

      if (tabAction.type === 'quote-to-chat') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleQuoteToChatRef.current();
        return;
      }

      if (tabAction.type === 'close-active-tab') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        handleRequestCloseTabRef.current(activeFilePathRef.current);
        return;
      }

      if (tabAction.type === 'reopen-closed-tab') {
        if (isNonEditorEditableTarget(event)) return;
        const reopened = editorTabsRef.current.reopenLastClosedTab();
        if (!reopened) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (tabAction.type === 'cycle-tab') {
        if (isNonEditorEditableTarget(event) || editorTabsRef.current.state.tabs.length <= 1)
          return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.cycleTab(tabAction.direction);
        return;
      }

      if (tabAction.type === 'activate-tab-index') {
        if (isNonEditorEditableTarget(event)) return;
        if (tabAction.index > editorTabsRef.current.state.tabs.length) return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.activateTabByIndex(tabAction.index);
        return;
      }

      if (tabAction.type === 'toggle-word-wrap') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setWrapLines((v) => !v);
        return;
      }

      if (tabAction.type === 'reveal-in-explorer') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        revealPathInExplorerRef.current(activeFilePathRef.current);
        return;
      }

      if (tabAction.type === 'copy-relative-path') {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void copyPathWithToast(
          () => handleCopyPathRef.current(),
          () => {
            sdkRef.current.ui.toast({
              message: tRef.current('explorer.menuCopiedRelativePath'),
              tone: 'info',
              durationMs: 1600,
            });
          },
        );
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
    };
    const onMouseUp = (event: MouseEvent) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
      event.stopPropagation();
      executeHistoryNavigation(dir);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
    };
  }, [executeHistoryNavigation]);

  const handleFindReferences = useCallback(
    async (request: { readonly path: string; readonly line: number; readonly column: number }) => {
      const diagApi = sdk.workbench?.diagnostics;
      if (!diagApi || !projectId || !request.path) return;

      refQueryGenRef.current += 1;
      const queryGen = refQueryGenRef.current;

      focusBottomPanel('references');
      setReferencesState({
        path: request.path,
        line: request.line,
        column: request.column,
        loading: true,
        locations: [],
      });

      try {
        const res = await diagApi.getReferences({
          path: request.path,
          line: request.line,
          column: request.column,
          includeDeclaration: true,
          projectId,
        });
        if (refQueryGenRef.current !== queryGen) return;
        if (res.ok) {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            locations: res.data,
          });
        } else {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            error: res.message || 'Language server unavailable for references.',
            locations: [],
          });
        }
      } catch (err) {
        if (refQueryGenRef.current !== queryGen) return;
        setReferencesState({
          path: request.path,
          line: request.line,
          column: request.column,
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to fetch references.',
          locations: [],
        });
      }
    },
    [focusBottomPanel, projectId, sdk, setReferencesState],
  );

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
      <div className="ce-surface ce-surface--editor ce-surface--split" data-plugin-id={PLUGIN_ID}>
        {pendingClosePath ? (
          <div
            ref={closeConfirmRef}
            tabIndex={-1}
            className="ce-banner ce-banner--warning"
            role="alertdialog"
            aria-label={t('editor.unsavedPrompt', { name: basename(pendingClosePath) })}
          >
            <span>{t('editor.unsavedPrompt', { name: basename(pendingClosePath) })}</span>
            <div className="ce-banner-actions">
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                onClick={async () => {
                  const target = pendingClosePath;
                  setPendingClosePath(null);
                  const buf = editorTabs.groupsState.buffers[target];
                  if (buf) {
                    const ok = await saveTabContent(target, buf.draftContent, false);
                    if (ok) editorTabs.closeTabInGroup(activeGroupId, target);
                  }
                }}
              >
                {t('editor.saveAndClose')}
              </button>
              <button
                type="button"
                className="ce-btn ce-btn-danger"
                onClick={() => {
                  const target = pendingClosePath;
                  setPendingClosePath(null);
                  editorTabs.closeTabInGroup(activeGroupId, target);
                }}
              >
                {t('editor.discardAndClose')}
              </button>
              <button type="button" className="ce-btn" onClick={() => setPendingClosePath(null)}>
                {t('explorer.cancel')}
              </button>
            </div>
          </div>
        ) : null}

        <EditorGroupGrid
          root={editorTabs.groupsState.root}
          activeGroupId={activeGroupId}
          SplitPane={SplitPane}
          onResizeBranch={(branchId, sizes) => editorTabs.resizeBranch(branchId, sizes)}
          renderLeaf={(leaf, { isActiveGroup, isSplit: leafIsSplit }) => (
            <SplitLeafPane
              key={leaf.id}
              group={leaf}
              groupsState={editorTabs.groupsState}
              isActiveGroup={isActiveGroup}
              isSplit={leafIsSplit}
              projectId={projectId}
              sdk={sdk}
              editorTabs={editorTabs}
              CodeEditor={CodeEditor}
              CodeViewer={CodeViewer}
              diagnosticsByFile={diagSummary.byFile}
              lspDiagnostics={lspDiagnostics}
              pinnedPaths={pinned}
              wrapLines={wrapLines}
              onToggleWrap={() => setWrapLines((v) => !v)}
              onTogglePin={togglePin}
              onRevealInExplorer={(p) => actions.revealPathInExplorer(p)}
              onRevealInFileManager={(p) => {
                void sdk.worker.call('fs.revealInFileManager', { path: p }, { projectId });
              }}
              onCopyRelativePath={(p) =>
                void copyPathWithToast(
                  () =>
                    copyText(p).then(
                      () => true,
                      () => false,
                    ),
                  () =>
                    sdk.ui.toast({
                      message: t('explorer.menuCopiedRelativePath'),
                      tone: 'info',
                      durationMs: 1600,
                    }),
                )
              }
              onCopyName={(p) =>
                void copyPathWithToast(
                  () =>
                    copyText(basename(p)).then(
                      () => true,
                      () => false,
                    ),
                  () =>
                    sdk.ui.toast({
                      message: t('explorer.toastCopied', { name: basename(p) }),
                      tone: 'info',
                      durationMs: 1600,
                    }),
                )
              }
              onRequestCloseTab={handleRequestCloseTabInSplit}
              onSplitGroup={(groupId, orientation, targetPath) =>
                editorTabs.splitGroup(groupId, orientation, targetPath)
              }
              onCloseGroup={(groupId) => editorTabs.closeGroup(groupId)}
              onSaveTab={(targetPath, nextContent) =>
                saveTabContent(targetPath, nextContent, false)
              }
              onMoveTab={(fromGroupId, toGroupId, targetPath, targetIndex) =>
                editorTabs.moveTabBetweenGroups(fromGroupId, toGroupId, targetPath, targetIndex)
              }
              onOpenLocation={handleOpenLocation}
              onCursorChange={setCursor}
              onSelectionChange={setSelection}
              onFindReferences={(req) => void handleFindReferences(req)}
              onMarkersChange={(targetPath, markers) => {
                actions.reportEditorDiagnostics(projectId, targetPath, markers);
              }}
              onVimCommand={(command) => {
                if (command === 'save-all') {
                  void handleSaveAllDirtyTabsRef.current();
                } else if (command === 'close-tab') {
                  if (activeFilePathRef.current) {
                    handleRequestCloseTabInSplit(activeGroupId, activeFilePathRef.current);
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
              editorActionRequest={isActiveGroup ? editorActionRequest : undefined}
            />
          )}
        />

        <div className="ce-meta-row">
          <div className="ce-meta-group">
            <button
              type="button"
              className="ce-meta-trigger"
              onClick={() => focusBottomPanel('problems')}
              title={t('editor.openProblemsPanel', { count: fileDiagnostics.length })}
            >
              <AlertCircle
                size={11}
                className={diagSummary.totalErrors > 0 ? 'ce-problems-icon--error' : undefined}
                aria-hidden="true"
              />
              <span className={diagSummary.totalErrors > 0 ? 'ce-diag-count--error' : undefined}>
                {diagSummary.totalErrors}
              </span>
              <AlertTriangle
                size={11}
                className={diagSummary.totalWarnings > 0 ? 'ce-problems-icon--warning' : undefined}
                aria-hidden="true"
              />
              <span
                className={diagSummary.totalWarnings > 0 ? 'ce-diag-count--warning' : undefined}
              >
                {diagSummary.totalWarnings}
              </span>
            </button>
            <span>{t('editor.cursorPosition', { line: cursor.line, column: cursor.column })}</span>
          </div>
          <div className="ce-meta-group">
            <LspProgressPill items={lspProgress.items} showReady={lspProgress.showReady} t={t} />
            <span className={isDirty ? 'ce-meta-sync--dirty' : 'ce-meta-sync'}>
              {isDirty ? t('editor.unsavedStatus') : t('editor.syncedStatus')}
            </span>
          </div>
        </div>
      </div>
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
          <div className="ce-toolbar ce-toolbar--editor">
            <div className="ce-toolbar-path-group">
              <nav className="ce-breadcrumbs" aria-label="File path" title={filePath}>
                {pathSegments.map((seg, idx) => {
                  const isLast = idx === pathSegments.length - 1;
                  return (
                    <Fragment key={`${idx}:${seg}`}>
                      {idx > 0 && (
                        <ChevronRight size={11} className="ce-breadcrumb-sep" aria-hidden="true" />
                      )}
                      <span className={isLast ? 'ce-breadcrumb-current' : 'ce-breadcrumb-seg'}>
                        {seg}
                      </span>
                    </Fragment>
                  );
                })}
              </nav>
              <span className="ce-toolbar-meta">{`${isMediaPreviewActive ? fileMeta.label : language} · ${formatBytes(fileSize)}`}</span>
              {streaming && <span className="ce-pill ce-pill--info">{t('editor.streaming')}</span>}
            </div>

            <div className="ce-toolbar-actions">
              {(fileMeta.supportsSourceToggle || fileMeta.isMarkdown) && (
                <>
                  <div
                    className="ce-segmented-toggle"
                    role="group"
                    aria-label={t('editor.svgViewModeAria')}
                  >
                    <button
                      type="button"
                      className="ce-segmented-btn"
                      data-active={
                        fileMeta.isMarkdown ? isMarkdownPreviewActive : isMediaPreviewActive
                      }
                      aria-pressed={
                        fileMeta.isMarkdown ? isMarkdownPreviewActive : isMediaPreviewActive
                      }
                      onClick={() =>
                        selectViewerForActiveTab(
                          fileMeta.isMarkdown ? BUILTIN_VIEWER_MARKDOWN : BUILTIN_VIEWER_MEDIA,
                        )
                      }
                    >
                      <Eye size={11} aria-hidden="true" />
                      <span>{t('editor.svgPreviewMode')}</span>
                    </button>
                    <button
                      type="button"
                      className="ce-segmented-btn"
                      data-active={isCodeEditorActive}
                      aria-pressed={isCodeEditorActive}
                      onClick={() => selectViewerForActiveTab(BUILTIN_VIEWER_CODE)}
                    >
                      <Code2 size={11} aria-hidden="true" />
                      <span>{t('editor.svgSourceMode')}</span>
                    </button>
                  </div>
                  <span className="ce-toolbar-divider" aria-hidden="true" />
                </>
              )}

              {availableViewers.length >= 2 && (
                <>
                  <div ref={openWithRef} className="ce-open-with-wrap">
                    <button
                      ref={openWithTriggerRef}
                      type="button"
                      className="ce-btn"
                      aria-haspopup="menu"
                      aria-expanded={openWithOpen}
                      aria-label={t('editor.openWithAria')}
                      title={t('editor.openWithAria')}
                      onClick={() => setOpenWithOpen((prev) => !prev)}
                    >
                      <Layers size={12} aria-hidden="true" />
                      <span>{t('editor.openWith')}</span>
                      <ChevronDown size={11} aria-hidden="true" />
                    </button>
                    {openWithOpen && (
                      <div className="ce-open-with-menu" role="menu">
                        {availableViewers.map((viewer) => {
                          const isCurrent = viewer.id === activeViewerId;
                          const isDefault = preferredViewerId === viewer.id;
                          return (
                            <button
                              key={viewer.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isCurrent}
                              className="ce-open-with-item"
                              data-active={isCurrent ? 'true' : 'false'}
                              onClick={() => selectViewerForActiveTab(viewer.id)}
                            >
                              <span className="ce-open-with-item-left">
                                <span className="ce-open-with-check" aria-hidden="true">
                                  {isCurrent ? <Check size={11} /> : null}
                                </span>
                                <span>{getViewerDisplayLabel(viewer)}</span>
                              </span>
                              {isDefault && (
                                <span className="ce-open-with-badge">
                                  {t('editor.viewerDefaultBadge')}
                                </span>
                              )}
                            </button>
                          );
                        })}
                        {fileExt && sdk.ui.setPreferredFileViewer && (
                          <>
                            <div className="ce-open-with-sep" role="separator" />
                            <button
                              type="button"
                              role="menuitem"
                              className="ce-open-with-item"
                              onClick={() => {
                                sdk.ui.setPreferredFileViewer?.(
                                  fileExt,
                                  preferredViewerId === activeViewerId ? null : activeViewerId,
                                );
                                setOpenWithOpen(false);
                              }}
                            >
                              <span className="ce-open-with-item-left">
                                <span>
                                  {preferredViewerId === activeViewerId
                                    ? t('editor.resetDefaultForExt', { ext: fileExt })
                                    : t('editor.setDefaultForExt', { ext: fileExt })}
                                </span>
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="ce-toolbar-divider" aria-hidden="true" />
                </>
              )}

              {isCodeEditorActive && (
                <>
                  {canSave && (
                    <button
                      type="button"
                      className={isDirty ? 'ce-btn ce-btn-save-dirty' : 'ce-btn ce-btn-save-clean'}
                      disabled={!isDirty || saving || streaming || statPending}
                      onClick={() => {
                        if (CodeEditor) {
                          triggerEditorAction('save');
                        } else {
                          void handleSave(content, false);
                        }
                      }}
                      title={isDirty ? t('editor.saveDirtyTitle') : t('editor.saveCleanTitle')}
                    >
                      <Save size={12} aria-hidden="true" />
                      <span>{saving ? t('editor.saving') : t('editor.save')}</span>
                    </button>
                  )}
                  {CodeEditor && Boolean(filePath) && (
                    <>
                      <button
                        type="button"
                        className="ce-btn"
                        disabled={streaming || statPending}
                        onClick={handleFormatDocument}
                        title={t('editor.formatTitle')}
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        <span>{t('editor.format')}</span>
                      </button>
                      <button
                        type="button"
                        className="ce-btn"
                        disabled={streaming || statPending}
                        onClick={() => triggerEditorAction('autoFixAll')}
                        title={t('editor.autoFixAllTitle')}
                      >
                        <Wand2 size={12} aria-hidden="true" />
                        <span>{t('editor.autoFixAll')}</span>
                      </button>
                    </>
                  )}
                  {canFindRefs && (
                    <button
                      type="button"
                      className="ce-btn"
                      onClick={() =>
                        void handleFindReferences({
                          path: filePath,
                          line: cursor.line,
                          column: cursor.column,
                        })
                      }
                      title={t('editor.refsTitle')}
                    >
                      <Crosshair size={12} aria-hidden="true" />
                      <span>{t('editor.refs')}</span>
                    </button>
                  )}

                  <span className="ce-toolbar-divider" aria-hidden="true" />

                  {CodeEditor && (
                    <>
                      <button
                        type="button"
                        className="ce-icon-btn"
                        onClick={() => triggerEditorAction('find')}
                        title={t('editor.findTitle')}
                        aria-label={t('editor.findTitle')}
                      >
                        <Search size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="ce-icon-btn"
                        disabled={streaming || statPending}
                        onClick={() => triggerEditorAction('replace')}
                        title={t('editor.replaceTitle')}
                        aria-label={t('editor.replaceTitle')}
                      >
                        <Replace size={12} aria-hidden="true" />
                      </button>
                      <span className="ce-toolbar-divider" aria-hidden="true" />
                    </>
                  )}

                  <button
                    type="button"
                    className="ce-btn"
                    data-active={wrapLines}
                    onClick={() => setWrapLines((v) => !v)}
                    title={(() => {
                      const isMac = detectMacPlatform();
                      const hint = formatEditorShortcutHint(
                        'editor.toggleWordWrap',
                        isMac,
                        isMac ? '⌥Z' : 'Alt+Z',
                        shortcutPrefs,
                      );
                      return hint
                        ? t('editor.wrapShortcut', { shortcut: hint })
                        : t('editor.wrapTitle');
                    })()}
                    aria-pressed={wrapLines}
                  >
                    <WrapText size={12} aria-hidden="true" />
                    <span>{t('editor.wrap')}</span>
                  </button>
                  <button
                    type="button"
                    className="ce-btn"
                    onClick={() => actions.openDiffSurface(filePath)}
                    title={t('editor.diffTitle')}
                  >
                    <FileDiff size={12} aria-hidden="true" />
                    <span>{t('editor.diff')}</span>
                  </button>
                  <button
                    type="button"
                    className="ce-btn ce-btn-quote"
                    onClick={() => void handleQuoteToChat()}
                    title={t('editor.quoteToChatShortcut', {
                      shortcut: detectMacPlatform() ? '⌘L' : 'Ctrl+L',
                    })}
                  >
                    <MessageSquarePlus size={12} aria-hidden="true" />
                    <span>
                      {selection
                        ? selection.endLine > selection.startLine
                          ? t('editor.quoteRangeToChat', {
                              start: selection.startLine,
                              end: selection.endLine,
                            })
                          : `${t('editor.quoteToChat')} (L${selection.startLine})`
                        : t('editor.quoteToChat')}
                    </span>
                  </button>

                  <span className="ce-toolbar-divider" aria-hidden="true" />
                </>
              )}

              <button
                type="button"
                className="ce-icon-btn"
                data-pinned={isPinned || undefined}
                onClick={() => togglePin(filePath)}
                title={isPinned ? t('editor.unpin') : t('editor.pin')}
                aria-label={isPinned ? t('editor.unpin') : t('editor.pin')}
                aria-pressed={isPinned}
              >
                <Pin size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn"
                data-copied={copiedPath || undefined}
                onClick={handleCopyPath}
                title={copiedPath ? t('editor.copiedPath') : t('editor.copyPath')}
                aria-label={copiedPath ? t('editor.copiedPath') : t('editor.copyPath')}
              >
                {copiedPath ? (
                  <Check size={12} aria-hidden="true" />
                ) : (
                  <Copy size={12} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="ce-icon-btn"
                onClick={() =>
                  void sdk.workbench.files.openPreview({
                    path: filePath,
                    line: cursor.line,
                  })
                }
                title={t('editor.openPreview')}
                aria-label={t('editor.openPreview')}
              >
                <ExternalLink size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn"
                onClick={() => setReloadNonce((n) => n + 1)}
                title={t('editor.reload')}
                aria-label={t('editor.reload')}
              >
                <RefreshCw size={12} aria-hidden="true" />
              </button>
            </div>
          </div>

          {pendingCloseTab && (
            <div
              ref={closeConfirmRef}
              tabIndex={-1}
              className="ce-close-confirm-bar"
              role="alertdialog"
              aria-label="Unsaved changes confirmation"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setPendingClosePath(null);
                }
              }}
            >
              <div className="ce-conflict-copy">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{t('editor.unsavedPrompt', { name: basename(pendingCloseTab.path) })}</span>
              </div>
              <div className="ce-toolbar-group">
                {canSave && (
                  <button
                    type="button"
                    className="ce-btn ce-btn-primary"
                    disabled={saving}
                    onClick={() => void handleSaveAndClose()}
                  >
                    {t('editor.saveAndClose')}
                  </button>
                )}
                <button
                  type="button"
                  className="ce-btn ce-btn-danger"
                  disabled={saving}
                  onClick={handleDiscardAndClose}
                >
                  {t('editor.discardAndClose')}
                </button>
                <button
                  type="button"
                  className="ce-btn"
                  disabled={saving}
                  onClick={() => setPendingClosePath(null)}
                >
                  {t('explorer.cancel')}
                </button>
              </div>
            </div>
          )}

          {externalChange === 'modified' && (
            <div className="ce-conflict-banner" role="alert">
              <div className="ce-conflict-copy">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{t('editor.externalModifiedBanner')}</span>
              </div>
              <div className="ce-toolbar-group">
                <button
                  type="button"
                  className="ce-btn ce-btn-primary"
                  onClick={() => {
                    editorTabs.clearExternalChange(filePath);
                    setReloadNonce((n) => n + 1);
                  }}
                >
                  {t('editor.reloadFromDisk')}
                </button>
                <button
                  type="button"
                  className="ce-btn"
                  onClick={() => editorTabs.clearExternalChange(filePath)}
                >
                  {t('editor.keepDraft')}
                </button>
              </div>
            </div>
          )}

          {externalChange === 'deleted' && (
            <div className="ce-conflict-banner" role="alert">
              <div className="ce-conflict-copy">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{t('editor.externalDeletedBanner')}</span>
              </div>
              <div className="ce-toolbar-group">
                {canSave && (
                  <button
                    type="button"
                    className="ce-btn ce-btn-primary"
                    disabled={saving}
                    onClick={() => void handleSave(content, true)}
                  >
                    {t('editor.saveToRestore')}
                  </button>
                )}
                <button
                  type="button"
                  className="ce-btn"
                  onClick={() => editorTabs.closeTab(filePath)}
                >
                  {t('editor.closeTab')}
                </button>
              </div>
            </div>
          )}

          {activeConflict && (
            <div className="ce-conflict-banner" role="alert">
              <div className="ce-conflict-copy">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>{activeConflict.message}</span>
              </div>
              <div className="ce-toolbar-group">
                <button
                  type="button"
                  className="ce-btn"
                  onClick={() => {
                    setConflictsByPath((prev) => {
                      if (!filePath || !(filePath in prev)) return prev;
                      const next = { ...prev };
                      delete next[filePath];
                      return next;
                    });
                    setReloadNonce((n) => n + 1);
                  }}
                >
                  {t('editor.reloadFromDisk')}
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-danger"
                  disabled={saving}
                  onClick={() => void handleSave(content, true)}
                >
                  {t('editor.overwriteAnyway')}
                </button>
                <button
                  type="button"
                  className="ce-btn"
                  onClick={() =>
                    setConflictsByPath((prev) => {
                      if (!filePath || !(filePath in prev)) return prev;
                      const next = { ...prev };
                      delete next[filePath];
                      return next;
                    })
                  }
                >
                  {t('editor.dismiss')}
                </button>
              </div>
            </div>
          )}

          {isMediaPreviewActive ? (
            mediaOversized ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="alert">
                  <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
                  <h3 className="ce-media-state-title">{basename(filePath)}</h3>
                  <p className="ce-media-state-desc">
                    {t('editor.mediaOversized', {
                      size: fileSize === 0 && mediaLoading ? '—' : formatBytes(fileSize),
                      limit: formatBytes(MAX_INLINE_MEDIA_PREVIEW_BYTES),
                    })}
                  </p>
                  <div className="ce-media-state-actions">
                    <button
                      type="button"
                      className="ce-btn"
                      onClick={() => void sdk.workbench.files.openPreview({ path: filePath })}
                    >
                      {t('editor.mediaOpenExternal')}
                    </button>
                    {fileMeta.supportsSourceToggle && (
                      <button
                        type="button"
                        className="ce-btn"
                        onClick={() => selectViewerForActiveTab(BUILTIN_VIEWER_CODE)}
                      >
                        {t('editor.mediaOpenSource')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : mediaError ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="alert">
                  <AlertCircle size={22} className="ce-media-state-icon" aria-hidden="true" />
                  <h3 className="ce-media-state-title">{t('editor.mediaLoadFailed')}</h3>
                  <p className="ce-media-state-desc">{mediaError}</p>
                  <div className="ce-media-state-actions">
                    <button
                      type="button"
                      className="ce-btn ce-btn-primary"
                      onClick={() => {
                        setMediaError('');
                        setReloadNonce((n) => n + 1);
                      }}
                    >
                      {t('editor.mediaRetry')}
                    </button>
                    {fileMeta.supportsSourceToggle && (
                      <button
                        type="button"
                        className="ce-btn"
                        onClick={() => selectViewerForActiveTab(BUILTIN_VIEWER_CODE)}
                      >
                        {t('editor.mediaOpenSource')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : fileMeta.kind === 'binary' ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="status">
                  <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
                  <h3 className="ce-media-state-title">{t('editor.binaryUnsupportedTitle')}</h3>
                  <p className="ce-media-state-desc">
                    {t('editor.binaryUnsupportedDesc', {
                      type: fileMeta.label,
                      size: fileSize === 0 && mediaLoading ? '—' : formatBytes(fileSize),
                    })}
                  </p>
                  <div className="ce-media-state-actions">
                    {rawMediaUrl ? (
                      <a
                        href={rawMediaUrl}
                        download={basename(filePath)}
                        className="ce-btn ce-btn-primary"
                      >
                        {t('editor.binaryDownload')}
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="ce-btn"
                      onClick={() => void sdk.workbench.files.openPreview({ path: filePath })}
                    >
                      {t('editor.mediaOpenExternal')}
                    </button>
                  </div>
                </div>
              </div>
            ) : !FilePreview ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="status">
                  <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
                  <p className="ce-media-state-desc">{t('editor.mediaUnavailable')}</p>
                  <div className="ce-media-state-actions">
                    <button
                      type="button"
                      className="ce-btn"
                      onClick={() => void sdk.workbench.files.openPreview({ path: filePath })}
                    >
                      {t('editor.mediaOpenExternal')}
                    </button>
                  </div>
                </div>
              </div>
            ) : mediaLoading ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="status">
                  <p className="ce-media-state-desc">{t('editor.mediaLoading')}</p>
                </div>
              </div>
            ) : (
              <div className="ce-media-preview-shell">
                <FilePreview
                  key={`${projectId ?? 'none'}:${filePath}:${reloadNonce}:${isDirty ? 'dirty' : 'clean'}`}
                  id={`${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
                  name={basename(filePath)}
                  {...(dirtyInlineBytes
                    ? { bytes: dirtyInlineBytes }
                    : { url: rawMediaUrl ?? undefined })}
                  size={fileSize}
                  mimeType={fileMeta.mimeType}
                  fileType={fileMeta.previewFileType}
                  className="ce-media-preview-host"
                  onError={(previewErr) => {
                    setMediaError(previewErr.message || t('editor.mediaLoadFailed'));
                  }}
                />
              </div>
            )
          ) : isMarkdownPreviewActive ? (
            error ? (
              <div className="ce-error-box">{error}</div>
            ) : !FilePreview ? (
              <div className="ce-media-state-wrap">
                <div className="ce-media-state-card" role="status">
                  <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
                  <p className="ce-media-state-desc">{t('editor.mediaUnavailable')}</p>
                </div>
              </div>
            ) : (
              <div className="ce-media-preview-shell">
                <FilePreview
                  key={`md:${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
                  id={`md:${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
                  name={basename(filePath)}
                  text={content}
                  fileType="markdown"
                  className="ce-media-preview-host"
                />
              </div>
            )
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

          <div className="ce-meta-row">
            <div className="ce-meta-group">
              <button
                type="button"
                className="ce-meta-trigger"
                onClick={() => focusBottomPanel('problems')}
                title={t('editor.openProblemsPanel', { count: fileDiagnostics.length })}
              >
                <AlertCircle
                  size={11}
                  className={diagSummary.totalErrors > 0 ? 'ce-problems-icon--error' : undefined}
                  aria-hidden="true"
                />
                <span className={diagSummary.totalErrors > 0 ? 'ce-diag-count--error' : undefined}>
                  {diagSummary.totalErrors}
                </span>
                <AlertTriangle
                  size={11}
                  className={
                    diagSummary.totalWarnings > 0 ? 'ce-problems-icon--warning' : undefined
                  }
                  aria-hidden="true"
                />
                <span
                  className={diagSummary.totalWarnings > 0 ? 'ce-diag-count--warning' : undefined}
                >
                  {diagSummary.totalWarnings}
                </span>
              </button>
              {referencesState && (
                <button
                  type="button"
                  className="ce-meta-trigger"
                  onClick={() => focusBottomPanel('references')}
                  title={t('editor.openReferencesPanel')}
                >
                  <Crosshair size={11} aria-hidden="true" />
                  <span>{t('editor.refsCount', { count: referencesState.locations.length })}</span>
                </button>
              )}
              {isMediaPreviewActive ? (
                <>
                  <span>
                    {t('editor.mediaTypeMeta', { type: fileMeta.label, mime: fileMeta.mimeType })}
                  </span>
                  <span>{formatBytes(fileSize)}</span>
                </>
              ) : (
                <>
                  <span>
                    {t('editor.cursorPosition', { line: cursor.line, column: cursor.column })}
                  </span>
                  <span>{t('editor.lineCount', { count: lineCount })}</span>
                </>
              )}
            </div>
            <div className="ce-meta-group">
              <button
                type="button"
                className="ce-meta-trigger ce-vim-toggle"
                data-active={(shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim'}
                aria-pressed={(shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim'}
                title={t('editor.vimModeToggleTitle')}
                onClick={() => {
                  const next =
                    (shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim' ? 'default' : 'vim';
                  void sdk.workbench.setEditorKeymapMode?.(next);
                }}
              >
                {t(
                  (shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim'
                    ? 'editor.vimModeOn'
                    : 'editor.vimModeOff',
                )}
              </button>
              {(shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim' &&
                (editorExtSnapshot?.items.find((it) => it.manifest.id === 'builtin.vim-cheatsheet')
                  ?.effectiveEnabled ??
                  true) && (
                  <button
                    type="button"
                    className="ce-meta-trigger ce-vim-help-btn"
                    title={t('editor.vimCheatsheetTriggerTitle')}
                    aria-label={t('editor.vimCheatsheetTriggerTitle')}
                    onClick={() => setVimCheatsheetOpen(true)}
                  >
                    ?
                  </button>
                )}
              <LspProgressPill items={lspProgress.items} showReady={lspProgress.showReady} t={t} />
              {filePath && (
                <LanguagePickerPopover
                  currentLanguage={language}
                  isOverridden={Boolean(explicitLanguageOverride)}
                  filePath={filePath}
                  fileAssociations={fileAssociations}
                  dynamicRules={dynamicRules}
                  onSelect={(nextLang) => {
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
                />
              )}
              {mtimeMs ? (
                <span>
                  {t('editor.updatedAt', { time: new Date(mtimeMs).toLocaleTimeString() })}
                </span>
              ) : null}
              <span className={isDirty ? 'ce-meta-sync--dirty' : 'ce-meta-sync'}>
                {isDirty ? t('editor.unsavedStatus') : t('editor.syncedStatus')}
              </span>
            </div>
          </div>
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
