/**
 * Task Runner — Tier 2 Trusted Host UI Bundle (TypeScript + React 19 JSX)
 *
 * Contributes:
 * - bottom-drawer slot ("task-drawer"): split-pane discovered/pinned task runner + live streaming output
 * - status-bar slot ("task-status"): compact live status indicator opening task-console
 * - task-console surface ("task-console"): full-size task & test console with History tab
 */
import React, { useState } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { CheckCircle2, Clock, Loader2, RefreshCw, Square, Terminal, XCircle } from 'lucide-react';
import baseStylesText from './styles.css';
import panesStylesText from './styles/panes.css';
import outputStylesText from './styles/output.css';
import reducedMotionStylesText from './styles/reduced-motion.css';

const stylesText = [
  baseStylesText,
  panesStylesText,
  outputStylesText,
  reducedMotionStylesText,
].join('\n\n');
import { HistoryListPane, OutputViewport, TaskListPane } from './components';
import { createTaskStore, type TaskStoreController } from './store';
import type { HostUiComponents, StatusTone } from './types';
import { clearPluginHostTooltip, HostTooltip, setPluginHostTooltip } from './host-tooltip';

const PLUGIN_ID = 'community.task-runner';
const STYLE_ATTR = 'data-atelier-plugin';

let cleanupStyles: (() => void) | null = null;
let activeStore: TaskStoreController | null = null;

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  } else {
    styleEl.textContent = stylesText;
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    if (existing) existing.remove();
  };
}

