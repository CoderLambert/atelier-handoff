/**
 * Project Memory — Tier 2 Trusted Host UI Bundle (Plan B: TypeScript + React 19 JSX)
 *
 * Provides:
 * - composer-toolbar slot (`memory-indicator`): compact active memory pill + auto-inject toggle
 * - sidebar-section slot (`memory-quick-list`): pinned memories quick list (up to 6) + quick Add
 * - memory-studio surface: full management studio with search, category tabs, inline Add/Edit,
 *   Pin/Unpin, Delete, Auto-Inject toggle, and Markdown export to `docs/PROJECT_MEMORY.md`.
 */
import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostCheckboxProps,
  AtelierHostSwitchProps,
  AtelierHostTextareaProps,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { ArrowRight, Brain, Plus, Power } from 'lucide-react';
import { CategoryBadge, MemoryStudioSurface } from './MemoryStudioSurface';
import {
  PLUGIN_ID,
  type HostUiComponents,
  type MemoryItem,
  type MemoryListResponse,
  type MemoryState,
  type MemoryUpsertPayload,
} from './types';
import baseStylesText from './styles.css';
import studioStylesText from './styles/studio.css';
import cardsStylesText from './styles/cards.css';
import { clearPluginHostTooltip, HostTooltip, setPluginHostTooltip } from './host-tooltip';

const stylesText = [baseStylesText, studioStylesText, cardsStylesText].join('\n\n');

const STYLE_SELECTOR = `style[data-atelier-plugin="${PLUGIN_ID}"]`;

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
    if (existing) existing.remove();
  };
}

let cleanupStyles: (() => void) | null = null;

