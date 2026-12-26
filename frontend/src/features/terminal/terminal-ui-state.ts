/**
 * @file 终端布局持久化 Store 与 React 订阅 Hooks 门面。
 * @implementation 负责 sessionStorage v1/v2/v3 迁移读写与订阅分发，重导出 state/* 中的纯树函数与自动创建状态机。
 * @updated 2026-12-26T06:36:00-08:00
 */
import { useSyncExternalStore } from 'react';
import {
  buildGroupFromRoot,
  findActiveTerminalGroup,
  flattenTerminalSplitNode,
  getAdjacentTerminalPaneId,
  legacyV2LayoutSchema,
  makeBranchId,
  migrateLegacyTerminalSelection,
  selectionSchema,
  terminalLayoutSchema,
  terminalSelectionReducer,
  type TerminalLayoutAction,
  type TerminalLayoutState,
  type TerminalPaneBranch,
  type TerminalPaneLeaf,
  type TerminalSelectionState,
  type TerminalSessionLayout,
  type TerminalSplitGroup,
  type TerminalSplitNode,
  type TerminalSplitOrientation,
} from './state/layout-tree';
import { terminalLayoutReducer } from './state/layout-reducer';
import {
  buildTerminalAutoCreateScopeKey,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  shouldAutoCreateTerminal,
  terminalAutoCreateReducer,
  type TerminalAutoCreateAction,
  type TerminalAutoCreateInput,
  type TerminalAutoCreateState,
} from './state/auto-create-machine';

export {
  buildTerminalAutoCreateScopeKey,
  findActiveTerminalGroup,
  flattenTerminalSplitNode,
  getAdjacentTerminalPaneId,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  migrateLegacyTerminalSelection,
  shouldAutoCreateTerminal,
  terminalAutoCreateReducer,
  terminalLayoutReducer,
  terminalSelectionReducer,
  type TerminalAutoCreateAction,
  type TerminalAutoCreateInput,
  type TerminalAutoCreateState,
  type TerminalLayoutAction,
  type TerminalLayoutState,
  type TerminalPaneBranch,
  type TerminalPaneLeaf,
  type TerminalSelectionState,
  type TerminalSessionLayout,
  type TerminalSplitGroup,
  type TerminalSplitNode,
  type TerminalSplitOrientation,
};

const legacyV1StorageKey = 'atelier.terminal-selection.v1';
const legacyV2StorageKey = 'atelier.terminal-selection.v2';
const storageKey = 'atelier.terminal-selection.v3';
let state: TerminalLayoutState = { runtimeId: '', sessions: {} };
let loaded = false;
const listeners = new Set<() => void>();

function publish(action: TerminalLayoutAction): void {
  const next = terminalLayoutReducer(state, action);
  if (next === state) return;
  state = next;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    /* Selection remains usable without storage. */
  }
  for (const listener of listeners) listener();
}

export function observeTerminalSelectionRuntime(runtimeId: string): boolean {
  if (!loaded) {
    loaded = true;
    try {
      const parsedV3 = terminalLayoutSchema.safeParse(
        JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'),
      );
      if (parsedV3.success && Object.keys(parsedV3.data.sessions).length <= 256) {
        state = parsedV3.data;
      } else {
        const parsedV2 = legacyV2LayoutSchema.safeParse(
          JSON.parse(sessionStorage.getItem(legacyV2StorageKey) ?? 'null'),
        );
        if (parsedV2.success && Object.keys(parsedV2.data.sessions).length <= 256) {
          const sessions: Record<string, TerminalSessionLayout> = {};
          for (const [sid, layout] of Object.entries(parsedV2.data.sessions)) {
            sessions[sid] = {
              activeTerminalId: layout.activeTerminalId,
              groups: layout.groups.map((g) => {
                const root: TerminalSplitNode =
                  g.terminalIds.length <= 1
                    ? { type: 'leaf', terminalId: g.terminalIds[0] ?? '' }
                    : {
                        type: 'branch',
                        id: makeBranchId(g.terminalIds[0] ?? g.id, g.orientation),
                        orientation: g.orientation,
                        children: g.terminalIds.map((tid) => ({ type: 'leaf', terminalId: tid })),
                      };
                return buildGroupFromRoot(g.id, root);
              }),
            };
          }
          state = { runtimeId: parsedV2.data.runtimeId, sessions };
        } else {
          const parsedV1 = selectionSchema.safeParse(
            JSON.parse(sessionStorage.getItem(legacyV1StorageKey) ?? 'null'),
          );
          if (parsedV1.success && Object.keys(parsedV1.data.sessions).length <= 256) {
            state = migrateLegacyTerminalSelection(parsedV1.data);
          }
        }
      }
    } catch {
      /* Ignore an unreadable or stale checkpoint. */
    }
  }
  const changed = Boolean(state.runtimeId && state.runtimeId !== runtimeId);
  publish({ type: 'runtime', runtimeId });
  return changed;
}

export function getActiveTerminalId(
  runtimeId: string | undefined,
  sessionId: string,
): string | undefined {
  return state.runtimeId === runtimeId ? state.sessions[sessionId]?.activeTerminalId : undefined;
}

export function selectTerminal(runtimeId: string, sessionId: string, terminalId?: string): void {
  publish({ type: 'select', runtimeId, sessionId, terminalId });
}

export function splitTerminalLayout(
  runtimeId: string,
  sessionId: string,
  anchorTerminalId: string,
  newTerminalId: string,
  orientation: TerminalSplitOrientation,
): void {
  publish({
    type: 'split',
    runtimeId,
    sessionId,
    anchorTerminalId,
    newTerminalId,
    orientation,
  });
}

export function removeTerminalFromLayout(
  runtimeId: string,
  sessionId: string,
  terminalId: string,
): void {
  publish({ type: 'remove', runtimeId, sessionId, terminalId });
}

export function reconcileTerminalLayout(
  runtimeId: string,
  sessionId: string,
  liveTerminalIds: readonly string[],
): void {
  publish({ type: 'reconcile', runtimeId, sessionId, liveTerminalIds });
}

export function useTerminalSelection(
  runtimeId: string | undefined,
  sessionId: string,
): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (state.runtimeId === runtimeId ? state.sessions[sessionId]?.activeTerminalId : undefined),
  );
}

export function useTerminalSessionLayout(
  runtimeId: string | undefined,
  sessionId: string,
): TerminalSessionLayout | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (state.runtimeId === runtimeId ? state.sessions[sessionId] : undefined),
  );
}
