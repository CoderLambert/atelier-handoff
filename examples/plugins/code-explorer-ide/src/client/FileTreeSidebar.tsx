/**
 * @file 渲染 Code Explorer IDE 侧边栏文件树、Git 变更与置顶列表，并聚合展示实时 LSP 诊断角标。
 * @implementation 复用项目级共享诊断 Store，按文件与祖先目录汇总 Error/Warning 计数，点击文件时携带 projectId 激活单实例多标签编辑器。
 * @updated 2026-12-20T18:40:00-08:00
 */
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Pin,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import {
  basename,
  fileAccentClass,
  gitStatusBadge,
  PLUGIN_ID,
  type CodeExplorerActions,
  type DirEntry,
  type GitStatusFile,
  type GitStatusResponse,
  type ListDirResponse,
} from './types';

type SidebarTab = 'files' | 'changes' | 'pinned';

export interface FileTreeSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function FileTreeSidebar({ projectId, sdk, actions }: FileTreeSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>('files');
  const [filter, setFilter] = useState('');
  const [dirCache, setDirCache] = useState<Record<string, readonly DirEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [gitFiles, setGitFiles] = useState<readonly GitStatusFile[]>([]);
  const [error, setError] = useState('');
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const { diagnostics } = actions.useProjectDiagnostics(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const activeFilePath = editorTabs.state.activePath;
  const treeDiagnostics = useMemo(
    () => aggregateDiagnosticsByTreePath(diagnostics),
    [diagnostics],
  );

  const gitMap = useMemo(() => {
    const map = new Map<string, GitStatusFile>();
    for (const f of gitFiles) {
      if (f?.path) map.set(f.path, f);
    }
    return map;
  }, [gitFiles]);

  const dirtyDirs = useMemo(() => {
    const set = new Set<string>();
    for (const f of gitFiles) {
      const parts = String(f?.path || '').split('/');
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/'));
      }
    }
    return set;
  }, [gitFiles]);

  const fetchDir = useCallback(
    async (dirPath: string) => {
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call<ListDirResponse>('fs.listDir', { dir: dirPath });
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
      }
    },
    [sdk],
  );

  const refreshGit = useCallback(async () => {
    try {
      const status = await sdk.worker.call<GitStatusResponse>('git.status', {});
      setGitFiles(Array.isArray(status?.files) ? status.files : []);
    } catch {
      setGitFiles([]);
    }
  }, [sdk]);

  const refreshAll = useCallback(() => {
    setDirCache({});
    setExpanded(new Set(['']));
    void fetchDir('');
    void refreshGit();
  }, [fetchDir, refreshGit]);

  useEffect(() => {
    refreshAll();
    let unsubEvent: (() => void) | null = null;
    let alive = true;
    void sdk.worker
      .onEvent((evt) => {
        if (evt?.event === 'run.completed') void refreshGit();
      })
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, refreshAll, refreshGit, sdk]);

  const toggleFolder = (dirPath: string) => {
    const isOpen = expanded.has(dirPath);
    const next = new Set(expanded);
    if (isOpen) {
      next.delete(dirPath);
    } else {
      next.add(dirPath);
      if (!dirCache[dirPath]) void fetchDir(dirPath);
    }
    setExpanded(next);
  };

  const needle = filter.trim().toLowerCase();

  const renderTreeNodes = (dirPath: string, depth: number): ReactNode[] | ReactNode => {
    const entries = dirCache[dirPath];
    if (!entries) {
      if (loadingDirs.has(dirPath)) {
        return (
          <div
            key={`loading:${dirPath}`}
            className="ce-loading-row"
            style={{ paddingLeft: `${depth * 12 + 12}px` }}
          >
            Loading...
          </div>
        );
      }
      return null;
    }

    const nodes: ReactNode[] = [];
    for (const entry of entries) {
      const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
      const isDir = Boolean(entry.isDirectory || entry.kind === 'directory');
      const matchesFilter =
        !needle ||
        entry.name.toLowerCase().includes(needle) ||
        entryPath.toLowerCase().includes(needle);
      const isOpen = expanded.has(entryPath);

      if (isDir) {
        const childNodes = isOpen ? renderTreeNodes(entryPath, depth + 1) : null;
        if (
          needle &&
          !matchesFilter &&
          (!childNodes || (Array.isArray(childNodes) && childNodes.length === 0))
        ) {
          continue;
        }
        const hasDirtyChild = dirtyDirs.has(entryPath);
        const dirDiag = treeDiagnostics.byDir.get(entryPath);
        nodes.push(
          <button
            key={entryPath}
            type="button"
            className="ce-row"
            style={{ paddingLeft: `${depth * 12 + 4}px` }}
            onClick={() => toggleFolder(entryPath)}
            title={entryPath}
          >
            {isOpen ? (
              <ChevronDown size={12} className="ce-icon-muted" aria-hidden="true" />
            ) : (
              <ChevronRight size={12} className="ce-icon-muted" aria-hidden="true" />
            )}
            {isOpen ? (
              <FolderOpen size={13} className="ce-folder-icon" aria-hidden="true" />
            ) : (
              <Folder size={13} className="ce-folder-icon" aria-hidden="true" />
            )}
            <span className="ce-row-label">{entry.name}</span>
            {dirDiag && (dirDiag.errors > 0 || dirDiag.warnings > 0) && (
              <span className="ce-tree-diag-badges">
                {dirDiag.errors > 0 && (
                  <span
                    className="ce-tree-diag-badge ce-tree-diag-badge--error"
                    title={`${dirDiag.errors} errors`}
                  >
                    {dirDiag.errors}
                  </span>
                )}
                {dirDiag.warnings > 0 && (
                  <span
                    className="ce-tree-diag-badge ce-tree-diag-badge--warning"
                    title={`${dirDiag.warnings} warnings`}
                  >
                    {dirDiag.warnings}
                  </span>
                )}
              </span>
            )}
            {hasDirtyChild && (
              <span className="ce-dot ce-dot--warning" title="Contains modified files" />
            )}
          </button>,
        );
        if (childNodes) nodes.push(childNodes);
      } else {
        if (!matchesFilter) continue;
        const gitInfo = gitMap.get(entryPath);
        const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
        const fileDiag = treeDiagnostics.byFile.get(entryPath);
        const isPinned = pinned.includes(entryPath);
        const isActive = activeFilePath === entryPath;
        nodes.push(
          <div
            key={entryPath}
            className="ce-row-item"
            data-active={isActive || undefined}
          >
            <button
              type="button"
              className="ce-row-main"
              style={{ paddingLeft: `${depth * 12 + 18}px` }}
              onClick={() => actions.openFileSurface(entryPath, undefined, undefined, projectId)}
              title={entryPath}
            >
              <FileCode2
                size={13}
                className={`ce-file-icon ${fileAccentClass(entry.name)}`}
                aria-hidden="true"
              />
              <span className="ce-row-label">{entry.name}</span>
              {fileDiag && (fileDiag.errors > 0 || fileDiag.warnings > 0) && (
                <span className="ce-tree-diag-badges">
                  {fileDiag.errors > 0 && (
                    <span
                      className="ce-tree-diag-badge ce-tree-diag-badge--error"
                      title={`${fileDiag.errors} errors`}
                    >
                      {fileDiag.errors}
                    </span>
                  )}
                  {fileDiag.warnings > 0 && (
                    <span
                      className="ce-tree-diag-badge ce-tree-diag-badge--warning"
                      title={`${fileDiag.warnings} warnings`}
                    >
                      {fileDiag.warnings}
                    </span>
                  )}
                </span>
              )}
              {badge && <span className={`ce-pill ce-pill--${badge.tone}`}>{badge.code}</span>}
            </button>
            <span className="ce-row-actions">
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                data-pinned={isPinned || undefined}
                title={isPinned ? 'Unpin file' : 'Pin file'}
                aria-label={isPinned ? `Unpin ${entry.name}` : `Pin ${entry.name}`}
                onClick={() => togglePin(entryPath)}
              >
                <Pin size={11} aria-hidden="true" />
              </button>
            </span>
          </div>,
        );
      }
    }
    return nodes;
  };

  const filteredGitFiles = useMemo(
    () =>
      needle
        ? gitFiles.filter((f) => String(f.path || '').toLowerCase().includes(needle))
        : gitFiles,
    [gitFiles, needle],
  );

  const filteredPinned = useMemo(
    () => (needle ? pinned.filter((p) => p.toLowerCase().includes(needle)) : pinned),
    [pinned, needle],
  );

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-sidebar">
      <div className="ce-sidebar-sticky">
        <div className="ce-sidebar-bar">
          <div className="ce-tabs">
            <button
              type="button"
              className="ce-btn"
              data-active={tab === 'files'}
              onClick={() => setTab('files')}
            >
              Files
            </button>
            <button
              type="button"
              className="ce-btn"
              data-active={tab === 'changes'}
              onClick={() => setTab('changes')}
            >
              Changes
              {gitFiles.length > 0 && (
                <span className="ce-pill ce-pill--warning">{gitFiles.length}</span>
              )}
            </button>
            <button
              type="button"
              className="ce-btn"
              data-active={tab === 'pinned'}
              onClick={() => setTab('pinned')}
            >
              Pinned
              {pinned.length > 0 && (
                <span className="ce-pill ce-pill--muted">{pinned.length}</span>
              )}
            </button>
          </div>
          <div className="ce-sidebar-actions">
            <button
              type="button"
              className="ce-icon-btn"
              title="Search in workspace"
              aria-label="Search in workspace"
              onClick={actions.openSearchSurface}
            >
              <Search size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ce-icon-btn"
              title="Refresh file tree"
              aria-label="Refresh file tree"
              onClick={refreshAll}
            >
              <RefreshCw size={12} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="ce-filter-wrap">
          <input
            type="text"
            className={filter ? 'ce-input ce-input--clearable' : 'ce-input'}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={tab === 'files' ? 'Filter loaded files...' : 'Filter list...'}
            aria-label={tab === 'files' ? 'Filter loaded files' : 'Filter list'}
            spellCheck={false}
            autoComplete="off"
          />
          {filter && (
            <button
              type="button"
              className="ce-icon-btn ce-icon-btn--sm ce-filter-clear"
              onClick={() => setFilter('')}
              title="Clear filter"
              aria-label="Clear filter"
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {error && <div className="ce-error">{error}</div>}

      {tab === 'files' && (() => {
        const rendered = renderTreeNodes('', 0);
        const isEmptyFilter = Boolean(needle && Array.isArray(rendered) && rendered.length === 0);
        return (
          <div className="ce-list">
            {isEmptyFilter ? (
              <div className="ce-empty">
                <span>No loaded files match filter.</span>
                <button
                  type="button"
                  className="ce-btn ce-empty-reset"
                  onClick={() => setFilter('')}
                >
                  Clear filter
                </button>
              </div>
            ) : (
              rendered
            )}
          </div>
        );
      })()}

      {tab === 'changes' && (
        <div className="ce-list">
          {filteredGitFiles.length === 0 ? (
            <div className="ce-empty">
              <span>{needle ? 'No changed files match filter.' : 'Working tree clean.'}</span>
              {needle && (
                <button
                  type="button"
                  className="ce-btn ce-empty-reset"
                  onClick={() => setFilter('')}
                >
                  Clear filter
                </button>
              )}
            </div>
          ) : (
            filteredGitFiles.map((file) => {
              const badge = gitStatusBadge(file);
              const base = basename(file.path);
              return (
                <div
                  key={file.path}
                  className="ce-row-item"
                  data-active={activeFilePath === file.path || undefined}
                >
                  <button
                    type="button"
                    className="ce-row-main"
                    onClick={() => actions.openDiffSurface(file.path)}
                    title={file.path}
                  >
                    <span className={`ce-pill ce-pill--${badge.tone}`}>{badge.code}</span>
                    <span className="ce-row-label">{base}</span>
                  </button>
                  <span className="ce-row-actions">
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      title="Open file"
                      aria-label={`Open ${base}`}
                      onClick={() =>
                        actions.openFileSurface(file.path, undefined, undefined, projectId)
                      }
                    >
                      <FileCode2 size={11} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'pinned' && (
        <div className="ce-list">
          {filteredPinned.length === 0 ? (
            <div className="ce-empty">
              <span>
                {needle
                  ? 'No pinned files match filter.'
                  : 'No pinned files yet. Hover any file to pin it.'}
              </span>
              {needle && (
                <button
                  type="button"
                  className="ce-btn ce-empty-reset"
                  onClick={() => setFilter('')}
                >
                  Clear filter
                </button>
              )}
            </div>
          ) : (
            filteredPinned.map((filePath) => {
              const base = basename(filePath);
              return (
                <div
                  key={filePath}
                  className="ce-row-item"
                  data-active={activeFilePath === filePath || undefined}
                >
                  <button
                    type="button"
                    className="ce-row-main"
                    onClick={() =>
                      actions.openFileSurface(filePath, undefined, undefined, projectId)
                    }
                    title={filePath}
                  >
                    <FileCode2
                      size={13}
                      className={`ce-file-icon ${fileAccentClass(base)}`}
                      aria-hidden="true"
                    />
                    <span className="ce-row-label">{base}</span>
                  </button>
                  <button
                    type="button"
                    className="ce-icon-btn ce-icon-btn--sm"
                    title="Unpin"
                    aria-label={`Unpin ${base}`}
                    onClick={() => togglePin(filePath)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
