/**
 * Task Runner — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Contributes:
 * - bottom-drawer slot ("task-drawer"): split-pane discovered/pinned task runner + live streaming output
 * - status-bar slot ("task-status"): compact live status indicator opening task-console
 * - task-console surface ("task-console"): full-size task & test console with History tab
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.task-runner';
const STYLE_ID = 'tr-plugin-scoped-styles';
const MAX_LOCAL_OUTPUT_CHARS = 42000;

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --tr-radius: var(--radius-sm, 6px);
  --tr-hover: var(--ui-accent, #e9ebef);
  --tr-active: var(--ui-selected, #e2e4ea);
  --tr-border: var(--ui-border, #e4e5e9));
  --tr-muted: var(--ui-muted-foreground, #595d66);
  --tr-surface: var(--ui-muted, #eceef3));
  --tr-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  color: var(--ui-foreground, #141518);
    font-family: var(--font-body, system-ui, sans-serif);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--tr-radius);
  padding: 2px 7px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn:hover:not(:disabled) {
  background: var(--tr-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn[data-active="true"] {
  background: var(--tr-active);
  border-color: color-mix(in srgb, var(--ui-primary, #18181b) 32%, transparent);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn-outline {
  border-color: var(--tr-border);
  background: var(--ui-background, #f4f5f8);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn-danger {
  border-color: color-mix(in srgb, var(--ui-destructive, #b91c1c) 35%, transparent);
  color: var(--ui-destructive, #b91c1c);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-btn-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ui-destructive, #b91c1c) 10%, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  background: transparent;
  color: var(--tr-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-icon-btn:hover {
  background: var(--tr-hover);
  color: var(--ui-foreground, #141518);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-input {
  width: 100%;
  min-width: 0;
  height: 25px;
  padding: 0 8px;
  border-radius: var(--tr-radius);
  border: 1px solid var(--tr-border);
  background: var(--ui-background, #f4f5f8);
  color: inherit;
  font-size: 11px;
  outline: none;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-input:focus {
  border-color: var(--ui-primary, #18181b);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-row {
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
[data-plugin-id="${PLUGIN_ID}"] .tr-row:hover {
  background: var(--tr-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-row[data-active="true"] {
  background: var(--tr-active);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border-radius: 999px;
  padding: 0 6px;
  height: 17px;
  font-size: 10px;
  font-family: var(--tr-mono);
  font-weight: 600;
  flex-shrink: 0;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .tr-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--tr-surface);
  border: 1px solid var(--tr-border);
}
[data-plugin-id="${PLUGIN_ID}"] .tr-log {
  margin: 0;
  padding: 10px 12px;
  font-family: var(--tr-mono);
  font-size: 11.5px;
  line-height: 1.48;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: auto;
  flex: 1;
  min-height: 0;
  background: color-mix(in srgb, var(--ui-foreground, #141518) 4%, var(--ui-background, #f4f5f8));
  border: 1px solid var(--tr-border);
  border-radius: var(--tr-radius);
}
@keyframes tr-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
[data-plugin-id="${PLUGIN_ID}"] .tr-dot-running {
  animation: tr-pulse 1.2s ease-in-out infinite;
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
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'inline-block' },
    'aria-hidden': true,
  };
  switch (name) {
    case 'play':
      return h('svg', common, h('polygon', { points: '6 4 20 12 6 20 6 4', fill: color || 'currentColor', stroke: 'none' }));
    case 'stop':
      return h('svg', common, h('rect', { x: 5, y: 5, width: 14, height: 14, rx: 2, fill: color || 'currentColor', stroke: 'none' }));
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
    case 'x':
      return h(
        'svg',
        common,
        h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
        h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
      );
    case 'terminal':
      return h(
        'svg',
        common,
        h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
        h('polyline', { points: '7 9 11 12 7 15' }),
        h('line', { x1: 13, y1: 15, x2: 17, y2: 15 }),
      );
    case 'history':
      return h(
        'svg',
        common,
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('polyline', { points: '12 7 12 12 15 15' }),
      );
    case 'plus':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }),
        h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
      );
    case 'expand':
      return h(
        'svg',
        common,
        h('polyline', { points: '15 3 21 3 21 9' }),
        h('polyline', { points: '9 21 3 21 3 15' }),
        h('line', { x1: 21, y1: 3, x2: 14, y2: 10 }),
        h('line', { x1: 3, y1: 21, x2: 10, y2: 14 }),
      );
    default:
      return null;
  }
}

function sourceBadgeStyle(source) {
  switch (source) {
    case 'npm':
      return { color: '#dc2626', bg: 'rgba(220, 38, 38, 0.12)' };
    case 'make':
      return { color: '#2563eb', bg: 'rgba(37, 99, 235, 0.12)' };
    case 'python':
      return { color: '#059669', bg: 'rgba(5, 150, 105, 0.12)' };
    case 'cargo':
      return { color: '#ea580c', bg: 'rgba(234, 88, 12, 0.12)' };
    default:
      return { color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.12)' };
  }
}

function statusMeta(status, exitCode) {
  switch (status) {
    case 'running':
      return { label: 'Running', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' };
    case 'passed':
      return { label: 'Passed', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.14)' };
    case 'failed':
      return {
        label: exitCode !== null && exitCode !== undefined ? `Failed (${exitCode})` : 'Failed',
        color: '#dc2626',
        bg: 'rgba(220, 38, 38, 0.14)',
      };
    case 'stopped':
      return { label: 'Stopped', color: '#d97706', bg: 'rgba(217, 119, 6, 0.14)' };
    default:
      return { label: 'Idle', color: 'var(--tr-muted)', bg: 'var(--tr-surface)' };
  }
}

function formatDuration(ms) {
  const n = Number(ms || 0);
  if (!Number.isFinite(n) || n <= 0) return '0ms';
  if (n < 1000) return `${Math.round(n)}ms`;
  if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
  const m = Math.floor(n / 60000);
  const s = Math.round((n % 60000) / 1000);
  return `${m}m ${s}s`;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso).slice(11, 19);
  }
}

function tailText(text, maxLines = 80) {
  const s = String(text || '');
  if (!s) return '';
  const lines = s.split('\n');
  return lines.length > maxLines ? lines.slice(-maxLines).join('\n') : s;
}

function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}

let cleanupStyles = null;
let cleanupWorkerEvents = null;

export function activate(sdk) {
  cleanupStyles = injectStyles();

  /* ── Shared Reactive Store (Tasks, Runs, Custom Pinned Commands) ── */
  const storeListeners = new Set();
  const state = {
    projectId: null,
    tasks: [],
    discovering: false,
    runs: [],
    activeRunId: null,
    selectedRunId: null,
    pinnedCommands: [],
    error: '',
  };

  function emitStore() {
    for (const fn of storeListeners) fn();
  }

  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : 'global';
  }

  function upsertRun(partial, { selectIfNew = false } = {}) {
    if (!partial?.runId) return;
    const idx = state.runs.findIndex((r) => r.runId === partial.runId);
    if (idx >= 0) {
      const next = [...state.runs];
      next[idx] = { ...next[idx], ...partial };
      state.runs = next;
    } else {
      const entry = {
        runId: partial.runId,
        name: partial.name || partial.command || 'Task',
        command: partial.command || '',
        status: partial.status || 'running',
        exitCode: partial.exitCode ?? null,
        startedAt: partial.startedAt || new Date().toISOString(),
        durationMs: partial.durationMs || 0,
        output: partial.output || '',
      };
      state.runs = [entry, ...state.runs].slice(0, 20);
      if (selectIfNew || !state.selectedRunId) {
        state.selectedRunId = entry.runId;
      }
    }
    if (partial.status === 'running') {
      state.activeRunId = partial.runId;
    } else if (state.activeRunId === partial.runId && partial.status) {
      state.activeRunId = null;
    }
    emitStore();
  }

  function appendRunChunk(runId, chunk, meta) {
    if (!runId || !chunk) return;
    const idx = state.runs.findIndex((r) => r.runId === runId);
    if (idx < 0) {
      upsertRun(
        {
          runId,
          name: meta?.name || meta?.command || 'Task',
          command: meta?.command || '',
          status: 'running',
          output: chunk.slice(-MAX_LOCAL_OUTPUT_CHARS),
        },
        { selectIfNew: true },
      );
      return;
    }
    const current = state.runs[idx];
    let combined = (current.output || '') + chunk;
    if (combined.length > MAX_LOCAL_OUTPUT_CHARS) {
      combined = combined.slice(-MAX_LOCAL_OUTPUT_CHARS);
    }
    const next = [...state.runs];
    next[idx] = { ...current, output: combined };
    state.runs = next;
    emitStore();
  }

  async function refreshTasks() {
    state.discovering = true;
    emitStore();
    try {
      const res = await sdk.worker.call('tasks.discover', {});
      state.tasks = Array.isArray(res?.tasks) ? res.tasks : [];
      state.error = '';
    } catch (err) {
      state.error = String(err?.message || err);
    } finally {
      state.discovering = false;
      emitStore();
    }
  }

  async function refreshHistory() {
    try {
      const res = await sdk.worker.call('tasks.history', { limit: 20 });
      const runs = Array.isArray(res?.runs) ? res.runs : [];
      state.runs = runs;
      state.activeRunId = res?.activeRunId ?? null;
      if (!state.selectedRunId && runs.length > 0) {
        state.selectedRunId = runs[0].runId;
      }
      emitStore();
    } catch {
      /* Ignore transient history sync failures. */
    }
  }

  async function loadPinnedCommands(projectId) {
    try {
      const item = await sdk.storage.get('pinned-commands', scopeKey(projectId));
      const list = Array.isArray(item?.value)
        ? item.value.filter((x) => x && typeof x.command === 'string' && x.command.trim())
        : [];
      state.pinnedCommands = list;
      emitStore();
    } catch {
      state.pinnedCommands = [];
      emitStore();
    }
  }

  async function addPinnedCommand(projectId, commandText, labelText) {
    const command = String(commandText || '').trim();
    if (!command) return;
    const name = String(labelText || command).trim();
    const id = `custom:${command}`;
    const next = [
      { id, name, command, source: 'custom', detail: 'Pinned custom command' },
      ...state.pinnedCommands.filter((c) => c.command !== command),
    ].slice(0, 20);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put('pinned-commands', next, scopeKey(projectId));
      sdk.ui.toast({ message: `Pinned "${name}"`, tone: 'info', durationMs: 1600 });
    } catch {
      /* Ignore transient storage errors. */
    }
  }

  async function removePinnedCommand(projectId, command) {
    const next = state.pinnedCommands.filter((c) => c.command !== command);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put('pinned-commands', next, scopeKey(projectId));
    } catch {
      /* Ignore transient storage errors. */
    }
  }

  async function runTask({ name, command }) {
    const cleanCmd = String(command || '').trim();
    if (!cleanCmd) return;
    const cleanName = String(name || cleanCmd).trim();
    state.error = '';
    emitStore();

    try {
      const started = await sdk.worker.call('tasks.run', { name: cleanName, command: cleanCmd });
      if (started?.runId) {
        upsertRun(started, { selectIfNew: true });
        state.selectedRunId = started.runId;
        emitStore();

        // Also attach WS stream for low-latency streaming when available.
        if (typeof sdk.worker.openStream === 'function') {
          void sdk.worker
            .openStream(
              'stream.runTask',
              { runId: started.runId },
              {
                onChunk: () => {
                  /* Output is already synchronized via worker.event task.output to avoid duplication. */
                },
                onEnd: (finalRun) => {
                  if (finalRun?.runId) upsertRun(finalRun);
                },
                onError: () => undefined,
              },
            )
            .catch(() => undefined);
        }
      }
    } catch (err) {
      state.error = String(err?.message || err);
      emitStore();
      sdk.ui.toast({ message: state.error, tone: 'error', durationMs: 2600 });
    }
  }

  async function stopTask(runId) {
    try {
      const res = await sdk.worker.call('tasks.stop', runId ? { runId } : {});
      if (res?.run) upsertRun(res.run);
    } catch (err) {
      sdk.ui.toast({ message: String(err?.message || err), tone: 'error', durationMs: 2200 });
    }
  }

  function selectRun(runId) {
    state.selectedRunId = runId;
    emitStore();
  }

  function ensureProjectLoaded(projectId) {
    const normalized = projectId || null;
    if (state.projectId !== normalized) {
      state.projectId = normalized;
      void refreshTasks();
      void refreshHistory();
      void loadPinnedCommands(normalized);
    }
  }

  /* Subscribe once to live worker events */
  let aliveGlobal = true;
  void sdk.worker
    .onEvent((evt) => {
      if (!aliveGlobal || !evt) return;
      if (evt.event === 'task.status' && evt.payload?.runId) {
        upsertRun(evt.payload, { selectIfNew: evt.payload.status === 'running' });
      } else if (evt.event === 'task.output' && evt.payload?.runId) {
        appendRunChunk(evt.payload.runId, String(evt.payload.chunk || ''), evt.payload);
      }
    })
    .then((unsub) => {
      if (aliveGlobal) cleanupWorkerEvents = unsub;
      else unsub?.();
    })
    .catch(() => undefined);

  function useTaskStore(projectId) {
    const [, setTick] = useState(0);

    useEffect(() => {
      const listener = () => setTick((t) => t + 1);
      storeListeners.add(listener);
      ensureProjectLoaded(projectId);
      return () => {
        storeListeners.delete(listener);
      };
    }, [projectId]);

    return state;
  }

  const openConsoleSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'task-console',
      resourceKey: 'task-console',
      title: 'Task Runner',
    });
  };

  /* ── Shared Output Viewport Component ── */
  function OutputViewport({ run, compact, onExpand }) {
    const logRef = useRef(null);
    const [copied, setCopied] = useState(false);
    const [liveElapsed, setLiveElapsed] = useState(0);
    const copyTimerRef = useRef(null);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      };
    }, []);

    useEffect(() => {
      if (!run || run.status !== 'running') {
        setLiveElapsed(run?.durationMs || 0);
        return;
      }
      const startMs = Date.parse(run.startedAt) || Date.now();
      const update = () => setLiveElapsed(Math.max(0, Date.now() - startMs));
      update();
      const timer = setInterval(update, 250);
      return () => clearInterval(timer);
    }, [run?.runId, run?.status, run?.startedAt, run?.durationMs]);

    useEffect(() => {
      const el = logRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    }, [run?.runId, run?.output]);

    const handleCopyError = () => {
      if (!run) return;
      const tail = tailText(run.output, 80) || '(no output)';
      const payload = [
        `Task: ${run.name}`,
        `Command: ${run.command}`,
        `Status: ${run.status}${run.exitCode !== null && run.exitCode !== undefined ? ` (exit code ${run.exitCode})` : ''}`,
        `Duration: ${formatDuration(run.status === 'running' ? liveElapsed : run.durationMs)}`,
        '',
        '--- Output Tail ---',
        tail,
      ].join('\n');

      void copyText(payload)
        .then(() => {
          setCopied(true);
          sdk.ui.toast({
            message: 'Copied command, exit code & output tail to clipboard',
            tone: 'success',
            durationMs: 2000,
          });
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
          copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
        })
        .catch(() => {
          sdk.ui.toast({ message: 'Clipboard unavailable', tone: 'error', durationMs: 1800 });
        });
    };

    const meta = statusMeta(run?.status, run?.exitCode);
    const isRunning = run?.status === 'running';

    return h(
      'div',
      { style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '6px' } },
      /* Header Bar */
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 } },
          h(
            'span',
            { className: 'tr-pill', style: { color: meta.color, background: meta.bg } },
            isRunning
              ? h('span', {
                  className: 'tr-dot-running',
                  style: { width: '6px', height: '6px', borderRadius: '999px', background: meta.color },
                })
              : null,
            meta.label,
          ),
          run
            ? h(
                'span',
                {
                  style: {
                    fontSize: '12px',
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                  title: run.command,
                },
                run.name,
              )
            : h('span', { style: { fontSize: '12px', color: 'var(--tr-muted)' } }, 'Select a task to run'),
          run
            ? h(
                'span',
                {
                  style: {
                    fontSize: '11px',
                    color: 'var(--tr-muted)',
                    fontFamily: 'var(--tr-mono)',
                    flexShrink: 0,
                  },
                },
                formatDuration(isRunning ? liveElapsed : run.durationMs),
              )
            : null,
        ),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 } },
          isRunning
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tr-btn tr-btn-danger',
                  onClick: () => void stopTask(run.runId),
                  title: 'Stop running task',
                },
                h(Icon, { name: 'stop', size: 11 }),
                'Stop',
              )
            : null,
          run
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tr-btn tr-btn-outline',
                  onClick: () => void runTask({ name: run.name, command: run.command }),
                  title: `Rerun "${run.command}"`,
                },
                h(Icon, { name: 'refresh', size: 11 }),
                'Rerun',
              )
            : null,
          run
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tr-btn tr-btn-outline',
                  onClick: handleCopyError,
                  title: 'Copy command, exit code, and output tail to clipboard',
                },
                h(Icon, { name: copied ? 'check' : 'copy', size: 11 }),
                copied ? 'Copied' : 'Copy Error',
              )
            : null,
          compact && onExpand
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tr-icon-btn',
                  onClick: onExpand,
                  title: 'Open full Task Runner Console',
                },
                h(Icon, { name: 'expand', size: 12 }),
              )
            : null,
        ),
      ),

      /* Command Subtitle */
      run
        ? h(
            'div',
            {
              style: {
                fontSize: '11px',
                fontFamily: 'var(--tr-mono)',
                color: 'var(--tr-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
              title: run.command,
            },
            `$ ${run.command}`,
          )
        : null,

      /* Streaming Monospace Log Viewport */
      h(
        'pre',
        { ref: logRef, className: 'tr-log' },
        run
          ? run.output || (isRunning ? 'Starting process…' : '(no output captured)')
          : 'Click any discovered task on the left, or enter a custom command to run in a live PTY session.',
      ),
    );
  }

  /* ── Shared Task List Pane (Discovered + Custom Pinned) ── */
  function TaskListPane({ projectId, store, width }) {
    const [filter, setFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('all');
    const [customCmd, setCustomCmd] = useState('');

    const allTasks = useMemo(() => {
      return [...store.pinnedCommands, ...store.tasks];
    }, [store.pinnedCommands, store.tasks]);

    const availableSources = useMemo(() => {
      const set = new Set(['all']);
      for (const t of allTasks) {
        if (t.source) set.add(t.source);
      }
      return [...set];
    }, [allTasks]);

    const filteredTasks = useMemo(() => {
      const q = filter.trim().toLowerCase();
      return allTasks.filter((t) => {
        if (sourceFilter !== 'all' && t.source !== sourceFilter) return false;
        if (!q) return true;
        return (
          String(t.name || '').toLowerCase().includes(q) ||
          String(t.command || '').toLowerCase().includes(q) ||
          String(t.source || '').toLowerCase().includes(q)
        );
      });
    }, [allTasks, filter, sourceFilter]);

    const handleCustomSubmit = (e) => {
      e.preventDefault();
      const cmd = customCmd.trim();
      if (!cmd) return;
      void addPinnedCommand(projectId, cmd, cmd);
      void runTask({ name: cmd, command: cmd });
      setCustomCmd('');
    };

    const handlePinOnly = () => {
      const cmd = customCmd.trim();
      if (!cmd) return;
      void addPinnedCommand(projectId, cmd, cmd);
      setCustomCmd('');
    };

    return h(
      'div',
      {
        style: {
          width,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          minHeight: 0,
          borderRight: '1px solid var(--tr-border)',
          paddingRight: '8px',
        },
      },
      /* Filter + Refresh */
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
        h('input', {
          type: 'text',
          className: 'tr-input',
          value: filter,
          onChange: (e) => setFilter(e.target.value),
          placeholder: 'Filter tasks by name or source...',
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'tr-icon-btn',
            onClick: () => void refreshTasks(),
            title: 'Rediscover workspace tasks',
          },
          h(Icon, { name: 'refresh', size: 12 }),
        ),
      ),

      /* Source Filter Pills */
      availableSources.length > 2
        ? h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' } },
            ...availableSources.map((src) =>
              h(
                'button',
                {
                  key: src,
                  type: 'button',
                  className: 'tr-btn',
                  'data-active': sourceFilter === src,
                  style: { padding: '1px 6px', fontSize: '10px' },
                  onClick: () => setSourceFilter(src),
                },
                src === 'all' ? `All (${allTasks.length})` : src,
              ),
            ),
          )
        : null,

      /* Custom Pinned Command Input */
      h(
        'form',
        { onSubmit: handleCustomSubmit, style: { display: 'flex', alignItems: 'center', gap: '4px' } },
        h('input', {
          type: 'text',
          className: 'tr-input',
          value: customCmd,
          onChange: (e) => setCustomCmd(e.target.value),
          placeholder: 'Custom command (Enter to pin & run)...',
          style: { fontFamily: 'var(--tr-mono)' },
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'tr-icon-btn',
            onClick: handlePinOnly,
            title: 'Pin custom command without running',
          },
          h(Icon, { name: 'plus', size: 12 }),
        ),
      ),

      /* Task Rows */
      h(
        'div',
        { style: { flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' } },
        store.discovering && allTasks.length === 0
          ? h('div', { style: { fontSize: '11px', color: 'var(--tr-muted)', padding: '6px 4px' } }, 'Discovering tasks…')
          : filteredTasks.length === 0
            ? h(
                'div',
                { style: { fontSize: '11px', color: 'var(--tr-muted)', padding: '6px 4px' } },
                allTasks.length === 0
                  ? 'No package.json, Makefile, pyproject.toml, or Cargo.toml tasks found.'
                  : 'No tasks match your filter.',
              )
            : filteredTasks.map((task) => {
                const badge = sourceBadgeStyle(task.source);
                return h(
                  'div',
                  {
                    key: task.id,
                    className: 'tr-row',
                    role: 'button',
                    tabIndex: 0,
                    onClick: () => void runTask({ name: task.name, command: task.command }),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void runTask({ name: task.name, command: task.command });
                      }
                    },
                    title: `${task.command}${task.detail ? ` — ${task.detail}` : ''}`,
                  },
                  h(
                    'span',
                    { className: 'tr-pill', style: { color: badge.color, background: badge.bg } },
                    task.source,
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
                    task.name,
                  ),
                  task.source === 'custom'
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'tr-icon-btn',
                          title: 'Remove pinned command',
                          onClick: (e) => {
                            e.stopPropagation();
                            void removePinnedCommand(projectId, task.command);
                          },
                        },
                        h(Icon, { name: 'x', size: 11 }),
                      )
                    : null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tr-icon-btn',
                      title: `Run ${task.name}`,
                      onClick: (e) => {
                        e.stopPropagation();
                        void runTask({ name: task.name, command: task.command });
                      },
                    },
                    h(Icon, { name: 'play', size: 11, color: 'var(--ui-primary, #18181b)' }),
                  ),
                );
              }),
      ),
    );
  }

  /* ── 1. Bottom Drawer Slot (Split-Pane Tasks + Live Output) ── */
  function TaskDrawerSlot({ projectId }) {
    const store = useTaskStore(projectId);
    const selectedRun =
      store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;

    return h(
      'div',
      {
        style: {
          display: 'flex',
          gap: '10px',
          height: '240px',
          minHeight: '180px',
          minWidth: 0,
          padding: '6px 4px',
        },
      },
      h(TaskListPane, { projectId, store, width: '270px' }),
      h(OutputViewport, { run: selectedRun, compact: true, onExpand: openConsoleSurface }),
    );
  }

  /* ── 2. Status Bar Slot (Compact Indicator -> Opens Console) ── */
  function TaskStatusSlot({ projectId }) {
    const store = useTaskStore(projectId);
    const latestRun =
      store.runs.find((r) => r.runId === store.activeRunId) || store.runs[0] || null;

    let label = 'Tasks: Idle';
    let color = 'var(--tr-muted)';
    let iconName = 'terminal';

    if (latestRun) {
      if (latestRun.status === 'running') {
        label = `Running ${latestRun.name}…`;
        color = '#2563eb';
      } else if (latestRun.status === 'passed') {
        label = `✓ ${latestRun.name}`;
        color = '#16a34a';
        iconName = 'check';
      } else if (latestRun.status === 'failed') {
        label = `✗ ${latestRun.name}`;
        color = '#dc2626';
        iconName = 'x';
      } else if (latestRun.status === 'stopped') {
        label = `Stopped ${latestRun.name}`;
        color = '#d97706';
      }
    }

    return h(
      'button',
      {
        type: 'button',
        className: 'tr-btn',
        onClick: openConsoleSurface,
        title: latestRun
          ? `Open Task Runner Console (${latestRun.command})`
          : 'Open Task Runner Console',
        style: { color },
      },
      latestRun?.status === 'running'
        ? h('span', {
            className: 'tr-dot-running',
            style: { width: '6px', height: '6px', borderRadius: '999px', background: color },
          })
        : h(Icon, { name: iconName, size: 12, color }),
      h(
        'span',
        {
          style: {
            maxWidth: '180px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: latestRun ? 500 : 400,
          },
        },
        label,
      ),
    );
  }

  /* ── 3. Full-Size Task & Test Console Surface (with History Tab) ── */
  function TaskConsoleSurface({ projectId }) {
    const store = useTaskStore(projectId);
    const [tab, setTab] = useState('tasks');
    const selectedRun =
      store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;

    return h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          height: '68vh',
          minHeight: '360px',
          minWidth: 0,
        },
      },
      /* Top Bar */
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h(
            'div',
            { className: 'tr-tabs' },
            h(
              'button',
              {
                type: 'button',
                className: 'tr-btn',
                'data-active': tab === 'tasks',
                onClick: () => setTab('tasks'),
              },
              h(Icon, { name: 'terminal', size: 12 }),
              `Tasks (${store.tasks.length + store.pinnedCommands.length})`,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tr-btn',
                'data-active': tab === 'history',
                onClick: () => {
                  setTab('history');
                  void refreshHistory();
                },
              },
              h(Icon, { name: 'history', size: 12 }),
              `History (${store.runs.length})`,
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tr-btn tr-btn-outline',
            onClick: () => {
              void refreshTasks();
              void refreshHistory();
            },
          },
          h(Icon, { name: 'refresh', size: 12 }),
          'Refresh',
        ),
      ),

      store.error
        ? h('div', { style: { fontSize: '12px', color: 'var(--ui-destructive, #b91c1c)' } }, store.error)
        : null,

      /* Main Split Body */
      h(
        'div',
        { style: { display: 'flex', gap: '12px', flex: 1, minHeight: 0, minWidth: 0 } },
        tab === 'tasks'
          ? h(TaskListPane, { projectId, store, width: '300px' })
          : h(
              'div',
              {
                style: {
                  width: '300px',
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  minHeight: 0,
                  overflowY: 'auto',
                  borderRight: '1px solid var(--tr-border)',
                  paddingRight: '8px',
                },
              },
              store.runs.length === 0
                ? h(
                    'div',
                    { style: { fontSize: '12px', color: 'var(--tr-muted)', padding: '8px 4px' } },
                    'No runs recorded yet.',
                  )
                : store.runs.map((run) => {
                    const meta = statusMeta(run.status, run.exitCode);
                    const active = selectedRun?.runId === run.runId;
                    return h(
                      'button',
                      {
                        key: run.runId,
                        type: 'button',
                        className: 'tr-row',
                        'data-active': active,
                        style: { flexDirection: 'column', alignItems: 'stretch', gap: '3px', padding: '6px 8px' },
                        onClick: () => selectRun(run.runId),
                      },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
                        h(
                          'span',
                          {
                            style: {
                              fontWeight: 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            },
                          },
                          run.name,
                        ),
                        h(
                          'span',
                          { className: 'tr-pill', style: { color: meta.color, background: meta.bg } },
                          meta.label,
                        ),
                      ),
                      h(
                        'div',
                        {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                            fontSize: '10.5px',
                            color: 'var(--tr-muted)',
                            fontFamily: 'var(--tr-mono)',
                          },
                        },
                        h('span', null, formatTime(run.startedAt)),
                        h('span', null, formatDuration(run.durationMs)),
                      ),
                    );
                  }),
            ),
        h(OutputViewport, { run: selectedRun, compact: false }),
      ),
    );
  }

  sdk.ui.registerSlot({
    id: 'task-drawer',
    slot: 'bottom-drawer',
    order: 10,
    render: TaskDrawerSlot,
  });

  sdk.ui.registerSlot({
    id: 'task-status',
    slot: 'status-bar',
    order: 25,
    render: TaskStatusSlot,
  });

  sdk.ui.registerSurface({
    id: 'task-console',
    title: 'Task Runner',
    singleton: true,
    render: TaskConsoleSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-console',
    title: 'Task Runner: Open Task & Test Console',
    run: () => openConsoleSurface(),
  });

  return () => {
    aliveGlobal = false;
    cleanupWorkerEvents?.();
    cleanupWorkerEvents = null;
  };
}

export function deactivate() {
  cleanupWorkerEvents?.();
  cleanupWorkerEvents = null;
  cleanupStyles?.();
  cleanupStyles = null;
}
