/**
 * Agent Guard — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Uses bare `import React from 'react'` resolved to Atelier's single React instance.
 * Provides:
 * - Composer toolbar mode cycler + quick console trigger
 * - Status bar shield & blocked-count indicator
 * - 2-tab native Atelier Audit Console (Policy & Rules / Audit Log)
 * - Persistent storage hydration synced to the backend worker
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.agent-guard';
const STYLE_ID = 'agent-guard-scoped-styles';
const STORAGE_KEY = 'guard-policy';
const MODE_ORDER = ['standard', 'strict', 'observe'];

const MODE_META = {
  strict: {
    label: 'Strict',
    shortLabel: 'Strict',
    color: '#dc2626',
    bg: 'rgba(220, 38, 38, 0.12)',
    border: 'rgba(220, 38, 38, 0.28)',
    description: 'Enforces all standard rules plus strict shell rules (blocks curl|sh pipes and chmod 777).',
  },
  standard: {
    label: 'Standard',
    shortLabel: 'Standard',
    color: '#2f6f4e',
    bg: 'rgba(47, 111, 78, 0.12)',
    border: 'rgba(47, 111, 78, 0.28)',
    description: 'Blocks destructive deletes, git force pushes, hard resets, secret file writes, and custom protected paths.',
  },
  observe: {
    label: 'Observe',
    shortLabel: 'Observe',
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.12)',
    border: 'rgba(217, 119, 6, 0.28)',
    description: 'Audit-only mode: allows all tool calls while logging what would have been blocked.',
  },
};

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --ag-radius: var(--radius-sm, 6px);
  --ag-hover: var(--ui-accent, #e9ebef);
  --ag-active: var(--ui-selected, #e2e4ea);
  --ag-border: var(--ui-border, #e4e5e9));
  --ag-muted: var(--ui-muted-foreground, #595d66);
  --ag-surface: var(--ui-muted, #eceef3));
  color: var(--ui-foreground, #141518);
    font-family: var(--font-body, system-ui, sans-serif);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--ag-radius);
  padding: 3px 8px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn:hover {
  background: var(--ag-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn[data-active="true"] {
  background: var(--ag-active);
  border-color: color-mix(in srgb, var(--ui-primary, #18181b) 32%, transparent);
  font-weight: 600;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn-outline {
  border-color: var(--ag-border);
  background: var(--ui-background, #f4f5f8);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn-primary {
  background: var(--ui-primary, #18181b);
  color: #ffffff;
  border-color: transparent;
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-btn-primary:hover {
  filter: brightness(1.06);
  background: var(--ui-primary, #18181b);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-icon-btn:hover {
  background: var(--ag-hover);
  color: var(--ui-foreground, #141518);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ag-border);
  background: var(--ui-background, #f4f5f8);
  color: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-pill-btn:hover {
  background: var(--ag-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--ag-surface);
  border: 1px solid var(--ag-border);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-card {
  border: 1px solid var(--ag-border);
  border-radius: 8px;
  background: var(--ui-background, #f4f5f8);
  padding: 12px 14px;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-input {
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--ag-radius);
  border: 1px solid var(--ag-border);
  background: var(--ui-background, #f4f5f8);
  color: inherit;
  font-size: 12px;
  outline: none;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-input:focus {
  border-color: var(--ui-primary, #18181b);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-switch {
  position: relative;
  width: 34px;
  height: 19px;
  border-radius: 999px;
  border: 1px solid var(--ag-border);
  background: var(--ag-surface);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 140ms ease, border-color 140ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-switch[data-checked="true"] {
  background: var(--ui-primary, #18181b);
  border-color: var(--ui-primary, #18181b);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition: transform 140ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-switch[data-checked="true"] .ag-switch-thumb {
  transform: translateX(15px);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-table th {
  text-align: left;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ag-muted);
  padding: 8px 10px;
  border-bottom: 1px solid var(--ag-border);
  background: var(--ag-surface);
}
[data-plugin-id="${PLUGIN_ID}"] .ag-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--ag-border);
  vertical-align: top;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-table tr:last-child td {
  border-bottom: none;
}
[data-plugin-id="${PLUGIN_ID}"] .ag-table tbody tr:hover {
  background: var(--ag-hover);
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
    strokeWidth: 1.85,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'inline-block' },
    'aria-hidden': true,
  };
  switch (name) {
    case 'shield':
      return h('svg', common, h('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }));
    case 'shield-check':
      return h(
        'svg',
        common,
        h('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }),
        h('polyline', { points: '9 12 11 14 15 10' }),
      );
    case 'shield-alert':
      return h(
        'svg',
        common,
        h('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }),
        h('line', { x1: 12, y1: 8, x2: 12, y2: 12 }),
        h('line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }),
      );
    case 'lock':
      return h(
        'svg',
        common,
        h('rect', { x: 3, y: 11, width: 18, height: 11, rx: 2, ry: 2 }),
        h('path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }),
      );
    case 'alert':
      return h(
        'svg',
        common,
        h('path', { d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' }),
        h('line', { x1: 12, y1: 9, x2: 12, y2: 13 }),
        h('line', { x1: 12, y1: 17, x2: 12.01, y2: 17 }),
      );
    case 'eye':
      return h(
        'svg',
        common,
        h('path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }),
        h('circle', { cx: 12, cy: 12, r: 3 }),
      );
    case 'console':
      return h(
        'svg',
        common,
        h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
        h('polyline', { points: '7 10 10 12 7 14' }),
        h('line', { x1: 12, y1: 14, x2: 17, y2: 14 }),
      );
    case 'plus':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }),
        h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
      );
    case 'trash':
      return h(
        'svg',
        common,
        h('polyline', { points: '3 6 5 6 21 6' }),
        h('path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
        h('path', { d: 'M10 11v6' }),
        h('path', { d: 'M14 11v6' }),
      );
    case 'refresh':
      return h(
        'svg',
        common,
        h('polyline', { points: '23 4 23 10 17 10' }),
        h('path', { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' }),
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

function formatTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso);
  }
}

function modeIconName(mode) {
  if (mode === 'strict') return 'shield-alert';
  if (mode === 'observe') return 'eye';
  return 'shield-check';
}

let cleanupStyles = null;
let cleanupDisposables = [];

export function activate(sdk) {
  cleanupStyles = injectStyles();
  cleanupDisposables = [];

  /* ── Shared Reactive Store across Slots & Audit Console ── */
  const listeners = new Set();
  const store = {
    mode: 'standard',
    rules: [],
    customBlockedPaths: [],
    stats: {
      totalChecks: 0,
      blockedCount: 0,
      allowedCount: 0,
      observedCount: 0,
      afterToolCount: 0,
      runsCompleted: 0,
      lastEventAt: null,
    },
    auditEntries: [],
    loading: true,
    error: '',
  };

  function notify() {
    const snapshot = {
      mode: store.mode,
      rules: store.rules,
      customBlockedPaths: store.customBlockedPaths,
      stats: { ...store.stats },
      auditEntries: store.auditEntries,
      loading: store.loading,
      error: store.error,
    };
    for (const fn of listeners) fn(snapshot);
  }

  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : 'global';
  }

  function applyPolicySnapshot(policy) {
    if (!policy || typeof policy !== 'object') return;
    if (typeof policy.mode === 'string' && MODE_META[policy.mode]) {
      store.mode = policy.mode;
    }
    if (Array.isArray(policy.rules)) {
      store.rules = policy.rules;
    }
    if (Array.isArray(policy.customBlockedPaths)) {
      store.customBlockedPaths = policy.customBlockedPaths;
    }
    if (policy.stats && typeof policy.stats === 'object') {
      store.stats = { ...store.stats, ...policy.stats };
    }
  }

  async function persistPolicy(projectId) {
    const scope = scopeKey(projectId ?? sdk.context.getActiveProjectId());
    const ruleStates = {};
    for (const r of store.rules) {
      if (r?.id) ruleStates[r.id] = Boolean(r.enabled);
    }
    try {
      await sdk.storage.put(
        STORAGE_KEY,
        {
          mode: store.mode,
          ruleStates,
          customBlockedPaths: store.customBlockedPaths,
        },
        scope,
      );
    } catch {
      /* Ignore transient storage write errors. */
    }
  }

  async function refreshFromWorker(projectId) {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const [policy, audit] = await Promise.all([
        sdk.worker.call('policy.get', {}, callOpts),
        sdk.worker.call('audit.list', { filter: 'all', limit: 200 }, callOpts),
      ]);
      applyPolicySnapshot(policy);
      if (Array.isArray(audit?.entries)) {
        store.auditEntries = audit.entries;
      }
      if (audit?.stats && typeof audit.stats === 'object') {
        store.stats = { ...store.stats, ...audit.stats };
      }
      store.error = '';
    } catch (err) {
      store.error = String(err?.message || err);
    } finally {
      store.loading = false;
      notify();
    }
  }

  async function hydrateAndSync(projectId) {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const scope = scopeKey(pid);
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const saved = await sdk.storage.get(STORAGE_KEY, scope);
      const val = saved?.value && typeof saved.value === 'object' ? saved.value : null;
      if (val) {
        if (typeof val.mode === 'string' && MODE_META[val.mode]) {
          await sdk.worker.call('policy.setMode', { mode: val.mode }, callOpts);
        }
        if (val.ruleStates && typeof val.ruleStates === 'object') {
          for (const [ruleId, enabled] of Object.entries(val.ruleStates)) {
            if (typeof enabled === 'boolean') {
              try {
                await sdk.worker.call('policy.toggleRule', { ruleId, enabled }, callOpts);
              } catch {
                /* Skip removed/unknown rules from older versions. */
              }
            }
          }
        }
        if (Array.isArray(val.customBlockedPaths)) {
          await sdk.worker.call(
            'policy.setCustomPaths',
            { paths: val.customBlockedPaths.filter((p) => typeof p === 'string') },
            callOpts,
          );
        }
      }
    } catch {
      /* Proceed with worker defaults if storage is unavailable. */
    }
    await refreshFromWorker(pid);
  }

  async function setMode(nextMode, showToast = false) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call('policy.setMode', { mode: nextMode }, callOpts);
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
      if (showToast) {
        const meta = MODE_META[nextMode] || MODE_META.standard;
        sdk.ui.toast({
          message: `Agent Guard: ${meta.label} mode`,
          detail: meta.description,
          tone: nextMode === 'strict' ? 'warning' : nextMode === 'observe' ? 'info' : 'success',
          durationMs: 2200,
        });
      }
    } catch (err) {
      store.error = String(err?.message || err);
      notify();
      sdk.ui.toast({
        message: 'Failed to update Agent Guard mode',
        detail: store.error,
        tone: 'error',
        durationMs: 2600,
      });
    }
  }

  async function cycleMode() {
    const idx = MODE_ORDER.indexOf(store.mode);
    const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
    await setMode(nextMode, true);
  }

  async function toggleRule(ruleId, enabled) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call('policy.toggleRule', { ruleId, enabled }, callOpts);
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = String(err?.message || err);
      notify();
    }
  }

  async function setCustomPaths(paths) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call('policy.setCustomPaths', { paths }, callOpts);
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = String(err?.message || err);
      notify();
    }
  }

  async function clearAudit() {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const res = await sdk.worker.call('audit.clear', {}, callOpts);
      store.auditEntries = [];
      if (res?.stats) store.stats = { ...store.stats, ...res.stats };
      store.error = '';
      notify();
      sdk.ui.toast({ message: 'Agent Guard audit log cleared', tone: 'info', durationMs: 1800 });
    } catch (err) {
      store.error = String(err?.message || err);
      notify();
    }
  }

  function openAuditConsole() {
    sdk.ui.openSurface({
      surfaceId: 'audit-console',
      resourceKey: 'audit-console',
      title: 'Agent Guard Console',
    });
  }

  function useGuardState() {
    const [snap, setSnap] = useState(() => ({
      mode: store.mode,
      rules: store.rules,
      customBlockedPaths: store.customBlockedPaths,
      stats: { ...store.stats },
      auditEntries: store.auditEntries,
      loading: store.loading,
      error: store.error,
    }));

    useEffect(() => {
      listeners.add(setSnap);
      return () => {
        listeners.delete(setSnap);
      };
    }, []);

    return snap;
  }

  /* ── Worker Event Subscription & Project Lifecycle Sync ── */
  let unsubWorkerEvent = null;
  let active = true;

  function subscribeWorkerEvents(projectId) {
    unsubWorkerEvent?.();
    unsubWorkerEvent = null;
    const opts = projectId ? { projectId } : undefined;
    void sdk.worker
      .onEvent((evt) => {
        if (!active) return;
        if (evt?.event === 'guard.updated') {
          void refreshFromWorker(projectId);
        }
      }, opts)
      .then((fn) => {
        if (active) unsubWorkerEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);
  }

  const initialProjectId = sdk.context.getActiveProjectId();
  void hydrateAndSync(initialProjectId);
  subscribeWorkerEvents(initialProjectId);

  const unsubProject = sdk.context.onActiveProjectChange((nextProjectId) => {
    void hydrateAndSync(nextProjectId);
    subscribeWorkerEvents(nextProjectId);
  });
  cleanupDisposables.push(unsubProject);
  cleanupDisposables.push(() => {
    active = false;
    unsubWorkerEvent?.();
    unsubWorkerEvent = null;
  });

  /* ── 1. Composer Toolbar Slot: Mode Cycler + Console Trigger ── */
  function GuardModeToggleSlot() {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] || MODE_META.standard;

    return h(
      'div',
      {
        'data-plugin-id': PLUGIN_ID,
        style: { display: 'inline-flex', alignItems: 'center', gap: '3px' },
      },
      h(
        'button',
        {
          type: 'button',
          className: 'ag-pill-btn',
          onClick: () => void cycleMode(),
          title: `Agent Guard (${meta.label}) — click to cycle mode`,
          style: {
            borderColor: meta.border,
            background: meta.bg,
            color: meta.color,
          },
        },
        h(Icon, { name: modeIconName(snap.mode), size: 12, color: meta.color }),
        h('span', null, `Guard: ${meta.shortLabel}`),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'ag-icon-btn',
          onClick: openAuditConsole,
          title: 'Open Agent Guard Console',
          style: { width: '22px', height: '22px' },
        },
        h(Icon, { name: 'console', size: 12 }),
      ),
    );
  }

  /* ── 2. Status Bar Slot: Shield + Mode + Blocked Count ── */
  function GuardStatusBarSlot() {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] || MODE_META.standard;
    const blocked = snap.stats?.blockedCount || 0;

    return h(
      'div',
      {
        'data-plugin-id': PLUGIN_ID,
        style: { display: 'inline-flex', alignItems: 'center' },
      },
      h(
        'button',
        {
          type: 'button',
          className: 'ag-btn',
          onClick: openAuditConsole,
          title: `Agent Guard (${meta.label}) · ${blocked} blocked tool call(s). Click to open Audit Console.`,
          style: { padding: '2px 6px', gap: '5px' },
        },
        h(Icon, {
          name: blocked > 0 ? 'shield-alert' : modeIconName(snap.mode),
          size: 12,
          color: blocked > 0 ? '#dc2626' : meta.color,
        }),
        h('span', { style: { fontWeight: 500 } }, `Shield · ${meta.shortLabel}`),
        h('span', { style: { color: 'var(--ag-muted)' } }, '·'),
        h(
          'span',
          {
            style: {
              color: blocked > 0 ? '#dc2626' : 'var(--ag-muted)',
              fontWeight: blocked > 0 ? 600 : 400,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            },
          },
          `${blocked} blocked`,
        ),
      ),
    );
  }

  /* ── 3. Main Surface: Agent Guard Console (2-Tab Native View) ── */
  function AuditConsoleSurface() {
    const snap = useGuardState();
    const [activeTab, setActiveTab] = useState('policy');
    const [auditFilter, setAuditFilter] = useState('all');
    const [newPath, setNewPath] = useState('');

    useEffect(() => {
      void refreshFromWorker();
    }, []);

    const meta = MODE_META[snap.mode] || MODE_META.standard;

    const filteredAudit = useMemo(() => {
      if (auditFilter === 'blocked') return snap.auditEntries.filter((e) => e.status === 'blocked');
      if (auditFilter === 'allowed') return snap.auditEntries.filter((e) => e.status === 'allowed');
      return snap.auditEntries;
    }, [snap.auditEntries, auditFilter]);

    const blockedTotal = useMemo(
      () => snap.auditEntries.filter((e) => e.status === 'blocked').length,
      [snap.auditEntries],
    );
    const allowedTotal = useMemo(
      () => snap.auditEntries.filter((e) => e.status === 'allowed').length,
      [snap.auditEntries],
    );

    const handleAddPath = useCallback(
      (e) => {
        e?.preventDefault?.();
        const trimmed = newPath.trim();
        if (!trimmed) return;
        if (snap.customBlockedPaths.includes(trimmed)) {
          setNewPath('');
          return;
        }
        void setCustomPaths([...snap.customBlockedPaths, trimmed]);
        setNewPath('');
      },
      [newPath, snap.customBlockedPaths],
    );

    const handleRemovePath = useCallback(
      (target) => {
        void setCustomPaths(snap.customBlockedPaths.filter((p) => p !== target));
      },
      [snap.customBlockedPaths],
    );

    return h(
      'div',
      {
        'data-plugin-id': PLUGIN_ID,
        style: {
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          background: 'var(--ui-background, #f4f5f8)',
          overflow: 'hidden',
        },
      },
      /* Header Bar */
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '12px 16px',
            borderBottom: '1px solid var(--ag-border)',
            background: 'var(--ag-surface)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 } },
          h(
            'div',
            {
              style: {
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: meta.bg,
                border: `1px solid ${meta.border}`,
                color: meta.color,
                flexShrink: 0,
              },
            },
            h(Icon, { name: modeIconName(snap.mode), size: 16, color: meta.color }),
          ),
          h(
            'div',
            { style: { minWidth: 0 } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              h('span', { style: { fontSize: '14px', fontWeight: 600 } }, 'Agent Guard Console'),
              h(
                'span',
                {
                  className: 'ag-badge',
                  style: { background: meta.bg, color: meta.color, border: `1px solid ${meta.border}` },
                },
                meta.label,
              ),
            ),
            h(
              'div',
              { style: { fontSize: '11px', color: 'var(--ag-muted)', marginTop: '1px' } },
              `${snap.stats.totalChecks} checked · ${snap.stats.blockedCount} blocked · ${snap.stats.allowedCount} allowed · ${snap.stats.runsCompleted} run(s)`,
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h(
            'div',
            { className: 'ag-segmented' },
            h(
              'button',
              {
                type: 'button',
                className: 'ag-btn',
                'data-active': activeTab === 'policy',
                onClick: () => setActiveTab('policy'),
              },
              h(Icon, { name: 'lock', size: 12 }),
              'Policy & Rules',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'ag-btn',
                'data-active': activeTab === 'audit',
                onClick: () => setActiveTab('audit'),
              },
              h(Icon, { name: 'console', size: 12 }),
              'Audit Log',
              snap.auditEntries.length > 0
                ? h(
                    'span',
                    {
                      className: 'ag-badge',
                      style: {
                        background: blockedTotal > 0 ? 'rgba(220, 38, 38, 0.14)' : 'var(--ag-hover)',
                        color: blockedTotal > 0 ? '#dc2626' : 'var(--ag-muted)',
                        padding: '0 5px',
                      },
                    },
                    String(snap.auditEntries.length),
                  )
                : null,
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ag-icon-btn',
              title: 'Refresh from worker',
              onClick: () => void refreshFromWorker(),
            },
            h(Icon, { name: 'refresh', size: 13 }),
          ),
        ),
      ),

      snap.error
        ? h(
            'div',
            {
              style: {
                padding: '8px 16px',
                fontSize: '12px',
                color: '#dc2626',
                background: 'rgba(220, 38, 38, 0.08)',
                borderBottom: '1px solid rgba(220, 38, 38, 0.2)',
              },
            },
            snap.error,
          )
        : null,

      /* Scrollable Body */
      h(
        'div',
        {
          style: {
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          },
        },
        activeTab === 'policy'
          ? h(
              React.Fragment,
              null,
              /* Mode Selector Card */
              h(
                'div',
                { className: 'ag-card', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
                  h(
                    'div',
                    null,
                    h('div', { style: { fontSize: '13px', fontWeight: 600 } }, 'Enforcement Mode'),
                    h('div', { style: { fontSize: '11px', color: 'var(--ag-muted)', marginTop: '2px' } }, meta.description),
                  ),
                  h(
                    'div',
                    { className: 'ag-segmented' },
                    ...['strict', 'standard', 'observe'].map((modeKey) => {
                      const m = MODE_META[modeKey];
                      const isCurrent = snap.mode === modeKey;
                      return h(
                        'button',
                        {
                          key: modeKey,
                          type: 'button',
                          className: 'ag-btn',
                          'data-active': isCurrent,
                          style: isCurrent
                            ? {
                                background: m.bg,
                                borderColor: m.border,
                                color: m.color,
                                padding: '4px 10px',
                              }
                            : { padding: '4px 10px' },
                          onClick: () => void setMode(modeKey, true),
                        },
                        h(Icon, { name: modeIconName(modeKey), size: 12, color: isCurrent ? m.color : undefined }),
                        m.label,
                      );
                    }),
                  ),
                ),
              ),

              /* Built-in Security Rules */
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                  h('span', { style: { fontSize: '12px', fontWeight: 600, color: 'var(--ag-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' } }, 'Built-in Protection Rules'),
                  h('span', { style: { fontSize: '11px', color: 'var(--ag-muted)' } }, 'Evaluated on fail-closed beforeToolCall hook'),
                ),
                h(
                  'div',
                  { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '10px' } },
                  ...snap.rules.map((rule) => {
                    const inactiveInMode = rule.strictOnly && snap.mode !== 'strict';
                    const severityColor =
                      rule.severity === 'critical'
                        ? '#dc2626'
                        : rule.severity === 'high'
                          ? '#d97706'
                          : '#2563eb';
                    return h(
                      'div',
                      {
                        key: rule.id,
                        className: 'ag-card',
                        style: {
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          opacity: !rule.enabled || inactiveInMode ? 0.68 : 1,
                        },
                      },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' } },
                        h(
                          'div',
                          { style: { minWidth: 0 } },
                          h(
                            'div',
                            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                            h('span', { style: { fontSize: '12.5px', fontWeight: 600 } }, rule.title),
                            h(
                              'span',
                              {
                                className: 'ag-badge',
                                style: {
                                  background: `color-mix(in srgb, ${severityColor} 12%, transparent)`,
                                  color: severityColor,
                                },
                              },
                              rule.severity,
                            ),
                            rule.strictOnly
                              ? h(
                                  'span',
                                  {
                                    className: 'ag-badge',
                                    style: { background: 'var(--ag-surface)', color: 'var(--ag-muted)', border: '1px solid var(--ag-border)' },
                                  },
                                  'Strict only',
                                )
                              : null,
                          ),
                          h(
                            'div',
                            { style: { fontSize: '11.5px', color: 'var(--ag-muted)', marginTop: '4px', lineHeight: 1.45 } },
                            rule.description,
                          ),
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            role: 'switch',
                            'aria-checked': Boolean(rule.enabled),
                            'aria-label': `Toggle ${rule.title}`,
                            className: 'ag-switch',
                            'data-checked': Boolean(rule.enabled),
                            onClick: () => void toggleRule(rule.id, !rule.enabled),
                          },
                          h('span', { className: 'ag-switch-thumb' }),
                        ),
                      ),
                      h(
                        'div',
                        {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            paddingTop: '6px',
                            borderTop: '1px solid var(--ag-border)',
                            fontSize: '11px',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                            color: 'var(--ag-muted)',
                          },
                        },
                        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, rule.patternSummary),
                        h('span', { style: { flexShrink: 0, opacity: 0.8 } }, rule.id),
                      ),
                    );
                  }),
                ),
              ),

              /* Custom Protected Paths */
              h(
                'div',
                { className: 'ag-card', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h(
                  'div',
                  null,
                  h('div', { style: { fontSize: '13px', fontWeight: 600 } }, 'Custom Protected Paths'),
                  h(
                    'div',
                    { style: { fontSize: '11px', color: 'var(--ag-muted)', marginTop: '2px' } },
                    'Add file paths, directory prefixes, or glob patterns (e.g. secrets/, *.prod.json, infra/terraform.tfstate) to block writes and shell mutations.',
                  ),
                ),
                h(
                  'form',
                  {
                    onSubmit: handleAddPath,
                    style: { display: 'flex', alignItems: 'center', gap: '8px' },
                  },
                  h('input', {
                    type: 'text',
                    className: 'ag-input',
                    value: newPath,
                    onChange: (e) => setNewPath(e.target.value),
                    placeholder: 'e.g. secrets/, *.prod.json, config/keys/*',
                  }),
                  h(
                    'button',
                    {
                      type: 'submit',
                      className: 'ag-btn ag-btn-primary',
                      style: { height: '30px', padding: '0 12px', fontSize: '12px' },
                      disabled: !newPath.trim(),
                    },
                    h(Icon, { name: 'plus', size: 13, color: 'currentColor' }),
                    'Add',
                  ),
                ),
                snap.customBlockedPaths.length === 0
                  ? h(
                      'div',
                      { style: { fontSize: '11.5px', color: 'var(--ag-muted)', padding: '4px 2px' } },
                      'No custom protected paths configured yet.',
                    )
                  : h(
                      'div',
                      { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
                      ...snap.customBlockedPaths.map((pattern) =>
                        h(
                          'span',
                          {
                            key: pattern,
                            style: {
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: '1px solid var(--ag-border)',
                              background: 'var(--ag-surface)',
                              fontSize: '11.5px',
                              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                            },
                          },
                          h(Icon, { name: 'lock', size: 11, color: 'var(--ag-muted)' }),
                          h('span', null, pattern),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'ag-icon-btn',
                              style: { width: '16px', height: '16px' },
                              title: `Remove ${pattern}`,
                              onClick: () => handleRemovePath(pattern),
                            },
                            h(Icon, { name: 'x', size: 11 }),
                          ),
                        ),
                      ),
                    ),
              ),
            )
          : /* Audit Log Tab */
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
                h(
                  'div',
                  { className: 'ag-segmented' },
                  ...[
                    { key: 'all', label: `All (${snap.auditEntries.length})` },
                    { key: 'blocked', label: `Blocked (${blockedTotal})` },
                    { key: 'allowed', label: `Allowed (${allowedTotal})` },
                  ].map((item) =>
                    h(
                      'button',
                      {
                        key: item.key,
                        type: 'button',
                        className: 'ag-btn',
                        'data-active': auditFilter === item.key,
                        onClick: () => setAuditFilter(item.key),
                      },
                      item.label,
                    ),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ag-btn ag-btn-outline',
                    onClick: () => void clearAudit(),
                    disabled: snap.auditEntries.length === 0,
                  },
                  h(Icon, { name: 'trash', size: 12 }),
                  'Clear Log',
                ),
              ),
              h(
                'div',
                {
                  className: 'ag-card',
                  style: { padding: 0, overflow: 'hidden' },
                },
                filteredAudit.length === 0
                  ? h(
                      'div',
                      {
                        style: {
                          padding: '32px 16px',
                          textAlign: 'center',
                          color: 'var(--ag-muted)',
                          fontSize: '12px',
                        },
                      },
                      snap.auditEntries.length === 0
                        ? 'No tool calls audited yet. Events appear here in real time as agents run.'
                        : 'No audit entries match the selected filter.',
                    )
                  : h(
                      'div',
                      { style: { overflowX: 'auto' } },
                      h(
                        'table',
                        { className: 'ag-table' },
                        h(
                          'thead',
                          null,
                          h(
                            'tr',
                            null,
                            h('th', { style: { width: '92px' } }, 'Time'),
                            h('th', { style: { width: '150px' } }, 'Tool'),
                            h('th', null, 'Rule / Reason'),
                            h('th', { style: { width: '96px' } }, 'Status'),
                          ),
                        ),
                        h(
                          'tbody',
                          null,
                          ...filteredAudit.map((entry) => {
                            const isBlocked = entry.status === 'blocked';
                            const isObservedMatch = !isBlocked && entry.observedMatch;
                            const statusBg = isBlocked
                              ? 'rgba(220, 38, 38, 0.14)'
                              : isObservedMatch
                                ? 'rgba(217, 119, 6, 0.14)'
                                : 'rgba(22, 163, 74, 0.14)';
                            const statusColor = isBlocked
                              ? '#dc2626'
                              : isObservedMatch
                                ? '#d97706'
                                : '#16a34a';

                            return h(
                              'tr',
                              { key: entry.id },
                              h(
                                'td',
                                {
                                  style: {
                                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                                    fontSize: '11px',
                                    color: 'var(--ag-muted)',
                                    whiteSpace: 'nowrap',
                                  },
                                },
                                formatTime(entry.timestamp),
                              ),
                              h(
                                'td',
                                null,
                                h(
                                  'div',
                                  {
                                    style: {
                                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                                      fontWeight: 600,
                                      fontSize: '11.5px',
                                    },
                                  },
                                  entry.toolName,
                                ),
                                entry.targetPreview
                                  ? h(
                                      'div',
                                      {
                                        style: {
                                          fontSize: '10.5px',
                                          color: 'var(--ag-muted)',
                                          maxWidth: '220px',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          whiteSpace: 'nowrap',
                                          marginTop: '2px',
                                        },
                                        title: entry.targetPreview,
                                      },
                                      entry.targetPreview,
                                    )
                                  : null,
                              ),
                              h(
                                'td',
                                null,
                                entry.ruleId
                                  ? h(
                                      'span',
                                      {
                                        className: 'ag-badge',
                                        style: {
                                          background: 'var(--ag-surface)',
                                          border: '1px solid var(--ag-border)',
                                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                                          marginRight: '6px',
                                        },
                                      },
                                      entry.ruleId,
                                    )
                                  : null,
                                h('span', { style: { fontSize: '12px' } }, entry.reason || '—'),
                              ),
                              h(
                                'td',
                                null,
                                h(
                                  'span',
                                  {
                                    className: 'ag-badge',
                                    style: { background: statusBg, color: statusColor },
                                  },
                                  isBlocked ? 'Blocked' : isObservedMatch ? 'Observed' : 'Allowed',
                                ),
                              ),
                            );
                          }),
                        ),
                      ),
                    ),
              ),
            ),
      ),
    );
  }

  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: 'guard-mode-toggle',
      slot: 'composer-toolbar',
      title: 'Agent Guard Mode',
      order: 10,
      render: GuardModeToggleSlot,
    }),
  );

  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: 'guard-status',
      slot: 'status-bar',
      title: 'Agent Guard Status',
      order: 15,
      render: GuardStatusBarSlot,
    }),
  );

  cleanupDisposables.push(
    sdk.ui.registerSurface({
      id: 'audit-console',
      title: 'Agent Guard Console',
      icon: 'wrench',
      singleton: true,
      render: AuditConsoleSurface,
    }),
  );

  cleanupDisposables.push(
    sdk.ui.registerCommand({
      id: 'open-console',
      title: 'Agent Guard: Open Security & Audit Console',
      run: openAuditConsole,
    }),
  );
}

export function deactivate() {
  for (const dispose of cleanupDisposables) {
    try {
      dispose?.();
    } catch {
      /* Ignore disposal errors. */
    }
  }
  cleanupDisposables = [];
  cleanupStyles?.();
  cleanupStyles = null;
}
