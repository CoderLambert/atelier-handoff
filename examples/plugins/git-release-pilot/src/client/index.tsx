/**
 * Git Release Pilot — Tier 2 Trusted Host UI Bundle (React 19 JSX + TypeScript)
 *
 * Uses host-provided React 19 + AtelierHostSDK UI primitives (`Button`, `Badge`, `Input`, `DiffBlock`),
 * `lucide-react` icons, and scoped CSS injected via `<style data-atelier-plugin="community.git-release-pilot">`.
 */
import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDiff,
  FileText,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Rocket,
  Save,
  Tag,
} from 'lucide-react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostDiffBlockProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import stylesText from './styles.css';
import { createPendingDiffStore, parseOpenDiffArgs } from './diff-request-store';
import { GitSidebarSlot } from './GitSidebarSlot';
import type {
  ActiveTab,
  ChangelogPreviewResult,
  CommitTypeKey,
  GitFileDiffResult,
  GitFileStatus,
  GitOverviewResult,
  GitStatusBadgeInfo,
  StageAndCommitResult,
  WriteChangelogResult,
} from './types';

const PLUGIN_ID = 'community.git-release-pilot';
const STYLE_SELECTOR = `style[data-atelier-plugin="${PLUGIN_ID}"]`;

const COMMIT_TYPES: ReadonlyArray<{
  readonly key: CommitTypeKey;
  readonly label: string;
  readonly desc: string;
}> = [
  { key: 'feat', label: 'feat', desc: 'New feature' },
  { key: 'fix', label: 'fix', desc: 'Bug fix' },
  { key: 'refactor', label: 'refactor', desc: 'Code refactoring' },
  { key: 'docs', label: 'docs', desc: 'Documentation' },
  { key: 'chore', label: 'chore', desc: 'Maintenance / chores' },
];

const COMMIT_LIMIT_OPTIONS = [10, 20, 30] as const;

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  let styleEl = document.head.querySelector<HTMLStyleElement>(STYLE_SELECTOR);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute('data-atelier-plugin', PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(STYLE_SELECTOR);
    existing?.remove();
  };
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message?: unknown }).message ?? err);
  }
  return String(err);
}

function gitStatusBadge(file: GitFileStatus): GitStatusBadgeInfo {
  const idx = String(file.indexStatus ?? '').trim();
  const wt = String(file.workingTreeStatus ?? '').trim();
  if (idx === '?' || wt === '?') {
    return { code: 'U', label: 'Untracked', toneClass: 'grp-pill-success' };
  }
  if (idx === 'D' || wt === 'D') {
    return { code: 'D', label: 'Deleted', toneClass: 'grp-pill-destructive' };
  }
  if (idx === 'A' || wt === 'A') {
    return { code: 'A', label: 'Added', toneClass: 'grp-pill-success' };
  }
  if (idx === 'R' || wt === 'R') {
    return { code: 'R', label: 'Renamed', toneClass: 'grp-pill-info' };
  }
  return { code: 'M', label: 'Modified', toneClass: 'grp-pill-warning' };
}

function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}

let activeCleanup: (() => void) | null = null;

