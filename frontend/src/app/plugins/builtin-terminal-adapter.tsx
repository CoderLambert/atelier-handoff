/**
 * @file 将内置 PTY 终端模块（atelier.terminal）桥接到工作台 ide-bottom-panel 槽位。
 * @implementation 按需懒加载 TerminalPanel 并自动绑定当前活跃 sessionId/projectId；支持 keepAlive 保活避免切换底部标签时丢失终端进程，仅在底部面板展开且终端标签激活时传递 visible 并开启空态自动创建。
 * @updated 2026-12-23T20:49:00-08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import type { PanelInstance, SessionPanelTarget } from '@/panel-sdk';
import { useUiTranslation } from '@/i18n';
import { trustedPluginRegistry } from './host-sdk/slot-registry';
import { workbenchPluginBridge } from './host-sdk/workbench-bridge';
import type { BuiltinPluginSlotBridgeContext } from './types';
import {
  buildSlotItemKey,
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
  workbenchNavigationStore,
  type WorkbenchNavigationSnapshot,
} from './workbench/workbench-navigation-store';

const LazyTerminalPanel = lazy(() => import('@features/terminal'));

export const TERMINAL_BOTTOM_SLOT_KEY = buildSlotItemKey('atelier.terminal', 'terminal');

export function isWorkbenchTerminalVisible(
  navState: Pick<
    WorkbenchNavigationSnapshot,
    'mode' | 'bottomPanelOpen' | 'activeBottomPanelKey'
  > & { readonly secondaryBottomPanelKey?: string | null },
  bottomItems: ReadonlyArray<{ readonly pluginId: string; readonly id: string }>,
): boolean {
  if (navState.mode !== 'workbench' || !navState.bottomPanelOpen) return false;
  const primaryKey = resolveActiveSlotKey(bottomItems, navState.activeBottomPanelKey);
  if (primaryKey === TERMINAL_BOTTOM_SLOT_KEY) return true;
  const secondaryKey = resolveSecondaryBottomSlotKey(
    bottomItems,
    primaryKey,
    navState.secondaryBottomPanelKey,
  );
  return secondaryKey === TERMINAL_BOTTOM_SLOT_KEY;
}

interface TerminalContextState {
  readonly sessionId: string | null;
  readonly projectId: string | null;
  readonly workspaceId: string | null;
  readonly archived: boolean;
}

class BuiltinTerminalSlotContextStore {
  private state: TerminalContextState = Object.freeze({
    sessionId: null,
    projectId: null,
    workspaceId: null,
    archived: false,
  });
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TerminalContextState => this.state;

  update(next: TerminalContextState): void {
    if (
      this.state.sessionId === next.sessionId &&
      this.state.projectId === next.projectId &&
      this.state.workspaceId === next.workspaceId &&
      this.state.archived === next.archived
    ) {
      return;
    }
    this.state = Object.freeze({ ...next });
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const builtinTerminalSlotContext = new BuiltinTerminalSlotContextStore();

const NOOP = () => {};

function WorkbenchTerminalSlotView({ projectId }: PluginSlotRenderProps) {
  const { t } = useUiTranslation('plugins');
  const ctx = useSyncExternalStore(
    builtinTerminalSlotContext.subscribe,
    builtinTerminalSlotContext.getSnapshot,
    builtinTerminalSlotContext.getSnapshot,
  );
  const navState = useSyncExternalStore(
    workbenchNavigationStore.subscribe,
    workbenchNavigationStore.getSnapshot,
    workbenchNavigationStore.getSnapshot,
  );
  const bottomItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-bottom-panel'),
    () => trustedPluginRegistry.getSlotItems('ide-bottom-panel'),
  );
  const bridgeCtx = workbenchPluginBridge.getActiveContext();
  const resolvedProjectId =
    projectId ?? ctx.projectId ?? bridgeCtx.projectId ?? navState.originContext?.projectId ?? null;
  const originSessionId =
    navState.originContext?.sessionId &&
    (!resolvedProjectId ||
      !navState.originContext.projectId ||
      navState.originContext.projectId === resolvedProjectId)
      ? navState.originContext.sessionId
      : null;
  const resolvedSessionId = ctx.sessionId ?? bridgeCtx.sessionId ?? originSessionId;

  if (!resolvedSessionId || !resolvedProjectId) {
    return (
      <div className="wb-empty-state" role="status">
        <p className="wb-empty-text">{t('workbench.terminalNoSession')}</p>
      </div>
    );
  }

  const instance: PanelInstance<'atelier.terminal', SessionPanelTarget> = {
    instanceId: `workbench-terminal:${resolvedSessionId}`,
    panelId: 'atelier.terminal',
    target: {
      scope: 'session',
      sessionId: resolvedSessionId,
      projectId: resolvedProjectId,
    },
  };
  const isTerminalVisible = isWorkbenchTerminalVisible(navState, bottomItems);

  return (
    <div className="wb-terminal-slot">
      <Suspense fallback={null}>
        <LazyTerminalPanel
          instance={instance}
          visible={isTerminalVisible}
          autoCreateWhenEmpty
          expectedWorkspaceId={ctx.workspaceId}
          canCreate={!ctx.archived}
          archived={ctx.archived}
          showCollapseButton={false}
          expanded={false}
          expandable={false}
          onRequestHide={NOOP}
          onRequestExpand={NOOP}
        />
      </Suspense>
    </div>
  );
}

export function registerBuiltinTerminalSlot(ctx: BuiltinPluginSlotBridgeContext): () => void {
  if (!ctx.environment.supportsPtyTerminal) {
    return NOOP;
  }
  return ctx.registry.registerSlot('atelier.terminal', {
    id: 'terminal',
    slot: 'ide-bottom-panel',
    label: ctx.terminalTabLabel,
    title: ctx.terminalTabLabel,
    icon: 'terminal-square',
    order: 30,
    keepAlive: true,
    projectScoped: true,
    render: WorkbenchTerminalSlotView,
  });
}
