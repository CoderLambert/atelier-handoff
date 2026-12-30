import type { ComponentType } from 'react';
import { useEffect, useState } from 'react';
import type {
  AtelierHostButtonProps,
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { ShieldAlert, Terminal } from 'lucide-react';
import baseStylesText from './styles.css';
import controlsStylesText from './styles/controls.css';
import auditStylesText from './styles/audit.css';

const stylesText = [baseStylesText, controlsStylesText, auditStylesText].join('\n\n');
import { AuditConsoleSurface, ModeIcon, type AuditConsoleActions } from './AuditConsoleSurface';
import {
  isGuardMode,
  MODE_META,
  MODE_ORDER,
  PLUGIN_ID,
  STORAGE_KEY,
  STYLE_ATTR,
  type AuditClearResponse,
  type AuditListResponse,
  type GuardMode,
  type GuardStateSnapshot,
  type PersistedGuardPolicy,
  type PolicySnapshot,
} from './types';
import { clearPluginHostTooltip, HostTooltip, setPluginHostTooltip } from './host-tooltip';

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    existing?.remove();
  };
}

let cleanupStyles: (() => void) | null = null;
let cleanupDisposables: Array<() => void> = [];

export function activate(sdk: AtelierHostSDK): void {
  setPluginHostTooltip(sdk);
  cleanupStyles = injectStyles();
  cleanupDisposables = [];

  const listeners = new Set<(snapshot: GuardStateSnapshot) => void>();
  const store: GuardStateSnapshot = {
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

  function createSnapshot(): GuardStateSnapshot {
    return {
      mode: store.mode,
      rules: store.rules,
      customBlockedPaths: store.customBlockedPaths,
      stats: { ...store.stats },
      auditEntries: store.auditEntries,
      loading: store.loading,
      error: store.error,
    };
  }

  function notify(): void {
    const snapshot = createSnapshot();
    for (const fn of listeners) fn(snapshot);
  }

  function scopeKey(projectId: string | null): string {
    return projectId ? `project:${projectId}` : 'global';
  }

  function applyPolicySnapshot(policy: PolicySnapshot | null | undefined): void {
    if (!policy || typeof policy !== 'object') return;
    if (isGuardMode(policy.mode)) {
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

  async function persistPolicy(projectId?: string | null): Promise<void> {
    const scope = scopeKey(projectId ?? sdk.context.getActiveProjectId());
    const ruleStates: Record<string, boolean> = {};
    for (const rule of store.rules) {
      if (rule?.id) ruleStates[rule.id] = Boolean(rule.enabled);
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

  async function refreshFromWorker(projectId?: string | null): Promise<void> {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const [policy, audit] = await Promise.all([
        sdk.worker.call<PolicySnapshot>('policy.get', {}, callOpts),
        sdk.worker.call<AuditListResponse>('audit.list', { filter: 'all', limit: 200 }, callOpts),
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
      store.error = err instanceof Error ? err.message : String(err);
    } finally {
      store.loading = false;
      notify();
    }
  }

  async function hydrateAndSync(projectId?: string | null): Promise<void> {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const scope = scopeKey(pid);
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const saved = await sdk.storage.get(STORAGE_KEY, scope);
      const val =
        saved?.value && typeof saved.value === 'object'
          ? (saved.value as PersistedGuardPolicy)
          : null;
      if (val) {
        if (isGuardMode(val.mode)) {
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
            { paths: val.customBlockedPaths.filter((p): p is string => typeof p === 'string') },
            callOpts,
          );
        }
      }
    } catch {
      /* Proceed with worker defaults if storage is unavailable. */
    }
    await refreshFromWorker(pid);
  }

  async function setMode(nextMode: GuardMode, showToast = false): Promise<void> {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call<PolicySnapshot>(
        'policy.setMode',
        { mode: nextMode },
        callOpts,
      );
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
      if (showToast) {
        const meta = MODE_META[nextMode] ?? MODE_META.standard;
        sdk.ui.toast({
          message: `Agent Guard: ${meta.label} mode`,
          detail: meta.description,
          tone: nextMode === 'strict' ? 'warning' : nextMode === 'observe' ? 'info' : 'success',
          durationMs: 2200,
        });
      }
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
      sdk.ui.toast({
        message: 'Failed to update Agent Guard mode',
        detail: store.error,
        tone: 'error',
        durationMs: 2600,
      });
    }
  }

  async function cycleMode(): Promise<void> {
    const idx = MODE_ORDER.indexOf(store.mode);
    const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length] ?? 'standard';
    await setMode(nextMode, true);
  }

  async function toggleRule(ruleId: string, enabled: boolean): Promise<void> {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call<PolicySnapshot>(
        'policy.toggleRule',
        { ruleId, enabled },
        callOpts,
      );
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }

  async function setCustomPaths(paths: string[]): Promise<void> {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const policy = await sdk.worker.call<PolicySnapshot>(
        'policy.setCustomPaths',
        { paths },
        callOpts,
      );
      applyPolicySnapshot(policy);
      store.error = '';
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }

  async function clearAudit(): Promise<void> {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : undefined;
    try {
      const res = await sdk.worker.call<AuditClearResponse>('audit.clear', {}, callOpts);
      store.auditEntries = [];
      if (res?.stats) store.stats = { ...store.stats, ...res.stats };
      store.error = '';
      notify();
      sdk.ui.toast({ message: 'Agent Guard audit log cleared', tone: 'info', durationMs: 1800 });
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }

  function openAuditConsole(): void {
    sdk.ui.openSurface({
      surfaceId: 'audit-console',
      resourceKey: 'audit-console',
      title: 'Agent Guard Console',
    });
  }

  const actions: AuditConsoleActions = {
    refreshFromWorker,
    setMode,
    toggleRule,
    setCustomPaths,
    clearAudit,
  };

  function useGuardState(): GuardStateSnapshot {
    const [snap, setSnap] = useState<GuardStateSnapshot>(() => createSnapshot());

    useEffect(() => {
      listeners.add(setSnap);
      return () => {
        listeners.delete(setSnap);
      };
    }, []);

    return snap;
  }

  /* ── Worker Event Subscription & Project Lifecycle Sync ── */
  let unsubWorkerEvent: (() => void) | null = null;
  let active = true;

  function subscribeWorkerEvents(projectId: string | null): void {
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

  const HostButton = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;

  /* ── 1. Composer Toolbar Slot: Mode Cycler + Console Trigger ── */
  function GuardModeToggleSlot(_props: PluginSlotRenderProps) {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] ?? MODE_META.standard;

    return (
      <div data-plugin-id={PLUGIN_ID} className="ag-slot-row">
        <HostTooltip content={`Agent Guard (${meta.label}) — click to cycle mode`}>
          <button
            type="button"
            className="ag-pill-btn"
            data-mode={snap.mode}
            onClick={() => void cycleMode()}
          >
            <ModeIcon mode={snap.mode} size={12} />
            <span>{`Guard: ${meta.shortLabel}`}</span>
          </button>
        </HostTooltip>
        <HostButton
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={openAuditConsole}
          title="Open Agent Guard Console"
          aria-label="Open Agent Guard Console"
        >
          <Terminal size={12} aria-hidden="true" />
        </HostButton>
      </div>
    );
  }

  /* ── 2. Status Bar Slot: Shield + Mode + Blocked Count ── */
  function GuardStatusBarSlot(_props: PluginSlotRenderProps) {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] ?? MODE_META.standard;
    const blocked = snap.stats?.blockedCount || 0;

    return (
      <div data-plugin-id={PLUGIN_ID} className="ag-slot-row">
        <HostTooltip
          content={`Agent Guard (${meta.label}) · ${blocked} blocked tool call(s). Click to open Audit Console.`}
        >
          <button type="button" className="ag-status-btn" onClick={openAuditConsole}>
            {blocked > 0 ? (
              <ShieldAlert size={12} className="ag-tone-strict" aria-hidden="true" />
            ) : (
              <ModeIcon mode={snap.mode} size={12} className={`ag-tone-${snap.mode}`} />
            )}
            <span className="ag-status-label">{`Shield · ${meta.shortLabel}`}</span>
            <span className="ag-status-sep">·</span>
            <span className="ag-status-count" data-alert={blocked > 0}>
              {`${blocked} blocked`}
            </span>
          </button>
        </HostTooltip>
      </div>
    );
  }

  /* ── 3. Main Surface: Agent Guard Console (2-Tab Native View) ── */
  function AuditConsoleSurfaceWrapper(props: PluginSurfaceRenderProps) {
    const snap = useGuardState();
    return <AuditConsoleSurface {...props} sdk={sdk} snap={snap} actions={actions} />;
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
      render: AuditConsoleSurfaceWrapper,
    }),
  );

  cleanupDisposables.push(
    sdk.ui.registerCommand({
      id: 'open-console',
      title: 'Agent Guard: Open Security & Audit Console',
      titleZh: '安全守卫：打开安全与审计控制台',
      description: 'Inspect blocked calls, guard modes, and path policies',
      descriptionZh: '查看拦截记录、切换守卫模式与管理路径规则',
      run: openAuditConsole,
    }),
  );
}

export function deactivate(): void {
  clearPluginHostTooltip();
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