export function activate(sdk: AtelierHostSDK): () => void {
  activeCleanup?.();
  const disposeStyles = injectStyles();
  const pendingDiffStore = createPendingDiffStore();
  const disposeAll = () => {
    pendingDiffStore.clear();
    disposeStyles();
    if (activeCleanup === disposeAll) {
      activeCleanup = null;
    }
  };
  activeCleanup = disposeAll;

  const DiffBlock = sdk.ui.components.DiffBlock as ComponentType<AtelierHostDiffBlockProps>;
  const Button = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const Badge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const Input = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;

  const openPilotSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'release-pilot',
      resourceKey: 'release-pilot',
      title: 'Git Release Pilot',
    });
  };

  const openDiffSurface = (filePath?: string, targetProjectId?: string | null) => {
    const cleanPath = typeof filePath === 'string' ? filePath.trim() : '';
    pendingDiffStore.publish(cleanPath, targetProjectId ?? null);
    sdk.ui.openSurface({
      surfaceId: 'release-pilot',
      resourceKey: 'release-pilot',
      title: 'Git Release Pilot',
      params: cleanPath ? { path: cleanPath, tab: 'composer' } : { tab: 'composer' },
    });
    return { opened: true, path: cleanPath || null };
  };

  /* ── 1. Status Bar Slot ── */
  function ReleaseStatusSlot({ projectId }: PluginSlotRenderProps) {
    const [branch, setBranch] = useState('HEAD');
    const [dirtyCount, setDirtyCount] = useState(0);
    const [offline, setOffline] = useState(false);

    useEffect(() => {
      let alive = true;
      const refresh = async () => {
        try {
          const overview = await sdk.worker.call<GitOverviewResult>('git.overview', { limit: 1 });
          if (!alive) return;
          setBranch(overview?.branch || 'HEAD');
          setDirtyCount(
            typeof overview?.dirtyCount === 'number'
              ? overview.dirtyCount
              : Array.isArray(overview?.files)
                ? overview.files.length
                : 0,
          );
          setOffline(false);
        } catch {
          if (alive) setOffline(true);
        }
      };
      void refresh();

      let unsubEvent: (() => void) | null = null;
      void sdk.worker
        .onEvent((evt) => {
          if (!alive) return;
          if (evt?.event === 'git.committed' || evt?.event === 'changelog.written') {
            void refresh();
          }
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
    }, [projectId]);

    return (
      <button
        type="button"
        className="grp-status-btn"
        onClick={openPilotSurface}
        title="Open Git Release Pilot (Commit Composer & Release Notes)"
      >
        <GitBranch size={12} aria-hidden="true" />
        <span className="grp-status-label">
          {offline ? 'Release · offline' : `Release · ${branch} · ${dirtyCount}`}
        </span>
        {!offline && (
          <span
            className="grp-status-dot"
            data-state={dirtyCount > 0 ? 'dirty' : 'clean'}
            aria-hidden="true"
          />
        )}
      </button>
    );
  }

  /* ── 2. Main Surface: Commit Composer + Release Notes Studio ── */
  function ReleasePilotSurface({ refreshSeq, projectId, params }: PluginSurfaceRenderProps) {
    const initialDiffPath = useMemo(() => {
      const fromParams = parseOpenDiffArgs(params).path;
      if (fromParams) return fromParams;
      return pendingDiffStore.getLatest(projectId)?.path ?? '';
    }, [params, projectId]);

    const [activeTab, setActiveTab] = useState<ActiveTab>('composer');
    const [branch, setBranch] = useState('HEAD');
    const [files, setFiles] = useState<GitFileStatus[]>([]);
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
    const [activeFilePath, setActiveFilePath] = useState(initialDiffPath);
    const [diffText, setDiffText] = useState('');
    const [loadingOverview, setLoadingOverview] = useState(false);
    const [loadingDiff, setLoadingDiff] = useState(false);
    const [error, setError] = useState('');
    const [localRefresh, setLocalRefresh] = useState(0);

    const projectGenRef = useRef(0);
    const overviewGenRef = useRef(0);
    const changelogGenRef = useRef(0);
    const explicitDiffPathRef = useRef(initialDiffPath);
    const prevProjectIdRef = useRef<string | null>(projectId);
    const initializedSelectionRef = useRef(false);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Commit Composer state
    const [commitType, setCommitType] = useState<CommitTypeKey>('feat');
    const [commitScope, setCommitScope] = useState('');
    const [commitSubject, setCommitSubject] = useState('');
    const [committing, setCommitting] = useState(false);

    // Release Notes state
    const [releaseVersion, setReleaseVersion] = useState('Unreleased');
    const [commitLimit, setCommitLimit] = useState<number>(20);
    const [changelogMarkdown, setChangelogMarkdown] = useState('');
    const [changelogCounts, setChangelogCounts] = useState<Record<string, number>>({});
    const [changelogTotal, setChangelogTotal] = useState(0);
    const [loadingChangelog, setLoadingChangelog] = useState(false);
    const [writingChangelog, setWritingChangelog] = useState(false);
    const [copiedMarkdown, setCopiedMarkdown] = useState(false);

    useEffect(() => {
      return () => {
        projectGenRef.current += 1;
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
          copyTimerRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      return pendingDiffStore.subscribe((req) => {
        if (req.projectId !== null && req.projectId !== projectId) return;
        pendingDiffStore.consume(projectId);
        explicitDiffPathRef.current = req.path;
        setActiveTab('composer');
        setActiveFilePath(req.path);
        setLocalRefresh((n) => n + 1);
      });
    }, [projectId]);

    useEffect(() => {
      const paramPath = parseOpenDiffArgs(params).path;
      if (paramPath) {
        pendingDiffStore.consume(projectId);
        explicitDiffPathRef.current = paramPath;
        setActiveTab('composer');
        setActiveFilePath(paramPath);
        return;
      }
      const pending = pendingDiffStore.consume(projectId);
      if (pending) {
        explicitDiffPathRef.current = pending.path;
        setActiveTab('composer');
        setActiveFilePath(pending.path);
      }
    }, [params, projectId]);

    const loadOverview = useCallback(async () => {
      const gen = ++overviewGenRef.current;
      setLoadingOverview(true);
      setError('');
      try {
        const res = await sdk.worker.call<GitOverviewResult>('git.overview', { limit: 30 });
        if (overviewGenRef.current !== gen) return;
        const nextFiles = Array.isArray(res?.files) ? res.files : [];
        setBranch(res?.branch || 'HEAD');
        setFiles(nextFiles);

        // Preserve valid checked files; on initial load for a project default-select all changed files
        setSelectedPaths((prev) => {
          const validPaths = new Set(nextFiles.map((f) => f.path));
          if (!initializedSelectionRef.current) {
            initializedSelectionRef.current = true;
            return validPaths;
          }
          const next = new Set<string>();
          for (const p of prev) {
            if (validPaths.has(p)) next.add(p);
          }
          return next;
        });

        setActiveFilePath((prev) => {
          if (
            prev &&
            (nextFiles.some((f) => f.path === prev) || explicitDiffPathRef.current === prev)
          ) {
            return prev;
          }
          return nextFiles[0]?.path || '';
        });
      } catch (err) {
        if (overviewGenRef.current !== gen) return;
        setError(getErrorMessage(err));
      } finally {
        if (overviewGenRef.current === gen) {
          setLoadingOverview(false);
        }
      }
    }, []);

    useEffect(() => {
      overviewGenRef.current += 1;
      changelogGenRef.current += 1;
      if (prevProjectIdRef.current !== projectId) {
        prevProjectIdRef.current = projectId;
        projectGenRef.current += 1;
        explicitDiffPathRef.current = '';
        initializedSelectionRef.current = false;
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
          copyTimerRef.current = null;
        }
        setBranch('HEAD');
        setFiles([]);
        setSelectedPaths(new Set());
        setActiveFilePath('');
        setDiffText('');
        setError('');
        setCommitSubject('');
        setCommitScope('');
        setCommitting(false);
        setWritingChangelog(false);
        setCopiedMarkdown(false);
        setChangelogMarkdown('');
        setChangelogCounts({});
        setChangelogTotal(0);
      }
      void loadOverview();
      return () => {
        overviewGenRef.current += 1;
        changelogGenRef.current += 1;
      };
    }, [loadOverview, refreshSeq, localRefresh, projectId]);

    useEffect(() => {
      if (activeTab !== 'composer') return;
      let alive = true;
      setLoadingDiff(true);
      void sdk.worker
        .call<GitFileDiffResult>('git.fileDiff', activeFilePath ? { path: activeFilePath } : {})
        .then((res) => {
          if (alive) setDiffText(String(res?.diff ?? ''));
        })
        .catch((err) => {
          if (alive) setError(getErrorMessage(err));
        })
        .finally(() => {
          if (alive) setLoadingDiff(false);
        });
      return () => {
        alive = false;
      };
    }, [activeTab, activeFilePath, refreshSeq, localRefresh, projectId]);

    const loadChangelogPreview = useCallback(async () => {
      const gen = ++changelogGenRef.current;
      setLoadingChangelog(true);
      setError('');
      try {
        const res = await sdk.worker.call<ChangelogPreviewResult>('release.previewChangelog', {
          version: releaseVersion,
          limit: commitLimit,
        });
        if (changelogGenRef.current !== gen) return;
        setChangelogMarkdown(String(res?.markdown ?? ''));
        setChangelogCounts(
          res?.groupCounts && typeof res.groupCounts === 'object' ? res.groupCounts : {},
        );
        setChangelogTotal(Number(res?.totalCommits || 0));
      } catch (err) {
        if (changelogGenRef.current !== gen) return;
        setError(getErrorMessage(err));
      } finally {
        if (changelogGenRef.current === gen) {
          setLoadingChangelog(false);
        }
      }
    }, [releaseVersion, commitLimit]);

    useEffect(() => {
      if (activeTab !== 'release') return;
      void loadChangelogPreview();
    }, [activeTab, loadChangelogPreview, refreshSeq, localRefresh, projectId]);

    const toggleFileSelection = (filePath: string) => {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(filePath)) next.delete(filePath);
        else next.add(filePath);
        return next;
      });
    };

    const selectAllFiles = () => {
      setSelectedPaths(new Set(files.map((f) => f.path)));
    };

    const selectNoFiles = () => {
      setSelectedPaths(new Set());
    };

    const formattedCommitMessage = useMemo(() => {
      const subject = commitSubject.trim();
      if (!subject) return '';
      const scope = commitScope.trim();
      return scope ? `${commitType}(${scope}): ${subject}` : `${commitType}: ${subject}`;
    }, [commitType, commitScope, commitSubject]);

    const handleStageAndCommit = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!formattedCommitMessage) {
        sdk.ui.toast({
          message: 'Enter a commit subject before committing.',
          tone: 'warning',
          durationMs: 2200,
        });
        return;
      }
      const gen = projectGenRef.current;
      setCommitting(true);
      setError('');
      try {
        const paths = [...selectedPaths];
        const res = await sdk.worker.call<StageAndCommitResult>('git.stageAndCommit', {
          paths,
          message: formattedCommitMessage,
        });
        if (projectGenRef.current !== gen) return;
        const shortOid = String(res?.oid || '').slice(0, 7);
        sdk.ui.toast({
          message: shortOid
            ? `Committed ${shortOid}: ${formattedCommitMessage}`
            : `Committed: ${formattedCommitMessage}`,
          tone: 'success',
          durationMs: 2800,
        });
        setCommitSubject('');
        setCommitScope('');
        initializedSelectionRef.current = false;
        setLocalRefresh((n) => n + 1);
      } catch (err) {
        if (projectGenRef.current !== gen) return;
        const msg = getErrorMessage(err);
        setError(msg);
        sdk.ui.toast({
          message: 'Commit failed',
          detail: msg,
          tone: 'error',
          durationMs: 3600,
        });
      } finally {
        if (projectGenRef.current === gen) {
          setCommitting(false);
        }
      }
    };

    const handleCopyChangelog = () => {
      if (!changelogMarkdown) return;
      void copyText(changelogMarkdown)
        .then(() => {
          setCopiedMarkdown(true);
          sdk.ui.toast({
            message: 'Copied release notes Markdown to clipboard.',
            tone: 'success',
            durationMs: 1800,
          });
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
          copyTimerRef.current = setTimeout(() => {
            setCopiedMarkdown(false);
            copyTimerRef.current = null;
          }, 1600);
        })
        .catch(() => {
          sdk.ui.toast({
            message: 'Clipboard unavailable in this environment.',
            tone: 'warning',
            durationMs: 2200,
          });
        });
    };

    const handleWriteChangelog = async () => {
      const gen = projectGenRef.current;
      setWritingChangelog(true);
      setError('');
      try {
        const res = await sdk.worker.call<WriteChangelogResult>('release.writeChangelog', {
          version: releaseVersion,
          limit: commitLimit,
          markdown: changelogMarkdown,
        });
        if (projectGenRef.current !== gen) return;
        sdk.ui.toast({
          message: res?.created
            ? `Created CHANGELOG.md (${res.version || releaseVersion})`
            : `Updated CHANGELOG.md (${res?.version || releaseVersion})`,
          tone: 'success',
          durationMs: 2600,
        });
        setLocalRefresh((n) => n + 1);
      } catch (err) {
        if (projectGenRef.current !== gen) return;
        const msg = getErrorMessage(err);
        setError(msg);
        sdk.ui.toast({
          message: 'Failed to write CHANGELOG.md',
          detail: msg,
          tone: 'error',
          durationMs: 3600,
        });
      } finally {
        if (projectGenRef.current === gen) {
          setWritingChangelog(false);
        }
      }
    };

    const groupBadges = useMemo(() => {
      return Object.entries(changelogCounts).filter(([, count]) => Number(count) > 0);
    }, [changelogCounts]);

    const isRefreshing = loadingOverview || loadingDiff || loadingChangelog;

    return (
      <div data-plugin-id={PLUGIN_ID} className="grp-surface">
        {/* Top Header & Tab Switcher */}
        <div className="grp-header">
          <div className="grp-header-left">
            <div className="grp-tabs" role="tablist" aria-label="Git Release Pilot views">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'composer'}
                className="grp-tab"
                data-active={activeTab === 'composer'}
                onClick={() => setActiveTab('composer')}
              >
                <GitCommitHorizontal size={13} aria-hidden="true" />
                <span>Commit Composer</span>
                {files.length > 0 && (
                  <span className="grp-pill grp-pill-warning">{files.length}</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'release'}
                className="grp-tab"
                data-active={activeTab === 'release'}
                onClick={() => setActiveTab('release')}
              >
                <Tag size={13} aria-hidden="true" />
                <span>Release Notes</span>
              </button>
            </div>
            <span className="grp-branch-pill">
              <GitBranch size={12} aria-hidden="true" />
              <span>{branch}</span>
            </span>
          </div>

          <div className="grp-header-actions">
            {sdk.workbench?.git?.isAvailable?.() && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const req =
                    activeTab === 'release'
                      ? sdk.workbench.git.openPanel?.({ tab: 'history' })
                      : activeFilePath
                        ? sdk.workbench.git.openDiff?.({ path: activeFilePath })
                        : sdk.workbench.git.openPanel?.({ tab: 'files' });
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
                <span>Host Git</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setLocalRefresh((n) => n + 1)}
              title="Refresh Git state"
              aria-label="Refresh Git state"
            >
              <RefreshCw
                size={13}
                className={isRefreshing ? 'grp-spin' : undefined}
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>

        {error && (
          <div className="grp-error" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* TAB 1: COMMIT COMPOSER */}
        {activeTab === 'composer' ? (
          <div className="grp-section">
            <div className="grp-split">
              {/* Left Changed Files Pane */}
              <div className="grp-card grp-files-pane">
                <div className="grp-files-header">
                  <span className="grp-files-count">
                    {selectedPaths.size}/{files.length} selected
                  </span>
                  <div className="grp-files-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={selectAllFiles}
                      disabled={files.length === 0}
                    >
                      All
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={selectNoFiles}
                      disabled={selectedPaths.size === 0}
                    >
                      None
                    </Button>
                  </div>
                </div>

                <div className="grp-files-list">
                  <button
                    type="button"
                    className="grp-row"
                    data-active={activeFilePath === ''}
                    onClick={() => setActiveFilePath('')}
                  >
                    <FileDiff size={13} aria-hidden="true" />
                    <span className="grp-row-path">All Changes</span>
                    <span className="grp-pill grp-pill-neutral">{files.length}</span>
                  </button>

                  {files.length === 0 ? (
                    <div className="grp-empty-tree">
                      {!loadingOverview && (
                        <CheckCircle2 size={13} className="grp-empty-icon" aria-hidden="true" />
                      )}
                      <span>
                        {loadingOverview ? 'Loading Git status...' : 'Working tree clean.'}
                      </span>
                    </div>
                  ) : (
                    files.map((file) => {
                      const badge = gitStatusBadge(file);
                      const checked = selectedPaths.has(file.path);
                      return (
                        <div
                          key={file.path}
                          className="grp-row grp-sidebar-row"
                          data-active={activeFilePath === file.path}
                        >
                          <input
                            type="checkbox"
                            className="grp-checkbox"
                            checked={checked}
                            onChange={() => toggleFileSelection(file.path)}
                            aria-label={`Select ${file.path} for commit`}
                          />
                          <button
                            type="button"
                            className="grp-sidebar-file-btn"
                            onClick={() => setActiveFilePath(file.path)}
                            title={`${file.path} (${badge.label})`}
                          >
                            <span className={`grp-pill ${badge.toneClass}`}>{badge.code}</span>
                            <span className="grp-row-path">{file.path}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Live DiffBlock Pane */}
              <div className="grp-diff-pane">
                <DiffBlock
                  diff={diffText || ''}
                  filePath={activeFilePath || 'All Working Tree Changes'}
                  defaultMode="unified"
                  labels={{
                    empty: loadingDiff ? 'Loading diff...' : 'No diff output for this selection.',
                  }}
                />
              </div>
            </div>

            {/* Bottom Conventional Commit Composer Bar */}
            <form onSubmit={handleStageAndCommit} className="grp-card-muted grp-composer-form">
              <div className="grp-composer-top">
                <div className="grp-type-group">
                  {COMMIT_TYPES.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      className="grp-chip-btn"
                      data-active={commitType === t.key}
                      onClick={() => setCommitType(t.key)}
                      title={t.desc}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                {formattedCommitMessage && (
                  <span className="grp-preview-msg" title={formattedCommitMessage}>
                    {formattedCommitMessage}
                  </span>
                )}
              </div>

              <div className="grp-composer-inputs">
                <Input
                  type="text"
                  className="grp-scope-input"
                  value={commitScope}
                  onChange={(e) => setCommitScope(e.target.value)}
                  placeholder="scope (optional)"
                  aria-label="Commit scope"
                />
                <Input
                  type="text"
                  className="grp-subject-input"
                  value={commitSubject}
                  onChange={(e) => setCommitSubject(e.target.value)}
                  placeholder="Commit subject (imperative summary)..."
                  aria-label="Commit subject"
                />
                <Button
                  type="submit"
                  variant="default"
                  size="sm"
                  disabled={committing || !commitSubject.trim()}
                >
                  <Rocket size={13} aria-hidden="true" />
                  <span>
                    {committing
                      ? 'Committing...'
                      : selectedPaths.size > 0
                        ? `Stage (${selectedPaths.size}) & Commit`
                        : 'Stage & Commit'}
                  </span>
                </Button>
              </div>
            </form>
          </div>
        ) : (
          /* TAB 2: RELEASE NOTES */
          <div className="grp-section">
            <div className="grp-card-muted grp-release-controls">
              <div className="grp-release-left">
                <label className="grp-version-label">
                  <span>Version</span>
                  <Input
                    type="text"
                    className="grp-version-input"
                    value={releaseVersion}
                    onChange={(e) => setReleaseVersion(e.target.value)}
                    placeholder="Unreleased or v1.2.0"
                    aria-label="Release version"
                  />
                </label>

                <div className="grp-limit-group">
                  <span className="grp-limit-label">Commits:</span>
                  {COMMIT_LIMIT_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="grp-chip-btn"
                      data-active={commitLimit === n}
                      onClick={() => setCommitLimit(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp-release-right">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyChangelog}
                  disabled={!changelogMarkdown || loadingChangelog}
                >
                  {copiedMarkdown ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                  <span>{copiedMarkdown ? 'Copied' : 'Copy Markdown'}</span>
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={handleWriteChangelog}
                  disabled={writingChangelog || loadingChangelog || !changelogMarkdown}
                >
                  <Save size={13} aria-hidden="true" />
                  <span>{writingChangelog ? 'Writing...' : 'Write CHANGELOG.md'}</span>
                </Button>
              </div>
            </div>

            {/* Commit Group Breakdown Bar */}
            <div className="grp-breakdown">
              <FileText size={13} aria-hidden="true" />
              <span>{changelogTotal} commit(s) analyzed</span>
              {groupBadges.map(([groupKey, count]) => (
                <Badge key={groupKey} variant="secondary">
                  {groupKey}: {count}
                </Badge>
              ))}
            </div>

            {/* Grouped Markdown Preview */}
            <pre className="grp-pre">
              {loadingChangelog
                ? 'Generating Conventional Changelog preview...'
                : changelogMarkdown || 'No commits found.'}
            </pre>
          </div>
        )}
      </div>
    );
  }

  /* ── 3. Workbench Left Sidebar Slot (ide-sidebar) ── */
  function ReleaseSidebarSlot({ projectId }: PluginSlotRenderProps) {
    return (
      <GitSidebarSlot
        pluginId={PLUGIN_ID}
        projectId={projectId}
        sdk={sdk}
        Button={Button}
        Input={Input}
        commitTypes={COMMIT_TYPES}
        getStatusBadge={gitStatusBadge}
        getErrorMessage={getErrorMessage}
        onOpenDiff={(path, targetProjectId) => {
          openDiffSurface(path, targetProjectId);
        }}
        onOpenStudio={openPilotSurface}
      />
    );
  }

  sdk.ui.registerSlot({
    id: 'git-changes',
    slot: 'ide-sidebar',
    title: 'Source Control',
    label: 'Git',
    icon: 'git-branch',
    order: 30,
    keepAlive: true,
    projectScoped: true,
    render: ReleaseSidebarSlot,
  });

  sdk.ui.registerSlot({
    id: 'release-status',
    slot: 'status-bar',
    title: 'Git Release Pilot',
    order: 35,
    render: ReleaseStatusSlot,
  });

  sdk.ui.registerSurface({
    id: 'release-pilot',
    title: 'Git Release Pilot',
    singleton: true,
    hostGroup: 'ide-main',
    render: ReleasePilotSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-pilot',
    title: 'Git Release Pilot: Open Commit & Release Studio',
    run: () => openPilotSurface(),
  });

  sdk.ui.registerCommand({
    id: 'open-diff',
    title: 'Git Release Pilot: Open File Diff',
    run: (args?: unknown) => {
      const { path, projectId: targetProjectId } = parseOpenDiffArgs(args);
      return openDiffSurface(path, targetProjectId);
    },
  });

  return disposeAll;
}

export function deactivate(): void {
  activeCleanup?.();
  activeCleanup = null;
}
