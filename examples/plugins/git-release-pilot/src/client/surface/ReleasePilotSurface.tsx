/**
 * @file examples/plugins/git-release-pilot/src/client/surface/ReleasePilotSurface.tsx
 * @implementation Git Release Pilot 主工作区容器：协调状态拉取、Diff 跳转与双标签页切换。
 * @updated 2026-12-29T22:26:00-08:00
 */

import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Tag,
} from 'lucide-react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostDiffBlockProps,
  AtelierHostCheckboxProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { parseOpenDiffArgs, type PendingDiffStore } from '../diff-request-store';
import { copyText, getErrorMessage, PLUGIN_ID } from '../format';
import type {
  ActiveTab,
  ChangelogPreviewResult,
  CommitTypeKey,
  GitFileDiffResult,
  GitFileStatus,
  GitOverviewResult,
  StageAndCommitResult,
  WriteChangelogResult,
} from '../types';
import { CommitComposerTab } from './CommitComposerTab';
import { ReleaseNotesTab } from './ReleaseNotesTab';

export interface ReleasePilotSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly pendingDiffStore: PendingDiffStore;
  readonly DiffBlock: ComponentType<AtelierHostDiffBlockProps>;
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Badge: ComponentType<AtelierHostBadgeProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly Checkbox: ComponentType<AtelierHostCheckboxProps>;
}

export function ReleasePilotSurface({
  refreshSeq,
  projectId,
  params,
  sdk,
  pendingDiffStore,
  DiffBlock,
  Button,
  Badge,
  Input,
  Checkbox,
}: ReleasePilotSurfaceProps) {
  const initialDiffPath = useMemo(() => {
    const fromParams = parseOpenDiffArgs(params).path;
    if (fromParams) return fromParams;
    return pendingDiffStore.getLatest(projectId)?.path ?? '';
  }, [params, pendingDiffStore, projectId]);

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
  }, [pendingDiffStore, projectId]);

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
  }, [params, pendingDiffStore, projectId]);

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
  }, [sdk.worker]);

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
  }, [activeTab, activeFilePath, refreshSeq, localRefresh, projectId, sdk.worker]);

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
  }, [releaseVersion, commitLimit, sdk.worker]);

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
        <CommitComposerTab
          Button={Button}
          Input={Input}
          Checkbox={Checkbox}
          DiffBlock={DiffBlock}
          files={files}
          selectedPaths={selectedPaths}
          activeFilePath={activeFilePath}
          loadingOverview={loadingOverview}
          diffText={diffText}
          loadingDiff={loadingDiff}
          commitType={commitType}
          commitScope={commitScope}
          commitSubject={commitSubject}
          committing={committing}
          formattedCommitMessage={formattedCommitMessage}
          setActiveFilePath={setActiveFilePath}
          toggleFileSelection={toggleFileSelection}
          selectAllFiles={selectAllFiles}
          selectNoFiles={selectNoFiles}
          setCommitType={setCommitType}
          setCommitScope={setCommitScope}
          setCommitSubject={setCommitSubject}
          handleStageAndCommit={handleStageAndCommit}
        />
      ) : (
        <ReleaseNotesTab
          Badge={Badge}
          Button={Button}
          Input={Input}
          releaseVersion={releaseVersion}
          commitLimit={commitLimit}
          changelogMarkdown={changelogMarkdown}
          changelogTotal={changelogTotal}
          groupBadges={groupBadges}
          loadingChangelog={loadingChangelog}
          copiedMarkdown={copiedMarkdown}
          writingChangelog={writingChangelog}
          setReleaseVersion={setReleaseVersion}
          setCommitLimit={setCommitLimit}
          handleCopyChangelog={handleCopyChangelog}
          handleWriteChangelog={handleWriteChangelog}
        />
      )}
    </div>
  );
}