export function activate(sdk: AtelierHostSDK): () => void {
  setPluginHostTooltip(sdk);
  cleanupStyles = injectStyles();
  const storeController = createTaskStore(sdk);
  activeStore = storeController;
  const { actions, useTaskStore } = storeController;

  const ui: HostUiComponents = {
    Button: sdk.ui.components.Button as React.ComponentType<AtelierHostButtonProps>,
    Badge: sdk.ui.components.Badge as React.ComponentType<AtelierHostBadgeProps>,
    Input: sdk.ui.components.Input as React.ComponentType<AtelierHostInputProps>,
  };

  const openConsoleSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'task-console',
      resourceKey: 'task-console',
      title: 'Task Runner',
    });
  };

  /* ── 1. Bottom Drawer Slot (Split-Pane Tasks + Live Output) ── */
  function TaskDrawerSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useTaskStore(projectId);
    const selectedRun =
      store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;

    return (
      <div className="tr-scope tr-drawer-root">
        <TaskListPane
          projectId={projectId}
          store={store}
          actions={actions}
          ui={ui}
          widthClass="tr-list-pane-drawer"
        />
        <OutputViewport
          run={selectedRun}
          compact
          onExpand={openConsoleSurface}
          actions={actions}
          ui={ui}
          sdk={sdk}
        />
      </div>
    );
  }

  /* ── 2. Status Bar Slot (Compact Indicator -> Opens Console) ── */
  function TaskStatusSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useTaskStore(projectId);
    const latestRun =
      store.runs.find((r) => r.runId === store.activeRunId) || store.runs[0] || null;

    let label = 'Tasks: Idle';
    let tone: StatusTone = 'idle';

    if (latestRun) {
      if (latestRun.status === 'running') {
        label = `Running ${latestRun.name}…`;
        tone = 'running';
      } else if (latestRun.status === 'passed') {
        label = latestRun.name;
        tone = 'passed';
      } else if (latestRun.status === 'failed') {
        label = latestRun.name;
        tone = 'failed';
      } else if (latestRun.status === 'stopped') {
        label = `Stopped ${latestRun.name}`;
        tone = 'stopped';
      }
    }

    return (
      <HostTooltip
        content={
          latestRun ? `Open Task Runner Console (${latestRun.command})` : 'Open Task Runner Console'
        }
      >
        <button
          type="button"
          className="tr-scope tr-status-btn"
          data-tone={tone}
          onClick={openConsoleSurface}
        >
          {tone === 'running' && <Loader2 size={12} className="tr-spin" aria-hidden="true" />}
          {tone === 'passed' && <CheckCircle2 size={12} aria-hidden="true" />}
          {tone === 'failed' && <XCircle size={12} aria-hidden="true" />}
          {tone === 'stopped' && <Square size={10} aria-hidden="true" />}
          {tone === 'idle' && <Terminal size={12} aria-hidden="true" />}
          <span className="tr-status-label">{label}</span>
        </button>
      </HostTooltip>
    );
  }

  /* ── 3. Full-Size Task & Test Console Surface (with History Tab) ── */
  function TaskConsoleSurface({ projectId }: PluginSurfaceRenderProps): React.ReactElement {
    const { Button } = ui;
    const store = useTaskStore(projectId);
    const [tab, setTab] = useState<'tasks' | 'history'>('tasks');
    const selectedRun =
      store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;

    return (
      <div className="tr-scope tr-console-root">
        <div className="tr-console-topbar">
          <div className="tr-tabs" role="tablist" aria-label="Task Runner Views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tasks'}
              className="tr-tab-btn"
              data-active={tab === 'tasks'}
              onClick={() => setTab('tasks')}
            >
              <Terminal size={12} aria-hidden="true" />
              <span>Tasks ({store.tasks.length + store.pinnedCommands.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              className="tr-tab-btn"
              data-active={tab === 'history'}
              onClick={() => {
                setTab('history');
                void actions.refreshHistory();
              }}
            >
              <Clock size={12} aria-hidden="true" />
              <span>History ({store.runs.length})</span>
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="xs"
            className="tr-compact-btn"
            onClick={() => {
              void actions.refreshTasks();
              void actions.refreshHistory();
            }}
          >
            <RefreshCw
              size={12}
              className={store.discovering ? 'tr-spin' : undefined}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
        </div>

        {store.error && <div className="tr-error-banner">{store.error}</div>}

        <div className="tr-console-split">
          {tab === 'tasks' ? (
            <TaskListPane
              projectId={projectId}
              store={store}
              actions={actions}
              ui={ui}
              widthClass="tr-list-pane-console"
            />
          ) : (
            <HistoryListPane
              runs={store.runs}
              selectedRunId={selectedRun?.runId ?? null}
              onSelectRun={actions.selectRun}
              ui={ui}
            />
          )}

          <OutputViewport run={selectedRun} compact={false} actions={actions} ui={ui} sdk={sdk} />
        </div>
      </div>
    );
  }

  function TerminalTasksSidebarSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useTaskStore(projectId);
    return (
      <div className="tr-scope flex min-h-0 flex-col">
        <TaskListPane
          projectId={projectId}
          store={store}
          actions={actions}
          ui={ui}
          widthClass="w-full border-r-0"
        />
      </div>
    );
  }

  sdk.ui.registerSlot({
    id: 'terminal-tasks',
    slot: 'terminal-sidebar',
    title: 'Tasks',
    order: 10,
    render: TerminalTasksSidebarSlot,
  });

  function WorkbenchTasksPanelSlot({ projectId }: PluginSlotRenderProps): React.ReactElement {
    const store = useTaskStore(projectId);
    const selectedRun =
      store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;

    return (
      <div data-plugin-id={PLUGIN_ID} className="tr-scope tr-workbench-panel-root">
        <TaskListPane
          projectId={projectId}
          store={store}
          actions={actions}
          ui={ui}
          widthClass="tr-list-pane-panel"
        />
        <OutputViewport
          run={selectedRun}
          compact
          onExpand={openConsoleSurface}
          actions={actions}
          ui={ui}
          sdk={sdk}
        />
      </div>
    );
  }

  sdk.ui.registerSlot({
    id: 'workbench-tasks',
    slot: 'ide-bottom-panel',
    title: 'Tasks',
    label: 'Tasks',
    icon: 'clipboard-list',
    order: 40,
    keepAlive: true,
    projectScoped: true,
    render: WorkbenchTasksPanelSlot,
  });

  sdk.ui.registerSlot({
    id: 'task-drawer',
    slot: 'bottom-drawer',
    title: 'Task Runner',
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
    titleZh: '任务运行器：打开任务与测试控制台',
    description: 'Discover and run project scripts, builds, and tests',
    descriptionZh: '发现并运行项目脚本、构建命令与测试任务',
    run: () => openConsoleSurface(),
  });

  return () => {
    storeController.dispose();
    if (activeStore === storeController) activeStore = null;
    cleanupStyles?.();
    cleanupStyles = null;
  };
}

export function deactivate(): void {
  clearPluginHostTooltip();
  activeStore?.dispose();
  activeStore = null;
  cleanupStyles?.();
  cleanupStyles = null;
}
