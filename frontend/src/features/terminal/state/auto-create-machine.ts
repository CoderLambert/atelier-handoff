/**
 * @file 终端面板空态自动创建纯函数状态机。
 * @implementation 协调空态自动建终端、用户手动关闭防复活、StrictMode 并发去重与失败止损。
 * @updated 2026-12-26T06:36:00-08:00
 */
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
        failedScopeKey: state.failedScopeKey === action.scopeKey ? null : state.failedScopeKey,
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
