/**
 * @file Code Explorer IDE 源码编辑器 Surface：集成宿主可编辑 Monaco CodeEditor、乐观锁保存、409 冲突恢复与实时 Problems 抽屉。
 * @implementation 通过 sdk.ui.components.CodeEditor 启用可编辑保存与后端 TS/JS LSP 诊断/定义跳转/Hover，具备流式加载保护、代际竞态守卫与旧宿主降级只读 CodeViewer。
 * @updated 2026-12-20T15:57:00-08:00
 */
import type { ComponentType } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostSDK,
  AtelierHostWorkerStreamSubscription,
  LspDiagnostic,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  FileDiff,
  Pin,
  RefreshCw,
  Save,
  WrapText,
} from 'lucide-react';
import { ProblemsDrawer } from './ProblemsDrawer';
import {
  copyText,
  formatBytes,
  inferLanguage,
  PLUGIN_ID,
  type CodeExplorerActions,
  type FileStatResponse,
  type ReadFileResponse,
} from './types';

export interface CodeViewerSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

interface ConflictState {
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
  const filePath = String(params?.path || resourceKey || '');
  const initialHighlight = Number(params?.highlightLine) || 0;
  const initialColumn = Number(params?.highlightColumn) || 1;

  const [savedContent, setSavedContent] = useState('');
  const [content, setContent] = useState('');
  const [mtimeMs, setMtimeMs] = useState<number | undefined>(undefined);
  const [streaming, setStreaming] = useState(false);
  const [statPending, setStatPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [fileSize, setFileSize] = useState(0);
  const [wrapLines, setWrapLines] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState<{ readonly line: number; readonly column: number }>({
    line: initialHighlight > 0 ? initialHighlight : 1,
    column: initialColumn,
  });
  const [revealTarget, setRevealTarget] = useState<{
    readonly line: number;
    readonly column: number;
    readonly seq: number;
  } | null>(
    initialHighlight > 0 ? { line: initialHighlight, column: initialColumn, seq: 1 } : null,
  );
  const [diagnostics, setDiagnostics] = useState<readonly LspDiagnostic[]>([]);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadGenRef = useRef(0);
  const savingRef = useRef(false);
  const savedInCurrentLoadRef = useRef(false);

  const isPinned = pinned.includes(filePath);
  const isDirty = content !== savedContent;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (initialHighlight > 0) {
      setRevealTarget((prev) => ({
        line: initialHighlight,
        column: initialColumn,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }
  }, [initialColumn, initialHighlight, filePath]);

  // Load file content and mtimeMs for optimistic locking.
  useEffect(() => {
    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    savingRef.current = false;
    setSaving(false);

    if (!filePath) return;
    let alive = true;
    let subscription: AtelierHostWorkerStreamSubscription | null = null;
    const chunks: string[] = [];
    setSavedContent('');
    setContent('');
    setMtimeMs(undefined);
    setConflict(null);
    setError('');
    setStreaming(true);
    setStatPending(true);

    void sdk.worker
      .call<FileStatResponse>('fs.stat', { path: filePath })
      .then((st) => {
        if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
        if (st?.size !== undefined) setFileSize(Number(st.size) || 0);
        if (typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)) {
          setMtimeMs(st.mtimeMs);
        }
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
              const joined = chunks.join('');
              setContent(joined);
              setSavedContent(joined);
            },
            onEnd: () => {
              if (alive) setStreaming(false);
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
            const text = String(fallback?.content ?? '');
            setContent(text);
            setSavedContent(text);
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
  }, [filePath, refreshSeq, localRefresh, projectId, sdk]);

  // Subscribe to live LSP diagnostics for the active project.
  useEffect(() => {
    setDiagnostics([]);
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi || !projectId) return;
    let alive = true;

    const refreshDiagnostics = async () => {
      const res = await diagApi.list({ projectId, limit: 200 });
      if (alive && res.ok) {
        setDiagnostics(res.data.diagnostics);
      }
    };
    void refreshDiagnostics();

    const off = diagApi.onDidChange(
      (event) => {
        if (!alive) return;
        setDiagnostics((prev) => {
          const others = prev.filter((item) => item.path !== event.path);
          return [...others, ...event.diagnostics];
        });
      },
      { projectId },
    );

    return () => {
      alive = false;
      off();
    };
  }, [projectId, sdk]);

  const fileDiagnostics = useMemo(
    () => diagnostics.filter((item) => item.path === filePath),
    [diagnostics, filePath],
  );

  const diagCounts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === 'error') errors += 1;
      else if (item.severity === 'warning') warnings += 1;
    }
    return { errors, warnings };
  }, [diagnostics]);

  const lineCount = useMemo(
    () => (content ? content.replace(/\r\n/gu, '\n').split('\n').length : 0),
    [content],
  );

  const handleSave = useCallback(
    async (textToSave: string, forceOverwrite = false) => {
      const saveFn = sdk.workbench?.files?.saveContent;
      if (!saveFn || !filePath || streaming || statPending || savingRef.current) return;
      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflict(null);
      try {
        const res = await saveFn({
          projectId,
          path: filePath,
          content: textToSave,
          ...(!forceOverwrite && mtimeMs !== undefined ? { expectedMtimeMs: mtimeMs } : {}),
        });
        if (loadGenRef.current !== saveGen) return;
        if (res.ok) {
          savedInCurrentLoadRef.current = true;
          setSavedContent(textToSave);
          setMtimeMs(res.data.mtimeMs);
          setFileSize(res.data.bytesWritten);
          setConflict(null);
          sdk.ui.toast({
            message: `Saved ${filePath}`,
            tone: 'success',
            durationMs: 1800,
          });
        } else if (res.reason === 'conflict') {
          const currentMtime =
            typeof res.details?.currentMtimeMs === 'number'
              ? res.details.currentMtimeMs
              : undefined;
          setConflict({
            message:
              res.message ||
              'File was modified externally since it was loaded. Reload or overwrite?',
            currentMtimeMs: currentMtime,
          });
        } else {
          sdk.ui.toast({
            message: res.message || `Failed to save ${filePath}`,
            tone: 'error',
            durationMs: 2800,
          });
        }
      } catch (err) {
        if (loadGenRef.current !== saveGen) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : `Failed to save ${filePath}`,
          tone: 'error',
          durationMs: 2800,
        });
      } finally {
        if (loadGenRef.current === saveGen) {
          savingRef.current = false;
          setSaving(false);
        }
      }
    },
    [filePath, mtimeMs, projectId, sdk, statPending, streaming],
  );

  const handleCopyMention = () => {
    void copyText(`@${filePath}`)
      .then(() => {
        setCopiedPath(true);
        sdk.ui.toast({
          message: `Copied @${filePath}`,
          tone: 'success',
          durationMs: 1600,
        });
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1500);
      })
      .catch(() => undefined);
  };

  if (error) {
    return (
      <div data-plugin-id={PLUGIN_ID} className="ce-surface">
        <div className="ce-error">{error}</div>
      </div>
    );
  }

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-surface ce-surface--editor">
      <div className="ce-toolbar">
        <div className="ce-toolbar-group">
          {isDirty && (
            <span className="ce-dirty-pill" title="Unsaved changes (Cmd/Ctrl+S to save)">
              <span className="ce-dirty-dot" aria-hidden="true" />
              Unsaved
            </span>
          )}
          <span className="ce-meta-mono">
            {`${lineCount} lines${fileSize ? ` · ${formatBytes(fileSize)}` : ''} · Ln ${cursor.line}, Col ${cursor.column}${streaming ? ' · loading…' : ''}`}
          </span>
        </div>

        <div className="ce-toolbar-group">
          <button
            type="button"
            className={`ce-btn ${isDirty ? 'ce-btn-primary' : 'ce-btn-outline'}`}
            disabled={!isDirty || streaming || statPending || saving || !sdk.workbench?.files?.saveContent}
            onClick={() => void handleSave(content)}
            title="Save file (Cmd/Ctrl+S)"
          >
            <Save size={12} aria-hidden="true" />
            {saving ? 'Saving…' : 'Save'}
          </button>

          <button
            type="button"
            className="ce-btn ce-btn-outline ce-diag-trigger"
            data-active={problemsOpen}
            onClick={() => setProblemsOpen((v) => !v)}
            title="Toggle Problems panel"
          >
            <span
              className={`ce-diag-count ${diagCounts.errors > 0 ? 'ce-diag-count--error' : ''}`}
            >
              <AlertCircle size={12} aria-hidden="true" />
              {diagCounts.errors}
            </span>
            <span
              className={`ce-diag-count ${diagCounts.warnings > 0 ? 'ce-diag-count--warning' : ''}`}
            >
              <AlertTriangle size={12} aria-hidden="true" />
              {diagCounts.warnings}
            </span>
          </button>

          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={wrapLines}
            onClick={() => setWrapLines((v) => !v)}
            title="Toggle word wrap"
          >
            <WrapText size={12} aria-hidden="true" />
            Wrap
          </button>

          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={isPinned}
            onClick={() => togglePin(filePath)}
            title={isPinned ? 'Unpin file' : 'Pin file'}
          >
            <Pin size={12} aria-hidden="true" />
            {isPinned ? 'Pinned' : 'Pin'}
          </button>

          <button
            type="button"
            className="ce-btn ce-btn-outline"
            onClick={handleCopyMention}
            title="Copy @path for chat prompt"
          >
            {copiedPath ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            @path
          </button>

          {sdk.workbench?.files?.openPreview && (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={!filePath}
              onClick={() => {
                void sdk.workbench.files
                  .openPreview({
                    path: filePath,
                    line: cursor.line,
                  })
                  .catch(() => undefined);
              }}
              title="Open in Workbench File Preview"
            >
              <ExternalLink size={12} aria-hidden="true" />
              Preview
            </button>
          )}

          <button
            type="button"
            className="ce-btn ce-btn-outline"
            onClick={() => actions.openDiffSurface(filePath)}
            title="Inspect Git diff for this file"
          >
            <FileDiff size={12} aria-hidden="true" />
            Diff
          </button>

          <button
            type="button"
            className="ce-icon-btn"
            onClick={() => setLocalRefresh((n) => n + 1)}
            title="Reload file from disk"
            aria-label="Reload file from disk"
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      {conflict && (
        <div className="ce-conflict-banner" role="alert">
          <div className="ce-conflict-copy">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{conflict.message}</span>
          </div>
          <div className="ce-toolbar-group">
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={() => {
                setConflict(null);
                setLocalRefresh((n) => n + 1);
              }}
            >
              Reload from disk
            </button>
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              disabled={saving}
              onClick={() => void handleSave(content, true)}
            >
              Overwrite anyway
            </button>
          </div>
        </div>
      )}

      <div className="ce-editor-shell">
        {CodeEditor ? (
          <CodeEditor
            value={content}
            filePath={filePath}
            language={inferLanguage(filePath)}
            projectId={projectId}
            readOnly={streaming || statPending}
            wrapLines={wrapLines}
            minimap={false}
            height="100%"
            revealLine={revealTarget?.line}
            revealColumn={revealTarget?.column}
            revealSeq={revealTarget?.seq}
            diagnostics={fileDiagnostics}
            onChange={(next) => setContent(next)}
            onSave={(next) => handleSave(next)}
            onCursorChange={(pos) => setCursor(pos)}
            onOpenLocation={(loc) => {
              if (loc.path === filePath) {
                setRevealTarget((prev) => ({
                  line: loc.line,
                  column: loc.column,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              } else {
                actions.openFileSurface(loc.path, loc.line, loc.column);
              }
            }}
          />
        ) : (
          <CodeViewer
            code={content}
            language={inferLanguage(filePath)}
            filePath={filePath}
            wrapLines={wrapLines}
            highlightLines={initialHighlight > 0 ? [initialHighlight] : []}
            maxHeightClassName="max-h-[60vh]"
          />
        )}
      </div>

      {problemsOpen && (
        <ProblemsDrawer
          diagnostics={diagnostics}
          currentFilePath={filePath}
          onClose={() => setProblemsOpen(false)}
          onSelectDiagnostic={(item) => {
            if (item.path === filePath) {
              setRevealTarget((prev) => ({
                line: item.line,
                column: item.column,
                seq: (prev?.seq ?? 0) + 1,
              }));
            } else {
              actions.openFileSurface(item.path, item.line, item.column);
            }
          }}
        />
      )}
    </div>
  );
}
