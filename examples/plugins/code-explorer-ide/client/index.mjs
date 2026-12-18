/**
 * Code Explorer IDE — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Uses bare `import React from 'react'` resolved to the host's single React instance
 * via Atelier's static importmap + /api/plugins/runtime-shims/*.mjs.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.code-explorer-ide';
const STYLE_ID = 'ce-ide-scoped-styles';

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --ce-radius: 6px;
  --ce-hover: color-mix(in srgb, var(--foreground, #1f2937) 6%, transparent);
  --ce-active: color-mix(in srgb, var(--primary, #2f6f4e) 12%, transparent);
  --ce-border: var(--border, rgba(128, 128, 128, 0.22));
  --ce-muted: var(--muted-foreground, #6b7280);
  --ce-surface: var(--muted, rgba(128, 128, 128, 0.08));
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--ce-radius);
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-btn:hover {
  background: var(--ce-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-btn[data-active="true"] {
  background: var(--ce-active);
  border-color: color-mix(in srgb, var(--primary, #2f6f4e) 30%, transparent);
  color: var(--foreground, inherit);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-btn-outline {
  border-color: var(--ce-border);
  background: var(--background, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  background: transparent;
  color: var(--ce-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-icon-btn:hover {
  background: var(--ce-hover);
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-input {
  width: 100%;
  min-width: 0;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--ce-radius);
  border: 1px solid var(--ce-border);
  background: var(--background, transparent);
  color: inherit;
  font-size: 11px;
  outline: none;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-input:focus {
  border-color: var(--primary, #2f6f4e);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-row {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  min-width: 0;
  padding: 3px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-row:hover {
  background: var(--ce-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .ce-row[data-active="true"] {
  background: var(--ce-active);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-row-actions {
  opacity: 0;
  transition: opacity 100ms ease;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-row:hover .ce-row-actions,
[data-plugin-id="${PLUGIN_ID}"] .ce-row:focus-within .ce-row-actions {
  opacity: 1;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0 5px;
  min-width: 16px;
  height: 16px;
  font-size: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-weight: 600;
  flex-shrink: 0;
}
[data-plugin-id="${PLUGIN_ID}"] .ce-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--ce-surface);
  border: 1px solid var(--ce-border);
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
    case 'folder':
      return h('svg', common, h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z' }));
    case 'folder-open':
      return h(
        'svg',
        common,
        h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3V7z' }),
        h('path', { d: 'M3 10h18l-1.6 8.2A2 2 0 0 1 17.4 20H6.6a2 2 0 0 1-2-1.8L3 10z' }),
      );
    case 'file':
      return h(
        'svg',
        common,
        h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
        h('polyline', { points: '14 2 14 8 20 8' }),
      );
    case 'chevron-right':
      return h('svg', common, h('polyline', { points: '9 18 15 12 9 6' }));
    case 'chevron-down':
      return h('svg', common, h('polyline', { points: '6 9 12 15 18 9' }));
    case 'git-branch':
      return h(
        'svg',
        common,
        h('line', { x1: 6, y1: 3, x2: 6, y2: 15 }),
        h('circle', { cx: 18, cy: 6, r: 3 }),
        h('circle', { cx: 6, cy: 18, r: 3 }),
        h('path', { d: 'M18 9a9 9 0 0 1-9 9' }),
      );
    case 'git-diff':
      return h(
        'svg',
        common,
        h('path', { d: 'M12 3v14' }),
        h('path', { d: 'M5 10h14' }),
        h('path', { d: 'M5 20h14' }),
      );
    case 'search':
      return h(
        'svg',
        common,
        h('circle', { cx: 11, cy: 11, r: 7 }),
        h('line', { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }),
      );
    case 'refresh':
      return h(
        'svg',
        common,
        h('polyline', { points: '23 4 23 10 17 10' }),
        h('path', { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' }),
      );
    case 'pin':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 17, x2: 12, y2: 22 }),
        h('path', { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' }),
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
    case 'wrap':
      return h(
        'svg',
        common,
        h('line', { x1: 3, y1: 6, x2: 21, y2: 6 }),
        h('path', { d: 'M3 12h15a3 3 0 1 1 0 6h-4' }),
        h('polyline', { points: '16 16 14 18 16 20' }),
        h('line', { x1: 3, y1: 18, x2: 10, y2: 18 }),
      );
    case 'history':
      return h(
        'svg',
        common,
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('polyline', { points: '12 7 12 12 15 15' }),
      );
    case 'sparkles':
      return h(
        'svg',
        common,
        h('path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }),
      );
    case 'x':
      return h(
        'svg',
        common,
        h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
        h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
      );
    default:
      return null;
  }
}

function inferLanguage(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs') || lower.endsWith('.jsx'))
    return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'markdown';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.zsh')) return 'shell';
  if (lower.endsWith('.html')) return 'html';
  return 'text';
}

function fileAccentColor(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) return '#3b82f6';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.jsx') || lower.endsWith('.cjs'))
    return '#d97706';
  if (lower.endsWith('.json')) return '#ca8a04';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return '#8b5cf6';
  if (lower.endsWith('.md')) return '#64748b';
  if (lower.endsWith('.py')) return '#10b981';
  if (lower.endsWith('.rs')) return '#ea580c';
  return 'var(--ce-muted)';
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function gitStatusBadge(file) {
  const idx = String(file?.indexStatus || '').trim();
  const wt = String(file?.workingTreeStatus || '').trim();
  if (idx === '?' || wt === '?') return { code: 'U', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.14)' };
  if (idx === 'D' || wt === 'D') return { code: 'D', color: '#dc2626', bg: 'rgba(220, 38, 38, 0.14)' };
  if (idx === 'A' || wt === 'A') return { code: 'A', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.14)' };
  if (idx === 'R' || wt === 'R') return { code: 'R', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' };
  return { code: 'M', color: '#d97706', bg: 'rgba(217, 119, 6, 0.14)' };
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
  const { CodeViewer, DiffBlock } = sdk.ui.components;

  /* ── Shared Pinned Files Store (persisted in sdk.storage per project) ── */
  const pinnedListeners = new Set();
  const pinnedByProject = new Map();

  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : 'global';
  }

  async function loadPinned(projectId) {
    const scope = scopeKey(projectId);
    try {
      const item = await sdk.storage.get('pinned-files', scope);
      const list = Array.isArray(item?.value) ? item.value.filter((x) => typeof x === 'string') : [];
      pinnedByProject.set(scope, list);
      for (const fn of pinnedListeners) fn(scope, list);
      return list;
    } catch {
      return pinnedByProject.get(scope) || [];
    }
  }

  async function togglePinned(projectId, filePath) {
    const scope = scopeKey(projectId);
    const current = pinnedByProject.get(scope) || [];
    const exists = current.includes(filePath);
    const next = exists ? current.filter((p) => p !== filePath) : [filePath, ...current].slice(0, 30);
    pinnedByProject.set(scope, next);
    for (const fn of pinnedListeners) fn(scope, next);
    try {
      await sdk.storage.put('pinned-files', next, scope);
      sdk.ui.toast({
        message: exists ? `Unpinned ${filePath}` : `Pinned ${filePath}`,
        tone: 'info',
        durationMs: 1800,
      });
    } catch {
      /* Ignore transient storage failures. */
    }
  }

  function usePinnedFiles(projectId) {
    const scope = scopeKey(projectId);
    const [pinned, setPinned] = useState(() => pinnedByProject.get(scope) || []);

    useEffect(() => {
      let alive = true;
      setPinned(pinnedByProject.get(scope) || []);
      const onChange = (changedScope, nextList) => {
        if (alive && changedScope === scope) setPinned(nextList);
      };
      pinnedListeners.add(onChange);
      void loadPinned(projectId);
      return () => {
        alive = false;
        pinnedListeners.delete(onChange);
      };
    }, [projectId, scope]);

    const toggle = useCallback(
      (filePath) => {
        void togglePinned(projectId, filePath);
      },
      [projectId],
    );

    return [pinned, toggle];
  }

  /* ── Helper to open surfaces consistently ── */
  const openFileSurface = (filePath, highlightLine) => {
    const name = filePath.includes('/') ? filePath.slice(filePath.lastIndexOf('/') + 1) : filePath;
    sdk.ui.openSurface({
      surfaceId: 'code-viewer',
      resourceKey: filePath,
      title: name,
      params: { path: filePath, ...(highlightLine ? { highlightLine } : {}) },
    });
  };

  const openDiffSurface = (filePath) => {
    sdk.ui.openSurface({
      surfaceId: 'diff-viewer',
      resourceKey: 'git-inspector',
      title: 'Git Inspector',
      params: filePath ? { path: filePath } : {},
    });
  };

  const openSearchSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'workspace-search',
      resourceKey: 'workspace-search',
      title: 'Code Search',
    });
  };

  /* ── 1. Sidebar File Explorer (Expandable Tree + Changes + Pinned) ── */
  function FileTreeSection({ projectId }) {
    const [tab, setTab] = useState('files');
    const [filter, setFilter] = useState('');
    const [dirCache, setDirCache] = useState({});
    const [expanded, setExpanded] = useState(() => new Set(['']));
    const [loadingDirs, setLoadingDirs] = useState(() => new Set());
    const [gitFiles, setGitFiles] = useState([]);
    const [error, setError] = useState('');
    const [pinned, togglePin] = usePinnedFiles(projectId);

    const gitMap = useMemo(() => {
      const m = new Map();
      for (const f of gitFiles) {
        if (f?.path) m.set(f.path, f);
      }
      return m;
    }, [gitFiles]);

    const dirtyDirs = useMemo(() => {
      const s = new Set();
      for (const f of gitFiles) {
        const parts = String(f?.path || '').split('/');
        for (let i = 1; i < parts.length; i += 1) {
          s.add(parts.slice(0, i).join('/'));
        }
      }
      return s;
    }, [gitFiles]);

    const fetchDir = useCallback(async (dirPath) => {
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call('fs.listDir', { dir: dirPath });
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError('');
      } catch (err) {
        setError(String(err?.message || err));
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
      }
    }, []);

    const refreshGit = useCallback(async () => {
      try {
        const status = await sdk.worker.call('git.status', {});
        setGitFiles(Array.isArray(status?.files) ? status.files : []);
      } catch {
        setGitFiles([]);
      }
    }, []);

    const refreshAll = useCallback(() => {
      setDirCache({});
      setExpanded(new Set(['']));
      void fetchDir('');
      void refreshGit();
    }, [fetchDir, refreshGit]);

    useEffect(() => {
      refreshAll();
      let unsubEvent = null;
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
    }, [projectId, refreshAll, refreshGit]);

    const toggleFolder = (dirPath) => {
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

    const renderTreeNodes = (dirPath, depth) => {
      const entries = dirCache[dirPath];
      if (!entries) {
        if (loadingDirs.has(dirPath)) {
          return h(
            'div',
            { style: { paddingLeft: `${depth * 12 + 12}px`, fontSize: '11px', color: 'var(--ce-muted)', paddingBlock: '2px' } },
            'Loading...',
          );
        }
        return null;
      }

      const nodes = [];
      for (const entry of entries) {
        const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
        const isDir = Boolean(entry.isDirectory || entry.kind === 'directory');
        const matchesFilter = !needle || entry.name.toLowerCase().includes(needle) || entryPath.toLowerCase().includes(needle);
        const isOpen = expanded.has(entryPath);

        if (isDir) {
          const childNodes = isOpen ? renderTreeNodes(entryPath, depth + 1) : null;
          if (needle && !matchesFilter && (!childNodes || (Array.isArray(childNodes) && childNodes.length === 0))) {
            continue;
          }
          const hasDirtyChild = dirtyDirs.has(entryPath);
          nodes.push(
            h(
              'button',
              {
                key: entryPath,
                type: 'button',
                className: 'ce-row',
                style: { paddingLeft: `${depth * 12 + 4}px` },
                onClick: () => toggleFolder(entryPath),
                title: entryPath,
              },
              h(Icon, { name: isOpen ? 'chevron-down' : 'chevron-right', size: 12, color: 'var(--ce-muted)' }),
              h(Icon, { name: isOpen ? 'folder-open' : 'folder', size: 13, color: '#6b9080' }),
              h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.name),
              hasDirtyChild
                ? h('span', {
                    style: { width: '6px', height: '6px', borderRadius: '999px', background: '#d97706', flexShrink: 0 },
                    title: 'Contains modified files',
                  })
                : null,
            ),
          );
          if (childNodes) nodes.push(childNodes);
        } else {
          if (!matchesFilter) continue;
          const gitInfo = gitMap.get(entryPath);
          const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
          const isPinned = pinned.includes(entryPath);
          nodes.push(
            h(
              'div',
              {
                key: entryPath,
                className: 'ce-row',
                style: { paddingLeft: `${depth * 12 + 18}px` },
                role: 'button',
                tabIndex: 0,
                onClick: () => openFileSurface(entryPath),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openFileSurface(entryPath);
                  }
                },
                title: entryPath,
              },
              h(Icon, { name: 'file', size: 13, color: fileAccentColor(entry.name) }),
              h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.name),
              h(
                'span',
                { className: 'ce-row-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ce-icon-btn',
                    title: isPinned ? 'Unpin file' : 'Pin file',
                    onClick: (e) => {
                      e.stopPropagation();
                      togglePin(entryPath);
                    },
                  },
                  h(Icon, { name: 'pin', size: 11, color: isPinned ? 'var(--primary, #2f6f4e)' : undefined }),
                ),
              ),
              badge
                ? h('span', { className: 'ce-pill', style: { color: badge.color, background: badge.bg } }, badge.code)
                : null,
            ),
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

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 } },
      /* Sticky top control bar */
      h(
        'div',
        {
          style: {
            position: 'sticky',
            top: 0,
            zIndex: 2,
            background: 'var(--sidebar, var(--background, #f4f7f4))',
            paddingBottom: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' } },
          h(
            'div',
            { className: 'ce-tabs' },
            h(
              'button',
              { type: 'button', className: 'ce-btn', 'data-active': tab === 'files', onClick: () => setTab('files') },
              'Files',
            ),
            h(
              'button',
              { type: 'button', className: 'ce-btn', 'data-active': tab === 'changes', onClick: () => setTab('changes') },
              'Changes',
              gitFiles.length > 0
                ? h(
                    'span',
                    {
                      className: 'ce-pill',
                      style: { background: 'rgba(217, 119, 6, 0.16)', color: '#d97706', marginLeft: '2px' },
                    },
                    String(gitFiles.length),
                  )
                : null,
            ),
            h(
              'button',
              { type: 'button', className: 'ce-btn', 'data-active': tab === 'pinned', onClick: () => setTab('pinned') },
              'Pinned',
              pinned.length > 0
                ? h(
                    'span',
                    { className: 'ce-pill', style: { background: 'var(--ce-hover)', color: 'var(--ce-muted)', marginLeft: '2px' } },
                    String(pinned.length),
                  )
                : null,
            ),
          ),
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } },
            h(
              'button',
              { type: 'button', className: 'ce-icon-btn', title: 'Search in workspace', onClick: openSearchSurface },
              h(Icon, { name: 'search', size: 12 }),
            ),
            h(
              'button',
              { type: 'button', className: 'ce-icon-btn', title: 'Refresh', onClick: refreshAll },
              h(Icon, { name: 'refresh', size: 12 }),
            ),
          ),
        ),
        h(
          'div',
          { style: { position: 'relative', display: 'flex', alignItems: 'center' } },
          h('input', {
            type: 'text',
            className: 'ce-input',
            value: filter,
            onChange: (e) => setFilter(e.target.value),
            placeholder: tab === 'files' ? 'Filter loaded files...' : 'Filter list...',
            style: { paddingRight: filter ? '22px' : '8px' },
          }),
          filter
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'ce-icon-btn',
                  style: { position: 'absolute', right: '2px', width: '18px', height: '18px' },
                  onClick: () => setFilter(''),
                  title: 'Clear filter',
                },
                h(Icon, { name: 'x', size: 11 }),
              )
            : null,
        ),
      ),

      error ? h('div', { style: { fontSize: '11px', color: 'var(--destructive, #dc2626)', padding: '2px 4px' } }, error) : null,

      /* Tab bodies */
      tab === 'files'
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px' } }, renderTreeNodes('', 0))
        : null,

      tab === 'changes'
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
            filteredGitFiles.length === 0
              ? h('div', { style: { fontSize: '11px', color: 'var(--ce-muted)', padding: '8px 4px' } }, 'Working tree clean.')
              : filteredGitFiles.map((file) => {
                  const badge = gitStatusBadge(file);
                  const base = file.path.includes('/') ? file.path.slice(file.path.lastIndexOf('/') + 1) : file.path;
                  return h(
                    'div',
                    {
                      key: file.path,
                      className: 'ce-row',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => openDiffSurface(file.path),
                      onKeyDown: (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openDiffSurface(file.path);
                        }
                      },
                      title: file.path,
                    },
                    h('span', { className: 'ce-pill', style: { color: badge.color, background: badge.bg } }, badge.code),
                    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, base),
                    h(
                      'span',
                      { className: 'ce-row-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'ce-icon-btn',
                          title: 'Open file',
                          onClick: (e) => {
                            e.stopPropagation();
                            openFileSurface(file.path);
                          },
                        },
                        h(Icon, { name: 'file', size: 11 }),
                      ),
                    ),
                  );
                }),
          )
        : null,

      tab === 'pinned'
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
            filteredPinned.length === 0
              ? h(
                  'div',
                  { style: { fontSize: '11px', color: 'var(--ce-muted)', padding: '8px 4px' } },
                  'No pinned files yet. Hover any file to pin it.',
                )
              : filteredPinned.map((filePath) => {
                  const base = filePath.includes('/') ? filePath.slice(filePath.lastIndexOf('/') + 1) : filePath;
                  return h(
                    'div',
                    {
                      key: filePath,
                      className: 'ce-row',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => openFileSurface(filePath),
                      onKeyDown: (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openFileSurface(filePath);
                        }
                      },
                      title: filePath,
                    },
                    h(Icon, { name: 'file', size: 13, color: fileAccentColor(base) }),
                    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, base),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'ce-icon-btn',
                        title: 'Unpin',
                        onClick: (e) => {
                          e.stopPropagation();
                          togglePin(filePath);
                        },
                      },
                      h(Icon, { name: 'x', size: 11 }),
                    ),
                  );
                }),
          )
        : null,
    );
  }

  /* ── 2. Multi-Tab CodeViewer Surface (Search + Wrap + Pin + Copy @path + Diff) ── */
  function CodeViewerSurface({ resourceKey, params, refreshSeq, projectId }) {
    const filePath = String(params?.path || resourceKey || '');
    const initialHighlight = Number(params?.highlightLine) || 0;
    const [content, setContent] = useState('');
    const [streaming, setStreaming] = useState(false);
    const [fileSize, setFileSize] = useState(0);
    const [wrapLines, setWrapLines] = useState(false);
    const [findQuery, setFindQuery] = useState('');
    const [copiedPath, setCopiedPath] = useState(false);
    const [localRefresh, setLocalRefresh] = useState(0);
    const [error, setError] = useState('');
    const [pinned, togglePin] = usePinnedFiles(projectId);
    const copyTimerRef = useRef(null);

    const isPinned = pinned.includes(filePath);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      };
    }, []);

    useEffect(() => {
      if (!filePath) return;
      let alive = true;
      let subscription = null;
      const chunks = [];
      setContent('');
      setError('');
      setStreaming(true);

      void sdk.worker
        .call('fs.stat', { path: filePath })
        .then((st) => {
          if (alive && st?.size !== undefined) setFileSize(Number(st.size) || 0);
        })
        .catch(() => undefined);

      const load = async () => {
        try {
          const sub = await sdk.worker.openStream(
            'stream.readFileChunks',
            { path: filePath },
            {
              onChunk: (chunk) => {
                if (!alive) return;
                chunks.push(String(chunk));
                setContent(chunks.join(''));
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
            const fallback = await sdk.worker.call('fs.readFile', { path: filePath });
            if (alive) {
              setContent(String(fallback?.content ?? ''));
              setStreaming(false);
            }
          } catch (err) {
            if (alive) {
              setStreaming(false);
              setError(String(err?.message || err));
            }
          }
        }
      };
      void load();
      return () => {
        alive = false;
        subscription?.cancel();
      };
    }, [filePath, refreshSeq, localRefresh, projectId]);

    const lineCount = useMemo(() => (content ? content.replace(/\r\n/gu, '\n').split('\n').length : 0), [content]);

    const highlightLines = useMemo(() => {
      const matched = new Set();
      if (initialHighlight > 0) matched.add(initialHighlight);
      const q = findQuery.trim().toLowerCase();
      if (q && content) {
        const lines = content.replace(/\r\n/gu, '\n').split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].toLowerCase().includes(q)) matched.add(i + 1);
        }
      }
      return [...matched];
    }, [content, findQuery, initialHighlight]);

    const handleCopyMention = () => {
      void copyText(`@${filePath}`)
        .then(() => {
          setCopiedPath(true);
          sdk.ui.toast({ message: `Copied @${filePath}`, tone: 'success', durationMs: 1600 });
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
          copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1500);
        })
        .catch(() => undefined);
    };

    if (error) {
      return h('div', { style: { padding: '12px', color: 'var(--destructive, #dc2626)', fontSize: '12px' } }, error);
    }

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } },
      /* IDE File Action Bar */
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '2px 0',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
          h(
            'span',
            { style: { fontSize: '11px', color: 'var(--ce-muted)', fontFamily: 'ui-monospace, monospace' } },
            `${lineCount} lines${fileSize ? ` · ${formatBytes(fileSize)}` : ''}${streaming ? ' · streaming…' : ''}`,
          ),
          findQuery.trim()
            ? h(
                'span',
                {
                  className: 'ce-pill',
                  style: { background: 'var(--ce-active)', color: 'var(--foreground, inherit)' },
                },
                `${highlightLines.length} match${highlightLines.length === 1 ? '' : 'es'}`,
              )
            : null,
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } },
          h('input', {
            type: 'text',
            className: 'ce-input',
            value: findQuery,
            onChange: (e) => setFindQuery(e.target.value),
            placeholder: 'Find in file...',
            style: { width: '140px' },
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'ce-btn ce-btn-outline',
              'data-active': wrapLines,
              onClick: () => setWrapLines((v) => !v),
              title: 'Toggle word wrap',
            },
            h(Icon, { name: 'wrap', size: 12 }),
            'Wrap',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ce-btn ce-btn-outline',
              'data-active': isPinned,
              onClick: () => togglePin(filePath),
              title: isPinned ? 'Unpin file' : 'Pin file',
            },
            h(Icon, { name: 'pin', size: 12 }),
            isPinned ? 'Pinned' : 'Pin',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ce-btn ce-btn-outline',
              onClick: handleCopyMention,
              title: 'Copy @path for chat prompt',
            },
            h(Icon, { name: copiedPath ? 'check' : 'copy', size: 12 }),
            '@path',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ce-btn ce-btn-outline',
              onClick: () => openDiffSurface(filePath),
              title: 'Inspect Git diff for this file',
            },
            h(Icon, { name: 'git-diff', size: 12 }),
            'Diff',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ce-icon-btn',
              onClick: () => setLocalRefresh((n) => n + 1),
              title: 'Reload file',
            },
            h(Icon, { name: 'refresh', size: 12 }),
          ),
        ),
      ),

      h(CodeViewer, {
        code: content,
        language: inferLanguage(filePath),
        filePath,
        wrapLines,
        highlightLines,
        maxHeightClassName: 'max-h-[30vh]',
      }),
    );
  }

  /* ── 3. Git Inspector Surface (Per-File Changes + Commit History) ── */
  function DiffViewerSurface({ params, refreshSeq, projectId }) {
    const initialPath = typeof params?.path === 'string' ? params.path : '';
    const [mode, setMode] = useState('changes');
    const [files, setFiles] = useState([]);
    const [branch, setBranch] = useState('HEAD');
    const [selectedPath, setSelectedPath] = useState(initialPath);
    const [diffText, setDiffText] = useState('');
    const [commits, setCommits] = useState([]);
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
        .call('git.status', {})
        .then((st) => {
          if (!alive) return;
          setBranch(st?.branch || 'HEAD');
          setFiles(Array.isArray(st?.files) ? st.files : []);
        })
        .catch((err) => {
          if (alive) setError(String(err?.message || err));
        });
      return () => {
        alive = false;
      };
    }, [refreshSeq, localRefresh, projectId]);

    useEffect(() => {
      if (mode !== 'changes') return;
      let alive = true;
      void sdk.worker
        .call('git.diff', selectedPath ? { path: selectedPath } : {})
        .then((res) => {
          if (alive) setDiffText(String(res?.diff ?? ''));
        })
        .catch((err) => {
          if (alive) setError(String(err?.message || err));
        });
      return () => {
        alive = false;
      };
    }, [mode, selectedPath, refreshSeq, localRefresh, projectId]);

    useEffect(() => {
      if (mode !== 'history') return;
      let alive = true;
      void sdk.worker
        .call('git.log', { limit: 25 })
        .then((res) => {
          if (alive) setCommits(Array.isArray(res?.commits) ? res.commits : []);
        })
        .catch((err) => {
          if (alive) setError(String(err?.message || err));
        });
      return () => {
        alive = false;
      };
    }, [mode, refreshSeq, localRefresh, projectId]);

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } },
      /* Top Toolbar */
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h(
            'div',
            { className: 'ce-tabs' },
            h(
              'button',
              { type: 'button', className: 'ce-btn', 'data-active': mode === 'changes', onClick: () => setMode('changes') },
              h(Icon, { name: 'git-diff', size: 12 }),
              `Changes (${files.length})`,
            ),
            h(
              'button',
              { type: 'button', className: 'ce-btn', 'data-active': mode === 'history', onClick: () => setMode('history') },
              h(Icon, { name: 'history', size: 12 }),
              'History',
            ),
          ),
          h(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--ce-muted)' } },
            h(Icon, { name: 'git-branch', size: 12 }),
            branch,
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
          mode === 'changes' && selectedPath
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'ce-btn ce-btn-outline',
                  onClick: () => openFileSurface(selectedPath),
                },
                h(Icon, { name: 'file', size: 12 }),
                'Open File',
              )
            : null,
          h(
            'button',
            { type: 'button', className: 'ce-icon-btn', onClick: () => setLocalRefresh((n) => n + 1), title: 'Refresh' },
            h(Icon, { name: 'refresh', size: 12 }),
          ),
        ),
      ),

      error ? h('div', { style: { fontSize: '12px', color: 'var(--destructive, #dc2626)' } }, error) : null,

      mode === 'changes'
        ? h(
            'div',
            { style: { display: 'flex', gap: '10px', minHeight: 0, alignItems: 'flex-start' } },
            /* Left Changed Files List */
            h(
              'div',
              {
                style: {
                  width: '210px',
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  maxHeight: '30vh',
                  overflowY: 'auto',
                  borderRight: '1px solid var(--ce-border)',
                  paddingRight: '8px',
                },
              },
              h(
                'button',
                {
                  type: 'button',
                  className: 'ce-row',
                  'data-active': selectedPath === '',
                  onClick: () => setSelectedPath(''),
                },
                h(Icon, { name: 'git-diff', size: 12 }),
                h('span', { style: { flex: 1 } }, 'All Changes'),
                h('span', { className: 'ce-pill', style: { background: 'var(--ce-hover)', color: 'var(--ce-muted)' } }, String(files.length)),
              ),
              ...files.map((f) => {
                const badge = gitStatusBadge(f);
                return h(
                  'button',
                  {
                    key: f.path,
                    type: 'button',
                    className: 'ce-row',
                    'data-active': selectedPath === f.path,
                    onClick: () => setSelectedPath(f.path),
                    title: f.path,
                  },
                  h('span', { className: 'ce-pill', style: { color: badge.color, background: badge.bg } }, badge.code),
                  h(
                    'span',
                    { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '11px' } },
                    f.path,
                  ),
                );
              }),
            ),
            /* Right DiffBlock */
            h(
              'div',
              { style: { flex: 1, minWidth: 0 } },
              h(DiffBlock, {
                diff: diffText || '',
                filePath: selectedPath || 'All Unstaged Changes',
                defaultMode: 'unified',
              }),
            ),
          )
        : /* Commit History List */
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '30vh', overflowY: 'auto' } },
            commits.length === 0
              ? h('div', { style: { fontSize: '12px', color: 'var(--ce-muted)', padding: '8px' } }, 'No commits found.')
              : commits.map((c) =>
                  h(
                    'div',
                    {
                      key: c.oid,
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '5px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--ce-border)',
                        fontSize: '12px',
                      },
                    },
                    h(
                      'span',
                      {
                        style: {
                          fontFamily: 'ui-monospace, monospace',
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: 'var(--ce-surface)',
                          color: 'var(--ce-muted)',
                          flexShrink: 0,
                        },
                      },
                      String(c.oid || '').slice(0, 7),
                    ),
                    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 } }, c.summary || '(no message)'),
                    h('span', { style: { fontSize: '11px', color: 'var(--ce-muted)', flexShrink: 0 } }, c.author || ''),
                    h(
                      'span',
                      { style: { fontSize: '11px', color: 'var(--ce-muted)', flexShrink: 0, fontFamily: 'ui-monospace, monospace' } },
                      c.authoredAt ? String(c.authoredAt).slice(0, 10) : '',
                    ),
                  ),
                ),
          ),
    );
  }

  /* ── 4. Workspace Code Search Surface ── */
  function WorkspaceSearchSurface() {
    const [query, setQuery] = useState('');
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [useRegex, setUseRegex] = useState(false);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');

    const runSearch = async (e) => {
      if (e) e.preventDefault();
      const q = query.trim();
      if (!q) return;
      setLoading(true);
      setError('');
      try {
        const res = await sdk.worker.call('search.grep', {
          query: q,
          caseSensitive,
          regex: useRegex,
          maxMatches: 100,
        });
        setResult(res);
      } catch (err) {
        setError(String(err?.message || err));
      } finally {
        setLoading(false);
      }
    };

    const grouped = useMemo(() => {
      const map = new Map();
      const matches = Array.isArray(result?.matches) ? result.matches : [];
      for (const m of matches) {
        const list = map.get(m.path) || [];
        list.push(m);
        map.set(m.path, list);
      }
      return [...map.entries()];
    }, [result]);

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h(
        'form',
        { onSubmit: runSearch, style: { display: 'flex', alignItems: 'center', gap: '6px' } },
        h('input', {
          type: 'text',
          className: 'ce-input',
          value: query,
          onChange: (e) => setQuery(e.target.value),
          placeholder: 'Search across workspace files (press Enter)...',
          style: { flex: 1, height: '28px', fontSize: '12px' },
          autoFocus: true,
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'ce-btn ce-btn-outline',
            'data-active': caseSensitive,
            onClick: () => setCaseSensitive((v) => !v),
            title: 'Match case',
          },
          'Aa',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'ce-btn ce-btn-outline',
            'data-active': useRegex,
            onClick: () => setUseRegex((v) => !v),
            title: 'Use regular expression',
          },
          '.*',
        ),
        h(
          'button',
          { type: 'submit', className: 'ce-btn ce-btn-outline', 'data-active': true, disabled: loading },
          h(Icon, { name: 'search', size: 12 }),
          loading ? 'Searching...' : 'Search',
        ),
      ),

      error ? h('div', { style: { fontSize: '12px', color: 'var(--destructive, #dc2626)' } }, error) : null,

      result
        ? h(
            'div',
            { style: { fontSize: '11px', color: 'var(--ce-muted)' } },
            `${result.matches?.length || 0} match(es) in ${grouped.length} file(s) · scanned ${result.scannedFiles || 0} file(s)${result.truncated ? ' (capped)' : ''}`,
          )
        : h(
            'div',
            { style: { fontSize: '11px', color: 'var(--ce-muted)' } },
            'Tip: Click any result row to jump directly to that file with the matching line highlighted.',
          ),

      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '28vh', overflowY: 'auto' } },
        ...grouped.map(([filePath, list]) =>
          h(
            'div',
            {
              key: filePath,
              style: { border: '1px solid var(--ce-border)', borderRadius: '6px', overflow: 'hidden' },
            },
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 8px',
                  background: 'var(--ce-surface)',
                  fontSize: '11px',
                  fontFamily: 'ui-monospace, monospace',
                  fontWeight: 600,
                },
              },
              h('span', null, filePath),
              h('span', { style: { color: 'var(--ce-muted)' } }, String(list.length)),
            ),
            ...list.map((m) =>
              h(
                'button',
                {
                  key: `${m.path}:${m.line}:${m.column}`,
                  type: 'button',
                  className: 'ce-row',
                  style: { borderRadius: 0, padding: '3px 8px', fontFamily: 'ui-monospace, monospace', fontSize: '11px' },
                  onClick: () => openFileSurface(m.path, m.line),
                },
                h('span', { style: { color: 'var(--ce-muted)', minWidth: '34px', textAlign: 'right', flexShrink: 0 } }, `:${m.line}`),
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, m.preview),
              ),
            ),
          ),
        ),
      ),
    );
  }

  /* ── 5. Interactive Bottom Status Bar Widget ── */
  function BranchStatusItem({ projectId }) {
    const [branch, setBranch] = useState('HEAD');
    const [dirtyCount, setDirtyCount] = useState(0);
    const [toolCalls, setToolCalls] = useState(0);
    const [offline, setOffline] = useState(false);

    useEffect(() => {
      let alive = true;
      const refresh = async () => {
        try {
          const status = await sdk.worker.call('git.status', {});
          if (!alive) return;
          setBranch(status?.branch || 'HEAD');
          setDirtyCount(Array.isArray(status?.files) ? status.files.length : 0);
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
          if (evt?.event === 'workspace.activity' && typeof evt.payload?.recentToolCalls === 'number') {
            setToolCalls(evt.payload.recentToolCalls);
          }
          if (evt?.event === 'run.completed') {
            if (typeof evt.payload?.recentToolCalls === 'number') {
              setToolCalls(evt.payload.recentToolCalls);
            }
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
      'div',
      { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
      h(
        'button',
        {
          type: 'button',
          className: 'ce-btn',
          onClick: () => openDiffSurface(''),
          title: 'Open Git Inspector',
        },
        h(Icon, { name: 'git-branch', size: 12 }),
        h('span', { style: { fontFamily: 'ui-monospace, monospace', fontWeight: 500 } }, offline ? 'IDE offline' : branch),
        !offline
          ? h('span', {
              style: {
                width: '6px',
                height: '6px',
                borderRadius: '999px',
                background: dirtyCount > 0 ? '#d97706' : '#16a34a',
              },
            })
          : null,
        !offline && dirtyCount > 0
          ? h('span', { style: { color: '#d97706', fontWeight: 600 } }, `${dirtyCount} changed`)
          : null,
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'ce-btn',
          onClick: openSearchSurface,
          title: 'Search across workspace files',
        },
        h(Icon, { name: 'search', size: 12 }),
        'Search',
      ),
      toolCalls > 0
        ? h(
            'span',
            {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                fontSize: '11px',
                color: 'var(--ce-muted)',
                paddingLeft: '2px',
              },
              title: 'AI tool calls observed in this workspace session',
            },
            h(Icon, { name: 'sparkles', size: 11 }),
            `${toolCalls} tools`,
          )
        : null,
    );
  }

  sdk.ui.registerSlot({
    id: 'file-tree',
    slot: 'sidebar-section',
    order: 20,
    render: FileTreeSection,
  });

  sdk.ui.registerSlot({
    id: 'branch-status',
    slot: 'status-bar',
    order: 30,
    render: BranchStatusItem,
  });

  sdk.ui.registerSurface({
    id: 'code-viewer',
    title: 'Code Preview',
    render: CodeViewerSurface,
  });

  sdk.ui.registerSurface({
    id: 'diff-viewer',
    title: 'Git Inspector',
    render: DiffViewerSurface,
  });

  sdk.ui.registerSurface({
    id: 'workspace-search',
    title: 'Code Search',
    singleton: true,
    render: WorkspaceSearchSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-diff',
    title: 'Code Explorer: Open Git Inspector',
    run: () => openDiffSurface(''),
  });

  sdk.ui.registerCommand({
    id: 'open-search',
    title: 'Code Explorer: Search in Workspace',
    run: () => openSearchSurface(),
  });
}

export function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