export function activate(sdk: AtelierHostSDK): () => void {
  setPluginHostTooltip(sdk);
  cleanupStyles = injectStyles();

  const hostUi: HostUiComponents = {
    Button: sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>,
    Badge: sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>,
    Input: sdk.ui.components.Input as ComponentType<AtelierHostInputProps>,
    Switch: sdk.ui.components.Switch as ComponentType<AtelierHostSwitchProps>,
    Checkbox: sdk.ui.components.Checkbox as ComponentType<AtelierHostCheckboxProps>,
    Textarea: sdk.ui.components.Textarea as ComponentType<AtelierHostTextareaProps>,
  };

  /* ── Shared Reactive Store (synchronized across slots, surface & worker events) ── */
  type StoreListener = (key: string, next: MemoryState) => void;
  const listeners = new Set<StoreListener>();
  const stateByProject = new Map<string, MemoryState>();

  function getProjectKey(projectId: string | null): string {
    return projectId || '__global__';
  }

  function getSnapshot(projectId: string | null): MemoryState {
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

  function setSnapshot(projectId: string | null, next: MemoryState): void {
    const key = getProjectKey(projectId);
    stateByProject.set(key, next);
    for (const fn of listeners) fn(key, next);
  }

  function snapshotFromResponse(
    res: MemoryListResponse | undefined,
    fallbackItems: readonly MemoryItem[] = [],
    autoInjectDefault = true,
  ): MemoryState {
    const items = Array.isArray(res?.items) ? res.items : fallbackItems;
    return {
      autoInject: res?.autoInject !== undefined ? Boolean(res.autoInject) : autoInjectDefault,
      items,
      pinnedCount:
        typeof res?.pinnedCount === 'number'
          ? res.pinnedCount
          : items.filter((item) => item.pinned).length,
      storageMode: res?.storageMode === 'memory' ? 'memory' : 'fs',
      loading: false,
      error: '',
    };
  }

  async function refreshMemories(projectId: string | null): Promise<void> {
    const prev = getSnapshot(projectId);
    try {
      const res = await sdk.worker.call<MemoryListResponse>(
        'memory.list',
        {},
        projectId ? { projectId } : undefined,
      );
      setSnapshot(projectId, snapshotFromResponse(res));
    } catch (err) {
      setSnapshot(projectId, {
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function toggleAutoInject(projectId: string | null, nextValue: boolean): Promise<void> {
    try {
      const res = await sdk.worker.call<MemoryListResponse>(
        'memory.setAutoInject',
        { enabled: nextValue },
        projectId ? { projectId } : undefined,
      );
      setSnapshot(
        projectId,
        snapshotFromResponse(res, getSnapshot(projectId).items, Boolean(res?.autoInject)),
      );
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
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    }
  }

  async function saveMemory(
    projectId: string | null,
    payload: MemoryUpsertPayload,
  ): Promise<MemoryListResponse> {
    const res = await sdk.worker.call<MemoryListResponse>(
      'memory.upsert',
      payload,
      projectId ? { projectId } : undefined,
    );
    setSnapshot(projectId, snapshotFromResponse(res));
    return res;
  }

  async function deleteMemory(projectId: string | null, id: string): Promise<MemoryListResponse> {
    const res = await sdk.worker.call<MemoryListResponse>(
      'memory.delete',
      { id },
      projectId ? { projectId } : undefined,
    );
    setSnapshot(projectId, snapshotFromResponse(res));
    return res;
  }

  function useProjectMemory(projectId: string | null): MemoryState {
    const key = getProjectKey(projectId);
    const [state, setState] = useState<MemoryState>(() => getSnapshot(projectId));

    useEffect(() => {
      let alive = true;
      setState(getSnapshot(projectId));
      const onChange: StoreListener = (changedKey, nextState) => {
        if (alive && changedKey === key) setState(nextState);
      };
      listeners.add(onChange);
      void refreshMemories(projectId);

      let unsubEvent: (() => void) | null = null;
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

  const openStudio = (params: Readonly<Record<string, unknown>> = {}) => {
    sdk.ui.openSurface({
      surfaceId: 'memory-studio',
      resourceKey: 'memory-studio',
      title: 'Project Memory',
      params,
    });
  };

  /* ── 1. Composer Toolbar Slot (`memory-indicator`) ── */
  function ComposerMemoryIndicator({ projectId }: PluginSlotRenderProps) {
    const state = useProjectMemory(projectId);
    const enabled = state.autoInject;
    const pinnedCount = state.pinnedCount;

    return (
      <HostTooltip
        content={
          enabled
            ? `${pinnedCount} pinned project memor${pinnedCount === 1 ? 'y' : 'ies'} auto-injected into prompts`
            : 'Project Memory auto-inject is paused (click toggle to enable)'
        }
      >
        <div className="pm-pill-group" data-enabled={enabled ? 'true' : 'false'}>
          <button type="button" className="pm-pill-main" onClick={() => openStudio()}>
            <Brain
              size={12}
              className={enabled ? 'pm-icon-active' : 'pm-icon-muted'}
              aria-hidden="true"
            />
            <span>Memory: {pinnedCount}</span>
          </button>
          <HostTooltip content={enabled ? 'Disable auto-inject' : 'Enable auto-inject'}>
            <button
              type="button"
              className="pm-pill-toggle"
              aria-label={enabled ? 'Disable auto-inject' : 'Enable auto-inject'}
              onClick={(e) => {
                e.stopPropagation();
                void toggleAutoInject(projectId, !enabled);
              }}
            >
              <Power
                size={11}
                className={enabled ? 'pm-icon-active' : 'pm-icon-muted'}
                aria-hidden="true"
              />
            </button>
          </HostTooltip>
        </div>
      </HostTooltip>
    );
  }

  /* ── 2. Sidebar Section Slot (`memory-quick-list`) ── */
  function SidebarMemoryQuickList({ projectId }: PluginSlotRenderProps) {
    const state = useProjectMemory(projectId);
    const { Button, Badge } = hostUi;
    const pinnedItems = useMemo(
      () => state.items.filter((item) => item.pinned).slice(0, 6),
      [state.items],
    );

    return (
      <div className="pm-sidebar-body">
        <div className="pm-sidebar-meta">
          <div className="pm-sidebar-stats">
            <HostTooltip content={state.autoInject ? 'Auto-inject active' : 'Auto-inject paused'}>
              <span className="pm-status-dot" data-active={state.autoInject ? 'true' : 'false'} />
            </HostTooltip>
            <span>
              {state.pinnedCount} pinned · {state.items.length} total
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="pm-btn-xs"
            title="Add a new project memory"
            onClick={() => openStudio({ compose: true })}
          >
            <Plus size={11} aria-hidden="true" />
            <span>Add</span>
          </Button>
        </div>

        {pinnedItems.length === 0 ? (
          <div className="pm-sidebar-empty">
            <span>
              {state.loading
                ? 'Loading project memories...'
                : 'No pinned memories yet. Pin rules or ADRs to auto-inject them into every session.'}
            </span>
            {!state.loading && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="pm-btn-xs"
                  onClick={() => openStudio({ compose: true })}
                >
                  <Plus size={11} aria-hidden="true" />
                  <span>Add Memory</span>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="pm-sidebar-list">
            {pinnedItems.map((item) => (
              <HostTooltip key={item.id} content={`${item.title}\n${item.content}`}>
                <button
                  type="button"
                  className="pm-row"
                  onClick={() => openStudio({ editId: item.id })}
                >
                  <CategoryBadge category={item.category} Badge={Badge} />
                  <span className="pm-row-title">{item.title}</span>
                </button>
              </HostTooltip>
            ))}

            {state.items.length > pinnedItems.length && (
              <button type="button" className="pm-view-all-btn" onClick={() => openStudio()}>
                <span>View all {state.items.length} memories</span>
                <ArrowRight size={11} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ── 3. Memory Studio Surface (`memory-studio`) ── */
  function MemoryStudioSurfaceHost(props: PluginSurfaceRenderProps) {
    const state = useProjectMemory(props.projectId);
    const stableRefresh = useCallback((pid: string | null) => refreshMemories(pid), []);
    const stableToggle = useCallback(
      (pid: string | null, next: boolean) => toggleAutoInject(pid, next),
      [],
    );
    const stableSave = useCallback(
      (pid: string | null, payload: MemoryUpsertPayload) => saveMemory(pid, payload),
      [],
    );
    const stableDelete = useCallback((pid: string | null, id: string) => deleteMemory(pid, id), []);

    return (
      <MemoryStudioSurface
        {...props}
        sdk={sdk}
        ui={hostUi}
        state={state}
        onRefresh={stableRefresh}
        onToggleAutoInject={stableToggle}
        onSaveMemory={stableSave}
        onDeleteMemory={stableDelete}
      />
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
      render: MemoryStudioSurfaceHost,
    }),
    sdk.ui.registerCommand({
      id: 'open-studio',
      title: 'Project Memory: Open Memory Studio',
      titleZh: '项目记忆：打开记忆工作台',
      description: 'Manage project-level memories and auto-injection rules',
      descriptionZh: '管理项目级长期记忆、自动注入与知识条目',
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

export function deactivate(): void {
  clearPluginHostTooltip();
  cleanupStyles?.();
  cleanupStyles = null;
}
