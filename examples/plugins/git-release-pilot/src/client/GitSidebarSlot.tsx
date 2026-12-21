/**
 * @file Git Release Pilot 工作台左侧栏（ide-sidebar）紧凑变更与快捷提交视图。
 * @implementation 面向 200-380px 窄侧栏的 Operate 模式布局：展示分支与脏文件计数、可勾选变更列表（点击直达 ide-main Diff 视图）以及底部快捷 Conventional Commit 表单；按 projectId 隔离并防并发请求串台。
 * @updated 2026-12-20T21:18:00-08:00
 */
import type { ComponentType, FormEvent, KeyboardEvent, MouseEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, GitBranch, RefreshCw, Rocket } from 'lucide-react';
import type {
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
} from '@atelier/plugin-sdk';
import type {
  CommitTypeKey,
  GitFileStatus,
  GitOverviewResult,
  GitStatusBadgeInfo,
  StageAndCommitResult,
} from './types';

export interface GitSidebarSlotProps {
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly commitTypes: ReadonlyArray<{
    readonly key: CommitTypeKey;
    readonly label: string;
    readonly desc: string;
  }>;
  readonly getStatusBadge: (file: GitFileStatus) => GitStatusBadgeInfo;
  readonly getErrorMessage: (err: unknown) => string;
  readonly onOpenDiff: (path?: string) => void;
  readonly onOpenStudio: () => void;
}

function splitDisplayPath(filePath: string): { readonly name: string; readonly dir: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx < 0) return { name: filePath, dir: '' };
  return { name: filePath.slice(idx + 1), dir: filePath.slice(0, idx) };
}

