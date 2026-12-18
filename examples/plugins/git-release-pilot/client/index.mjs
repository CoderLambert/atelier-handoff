/**
 * Git Release Pilot — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Uses bare `import React from 'react'` resolved to Atelier's single React instance
 * via the host importmap, scoped CSS under `[data-plugin-id="community.git-release-pilot"]`,
 * and `sdk.ui.components.DiffBlock` for native diff rendering.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.git-release-pilot';
const STYLE_ID = 'grp-pilot-scoped-styles';

const COMMIT_TYPES = [
  { key: 'feat', label: 'feat', desc: 'New feature' },
  { key: 'fix', label: 'fix', desc: 'Bug fix' },
  { key: 'refactor', label: 'refactor', desc: 'Code refactoring' },
  { key: 'docs', label: 'docs', desc: 'Documentation' },
  { key: 'chore', label: 'chore', desc: 'Maintenance / chores' },
];

const COMMIT_LIMIT_OPTIONS = [10, 20, 30];

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --grp-radius: var(--radius-sm, 6px);
  --grp-hover: var(--ui-accent, #e9ebef);
  --grp-active: var(--ui-selected, #e2e4ea);
  --grp-border: var(--ui-border, #e4e5e9));
  --grp-muted: var(--ui-muted-foreground, #595d66);
  --grp-surface: var(--ui-muted, #eceef3));
  color: var(--ui-foreground, #141518);
    font-family: var(--font-body, system-ui, sans-serif);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--grp-radius);
  padding: 3px 8px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, opacity 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn:hover:not(:disabled) {
  background: var(--grp-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn[data-active="true"] {
  background: var(--grp-active);
  border-color: color-mix(in srgb, var(--ui-primary, #18181b) 35%, transparent);
  color: var(--ui-foreground, #141518);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn-outline {
  border-color: var(--grp-border);
  background: var(--ui-background, #f4f5f8);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn-primary {
  background: var(--ui-primary, #18181b);
  border-color: var(--ui-primary, #18181b);
  color: var(--ui-primary-foreground, #ffffff);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ui-primary, #18181b) 88%, black);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--grp-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-icon-btn:hover {
  background: var(--grp-hover);
  color: var(--ui-foreground, #141518);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-input {
  min-width: 0;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--grp-radius);
  border: 1px solid var(--grp-border);
  background: var(--ui-background, #f4f5f8);
  color: inherit;
  font-size: 12px;
  outline: none;
  transition: border-color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-input:focus {
  border-color: var(--ui-primary, #18181b);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--grp-surface);
  border: 1px solid var(--grp-border);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-row:hover {
  background: var(--grp-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-row[data-active="true"] {
  background: var(--grp-active);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0 6px;
  min-width: 18px;
  height: 16px;
  font-size: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-weight: 600;
  flex-shrink: 0;
}
[data-plugin-id="${PLUGIN_ID}"] .grp-card {
  border: 1px solid var(--grp-border);
  border-radius: 8px;
  background: var(--ui-background, #f4f5f8);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-pre {
  margin: 0;
  padding: 12px 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-y: auto;
  max-height: 36vh;
  background: var(--grp-surface);
  border-radius: 7px;
  border: 1px solid var(--grp-border);
}
[data-plugin-id="${PLUGIN_ID}"] .grp-checkbox {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--ui-primary, #18181b);
  cursor: pointer;
  flex-shrink: 0;
}
`;

function injectStyles() {
  if (typeof document === 'undefined') return () => {};
  let styleEl = document.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = SCOPED_CSS;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.getElementById(STYLE_ID);
    if (existing) existing.remove();
  };
}

function Icon({ name, size = 13, color }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color || 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'inline-block' },
    'aria-hidden': true,
  };
  switch (name) {
    case 'git-branch':
      return h(
        'svg',
        common,
        h('line', { x1: 6, y1: 3, x2: 6, y2: 15 }),
        h('circle', { cx: 18, cy: 6, r: 3 }),
        h('circle', { cx: 6, cy: 18, r: 3 }),
        h('path', { d: 'M18 9a9 9 0 0 1-9 9' }),
      );
    case 'git-commit':
      return h(
        'svg',
        common,
        h('circle', { cx: 12, cy: 12, r: 3.5 }),
        h('line', { x1: 3, y1: 12, x2: 8.5, y2: 12 }),
        h('line', { x1: 15.5, y1: 12, x2: 21, y2: 12 }),
      );
    case 'git-diff':
      return h(
        'svg',
        common,
        h('path', { d: 'M12 3v14' }),
        h('path', { d: 'M5 10h14' }),
        h('path', { d: 'M5 20h14' }),
      );
    case 'file-text':
      return h(
        'svg',
        common,
        h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
        h('polyline', { points: '14 2 14 8 20 8' }),
        h('line', { x1: 16, y1: 13, x2: 8, y2: 13 }),
        h('line', { x1: 16, y1: 17, x2: 8, y2: 17 }),
      );
    case 'tag':
      return h(
        'svg',
        common,
        h('path', { d: 'M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z' }),
        h('line', { x1: 7, y1: 7, x2: 7.01, y2: 7 }),
      );
    case 'refresh':
      return h(
        'svg',
        common,
        h('polyline', { points: '23 4 23 10 17 10' }),
        h('path', { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' }),
      );
    case 'copy':
      return h(
        'svg',
        common,
        h('rect', { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
        h('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }),
      );
    case 'check':
      return h('svg', common, h('polyline', { points: '20 6 9 17 4 12' }));
    case 'save':
      return h(
        'svg',
        common,
        h('path', { d: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z' }),
        h('polyline', { points: '17 21 17 13 7 13 7 21' }),
        h('polyline', { points: '7 3 7 8 15 8' }),
      );
    default:
      return null;
  }
}

function gitStatusBadge(file) {
  const idx = String(file?.indexStatus || '').trim();
  const wt = String(file?.workingTreeStatus || '').trim();
  if (idx === '?' || wt === '?') return { code: 'U', label: 'Untracked', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.14)' };
  if (idx === 'D' || wt === 'D') return { code: 'D', label: 'Deleted', color: '#dc2626', bg: 'rgba(220, 38, 38, 0.14)' };
  if (idx === 'A' || wt === 'A') return { code: 'A', label: 'Added', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.14)' };
  if (idx === 'R' || wt === 'R') return { code: 'R', label: 'Renamed', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' };
  return { code: 'M', label: 'Modified', color: '#d97706', bg: 'rgba(217, 119, 6, 0.14)' };
}

function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}

let cleanupStyles = null;

export function activate(sdk) {
  cleanupStyles = injectStyles();
  const { DiffBlock } = sdk.ui.components;

  const openPilotSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'release-pilot',
      resourceKey: 'release-pilot',
      title: 'Git Release Pilot',
    });
  };

  /* ── 1. Status Bar Slot ── */
  function ReleaseStatusSlot({ projectId }) {
    const [branch, setBranch] = useState('HEAD');
    const [dirtyCount, setDirtyCount] = useState(0);
    const [offline, setOffline] = useState(false);

    useEffect(() => {
      let alive = true;
      const refresh = async () => {
        try {
          const overview = await sdk.worker.call('git.overview', { limit: 1 });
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

      let unsubEvent = null;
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

    return h(
      'button',
      {
        type: 'button',
        className: 'grp-btn',
        onClick: openPilotSurface,
        title: 'Open Git Release Pilot (Commit Composer & Release Notes)',
        style: { padding: '2px 6px' },
      },
      h(Icon, { name: 'git-branch', size: 12 }),
      h(
        'span',
        { style: { fontFamily: 'ui-monospace, monospace', fontWeight: 500 } },
        offline ? 'Release · offline' : `Release · ${branch} · ${dirtyCount}`,
      ),
      !offline
        ? h('span', {
            style: {
              width: '6px',
              height: '6px',
              borderRadius: '999px',
              background: dirtyCount > 0 ? '#d97706' : '#16a34a',
              flexShrink: 0,
            },
          })
        : null,
    );
  }

  /* ── 2. Main Surface: Commit Composer + Release Notes Studio ── */
  function ReleasePilotSurface({ refreshSeq, projectId }) {
    const [activeTab, setActiveTab] = useState('composer');
    const [branch, setBranch] = useState('HEAD');
    const [files, setFiles] = useState([]);
    const [selectedPaths, setSelectedPaths] = useState(() => new Set());
    const [activeFilePath, setActiveFilePath] = useState('');
    const [diffText, setDiffText] = useState('');
    const [loadingOverview, setLoadingOverview] = useState(false);
    const [loadingDiff, setLoadingDiff] = useState(false);
    const [error, setError] = useState('');
    const [localRefresh, setLocalRefresh] = useState(0);

    // Commit Composer state
    const [commitType, setCommitType] = useState('feat');
    const [commitScope, setCommitScope] = useState('');
    const [commitSubject, setCommitSubject] = useState('');
    const [committing, setCommitting] = useState(false);

    // Release Notes state
    const [releaseVersion, setReleaseVersion] = useState('Unreleased');
    const [commitLimit, setCommitLimit] = useState(20);
    const [changelogMarkdown, setChangelogMarkdown] = useState('');
    const [changelogCounts, setChangelogCounts] = useState({});
    const [changelogTotal, setChangelogTotal] = useState(0);
    const [loadingChangelog, setLoadingChangelog] = useState(false);
    const [writingChangelog, setWritingChangelog] = useState(false);
    const [copiedMarkdown, setCopiedMarkdown] = useState(false);

    const loadOverview = useCallback(async () => {
      setLoadingOverview(true);
      setError('');
      try {
        const res = await sdk.worker.call('git.overview', { limit: 30 });
        const nextFiles = Array.isArray(res?.files) ? res.files : [];
        setBranch(res?.branch || 'HEAD');
        setFiles(nextFiles);

        // Preserve valid checked files; on initial load default-select all changed files
        setSelectedPaths((prev) => {
          const validPaths = new Set(nextFiles.map((f) => f.path));
          if (prev.size === 0) return validPaths;
          const next = new Set();
          for (const p of prev) {
            if (validPaths.has(p)) next.add(p);
          }
          return next;
        });

        setActiveFilePath((prev) => {
          if (prev && nextFiles.some((f) => f.path === prev)) return prev;
          return nextFiles[0]?.path || '';
        });
      } catch (err) {
        setError(String(err?.message || err));
      } finally {
        setLoadingOverview(false);
      }
    }, []);

    useEffect(() => {
      void loadOverview();
    }, [loadOverview, refreshSeq, localRefresh, projectId]);

    useEffect(() => {
      if (activeTab !== 'composer') return;
      let alive = true;
      setLoadingDiff(true);
      void sdk.worker
        .call('git.fileDiff', activeFilePath ? { path: activeFilePath } : {})
        .then((res) => {
          if (alive) setDiffText(String(res?.diff ?? ''));
        })
        .catch((err) => {
          if (alive) setError(String(err?.message || err));
        })
        .finally(() => {
          if (alive) setLoadingDiff(false);
        });
      return () => {
        alive = false;
      };
    }, [activeTab, activeFilePath, refreshSeq, localRefresh, projectId]);

    const loadChangelogPreview = useCallback(async () => {
      setLoadingChangelog(true);
      setError('');
      try {
        const res = await sdk.worker.call('release.previewChangelog', {
          version: releaseVersion,
          limit: commitLimit,
        });
        setChangelogMarkdown(String(res?.markdown ?? ''));
        setChangelogCounts(res?.groupCounts && typeof res.groupCounts === 'object' ? res.groupCounts : {});
        setChangelogTotal(Number(res?.totalCommits || 0));
      } catch (err) {
        setError(String(err?.message || err));
      } finally {
        setLoadingChangelog(false);
      }
    }, [releaseVersion, commitLimit]);

    useEffect(() => {
      if (activeTab !== 'release') return;
      void loadChangelogPreview();
    }, [activeTab, loadChangelogPreview, refreshSeq, localRefresh, projectId]);

    const toggleFileSelection = (filePath) => {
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

    const handleStageAndCommit = async (e) => {
      if (e) e.preventDefault();
      if (!formattedCommitMessage) {
        sdk.ui.toast({
          message: 'Enter a commit subject before committing.',
          tone: 'warning',
          durationMs: 2200,
        });
        return;
      }
      setCommitting(true);
      setError('');
      try {
        const paths = [...selectedPaths];
        const res = await sdk.worker.call('git.stageAndCommit', {
          paths,
          message: formattedCommitMessage,
        });
        const shortOid = String(res?.oid || '').slice(0, 7);
        sdk.ui.toast({
          message: shortOid ? `Committed ${shortOid}: ${formattedCommitMessage}` : `Committed: ${formattedCommitMessage}`,
          tone: 'success',
          durationMs: 2800,
        });
        setCommitSubject('');
        setCommitScope('');
        setLocalRefresh((n) => n + 1);
      } catch (err) {
        const msg = String(err?.message || err);
        setError(msg);
        sdk.ui.toast({
          message: 'Commit failed',
          detail: msg,
          tone: 'error',
          durationMs: 3600,
        });
      } finally {
        setCommitting(false);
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
          setTimeout(() => setCopiedMarkdown(false), 1600);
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
      setWritingChangelog(true);
      setError('');
      try {
        const res = await sdk.worker.call('release.writeChangelog', {
          version: releaseVersion,
          limit: commitLimit,
          markdown: changelogMarkdown,
        });
        sdk.ui.toast({
          message: res?.created
            ? `Created CHANGELOG.md (${res.version})`
            : `Updated CHANGELOG.md (${res?.version || releaseVersion})`,
          tone: 'success',
          durationMs: 2600,
        });
        setLocalRefresh((n) => n + 1);
      } catch (err) {
        const msg = String(err?.message || err);
        setError(msg);
        sdk.ui.toast({
          message: 'Failed to write CHANGELOG.md',
          detail: msg,
          tone: 'error',
          durationMs: 3600,
        });
      } finally {
        setWritingChangelog(false);
      }
    };

    const groupBadges = useMemo(() => {
      return Object.entries(changelogCounts).filter(([, count]) => Number(count) > 0);
    }, [changelogCounts]);

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
      /* Top Header & Tab Switcher */
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            { className: 'grp-tabs' },
            h(
              'button',
              {
                type: 'button',
                className: 'grp-btn',
                'data-active': activeTab === 'composer',
                onClick: () => setActiveTab('composer'),
              },
              h(Icon, { name: 'git-commit', size: 12 }),
              'Commit Composer',
              files.length > 0
                ? h(
                    'span',
                    {
                      className: 'grp-pill',
                      style: { background: 'rgba(217, 119, 6, 0.16)', color: '#d97706' },
                    },
                    String(files.length),
                  )
                : null,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'grp-btn',
                'data-active': activeTab === 'release',
                onClick: () => setActiveTab('release'),
              },
              h(Icon, { name: 'tag', size: 12 }),
              'Release Notes',
            ),
          ),
          h(
            'span',
            {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11px',
                color: 'var(--grp-muted)',
                fontFamily: 'ui-monospace, monospace',
              },
            },
            h(Icon, { name: 'git-branch', size: 12 }),
            branch,
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'grp-icon-btn',
            onClick: () => setLocalRefresh((n) => n + 1),
            title: 'Refresh Git state',
          },
          h(Icon, { name: 'refresh', size: 13 }),
        ),
      ),

      error
        ? h(
            'div',
            {
              style: {
                fontSize: '12px',
                color: 'var(--ui-destructive, #b91c1c)',
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid color-mix(in srgb, var(--ui-destructive, #b91c1c) 35%, transparent)',
                background: 'color-mix(in srgb, var(--ui-destructive, #b91c1c) 8%, transparent)',
              },
            },
            error,
          )
        : null,

      /* ── TAB 1: COMMIT COMPOSER ── */
      activeTab === 'composer'
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
            /* Split pane: Changed Files (left) + Live DiffBlock (right) */
            h(
              'div',
              { style: { display: 'flex', gap: '10px', minHeight: 0, alignItems: 'flex-start' } },
              /* Left Changed Files Pane */
              h(
                'div',
                {
                  className: 'grp-card',
                  style: {
                    width: '240px',
                    flexShrink: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  },
                },
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '4px',
                      padding: '6px 8px',
                      borderBottom: '1px solid var(--grp-border)',
                      background: 'var(--grp-surface)',
                    },
                  },
                  h(
                    'span',
                    { style: { fontSize: '11px', fontWeight: 600, color: 'var(--grp-muted)' } },
                    `${selectedPaths.size}/${files.length} selected`,
                  ),
                  h(
                    'div',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'grp-btn',
                        style: { padding: '1px 5px', fontSize: '10.5px' },
                        onClick: selectAllFiles,
                        disabled: files.length === 0,
                      },
                      'All',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'grp-btn',
                        style: { padding: '1px 5px', fontSize: '10.5px' },
                        onClick: selectNoFiles,
                        disabled: selectedPaths.size === 0,
                      },
                      'None',
                    ),
                  ),
                ),
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '1px',
                      padding: '4px',
                      maxHeight: '28vh',
                      overflowY: 'auto',
                    },
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'grp-row',
                      'data-active': activeFilePath === '',
                      onClick: () => setActiveFilePath(''),
                    },
                    h(Icon, { name: 'git-diff', size: 12, color: 'var(--grp-muted)' }),
                    h('span', { style: { flex: 1 } }, 'All Changes'),
                    h(
                      'span',
                      { className: 'grp-pill', style: { background: 'var(--grp-hover)', color: 'var(--grp-muted)' } },
                      String(files.length),
                    ),
                  ),
                  files.length === 0
                    ? h(
                        'div',
                        { style: { fontSize: '11px', color: 'var(--grp-muted)', padding: '10px 6px' } },
                        loadingOverview ? 'Loading Git status...' : 'Working tree clean.',
                      )
                    : files.map((file) => {
                        const badge = gitStatusBadge(file);
                        const checked = selectedPaths.has(file.path);
                        return h(
                          'div',
                          {
                            key: file.path,
                            className: 'grp-row',
                            'data-active': activeFilePath === file.path,
                            role: 'button',
                            tabIndex: 0,
                            onClick: () => setActiveFilePath(file.path),
                            onKeyDown: (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveFilePath(file.path);
                              }
                            },
                            title: `${file.path} (${badge.label})`,
                          },
                          h('input', {
                            type: 'checkbox',
                            className: 'grp-checkbox',
                            checked,
                            onClick: (e) => e.stopPropagation(),
                            onChange: () => toggleFileSelection(file.path),
                            'aria-label': `Select ${file.path} for commit`,
                          }),
                          h(
                            'span',
                            { className: 'grp-pill', style: { color: badge.color, background: badge.bg } },
                            badge.code,
                          ),
                          h(
                            'span',
                            {
                              style: {
                                flex: 1,
                                minWidth: 0,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              },
                            },
                            file.path,
                          ),
                        );
                      }),
                ),
              ),
              /* Right Live DiffBlock Pane */
              h(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                h(DiffBlock, {
                  diff: diffText || '',
                  filePath: activeFilePath || 'All Working Tree Changes',
                  defaultMode: 'unified',
                  labels: {
                    empty: loadingDiff ? 'Loading diff...' : 'No diff output for this selection.',
                  },
                }),
              ),
            ),

            /* Bottom Conventional Commit Composer Bar */
            h(
              'form',
              {
                onSubmit: handleStageAndCommit,
                className: 'grp-card',
                style: {
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  background: 'var(--grp-surface)',
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } },
                  ...COMMIT_TYPES.map((t) =>
                    h(
                      'button',
                      {
                        key: t.key,
                        type: 'button',
                        className: 'grp-btn grp-btn-outline',
                        'data-active': commitType === t.key,
                        onClick: () => setCommitType(t.key),
                        title: t.desc,
                        style: { fontFamily: 'ui-monospace, monospace' },
                      },
                      t.label,
                    ),
                  ),
                ),
                formattedCommitMessage
                  ? h(
                      'span',
                      {
                        style: {
                          fontSize: '11px',
                          fontFamily: 'ui-monospace, monospace',
                          color: 'var(--grp-muted)',
                          maxWidth: '340px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        },
                        title: formattedCommitMessage,
                      },
                      formattedCommitMessage,
                    )
                  : null,
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                h('input', {
                  type: 'text',
                  className: 'grp-input',
                  value: commitScope,
                  onChange: (e) => setCommitScope(e.target.value),
                  placeholder: 'scope (optional)',
                  style: { width: '140px' },
                }),
                h('input', {
                  type: 'text',
                  className: 'grp-input',
                  value: commitSubject,
                  onChange: (e) => setCommitSubject(e.target.value),
                  placeholder: 'Commit subject (imperative summary)...',
                  style: { flex: 1, minWidth: '180px' },
                }),
                h(
                  'button',
                  {
                    type: 'submit',
                    className: 'grp-btn grp-btn-primary',
                    disabled: committing || !commitSubject.trim(),
                    style: { height: '28px', padding: '0 12px' },
                  },
                  h(Icon, { name: 'git-commit', size: 13 }),
                  committing
                    ? 'Committing...'
                    : selectedPaths.size > 0
                      ? `Stage (${selectedPaths.size}) & Commit`
                      : 'Stage & Commit',
                ),
              ),
            ),
          )
        : /* ── TAB 2: RELEASE NOTES ── */
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
            /* Controls Bar */
            h(
              'div',
              {
                className: 'grp-card',
                style: {
                  padding: '10px 12px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  background: 'var(--grp-surface)',
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                h(
                  'label',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--grp-muted)' } },
                  'Version',
                  h('input', {
                    type: 'text',
                    className: 'grp-input',
                    value: releaseVersion,
                    onChange: (e) => setReleaseVersion(e.target.value),
                    placeholder: 'Unreleased or v1.2.0',
                    style: { width: '145px', fontFamily: 'ui-monospace, monospace' },
                  }),
                ),
                h(
                  'div',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                  h('span', { style: { fontSize: '11.5px', color: 'var(--grp-muted)' } }, 'Commits:'),
                  ...COMMIT_LIMIT_OPTIONS.map((n) =>
                    h(
                      'button',
                      {
                        key: n,
                        type: 'button',
                        className: 'grp-btn grp-btn-outline',
                        'data-active': commitLimit === n,
                        onClick: () => setCommitLimit(n),
                      },
                      String(n),
                    ),
                  ),
                ),
              ),
              h(
                'div',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'grp-btn grp-btn-outline',
                    onClick: handleCopyChangelog,
                    disabled: !changelogMarkdown || loadingChangelog,
                    style: { height: '28px' },
                  },
                  h(Icon, { name: copiedMarkdown ? 'check' : 'copy', size: 12 }),
                  copiedMarkdown ? 'Copied' : 'Copy Markdown',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'grp-btn grp-btn-primary',
                    onClick: handleWriteChangelog,
                    disabled: writingChangelog || loadingChangelog || !changelogMarkdown,
                    style: { height: '28px', padding: '0 12px' },
                  },
                  h(Icon, { name: 'save', size: 12 }),
                  writingChangelog ? 'Writing...' : 'Write CHANGELOG.md',
                ),
              ),
            ),

            /* Commit Group Breakdown Bar */
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--grp-muted)' } },
              h(Icon, { name: 'file-text', size: 12 }),
              h('span', null, `${changelogTotal} commit(s) analyzed`),
              ...groupBadges.map(([groupKey, count]) =>
                h(
                  'span',
                  {
                    key: groupKey,
                    className: 'grp-pill',
                    style: { background: 'var(--grp-hover)', color: 'var(--ui-foreground, #141518)' },
                  },
                  `${groupKey}: ${count}`,
                ),
              ),
            ),

            /* Grouped Markdown Preview */
            h(
              'pre',
              { className: 'grp-pre' },
              loadingChangelog ? 'Generating Conventional Changelog preview...' : changelogMarkdown || 'No commits found.',
            ),
          ),
    );
  }

  sdk.ui.registerSlot({
    id: 'release-status',
    slot: 'status-bar',
    order: 35,
    render: ReleaseStatusSlot,
  });

  sdk.ui.registerSurface({
    id: 'release-pilot',
    title: 'Git Release Pilot',
    singleton: true,
    render: ReleasePilotSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-pilot',
    title: 'Git Release Pilot: Open Commit & Release Studio',
    run: () => openPilotSurface(),
  });
}

export function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
