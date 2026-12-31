/**
 * @file 注册 Project Memory 工具栏、侧栏、工作台和命令。
 * @implementation 在现有工具栏提示待确认偏好，按项目绑定快照、事件与建议操作，切换项目时重建工作台表单。
 * @updated 2026-12-31T22:22:00+08:00
 */
import { useMemo, type ComponentType } from 'react';
import { createMemoryStore } from './memory-store';
import { useSuggestionCopy } from './suggestion-copy';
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
  type SuggestionAction,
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

  const store = createMemoryStore(sdk.worker);
  const { useProjectMemory } = store;
  const refreshMemories = (projectId: string | null) => store.project(projectId).refresh();
  const saveMemory = (projectId: string | null, payload: MemoryUpsertPayload) =>
    store.project(projectId).write('memory.upsert', payload);
  const deleteMemory = (projectId: string | null, id: string) =>
    store.project(projectId).write('memory.delete', { id });

  async function resolveSuggestion(projectId: string, action: SuggestionAction, id: string) {
    if (!projectId.trim()) return;
    const project = store.project(projectId);
    if (project.getSnapshot().suggestion?.id !== id) return;
    await project.write(action, { id });
  }

  async function toggleAutoInject(projectId: string | null, nextValue: boolean): Promise<void> {
    try {
      await store.project(projectId).write('memory.setAutoInject', { enabled: nextValue });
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
    const copy = useSuggestionCopy();
    const enabled = state.autoInject;
    const pinnedCount = state.pinnedCount;
    if (!projectId?.trim()) return null;

    return (
      <div className="pm-pill-group" data-enabled={enabled ? 'true' : 'false'}>
        <HostTooltip
          content={state.suggestion ? copy.hint : enabled ? copy.active(pinnedCount) : copy.paused}
        >
          <button
            type="button"
            className="pm-pill-main"
            onClick={() => openStudio(state.suggestion ? { review: true } : {})}
          >
            <Brain
              size={12}
              className={enabled ? 'pm-icon-active' : 'pm-icon-muted'}
              aria-hidden="true"
            />
            <span>
              {copy.memory}: {pinnedCount}
            </span>
            {state.suggestion && <strong>{copy.review}</strong>}
          </button>
        </HostTooltip>
        <HostTooltip content={enabled ? copy.disable : copy.enable}>
          <button
            type="button"
            className="pm-pill-toggle"
            aria-label={enabled ? copy.disable : copy.enable}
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
    if (!projectId?.trim()) return null;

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
    const copy = useSuggestionCopy();
    if (!props.projectId?.trim()) return <div className="pm-empty-state">{copy.noProject}</div>;
    return (
      <MemoryStudioSurface
        key={props.projectId}
        {...props}
        sdk={sdk}
        ui={hostUi}
        state={state}
        onRefresh={refreshMemories}
        onToggleAutoInject={toggleAutoInject}
        onSaveMemory={saveMemory}
        onDeleteMemory={deleteMemory}
        onResolveSuggestion={resolveSuggestion}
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
    store.dispose();
    cleanupStyles?.();
    cleanupStyles = null;
  };
}

export function deactivate(): void {
  clearPluginHostTooltip();
  cleanupStyles?.();
  cleanupStyles = null;
}