export function GitSidebarSlot({
  pluginId,
  projectId,
  sdk,
  Button,
  Input,
  commitTypes,
  getStatusBadge,
  getErrorMessage,
  onOpenDiff,
  onOpenStudio,
}: GitSidebarSlotProps) {
  const [branch, setBranch] = useState('HEAD');
  const [files, setFiles] = useState<GitFileStatus[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [commitType, setCommitType] = useState<CommitTypeKey>('feat');
  const [commitSubject, setCommitSubject] = useState('');
  const [committing, setCommitting] = useState(false);
  const reqGenRef = useRef(0);

  const loadOverview = useCallback(async () => {
    const gen = ++reqGenRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await sdk.worker.call<GitOverviewResult>('git.overview', { limit: 15 });
      if (reqGenRef.current !== gen) return;
      const nextFiles = Array.isArray(res?.files) ? res.files : [];
      setBranch(res?.branch || 'HEAD');
      setFiles(nextFiles);
      setSelectedPaths((prev) => {
        const valid = new Set(nextFiles.map((f) => f.path));
        if (prev.size === 0) return valid;
        const next = new Set<string>();
        for (const p of prev) {
          if (valid.has(p)) next.add(p);
        }
        return next;
      });
    } catch (err) {
      if (reqGenRef.current !== gen) return;
      setError(getErrorMessage(err));
    } finally {
      if (reqGenRef.current === gen) {
        setLoading(false);
      }
    }
  }, [sdk, getErrorMessage]);

  useEffect(() => {
    reqGenRef.current += 1;
    setBranch('HEAD');
    setFiles([]);
    setSelectedPaths(new Set());
    setError('');
    setCommitSubject('');
    void loadOverview();

    let alive = true;
    let unsubEvent: (() => void) | null = null;
    void sdk.worker
      .onEvent((evt) => {
        if (!alive) return;
        if (evt?.event === 'git.committed' || evt?.event === 'changelog.written') {
          void loadOverview();
        }
      })
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      reqGenRef.current += 1;
      unsubEvent?.();
    };
  }, [projectId, sdk, loadOverview]);

  const togglePath = (filePath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const formattedMessage = useMemo(() => {
    const subject = commitSubject.trim();
    return subject ? `${commitType}: ${subject}` : '';
  }, [commitType, commitSubject]);

  const handleQuickCommit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!formattedMessage) {
      sdk.ui.toast({
        message: 'Enter a commit subject before committing.',
        tone: 'warning',
        durationMs: 2200,
      });
      return;
    }
    const gen = reqGenRef.current;
    setCommitting(true);
    setError('');
    try {
      const paths = [...selectedPaths];
      const res = await sdk.worker.call<StageAndCommitResult>('git.stageAndCommit', {
        paths,
        message: formattedMessage,
      });
      if (reqGenRef.current !== gen) return;
      const shortOid = String(res?.oid || '').slice(0, 7);
      sdk.ui.toast({
        message: shortOid
          ? `Committed ${shortOid}: ${formattedMessage}`
          : `Committed: ${formattedMessage}`,
        tone: 'success',
        durationMs: 2600,
      });
      setCommitSubject('');
      void loadOverview();
    } catch (err) {
      if (reqGenRef.current !== gen) return;
      const msg = getErrorMessage(err);
      setError(msg);
      sdk.ui.toast({
        message: 'Commit failed',
        detail: msg,
        tone: 'error',
        durationMs: 3200,
      });
    } finally {
      if (reqGenRef.current === gen) {
        setCommitting(false);
      }
    }
  };

  const handleRowKeyDown = (e: KeyboardEvent<HTMLDivElement>, filePath: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenDiff(filePath);
    }
  };

  const handleCheckboxClick = (e: MouseEvent<HTMLInputElement>) => {
    e.stopPropagation();
  };

  return (
    <div data-plugin-id={pluginId} className="grp-sidebar-root">
      <div className="grp-sidebar-header">
        <div className="grp-sidebar-branch" title={`Branch: ${branch}`}>
          <GitBranch size={12} aria-hidden="true" />
          <span className="grp-sidebar-branch-name">{branch}</span>
          <span className="grp-pill grp-pill-warning">{files.length}</span>
        </div>
        <div className="grp-sidebar-actions">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => void loadOverview()}
            title="Refresh Git status"
            aria-label="Refresh Git status"
          >
            <RefreshCw size={12} className={loading ? 'grp-spin' : undefined} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onOpenStudio}
            title="Open Git Release Pilot Studio"
            aria-label="Open Git Release Pilot Studio"
          >
            <Rocket size={12} aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="grp-sidebar-subbar">
        <span className="grp-sidebar-count">
          {selectedPaths.size}/{files.length} selected
        </span>
        <div className="grp-files-actions">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSelectedPaths(new Set(files.map((f) => f.path)))}
            disabled={files.length === 0}
          >
            All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSelectedPaths(new Set())}
            disabled={selectedPaths.size === 0}
          >
            None
          </Button>
        </div>
      </div>

      {error && (
        <div className="grp-error grp-sidebar-error" role="alert">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grp-sidebar-list">
        {files.length === 0 ? (
          <div className="grp-empty-tree">
            {!loading && <CheckCircle2 size={13} className="grp-empty-icon" aria-hidden="true" />}
            <span>{loading ? 'Loading Git status...' : 'Working tree clean.'}</span>
          </div>
        ) : (
          files.map((file) => {
            const badge = getStatusBadge(file);
            const checked = selectedPaths.has(file.path);
            const { name, dir } = splitDisplayPath(file.path);
            return (
              <div
                key={file.path}
                className="grp-row grp-sidebar-row"
                role="button"
                tabIndex={0}
                onClick={() => onOpenDiff(file.path)}
                onKeyDown={(e) => handleRowKeyDown(e, file.path)}
                title={`${file.path} (${badge.label}) — click to view diff`}
              >
                <input
                  type="checkbox"
                  className="grp-checkbox"
                  checked={checked}
                  onClick={handleCheckboxClick}
                  onChange={() => togglePath(file.path)}
                  aria-label={`Select ${file.path} for commit`}
                />
                <span className={`grp-pill ${badge.toneClass}`}>{badge.code}</span>
                <span className="grp-sidebar-file-meta">
                  <span className="grp-row-path">{name}</span>
                  {dir && <span className="grp-sidebar-file-dir">{dir}</span>}
                </span>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={(e) => void handleQuickCommit(e)} className="grp-sidebar-composer">
        <div className="grp-type-group">
          {commitTypes.map((t) => (
            <button
              key={t.key}
              type="button"
              className="grp-chip-btn grp-chip-btn--compact"
              data-active={commitType === t.key}
              onClick={() => setCommitType(t.key)}
              title={t.desc}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Input
          type="text"
          className="grp-sidebar-subject"
          value={commitSubject}
          onChange={(e) => setCommitSubject(e.target.value)}
          placeholder="Commit message..."
          aria-label="Quick commit subject"
        />
        <Button
          type="submit"
          variant="default"
          size="xs"
          className="grp-sidebar-submit"
          disabled={committing || !commitSubject.trim()}
        >
          <Rocket size={12} aria-hidden="true" />
          <span>
            {committing
              ? 'Committing...'
              : selectedPaths.size > 0
                ? `Commit (${selectedPaths.size})`
                : 'Commit'}
          </span>
        </Button>
      </form>
    </div>
  );
}
