/**
 * @file 统一面板工具栏动作运行时：将面板内按钮点击与来自快捷入口/LLM 的 Redux panelIntent 绑定到同一份执行器。
 * @implementation 提供纯函数 matchPanelActionIntent 校验面板与项目隔离及就绪态，并通过 usePanelActionHandlers 统一消费并确认 panelIntent，同时返回 run(action) 供工具栏按钮直接复用。
 * @updated 2026-12-11T06:40:00-08:00
 */
import { useCallback, useEffect, useRef } from 'react';
import type { ActionablePanelId, PanelActionMap } from '@shared/actions';
import {
  actions,
  useOptionalWorkspace,
  useOptionalWorkspaceStore,
  type PendingPanelIntent,
} from '../store';

export type PanelActionHandlerMap<P extends ActionablePanelId> = Partial<
  Record<PanelActionMap[P], () => void | Promise<void>>
>;

export type PanelActionIntentMatch<P extends ActionablePanelId> =
  | { kind: 'ignore' }
  | { kind: 'wait' }
  | { kind: 'run'; action: PanelActionMap[P]; requestId: number };

export function matchPanelActionIntent<P extends ActionablePanelId>(
  intent: PendingPanelIntent | undefined,
  options: {
    panelId: P;
    projectId?: string;
    ready: boolean;
    registeredActions: readonly PanelActionMap[P][];
  },
): PanelActionIntentMatch<P> {
  if (!intent || intent.panelId !== options.panelId) {
    return { kind: 'ignore' };
  }
  const action = intent.action as PanelActionMap[P];
  if (!options.registeredActions.includes(action)) {
    return { kind: 'ignore' };
  }
  if (intent.projectId && options.projectId && intent.projectId !== options.projectId) {
    return { kind: 'ignore' };
  }
  if (!options.ready) {
    return { kind: 'wait' };
  }
  return { kind: 'run', action, requestId: intent.requestId };
}

export function usePanelActionHandlers<P extends ActionablePanelId>(
  panelId: P,
  options: {
    projectId?: string;
    ready: boolean;
    handlers: PanelActionHandlerMap<P>;
  },
) {
  const workspaceStore = useOptionalWorkspaceStore();
  const panelIntent = useOptionalWorkspace((state) => state.workspace.panelIntent);
  const handlersRef = useRef(options.handlers);
  handlersRef.current = options.handlers;

  const registeredKey = (Object.keys(options.handlers) as PanelActionMap[P][]).sort().join(',');

  useEffect(() => {
    const registeredActions = Object.keys(handlersRef.current) as PanelActionMap[P][];
    const decision = matchPanelActionIntent(panelIntent, {
      panelId,
      projectId: options.projectId,
      ready: options.ready,
      registeredActions,
    });
    if (decision.kind !== 'run') return;
    workspaceStore.dispatch(actions.acknowledgePanelIntent(decision.requestId));
    void handlersRef.current[decision.action]?.();
  }, [options.projectId, options.ready, panelId, panelIntent, registeredKey, workspaceStore]);

  const run = useCallback(<A extends PanelActionMap[P]>(action: A) => {
    void handlersRef.current[action]?.();
  }, []);

  return { run };
}
