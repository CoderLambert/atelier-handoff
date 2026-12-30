/**
 * @file Git Release Pilot 工作台左侧栏（ide-sidebar）紧凑变更与快捷提交视图。
 * @implementation 面向 200-380px 窄侧栏的 Operate 模式布局：展示分支与脏文件计数、可勾选变更列表（点击直达 ide-main Diff 视图）以及底部快捷 Conventional Commit 表单；按 projectId 隔离并分离 overview/project 代次，杜绝并发刷新锁死提交态。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, GitBranch, RefreshCw, Rocket } from 'lucide-react';
import type {
  AtelierHostButtonProps,
  AtelierHostCheckboxProps,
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
import { HostTooltip } from './host-tooltip';

export interface GitSidebarSlotProps {
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly Checkbox: ComponentType<AtelierHostCheckboxProps>;
  readonly commitTypes: ReadonlyArray<{
    readonly key: CommitTypeKey;
    readonly label: string;
    readonly desc: string;
  }>;
  readonly getStatusBadge: (file: GitFileStatus) => GitStatusBadgeInfo;
  readonly getErrorMessage: (err: unknown) => string;
  readonly onOpenDiff: (path?: string, projectId?: string | null) => void;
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
  Checkbox,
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

  const overviewGenRef = useRef(0);
  const projectGenRef = useRef(0);
  const initializedSelectionRef = useRef(false);

  const loadOverview = useCallback(async () => {
    const gen = ++overviewGenRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await sdk.worker.call<GitOverviewResult>('git.overview', { limit: 15 });
      if (overviewGenRef.current !== gen) return;
      const nextFiles = Array.isArray(res?.files) ? res.files : [];
      setBranch(res?.branch || 'HEAD');
      setFiles(nextFiles);
      setSelectedPaths((prev) => {
        const valid = new Set(nextFiles.map((f) => f.path));
        if (!initializedSelectionRef.current) {
          initializedSelectionRef.current = true;
          return valid;
        }
        const next = new Set<string>();
        for (const p of prev) {
          if (valid.has(p)) next.add(p);
        }
        return next;
      });
    } catch (err) {
      if (overviewGenRef.current !== gen) return;
      setError(getErrorMessage(err));
    } finally {
      if (overviewGenRef.current === gen) {
        setLoading(false);
      }
    }
  }, [sdk, getErrorMessage]);

  useEffect(() => {
    projectGenRef.current += 1;
    overviewGenRef.current += 1;
    initializedSelectionRef.current = false;
    setBranch('HEAD');
    setFiles([]);
    setSelectedPaths(new Set());
    setError('');
    setCommitSubject('');
    setCommitting(false);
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
      projectGenRef.current += 1;
      overviewGenRef.current += 1;
      unsubEvent?.();
    };
  }, [projectId, sdk, loadOverview]);

  const togglePath = (filePath: string) => {
    initializedSelectionRef.current = true;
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
    const projectGen = projectGenRef.current;
    setCommitting(true);
    setError('');
    try {
      const paths = [...selectedPaths];
      const res = await sdk.worker.call<StageAndCommitResult>('git.stageAndCommit', {
        paths,
        message: formattedMessage,
      });
      if (projectGenRef.current !== projectGen) return;
      const shortOid = String(res?.oid || '').slice(0, 7);
      sdk.ui.toast({
        message: shortOid
          ? `Committed ${shortOid}: ${formattedMessage}`
          : `Committed: ${formattedMessage}`,
        tone: 'success',
        durationMs: 2600,
      });
      setCommitSubject('');
      initializedSelectionRef.current = false;
      void loadOverview();
    } catch (err) {
      if (projectGenRef.current !== projectGen) return;
      const msg = getErrorMessage(err);
      setError(msg);
      sdk.ui.toast({
        message: 'Commit failed',
        detail: msg,
        tone: 'error',
        durationMs: 3200,
      });
    } finally {
      if (projectGenRef.current === projectGen) {
        setCommitting(false);
      }
    }
  };

  return (
    <div data-plugin-id={pluginId} className="grp-sidebar-root">
      <div className="grp-sidebar-header">
        <HostTooltip content={`Branch: ${branch}`}>
          <div className="grp-sidebar-branch">
            <GitBranch size={12} aria-hidden="true" />
            <span className="grp-sidebar-branch-name">{branch}</span>
            <span className="grp-pill grp-pill-warning">{files.length}</span>
          </div>
        </HostTooltip>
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
            onClick={() => {
              initializedSelectionRef.current = true;
              setSelectedPaths(new Set(files.map((f) => f.path)));
            }}
            disabled={files.length === 0}
          >
            All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              initializedSelectionRef.current = true;
              setSelectedPaths(new Set());
            }}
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
              <div key={file.path} className="grp-row grp-sidebar-row">
                <Checkbox
                  className="grp-checkbox"
                  checked={checked}
                  onCheckedChange={() => togglePath(file.path)}
                  aria-label={`Select ${file.path} for commit`}
                />
                <HostTooltip content={`${file.path} (${badge.label}) — click to view diff`}>
                  <button
                    type="button"
                    className="grp-sidebar-file-btn"
                    onClick={() => onOpenDiff(file.path, projectId)}
                  >
                    <span className={`grp-pill ${badge.toneClass}`}>{badge.code}</span>
                    <span className="grp-sidebar-file-meta">
                      <span className="grp-row-path">{name}</span>
                      {dir && <span className="grp-sidebar-file-dir">{dir}</span>}
                    </span>
                  </button>
                </HostTooltip>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={(e) => void handleQuickCommit(e)} className="grp-sidebar-composer">
        <div className="grp-type-group">
          {commitTypes.map((t) => (
            <HostTooltip key={t.key} content={t.desc}>
              <button
                type="button"
                className="grp-chip-btn grp-chip-btn--compact"
                data-active={commitType === t.key}
                onClick={() => setCommitType(t.key)}
              >
                {t.label}
              </button>
            </HostTooltip>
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
