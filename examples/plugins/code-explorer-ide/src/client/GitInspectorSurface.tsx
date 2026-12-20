import type { ComponentType } from 'react';
import { useEffect, useState } from 'react';
import type {
  AtelierHostDiffBlockProps,
  AtelierHostSDK,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { ExternalLink, FileCode2, FileDiff, GitBranch, History, RefreshCw } from 'lucide-react';
import {
  gitStatusBadge,
  PLUGIN_ID,
  type CodeExplorerActions,
  type GitCommit,
  type GitDiffResponse,
  type GitLogResponse,
  type GitStatusFile,
  type GitStatusResponse,
} from './types';

type InspectorMode = 'changes' | 'history';

export interface GitInspectorSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function GitInspectorSurface({
  params,
  refreshSeq,
  projectId,
  sdk,
  actions,
}: GitInspectorSurfaceProps) {
  const DiffBlock = sdk.ui.components.DiffBlock as ComponentType<AtelierHostDiffBlockProps>;
  const initialPath = typeof params?.path === 'string' ? params.path : '';

  const [mode, setMode] = useState<InspectorMode>('changes');
  const [files, setFiles] = useState<readonly GitStatusFile[]>([]);
  const [branch, setBranch] = useState('HEAD');
  const [selectedPath, setSelectedPath] = useState(initialPath);
  const [diffText, setDiffText] = useState('');
  const [commits, setCommits] = useState<readonly GitCommit[]>([]);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof params?.path === 'string' && params.path) {
      setSelectedPath(params.path);
      setMode('changes');
    }
  }, [params?.path]);

  useEffect(() => {
    let alive = true;
    setError('');
    void sdk.worker
      .call<GitStatusResponse>('git.status', {})
      .then((st) => {
        if (!alive) return;
        setBranch(st?.branch || 'HEAD');
        setFiles(Array.isArray(st?.files) ? st.files : []);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [refreshSeq, localRefresh, projectId, sdk]);

  useEffect(() => {
    if (mode !== 'changes') return;
    let alive = true;
    void sdk.worker
      .call<GitDiffResponse>('git.diff', selectedPath ? { path: selectedPath } : {})
      .then((res) => {
        if (alive) setDiffText(String(res?.diff ?? ''));
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [mode, selectedPath, refreshSeq, localRefresh, projectId, sdk]);

  useEffect(() => {
    if (mode !== 'history') return;
    let alive = true;
    void sdk.worker
      .call<GitLogResponse>('git.log', { limit: 25 })
      .then((res) => {
        if (alive) setCommits(Array.isArray(res?.commits) ? res.commits : []);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [mode, refreshSeq, localRefresh, projectId, sdk]);

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-surface">
      <div className="ce-toolbar">
        <div className="ce-toolbar-group">
          <div className="ce-tabs">
            <button
              type="button"
              className="ce-btn"
              data-active={mode === 'changes'}
              onClick={() => setMode('changes')}
            >
              <FileDiff size={12} aria-hidden="true" />
              {`Changes (${files.length})`}
            </button>
            <button
              type="button"
              className="ce-btn"
              data-active={mode === 'history'}
              onClick={() => setMode('history')}
            >
              <History size={12} aria-hidden="true" />
              History
            </button>
          </div>
          <span className="ce-branch-tag">
            <GitBranch size={12} aria-hidden="true" />
            {branch}
          </span>
        </div>

        <div className="ce-toolbar-group">
          {sdk.workbench?.git?.isAvailable?.() && (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={() => {
                const req =
                  mode === 'history'
                    ? sdk.workbench.git.openPanel?.({ tab: 'history' })
                    : sdk.workbench.git.openDiff?.(selectedPath ? { path: selectedPath } : {});
                void req
                  ?.then((res) => {
                    if (!res.ok) {
                      sdk.ui.toast({
                        message: res.message || 'Unable to open host Git panel.',
                        tone: 'warning',
                        durationMs: 2200,
                      });
                    }
                  })
                  .catch((err) => {
                    sdk.ui.toast({
                      message:
                        err instanceof Error ? err.message : 'Unable to open host Git panel.',
                      tone: 'warning',
                      durationMs: 2200,
                    });
                  });
              }}
              title="Open in Workbench Git Panel"
            >
              <ExternalLink size={12} aria-hidden="true" />
              Host Git
            </button>
          )}
          {mode === 'changes' && selectedPath && (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={() => actions.openFileSurface(selectedPath)}
            >
              <FileCode2 size={12} aria-hidden="true" />
              Open File
            </button>
          )}
          <button
            type="button"
            className="ce-icon-btn"
            onClick={() => setLocalRefresh((n) => n + 1)}
            title="Refresh"
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && <div className="ce-error">{error}</div>}

      {mode === 'changes' ? (
        <div className="ce-diff-split">
          <div className="ce-diff-files">
            <button
              type="button"
              className="ce-row"
              data-active={selectedPath === ''}
              onClick={() => setSelectedPath('')}
            >
              <FileDiff size={12} className="ce-icon-muted" aria-hidden="true" />
              <span className="ce-row-label">All Changes</span>
              <span className="ce-pill ce-pill--muted">{files.length}</span>
            </button>
            {files.map((f) => {
              const badge = gitStatusBadge(f);
              return (
                <button
                  key={f.path}
                  type="button"
                  className="ce-row"
                  data-active={selectedPath === f.path}
                  onClick={() => setSelectedPath(f.path)}
                  title={f.path}
                >
                  <span className={`ce-pill ce-pill--${badge.tone}`}>{badge.code}</span>
                  <span className="ce-row-label ce-row-label--compact">{f.path}</span>
                </button>
              );
            })}
          </div>
          <div className="ce-diff-pane">
            <DiffBlock
              diff={diffText}
              filePath={selectedPath || 'All Unstaged Changes'}
              defaultMode="unified"
            />
          </div>
        </div>
      ) : (
        <div className="ce-commit-list">
          {commits.length === 0 ? (
            <div className="ce-empty">No commits found.</div>
          ) : (
            commits.map((c, idx) => (
              <div key={c.oid || String(idx)} className="ce-commit-row">
                <span className="ce-commit-sha">{String(c.oid || '').slice(0, 7)}</span>
                <span className="ce-commit-msg">{c.summary || '(no message)'}</span>
                <span className="ce-commit-meta">{c.author || ''}</span>
                <span className="ce-commit-date">
                  {c.authoredAt ? String(c.authoredAt).slice(0, 10) : ''}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
