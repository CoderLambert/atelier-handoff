/**
 * Project Memory — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Provides:
 * - composer-toolbar slot (`memory-indicator`): compact active memory pill + auto-inject toggle
 * - sidebar-section slot (`memory-quick-list`): pinned memories quick list (up to 6) + quick Add
 * - memory-studio surface: full management studio with search, category tabs, inline Add/Edit,
 *   Pin/Unpin, Delete, Auto-Inject toggle, and Markdown export to `docs/PROJECT_MEMORY.md`.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.project-memory';
const STYLE_ID = 'pm-plugin-scoped-styles';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'rule', label: 'Rule' },
  { id: 'adr', label: 'ADR' },
  { id: 'pitfall', label: 'Pitfall' },
  { id: 'command', label: 'Command' },
  { id: 'note', label: 'Note' },
];

const CATEGORY_META = {
  rule: { label: 'Rule', color: '#15803d', bg: 'rgba(22, 163, 74, 0.14)' },
  adr: { label: 'ADR', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },
  pitfall: { label: 'Pitfall', color: '#d97706', bg: 'rgba(217, 119, 6, 0.15)' },
  command: { label: 'Command', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.14)' },
  note: { label: 'Note', color: '#64748b', bg: 'rgba(100, 116, 139, 0.14)' },
};

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --pm-radius: 6px;
  --pm-hover: color-mix(in srgb, var(--foreground, #1f2937) 6%, transparent);
  --pm-active: color-mix(in srgb, var(--primary, #2f6f4e) 12%, transparent);
  --pm-border: var(--border, rgba(128, 128, 128, 0.22));
  --pm-muted: var(--muted-foreground, #6b7280);
  --pm-surface: var(--muted, rgba(128, 128, 128, 0.08));
  --pm-card: var(--card, var(--background, transparent));
  --pm-primary: var(--primary, #2f6f4e);
  --pm-danger: var(--destructive, #dc2626);
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--pm-radius);
  padding: 4px 8px;
  font-size: 11.5px;
  line-height: 1.35;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, opacity 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn:hover {
  background: var(--pm-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn-outline {
  border-color: var(--pm-border);
  background: var(--background, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn-primary {
  background: var(--pm-primary);
  color: var(--primary-foreground, #ffffff);
  border-color: var(--pm-primary);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn-primary:hover {
  background: color-mix(in srgb, var(--pm-primary) 90%, #000000);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn-danger:hover {
  background: rgba(220, 38, 38, 0.12);
  color: var(--pm-danger);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-btn[data-active="true"] {
  background: var(--pm-active);
  border-color: color-mix(in srgb, var(--pm-primary) 32%, transparent);
  color: var(--foreground, inherit);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--pm-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-icon-btn:hover {
  background: var(--pm-hover);
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-icon-btn-danger:hover {
  background: rgba(220, 38, 38, 0.12);
  color: var(--pm-danger);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-group {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--pm-border);
  background: var(--background, transparent);
  overflow: hidden;
  transition: border-color 120ms ease, background-color 120ms ease, opacity 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-group[data-enabled="true"] {
  border-color: color-mix(in srgb, var(--pm-primary) 35%, var(--pm-border));
  background: color-mix(in srgb, var(--pm-primary) 8%, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-group[data-enabled="false"] {
  opacity: 0.65;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-main {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-main:hover {
  background: var(--pm-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
  border: none;
  border-left: 1px solid var(--pm-border);
  background: transparent;
  color: var(--pm-muted);
  cursor: pointer;
  height: 22px;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-pill-toggle:hover {
  background: var(--pm-hover);
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-cat-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  flex-shrink: 0;
  line-height: 1.4;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-tag {
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 10.5px;
  background: var(--pm-surface);
  color: var(--pm-muted);
  border: 1px solid var(--pm-border);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-input,
[data-plugin-id="${PLUGIN_ID}"] .pm-textarea {
  width: 100%;
  min-width: 0;
  border-radius: var(--pm-radius);
  border: 1px solid var(--pm-border);
  background: var(--background, transparent);
  color: inherit;
  font-size: 12px;
  outline: none;
  font-family: inherit;
  box-sizing: border-box;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-input {
  height: 28px;
  padding: 0 9px;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-textarea {
  padding: 7px 9px;
  resize: vertical;
  min-height: 82px;
  line-height: 1.45;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-input:focus,
[data-plugin-id="${PLUGIN_ID}"] .pm-textarea:focus {
  border-color: var(--pm-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-row {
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
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-row:hover {
  background: var(--pm-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--pm-border);
  background: var(--pm-card);
  transition: border-color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-card:hover {
  border-color: color-mix(in srgb, var(--pm-primary) 28%, var(--pm-border));
}
[data-plugin-id="${PLUGIN_ID}"] .pm-card[data-pinned="true"] {
  border-left: 3px solid var(--pm-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-tabs {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--pm-surface);
  border: 1px solid var(--pm-border);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 30px;
  height: 17px;
  border-radius: 999px;
  border: 1px solid var(--pm-border);
  background: var(--pm-surface);
  cursor: pointer;
  padding: 0;
  transition: background-color 140ms ease, border-color 140ms ease;
  flex-shrink: 0;
}
[data-plugin-id="${PLUGIN_ID}"] .pm-switch[data-checked="true"] {
  background: var(--pm-primary);
  border-color: var(--pm-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-switch-thumb {
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: #ffffff;
  transform: translateX(1px);
  transition: transform 140ms ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-switch[data-checked="true"] .pm-switch-thumb {
  transform: translateX(14px);
}
[data-plugin-id="${PLUGIN_ID}"] .pm-code-block {
  margin: 0;
  padding: 7px 10px;
  border-radius: 6px;
  background: var(--pm-surface);
  border: 1px solid var(--pm-border);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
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

function Icon({ name, size = 13, color, filled = false }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: filled ? color || 'currentColor' : 'none',
    stroke: color || 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'inline-block' },
    'aria-hidden': true,
  };
  switch (name) {
    case 'brain':
      return h(
        'svg',
        common,
        h('path', { d: 'M9.5 2a3.5 3.5 0 0 0-3.2 4.9A3.5 3.5 0 0 0 4 10.2a3.5 3.5 0 0 0 1.4 2.8A3.5 3.5 0 0 0 8 19a3.5 3.5 0 0 0 4-1.2V3.5A2.5 2.5 0 0 0 9.5 2Z' }),
        h('path', { d: 'M14.5 2a3.5 3.5 0 0 1 3.2 4.9A3.5 3.5 0 0 1 20 10.2a3.5 3.5 0 0 1-1.4 2.8A3.5 3.5 0 0 1 16 19a3.5 3.5 0 0 1-4-1.2V3.5A2.5 2.5 0 0 1 14.5 2Z' }),
      );
    case 'bookmark':
      return h(
        'svg',
        common,
        h('path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }),
      );
    case 'pin':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 17, x2: 12, y2: 22 }),
        h('path', { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' }),
      );
    case 'plus':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }),
        h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
      );
    case 'download':
      return h(
        'svg',
        common,
        h('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
        h('polyline', { points: '7 10 12 15 17 10' }),
        h('line', { x1: 12, y1: 15, x2: 12, y2: 3 }),
      );
    case 'trash':
      return h(
        'svg',
        common,
        h('polyline', { points: '3 6 5 6 21 6' }),
        h('path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
        h('path', { d: 'M10 11v6' }),
        h('path', { d: 'M14 11v6' }),
        h('path', { d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }),
      );
    case 'edit':
      return h(
        'svg',
        common,
        h('path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }),
        h('path', { d: 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }),
      );
    case 'search':
      return h(
        'svg',
        common,
        h('circle', { cx: 11, cy: 11, r: 7 }),
        h('line', { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }),
      );
    case 'x':
      return h(
        'svg',
        common,
        h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
        h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
      );
    case 'power':
      return h(
        'svg',
        common,
        h('path', { d: 'M18.36 6.64a9 9 0 1 1-12.73 0' }),
        h('line', { x1: 12, y1: 2, x2: 12, y2: 12 }),
      );
    default:
      return null;
  }
}

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function CategoryBadge({ category }) {
  const meta = CATEGORY_META[category] || CATEGORY_META.note;
  return h(
    'span',
    {
      className: 'pm-cat-badge',
      style: { color: meta.color, background: meta.bg },
    },
    meta.label,
  );
}

let cleanupStyles = null;

export function activate(sdk) {
  cleanupStyles = injectStyles();

  /* ── Shared Reactive Store (synchronized across slots, surface & worker events) ── */
  const listeners = new Set();
  const stateByProject = new Map();

  function getProjectKey(projectId) {
    return projectId || '__global__';
  }

  function getSnapshot(projectId) {
    const key = getProjectKey(projectId);
    return (
      stateByProject.get(key) || {
        autoInject: true,
        items: [],
        pinnedCount: 0,
        storageMode: 'fs',
        loading: true,
        error: '',
      }
    );
  }

  function setSnapshot(projectId, next) {
    const key = getProjectKey(projectId);
    stateByProject.set(key, next);
    for (const fn of listeners) fn(key, next);
  }

  async function refreshMemories(projectId) {
    const prev = getSnapshot(projectId);
    try {
      const res = await sdk.worker.call(
        'memory.list',
        {},
        projectId ? { projectId } : undefined,
      );
      const items = Array.isArray(res?.items) ? res.items : [];
      setSnapshot(projectId, {
        autoInject: res?.autoInject !== false,
        items,
        pinnedCount:
          typeof res?.pinnedCount === 'number'
            ? res.pinnedCount
            : items.filter((i) => i.pinned).length,
        storageMode: res?.storageMode || 'fs',
        loading: false,
        error: '',
      });
    } catch (err) {
      setSnapshot(projectId, {
        ...prev,
        loading: false,
        error: String(err?.message || err),
      });
    }
  }

  async function toggleAutoInject(projectId, nextValue) {
    try {
      const res = await sdk.worker.call(
        'memory.setAutoInject',
        { enabled: nextValue },
        projectId ? { projectId } : undefined,
      );
      const items = Array.isArray(res?.items)
        ? res.items
        : getSnapshot(projectId).items;
      setSnapshot(projectId, {
        autoInject: Boolean(res?.autoInject),
        items,
        pinnedCount:
          typeof res?.pinnedCount === 'number'
            ? res.pinnedCount
            : items.filter((i) => i.pinned).length,
        storageMode: res?.storageMode || 'fs',
        loading: false,
        error: '',
      });
      sdk.ui.toast({
        message: nextValue
          ? 'Project Memory auto-inject enabled'
          : 'Project Memory auto-inject paused',
        tone: 'info',
        durationMs: 1800,
      });
    } catch (err) {
      sdk.ui.toast({
        message: 'Failed to update auto-inject',
        detail: String(err?.message || err),
        tone: 'error',
      });
    }
  }

  async function saveMemory(projectId, payload) {
    const res = await sdk.worker.call(
      'memory.upsert',
      payload,
      projectId ? { projectId } : undefined,
    );
    const items = Array.isArray(res?.items) ? res.items : [];
    setSnapshot(projectId, {
      autoInject: res?.autoInject !== false,
      items,
      pinnedCount:
        typeof res?.pinnedCount === 'number'
          ? res.pinnedCount
          : items.filter((i) => i.pinned).length,
      storageMode: res?.storageMode || 'fs',
      loading: false,
      error: '',
    });
    return res;
  }

  async function deleteMemory(projectId, id) {
    const res = await sdk.worker.call(
      'memory.delete',
      { id },
      projectId ? { projectId } : undefined,
    );
    const items = Array.isArray(res?.items) ? res.items : [];
    setSnapshot(projectId, {
      autoInject: res?.autoInject !== false,
      items,
      pinnedCount:
        typeof res?.pinnedCount === 'number'
          ? res.pinnedCount
          : items.filter((i) => i.pinned).length,
      storageMode: res?.storageMode || 'fs',
      loading: false,
      error: '',
    });
    return res;
  }

  function useProjectMemory(projectId) {
    const key = getProjectKey(projectId);
    const [state, setState] = useState(() => getSnapshot(projectId));

    useEffect(() => {
      let alive = true;
      setState(getSnapshot(projectId));
      const onChange = (changedKey, nextState) => {
        if (alive && changedKey === key) setState(nextState);
      };
      listeners.add(onChange);
      void refreshMemories(projectId);

      let unsubEvent = null;
      void sdk.worker
        .onEvent(
          (evt) => {
            if (evt?.event === 'memory.updated') {
              void refreshMemories(projectId);
            }
          },
          projectId ? { projectId } : undefined,
        )
        .then((fn) => {
          if (alive) unsubEvent = fn;
          else fn?.();
        })
        .catch(() => undefined);

      return () => {
        alive = false;
        listeners.delete(onChange);
        unsubEvent?.();
      };
    }, [projectId, key]);

    return state;
  }

  const openStudio = (params = {}) => {
    sdk.ui.openSurface({
      surfaceId: 'memory-studio',
      resourceKey: 'memory-studio',
      title: 'Project Memory',
      params,
    });
  };

  /* ── 1. Composer Toolbar Slot (`memory-indicator`) ── */
  function ComposerMemoryIndicator({ projectId }) {
    const state = useProjectMemory(projectId);
    const enabled = state.autoInject;
    const pinnedCount = state.pinnedCount;

    return h(
      'div',
      {
        className: 'pm-pill-group',
        'data-enabled': enabled ? 'true' : 'false',
        title: enabled
          ? `${pinnedCount} pinned project memor${pinnedCount === 1 ? 'y' : 'ies'} auto-injected into prompts`
          : 'Project Memory auto-inject is paused (click toggle to enable)',
      },
      h(
        'button',
        {
          type: 'button',
          className: 'pm-pill-main',
          onClick: () => openStudio(),
        },
        h(Icon, {
          name: 'brain',
          size: 12,
          color: enabled ? 'var(--pm-primary)' : 'var(--pm-muted)',
        }),
        h('span', null, `Memory: ${pinnedCount}`),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'pm-pill-toggle',
          title: enabled ? 'Disable auto-inject' : 'Enable auto-inject',
          'aria-label': enabled ? 'Disable auto-inject' : 'Enable auto-inject',
          onClick: (e) => {
            e.stopPropagation();
            void toggleAutoInject(projectId, !enabled);
          },
        },
        h(Icon, {
          name: 'power',
          size: 11,
          color: enabled ? 'var(--pm-primary)' : 'var(--pm-muted)',
        }),
      ),
    );
  }

  /* ── 2. Sidebar Section Slot (`memory-quick-list`) ── */
  function SidebarMemoryQuickList({ projectId }) {
    const state = useProjectMemory(projectId);
    const pinnedItems = useMemo(
      () => state.items.filter((item) => item.pinned).slice(0, 6),
      [state.items],
    );

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 } },
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '4px',
            padding: '0 2px',
          },
        },
        h(
          'div',
          {
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11px',
              color: 'var(--pm-muted)',
            },
          },
          h('span', {
            style: {
              width: '6px',
              height: '6px',
              borderRadius: '999px',
              background: state.autoInject ? 'var(--pm-primary)' : 'var(--pm-muted)',
              opacity: state.autoInject ? 1 : 0.45,
            },
            title: state.autoInject ? 'Auto-inject active' : 'Auto-inject paused',
          }),
          h('span', null, `${state.pinnedCount} pinned · ${state.items.length} total`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'pm-btn pm-btn-outline',
            style: { padding: '1px 6px', fontSize: '11px' },
            onClick: () => openStudio({ compose: true }),
            title: 'Add a new project memory',
          },
          h(Icon, { name: 'plus', size: 11 }),
          'Add',
        ),
      ),

      pinnedItems.length === 0
        ? h(
            'div',
            {
              style: {
                padding: '10px 8px',
                borderRadius: '6px',
                border: '1px dashed var(--pm-border)',
                fontSize: '11px',
                color: 'var(--pm-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              },
            },
            h(
              'span',
              null,
              state.loading
                ? 'Loading project memories...'
                : 'No pinned memories yet. Pin rules or ADRs to auto-inject them into every session.',
            ),
            !state.loading
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'pm-btn pm-btn-outline',
                    style: { alignSelf: 'flex-start' },
                    onClick: () => openStudio({ compose: true }),
                  },
                  h(Icon, { name: 'plus', size: 11 }),
                  'Add Memory',
                )
              : null,
          )
        : h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
            pinnedItems.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  className: 'pm-row',
                  title: `${item.title}\n${item.content}`,
                  onClick: () => openStudio({ editId: item.id }),
                },
                h(CategoryBadge, { category: item.category }),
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
                  item.title,
                ),
              ),
            ),
            state.items.length > pinnedItems.length
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'pm-btn',
                    style: {
                      justifyContent: 'flex-start',
                      color: 'var(--pm-muted)',
                      fontSize: '11px',
                      paddingLeft: '6px',
                    },
                    onClick: () => openStudio(),
                  },
                  `View all ${state.items.length} memories →`,
                )
              : null,
          ),
    );
  }

  /* ── 3. Memory Studio Surface (`memory-studio`) ── */
  function MemoryStudioSurface({ projectId, params }) {
    const state = useProjectMemory(projectId);
    const [search, setSearch] = useState('');
    const [activeCategory, setActiveCategory] = useState('all');
    const [exporting, setExporting] = useState(false);

    // Inline Add/Edit form state
    const [formOpen, setFormOpen] = useState(() => Boolean(params?.compose));
    const [editingId, setEditingId] = useState(null);
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [category, setCategory] = useState('rule');
    const [pinned, setPinned] = useState(true);
    const [tagsInput, setTagsInput] = useState('');
    const [saving, setSaving] = useState(false);

    const resetForm = useCallback(() => {
      setEditingId(null);
      setTitle('');
      setContent('');
      setCategory('rule');
      setPinned(true);
      setTagsInput('');
    }, []);

    const openNewForm = useCallback(() => {
      resetForm();
      setFormOpen(true);
    }, [resetForm]);

    const openEditForm = useCallback((item) => {
      setEditingId(item.id);
      setTitle(item.title || '');
      setContent(item.content || '');
      setCategory(item.category || 'note');
      setPinned(Boolean(item.pinned));
      setTagsInput(Array.isArray(item.tags) ? item.tags.join(', ') : '');
      setFormOpen(true);
    }, []);

    useEffect(() => {
      if (params?.compose) {
        openNewForm();
      } else if (params?.editId && state.items.length > 0) {
        const target = state.items.find((item) => item.id === params.editId);
        if (target) openEditForm(target);
      }
    }, [params?.compose, params?.editId, state.items, openNewForm, openEditForm]);

    const categoryCounts = useMemo(() => {
      const counts = { all: state.items.length, rule: 0, adr: 0, pitfall: 0, command: 0, note: 0 };
      for (const item of state.items) {
        if (counts[item.category] !== undefined) counts[item.category] += 1;
      }
      return counts;
    }, [state.items]);

    const filteredItems = useMemo(() => {
      const needle = search.trim().toLowerCase();
      return state.items.filter((item) => {
        if (activeCategory !== 'all' && item.category !== activeCategory) return false;
        if (!needle) return true;
        return (
          item.title.toLowerCase().includes(needle) ||
          item.content.toLowerCase().includes(needle) ||
          item.tags.some((t) => t.toLowerCase().includes(needle))
        );
      });
    }, [state.items, activeCategory, search]);

    const handleSubmit = async (e) => {
      e.preventDefault();
      if (!title.trim() || !content.trim()) {
        sdk.ui.toast({
          message: 'Title and content are required',
          tone: 'warning',
          durationMs: 2000,
        });
        return;
      }
      setSaving(true);
      try {
        await saveMemory(projectId, {
          ...(editingId ? { id: editingId } : {}),
          title: title.trim(),
          content: content.trim(),
          category,
          pinned,
          tags: tagsInput,
        });
        sdk.ui.toast({
          message: editingId ? 'Memory updated' : 'Memory saved',
          tone: 'success',
          durationMs: 1800,
        });
        setFormOpen(false);
        resetForm();
      } catch (err) {
        sdk.ui.toast({
          message: 'Failed to save memory',
          detail: String(err?.message || err),
          tone: 'error',
        });
      } finally {
        setSaving(false);
      }
    };

    const handleTogglePin = async (item) => {
      try {
        await saveMemory(projectId, {
          id: item.id,
          title: item.title,
          content: item.content,
          category: item.category,
          pinned: !item.pinned,
          tags: item.tags,
        });
      } catch (err) {
        sdk.ui.toast({
          message: 'Failed to update pin state',
          detail: String(err?.message || err),
          tone: 'error',
        });
      }
    };

    const handleDelete = async (item) => {
      try {
        await deleteMemory(projectId, item.id);
        if (editingId === item.id) {
          setFormOpen(false);
          resetForm();
        }
        sdk.ui.toast({
          message: `Deleted "${item.title}"`,
          tone: 'info',
          durationMs: 1800,
        });
      } catch (err) {
        sdk.ui.toast({
          message: 'Failed to delete memory',
          detail: String(err?.message || err),
          tone: 'error',
        });
      }
    };

    const handleExportMarkdown = async () => {
      setExporting(true);
      try {
        const res = await sdk.worker.call(
          'memory.exportMarkdown',
          {},
          projectId ? { projectId } : undefined,
        );
        if (res?.written) {
          sdk.ui.toast({
            message: `Exported ${res.count} memor${res.count === 1 ? 'y' : 'ies'} to ${res.path}`,
            tone: 'success',
            durationMs: 2600,
          });
        } else {
          sdk.ui.toast({
            message: 'Could not write docs/PROJECT_MEMORY.md',
            detail: res?.error || 'Workspace filesystem is read-only or unavailable.',
            tone: 'warning',
            durationMs: 3200,
          });
        }
      } catch (err) {
        sdk.ui.toast({
          message: 'Export failed',
          detail: String(err?.message || err),
          tone: 'error',
        });
      } finally {
        setExporting(false);
      }
    };

    return h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          overflow: 'hidden',
        },
      },
      /* Top Header Bar */
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '12px 16px',
            borderBottom: '1px solid var(--pm-border)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
          h(Icon, { name: 'brain', size: 17, color: 'var(--pm-primary)' }),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '1px' } },
            h('div', { style: { fontSize: '14px', fontWeight: 600 } }, 'Project Memory Studio'),
            h(
              'div',
              { style: { fontSize: '11px', color: 'var(--pm-muted)' } },
              `${state.items.length} entries · ${state.pinnedCount} pinned${state.storageMode === 'memory' ? ' · in-memory fallback' : ' · .atelier/project-memory.json'}`,
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'label',
            {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11.5px',
                color: 'var(--pm-muted)',
                cursor: 'pointer',
              },
              title: 'Automatically inject pinned and relevant memories into prompts',
            },
            h(
              'button',
              {
                type: 'button',
                role: 'switch',
                'aria-checked': state.autoInject,
                className: 'pm-switch',
                'data-checked': state.autoInject ? 'true' : 'false',
                onClick: () => void toggleAutoInject(projectId, !state.autoInject),
              },
              h('span', { className: 'pm-switch-thumb' }),
            ),
            h('span', null, 'Auto-Inject'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'pm-btn pm-btn-outline',
              disabled: exporting,
              onClick: handleExportMarkdown,
              title: 'Write docs/PROJECT_MEMORY.md',
            },
            h(Icon, { name: 'download', size: 12 }),
            exporting ? 'Exporting...' : 'Export Markdown',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'pm-btn pm-btn-primary',
              onClick: () => (formOpen && !editingId ? setFormOpen(false) : openNewForm()),
            },
            h(Icon, { name: 'plus', size: 12 }),
            'Add Memory',
          ),
        ),
      ),

      /* Filter & Search Bar */
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '10px 16px',
            borderBottom: '1px solid var(--pm-border)',
          },
        },
        h(
          'div',
          { className: 'pm-tabs' },
          CATEGORIES.map((cat) =>
            h(
              'button',
              {
                key: cat.id,
                type: 'button',
                className: 'pm-btn',
                'data-active': activeCategory === cat.id ? 'true' : 'false',
                onClick: () => setActiveCategory(cat.id),
              },
              cat.label,
              categoryCounts[cat.id] > 0
                ? h(
                    'span',
                    {
                      style: {
                        fontSize: '10px',
                        color: 'var(--pm-muted)',
                        marginLeft: '2px',
                      },
                    },
                    String(categoryCounts[cat.id]),
                  )
                : null,
            ),
          ),
        ),
        h(
          'div',
          { style: { position: 'relative', minWidth: '200px', flex: '0 1 280px' } },
          h(
            'span',
            {
              style: {
                position: 'absolute',
                left: '8px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--pm-muted)',
                pointerEvents: 'none',
                display: 'inline-flex',
              },
            },
            h(Icon, { name: 'search', size: 12 }),
          ),
          h('input', {
            type: 'text',
            className: 'pm-input',
            value: search,
            onChange: (e) => setSearch(e.target.value),
            placeholder: 'Search title, content, or #tag...',
            style: { paddingLeft: '26px', paddingRight: search ? '24px' : '9px' },
          }),
          search
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'pm-icon-btn',
                  style: {
                    position: 'absolute',
                    right: '2px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: '20px',
                    height: '20px',
                  },
                  onClick: () => setSearch(''),
                  title: 'Clear search',
                },
                h(Icon, { name: 'x', size: 11 }),
              )
            : null,
        ),
      ),

      /* Scrollable Main Area */
      h(
        'div',
        {
          style: {
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          },
        },
        state.error
          ? h(
              'div',
              {
                style: {
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid rgba(220, 38, 38, 0.35)',
                  background: 'rgba(220, 38, 38, 0.08)',
                  color: 'var(--pm-danger)',
                  fontSize: '12px',
                },
              },
              state.error,
            )
          : null,

        /* Inline Add / Edit Form */
        formOpen
          ? h(
              'form',
              {
                className: 'pm-card',
                style: {
                  borderColor: 'color-mix(in srgb, var(--pm-primary) 42%, var(--pm-border))',
                  background: 'color-mix(in srgb, var(--pm-primary) 4%, var(--pm-card))',
                },
                onSubmit: handleSubmit,
              },
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  },
                },
                h(
                  'span',
                  { style: { fontSize: '12.5px', fontWeight: 600 } },
                  editingId ? 'Edit Memory' : 'New Project Memory',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'pm-icon-btn',
                    onClick: () => {
                      setFormOpen(false);
                      resetForm();
                    },
                    title: 'Close form',
                  },
                  h(Icon, { name: 'x', size: 13 }),
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
                h('input', {
                  type: 'text',
                  className: 'pm-input',
                  style: { flex: '1 1 240px' },
                  value: title,
                  onChange: (e) => setTitle(e.target.value),
                  placeholder: 'Title (e.g. "ESM Relative Imports" or "ADR-04: Auth Tokens")',
                  autoFocus: true,
                }),
                h(
                  'div',
                  { className: 'pm-tabs' },
                  CATEGORIES.filter((c) => c.id !== 'all').map((cat) =>
                    h(
                      'button',
                      {
                        key: cat.id,
                        type: 'button',
                        className: 'pm-btn',
                        'data-active': category === cat.id ? 'true' : 'false',
                        onClick: () => setCategory(cat.id),
                      },
                      cat.label,
                    ),
                  ),
                ),
              ),
              h('textarea', {
                className: 'pm-textarea',
                value: content,
                onChange: (e) => setContent(e.target.value),
                placeholder:
                  category === 'command'
                    ? 'Enter shell command and brief explanation...'
                    : 'Write the durable rule, decision, pitfall, or note...',
              }),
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
                  { style: { display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 240px' } },
                  h('input', {
                    type: 'text',
                    className: 'pm-input',
                    style: { maxWidth: '240px' },
                    value: tagsInput,
                    onChange: (e) => setTagsInput(e.target.value),
                    placeholder: 'Tags (comma-separated)',
                  }),
                  h(
                    'label',
                    {
                      style: {
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        fontSize: '11.5px',
                        cursor: 'pointer',
                        userSelect: 'none',
                      },
                    },
                    h('input', {
                      type: 'checkbox',
                      checked: pinned,
                      onChange: (e) => setPinned(e.target.checked),
                    }),
                    'Pin for auto-inject',
                  ),
                ),
                h(
                  'div',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'pm-btn pm-btn-outline',
                      onClick: () => {
                        setFormOpen(false);
                        resetForm();
                      },
                    },
                    'Cancel',
                  ),
                  h(
                    'button',
                    {
                      type: 'submit',
                      className: 'pm-btn pm-btn-primary',
                      disabled: saving,
                    },
                    saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Memory',
                  ),
                ),
              ),
            )
          : null,

        /* Memory Cards */
        filteredItems.length === 0
          ? h(
              'div',
              {
                style: {
                  padding: '32px 16px',
                  textAlign: 'center',
                  color: 'var(--pm-muted)',
                  fontSize: '12.5px',
                  border: '1px dashed var(--pm-border)',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '8px',
                },
              },
              h(Icon, { name: 'bookmark', size: 22, color: 'var(--pm-muted)' }),
              h(
                'div',
                null,
                state.items.length === 0
                  ? 'No project memories yet. Add rules, ADRs, pitfalls, or commands—or use /remember in chat.'
                  : 'No memories match the current filter.',
              ),
              state.items.length === 0 && !formOpen
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'pm-btn pm-btn-primary',
                      onClick: openNewForm,
                    },
                    h(Icon, { name: 'plus', size: 12 }),
                    'Create First Memory',
                  )
                : null,
            )
          : filteredItems.map((item) =>
              h(
                'article',
                {
                  key: item.id,
                  className: 'pm-card',
                  'data-pinned': item.pinned ? 'true' : 'false',
                },
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '8px',
                    },
                  },
                  h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        flexWrap: 'wrap',
                        minWidth: 0,
                      },
                    },
                    h(CategoryBadge, { category: item.category }),
                    h(
                      'span',
                      { style: { fontSize: '13px', fontWeight: 600, wordBreak: 'break-word' } },
                      item.title,
                    ),
                    item.pinned
                      ? h(
                          'span',
                          {
                            style: {
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              fontSize: '10.5px',
                              color: 'var(--pm-primary)',
                              fontWeight: 500,
                            },
                            title: 'Pinned for automatic prompt injection',
                          },
                          h(Icon, { name: 'pin', size: 11, color: 'var(--pm-primary)' }),
                          'Pinned',
                        )
                      : null,
                  ),
                  h(
                    'div',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 } },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'pm-icon-btn',
                        title: item.pinned ? 'Unpin memory' : 'Pin memory',
                        onClick: () => void handleTogglePin(item),
                      },
                      h(Icon, {
                        name: 'pin',
                        size: 13,
                        color: item.pinned ? 'var(--pm-primary)' : undefined,
                      }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'pm-icon-btn',
                        title: 'Edit memory',
                        onClick: () => openEditForm(item),
                      },
                      h(Icon, { name: 'edit', size: 13 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'pm-icon-btn pm-icon-btn-danger',
                        title: 'Delete memory',
                        onClick: () => void handleDelete(item),
                      },
                      h(Icon, { name: 'trash', size: 13 }),
                    ),
                  ),
                ),

                item.category === 'command'
                  ? h('pre', { className: 'pm-code-block' }, item.content)
                  : h(
                      'div',
                      {
                        style: {
                          fontSize: '12.5px',
                          lineHeight: 1.5,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        },
                      },
                      item.content,
                    ),

                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                      marginTop: '2px',
                    },
                  },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' } },
                    item.tags.map((tag) =>
                      h('span', { key: tag, className: 'pm-tag' }, `#${tag}`),
                    ),
                  ),
                  h(
                    'span',
                    { style: { fontSize: '10.5px', color: 'var(--pm-muted)' } },
                    formatShortDate(item.updatedAt),
                  ),
                ),
              ),
            ),
      ),
    );
  }

  /* ── Register Slots, Surface & Command ── */
  const disposables = [
    sdk.ui.registerSlot({
      id: 'memory-indicator',
      slot: 'composer-toolbar',
      order: 20,
      render: ComposerMemoryIndicator,
    }),
    sdk.ui.registerSlot({
      id: 'memory-quick-list',
      slot: 'sidebar-section',
      order: 25,
      render: SidebarMemoryQuickList,
    }),
    sdk.ui.registerSurface({
      id: 'memory-studio',
      title: 'Project Memory',
      icon: 'sparkles',
      singleton: true,
      render: MemoryStudioSurface,
    }),
    sdk.ui.registerCommand({
      id: 'open-studio',
      title: 'Project Memory: Open Memory Studio',
      run: () => openStudio(),
    }),
  ];

  return () => {
    for (const dispose of disposables) {
      try {
        dispose?.();
      } catch {
        /* Ignore idempotent disposal errors. */
      }
    }
    listeners.clear();
    stateByProject.clear();
    cleanupStyles?.();
    cleanupStyles = null;
  };
}

export function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
