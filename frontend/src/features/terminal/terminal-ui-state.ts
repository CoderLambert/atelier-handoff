/**
 * @file 管理终端面板中按会话隔离的选择与工作台空态自动创建状态机。
 * @implementation 单一 reducer 保存选择（sessionStorage 仅作运行时与服务端列表核对后的恢复检查点），纯函数状态机协调空态自动创建、用户关闭防复活、StrictMode 并发去重与失败止损。
 * @updated 2026-12-22T18:05:00-08:00
 */
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

const selectionSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(z.uuid(), z.uuid()),
});
export type TerminalSelectionState = z.infer<typeof selectionSchema>;
type SelectionAction =
  | { type: 'runtime'; runtimeId: string }
  | { type: 'select'; runtimeId: string; sessionId: string; terminalId?: string };
export function terminalSelectionReducer(
  state: TerminalSelectionState,
  action: SelectionAction,
): TerminalSelectionState {
  if (action.type === 'runtime')
    return state.runtimeId === action.runtimeId
      ? state
      : { runtimeId: action.runtimeId, sessions: {} };
  if (state.runtimeId !== action.runtimeId) return state;
  if (state.sessions[action.sessionId] === action.terminalId) return state;
  const sessions = { ...state.sessions };
  if (action.terminalId) sessions[action.sessionId] = action.terminalId;
  else delete sessions[action.sessionId];
  return { ...state, sessions };
}

export interface TerminalAutoCreateState {
  readonly autoCreatedScopeKey: string | null;
  readonly userDismissedEmptyScopeKey: string | null;
  readonly failedScopeKey: string | null;
  readonly inFlightScopeKey: string | null;
}

export const INITIAL_TERMINAL_AUTO_CREATE_STATE: TerminalAutoCreateState = Object.freeze({
  autoCreatedScopeKey: null,
  userDismissedEmptyScopeKey: null,
  failedScopeKey: null,
  inFlightScopeKey: null,
});

export type TerminalAutoCreateAction =
  | { readonly type: 'start'; readonly scopeKey: string }
  | { readonly type: 'succeed'; readonly scopeKey: string }
  | { readonly type: 'fail'; readonly scopeKey: string }
  | { readonly type: 'dismiss-empty'; readonly scopeKey: string }
  | { readonly type: 'manual-create'; readonly scopeKey: string }
  | { readonly type: 'visibility-hidden' }
  | { readonly type: 'scope-changed'; readonly scopeKey: string | null };

export interface TerminalAutoCreateInput {
  readonly enabled: boolean;
  readonly visible: boolean;
  readonly scopeKey: string | null;
  readonly runtimeReady: boolean;
  readonly capabilitiesAvailable: boolean;
  readonly canCreate: boolean;
  readonly listLoading: boolean;
  readonly listError: boolean;
  readonly listLoaded: boolean;
  readonly terminalCount: number;
  readonly createPending: boolean;
}

export function buildTerminalAutoCreateScopeKey(scope: {
  readonly runtimeId: string | undefined;
  readonly projectId: string;
  readonly sessionId: string;
  readonly expectedWorkspaceId: string | null;
}): string | null {
  if (!scope.runtimeId) return null;
  return `${scope.runtimeId}::${scope.projectId}::${scope.sessionId}::${scope.expectedWorkspaceId ?? ''}`;
}

export function terminalAutoCreateReducer(
  state: TerminalAutoCreateState,
  action: TerminalAutoCreateAction,
): TerminalAutoCreateState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        autoCreatedScopeKey: action.scopeKey,
        inFlightScopeKey: action.scopeKey,
        failedScopeKey: state.failedScopeKey === action.scopeKey ? null : state.failedScopeKey,
      };
    case 'succeed':
      return {
        ...state,
        autoCreatedScopeKey: action.scopeKey,
        inFlightScopeKey:
          state.inFlightScopeKey === action.scopeKey ? null : state.inFlightScopeKey,
        failedScopeKey: state.failedScopeKey === action.scopeKey ? null : state.failedScopeKey,
      };
    case 'fail':
      return {
        ...state,
        autoCreatedScopeKey: action.scopeKey,
        inFlightScopeKey:
          state.inFlightScopeKey === action.scopeKey ? null : state.inFlightScopeKey,
        failedScopeKey: action.scopeKey,
      };
    case 'dismiss-empty':
      return {
        ...state,
        autoCreatedScopeKey: action.scopeKey,
        userDismissedEmptyScopeKey: action.scopeKey,
      };
    case 'manual-create':
      return {
        ...state,
        userDismissedEmptyScopeKey:
          state.userDismissedEmptyScopeKey === action.scopeKey
            ? null
            : state.userDismissedEmptyScopeKey,
        failedScopeKey: state.failedScopeKey === action.scopeKey ? null : state.failedScopeKey,
      };
    case 'visibility-hidden':
      if (
        state.autoCreatedScopeKey === null &&
        state.userDismissedEmptyScopeKey === null &&
        state.failedScopeKey === null
      ) {
        return state;
      }
      return {
        ...state,
        autoCreatedScopeKey: null,
        userDismissedEmptyScopeKey: null,
        failedScopeKey: null,
      };
    case 'scope-changed':
      return {
        ...state,
        autoCreatedScopeKey:
          state.autoCreatedScopeKey === action.scopeKey ? state.autoCreatedScopeKey : null,
        userDismissedEmptyScopeKey:
          state.userDismissedEmptyScopeKey === action.scopeKey
            ? state.userDismissedEmptyScopeKey
            : null,
        failedScopeKey: state.failedScopeKey === action.scopeKey ? state.failedScopeKey : null,
      };
  }
}

export function shouldAutoCreateTerminal(
  state: TerminalAutoCreateState,
  input: TerminalAutoCreateInput,
): boolean {
  if (!input.enabled || !input.visible || !input.scopeKey) return false;
  if (!input.runtimeReady || !input.capabilitiesAvailable || !input.canCreate) return false;
  if (input.listLoading || input.listError || !input.listLoaded) return false;
  if (input.terminalCount > 0 || input.createPending) return false;
  if (state.inFlightScopeKey !== null) return false;
  if (state.autoCreatedScopeKey === input.scopeKey) return false;
  if (state.userDismissedEmptyScopeKey === input.scopeKey) return false;
  if (state.failedScopeKey === input.scopeKey) return false;
  return true;
}

const storageKey = 'atelier.terminal-selection.v1';
let state: TerminalSelectionState = { runtimeId: '', sessions: {} };
let loaded = false;
const listeners = new Set<() => void>();
function publish(action: SelectionAction): void {
  const next = terminalSelectionReducer(state, action);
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
      const parsed = selectionSchema.safeParse(
        JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'),
      );
      if (parsed.success && Object.keys(parsed.data.sessions).length <= 256) state = parsed.data;
    } catch {
      /* Ignore an unreadable or stale checkpoint. */
    }
  }
  const changed = Boolean(state.runtimeId && state.runtimeId !== runtimeId);
  publish({ type: 'runtime', runtimeId });
  return changed;
}
export function selectTerminal(runtimeId: string, sessionId: string, terminalId?: string): void {
  publish({ type: 'select', runtimeId, sessionId, terminalId });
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
    () => (state.runtimeId === runtimeId ? state.sessions[sessionId] : undefined),
  );
}
