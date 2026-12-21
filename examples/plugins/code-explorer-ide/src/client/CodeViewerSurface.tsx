/**
 * @file Code Explorer IDE 单实例多标签源码编辑器 Surface：集成 Monaco CodeEditor、多标签草稿保护、409 冲突恢复与宿主底部面板联动。
 * @implementation 通过 singleton surface + EditorTabBar + 紧凑面包屑工具栏消除层级重叠，移除重复内嵌 ProblemsDrawer，统一通过 sdk.ui.focusSlot 聚焦宿主 ide-bottom-panel。
 * @updated 2026-12-20T23:44:00-08:00
 */
import type { ComponentType } from 'react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostSDK,
  AtelierHostWorkerStreamSubscription,
  LspDiagnostic,
  LspLocation,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  Crosshair,
  ExternalLink,
  FileDiff,
  Pin,
  RefreshCw,
  Replace,
  Save,
  Search,
  WrapText,
} from 'lucide-react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { getEditorTab } from './editor-tabs-store';
import { EditorTabBar } from './EditorTabBar';
import {
  basename,
  CODE_EDITOR_RESOURCE_KEY,
  copyText,
  formatBytes,
  inferLanguage,
  PLUGIN_ID,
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

  const paramPath = String(
    params?.path || (resourceKey && resourceKey !== CODE_EDITOR_RESOURCE_KEY ? resourceKey : ''),
  );
  const paramHighlightLine = Number(params?.highlightLine) || 0;
  const paramHighlightColumn = Number(params?.highlightColumn) || 1;

  const editorTabs = actions.useEditorTabs(projectId);
  const { diagnostics, lspDiagnostics } = actions.useProjectDiagnostics(projectId);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);

  const [streaming, setStreaming] = useState(false);
  const [statPending, setStatPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [pendingClosePath, setPendingClosePath] = useState<string | null>(null);
  const [wrapLines, setWrapLines] = useState(false);
  const [editorActionRequest, setEditorActionRequest] = useState<
    { readonly action: 'find' | 'replace'; readonly seq: number } | undefined
  >(undefined);
  const triggerEditorAction = useCallback((action: 'find' | 'replace') => {
    setEditorActionRequest((prev) => ({ action, seq: (prev?.seq ?? 0) + 1 }));
  }, []);
  const [copiedPath, setCopiedPath] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState<{ readonly line: number; readonly column: number }>({
    line: paramHighlightLine > 0 ? paramHighlightLine : 1,
    column: paramHighlightColumn,
  });

  const referencesPanel = actions.useReferencesPanel(projectId);
  const setDrawerTab = referencesPanel.setActiveTab;
  const referencesState = referencesPanel.referencesState;
  const setReferencesState = referencesPanel.setReferencesState;

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeConfirmRef = useRef<HTMLDivElement | null>(null);
  const loadGenRef = useRef(0);
  const refQueryGenRef = useRef(0);
  const savingRef = useRef(false);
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
      setPendingClosePath(null);
      setConflict(null);
      return;
    }
    if (!paramPath) return;
    const syncKey = `${paramPath}:${paramHighlightLine}:${paramHighlightColumn}:${refreshSeq}`;
    if (lastSyncedParamRef.current === syncKey) return;
    lastSyncedParamRef.current = syncKey;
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
  const content = activeTab?.draftContent ?? '';
  const isDirty = activeTab?.isDirty ?? false;
  const mtimeMs = activeTab?.mtimeMs;
  const fileSize = activeTab?.fileSize ?? 0;
  const isLoaded = activeTab?.loaded ?? false;
  const isPinned = Boolean(filePath && pinned.includes(filePath));
  const activeConflict = conflict && conflict.path === filePath ? conflict : null;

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
      return;
    }

    if (isLoadedRef.current && !isExplicitReload) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      return;
    }

    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    savingRef.current = false;
    setSaving(false);

    let alive = true;
    let subscription: AtelierHostWorkerStreamSubscription | null = null;
    const chunks: string[] = [];
    setConflict((prev) => (prev?.path === filePath ? null : prev));
    setError('');
    setStreaming(true);
    setStatPending(true);

    void sdk.worker
      .call<FileStatResponse>('fs.stat', { path: filePath })
      .then((st) => {
        if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
        editorTabs.updateStat(filePath, {
          fileSize: st?.size !== undefined ? Number(st.size) || 0 : undefined,
          mtimeMs:
            typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs) ? st.mtimeMs : undefined,
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive && loadGenRef.current === currentGen) setStatPending(false);
      });

    const load = async () => {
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
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call<ReadFileResponse>('fs.readFile', {
            path: filePath,
          });
          if (alive) {
            editorTabs.markLoaded(filePath, String(fallback?.content ?? ''), { forceReload: true });
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            setStreaming(false);
            setError(err instanceof Error ? err.message : String(err));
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
  }, [filePath, reloadNonce, projectId, sdk]);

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

  const lineCount = useMemo(
    () => (content ? content.replace(/\r\n/gu, '\n').split('\n').length : 0),
    [content],
  );

  const saveTabContent = useCallback(
    async (targetPath: string, textToSave: string, forceOverwrite = false): Promise<boolean> => {
      const saveFn = sdk.workbench?.files?.saveContent;
      const targetTab = getEditorTab(editorTabs.state, targetPath);
      if (!saveFn || !targetPath || savingRef.current) return false;
      if (targetPath === filePath && (streaming || statPending)) return false;

      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflict((prev) => (prev?.path === targetPath ? null : prev));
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
          sdk.ui.toast({
            message: `Saved ${basename(targetPath)}`,
            tone: 'info',
            durationMs: 1800,
          });
          return true;
        }
        if (res.reason === 'conflict') {
          setConflict({
            path: targetPath,
            message:
              res.message ||
              'File was modified on disk (for example by an Agent or external tool).',
            currentMtimeMs:
              typeof res.details?.currentMtimeMs === 'number'
                ? res.details.currentMtimeMs
                : undefined,
          });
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
    [editorTabs, filePath, projectId, sdk, statPending, streaming],
  );

  const handleSave = useCallback(
    async (textToSave: string, forceOverwrite = false) => {
      if (!filePath) return;
      await saveTabContent(filePath, textToSave, forceOverwrite);
    },
    [filePath, saveTabContent],
  );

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
      editorTabs.closeTab(targetPath);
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
      editorTabs.closeTab(pendingClosePath);
      setPendingClosePath(null);
    }
  }, [editorTabs, pendingClosePath, saveTabContent]);

  const handleDiscardAndClose = useCallback(() => {
    if (!pendingClosePath) return;
    editorTabs.closeTab(pendingClosePath);
    setPendingClosePath(null);
  }, [editorTabs, pendingClosePath]);

  const handleCopyPath = () => {
    if (!filePath) return;
    void copyText(filePath)
      .then(() => {
        setCopiedPath(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1600);
      })
      .catch(() => undefined);
  };

  const handleOpenLocation = useCallback(
    (location: LspLocation) => {
      if (!location.path) return;
      editorTabs.openTab(location.path, location.line, location.column);
      setCursor({ line: location.line, column: location.column });
    },
    [editorTabs],
  );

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

  const canSave = Boolean(
    typeof sdk.workbench?.files?.saveContent === 'function' && CodeEditor && filePath,
  );
  const canFindRefs = Boolean(sdk.workbench?.diagnostics && projectId && filePath);
  const language = inferLanguage(filePath);
  const pendingCloseTab = pendingClosePath
    ? getEditorTab(editorTabs.state, pendingClosePath)
    : undefined;

  const pathSegments = useMemo(
    () => filePath.replace(/\\/gu, '/').split('/').filter(Boolean),
    [filePath],
  );

  return (
    <div className="ce-surface ce-surface--editor" data-plugin-id={PLUGIN_ID}>
      <EditorTabBar
        tabs={editorTabs.state.tabs}
        activePath={editorTabs.state.activePath}
        diagnosticsByFile={diagSummary.byFile}
        onSelectTab={(targetPath) => {
          setPendingClosePath(null);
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
      />

      {!filePath ? (
        <div className="ce-empty-editor">
          Select a file from the Code Explorer sidebar to start viewing or editing.
        </div>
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
              <span className="ce-toolbar-meta">{`${language} · ${formatBytes(fileSize)}`}</span>
              {streaming && <span className="ce-pill ce-pill--info">Streaming...</span>}
            </div>

            <div className="ce-toolbar-actions">
              {canSave && (
                <button
                  type="button"
                  className={isDirty ? 'ce-btn ce-btn-save-dirty' : 'ce-btn ce-btn-save-clean'}
                  disabled={!isDirty || saving || streaming || statPending}
                  onClick={() => void handleSave(content, false)}
                  title={isDirty ? 'Save changes (Cmd/Ctrl+S)' : 'All changes saved'}
                >
                  <Save size={12} aria-hidden="true" />
                  <span>{saving ? 'Saving...' : 'Save'}</span>
                </button>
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
                  title="Find semantic references at cursor (Shift+F12)"
                >
                  <Crosshair size={12} aria-hidden="true" />
                  <span>Refs</span>
                </button>
              )}

              <span className="ce-toolbar-divider" aria-hidden="true" />

              {CodeEditor && (
                <>
                  <button
                    type="button"
                    className="ce-icon-btn"
                    onClick={() => triggerEditorAction('find')}
                    title="Find in file (Cmd/Ctrl+F)"
                    aria-label="Find in file"
                  >
                    <Search size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ce-icon-btn"
                    disabled={streaming || statPending}
                    onClick={() => triggerEditorAction('replace')}
                    title="Find and replace in file (Cmd/Ctrl+H)"
                    aria-label="Find and replace in file"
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
                title="Toggle line wrap"
                aria-pressed={wrapLines}
              >
                <WrapText size={12} aria-hidden="true" />
                <span>Wrap</span>
              </button>
              <button
                type="button"
                className="ce-btn"
                onClick={() => actions.openDiffSurface(filePath)}
                title="Inspect Git diff for this file"
              >
                <FileDiff size={12} aria-hidden="true" />
                <span>Diff</span>
              </button>

              <span className="ce-toolbar-divider" aria-hidden="true" />

              <button
                type="button"
                className="ce-icon-btn"
                data-pinned={isPinned || undefined}
                onClick={() => togglePin(filePath)}
                title={isPinned ? 'Unpin file' : 'Pin file'}
                aria-label={isPinned ? 'Unpin file' : 'Pin file'}
                aria-pressed={isPinned}
              >
                <Pin size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn"
                data-copied={copiedPath || undefined}
                onClick={handleCopyPath}
                title={copiedPath ? 'Path copied' : 'Copy relative file path'}
                aria-label={copiedPath ? 'Path copied' : 'Copy relative file path'}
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
                title="Open in host file preview drawer"
                aria-label="Open in host file preview drawer"
              >
                <ExternalLink size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn"
                onClick={() => setReloadNonce((n) => n + 1)}
                title="Reload file from disk"
                aria-label="Reload file from disk"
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
                <span>{`Save changes to ${basename(pendingCloseTab.path)} before closing?`}</span>
              </div>
              <div className="ce-toolbar-group">
                {canSave && (
                  <button
                    type="button"
                    className="ce-btn ce-btn-primary"
                    disabled={saving}
                    onClick={() => void handleSaveAndClose()}
                  >
                    Save & Close
                  </button>
                )}
                <button
                  type="button"
                  className="ce-btn ce-btn-danger"
                  disabled={saving}
                  onClick={handleDiscardAndClose}
                >
                  Discard & Close
                </button>
                <button
                  type="button"
                  className="ce-btn"
                  disabled={saving}
                  onClick={() => setPendingClosePath(null)}
                >
                  Cancel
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
                    setConflict(null);
                    setReloadNonce((n) => n + 1);
                  }}
                >
                  Reload from Disk
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-danger"
                  disabled={saving}
                  onClick={() => void handleSave(content, true)}
                >
                  Overwrite Anyway
                </button>
                <button type="button" className="ce-btn" onClick={() => setConflict(null)}>
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {error ? (
            <div className="ce-error-box">{error}</div>
          ) : (
            <div className="ce-editor-shell">
              {CodeEditor ? (
                <CodeEditor
                  value={content}
                  filePath={filePath}
                  language={language}
                  projectId={projectId}
                  readOnly={streaming || statPending}
                  wrapLines={wrapLines}
                  minimap={false}
                  height="100%"
                  revealLine={activeTab?.revealLine}
                  revealColumn={activeTab?.revealColumn}
                  revealSeq={activeTab?.revealSeq}
                  editorActionRequest={editorActionRequest}
                  diagnostics={fileLspDiagnostics}
                  onChange={(nextValue) => {
                    editorTabs.updateDraft(filePath, nextValue);
                    if (activeConflict) setConflict(null);
                  }}
                  onSave={(nextValue) => handleSave(nextValue, false)}
                  onOpenLocation={handleOpenLocation}
                  onCursorChange={setCursor}
                  onFindReferences={(req) => void handleFindReferences(req)}
                  onMarkersChange={handleEditorMarkersChange}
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
                title={`Open Problems panel (${fileDiagnostics.length} in current file)`}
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
                  title="Open References panel"
                >
                  <Crosshair size={11} aria-hidden="true" />
                  <span>{`${referencesState.locations.length} refs`}</span>
                </button>
              )}
              <span>{`Ln ${cursor.line}, Col ${cursor.column}`}</span>
              <span>{`${lineCount} lines`}</span>
            </div>
            <div className="ce-meta-group">
              {mtimeMs ? <span>{`Updated ${new Date(mtimeMs).toLocaleTimeString()}`}</span> : null}
              <span className={isDirty ? 'ce-meta-sync--dirty' : 'ce-meta-sync'}>
                {isDirty ? 'Unsaved · Cmd/Ctrl+S' : 'Synced'}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
