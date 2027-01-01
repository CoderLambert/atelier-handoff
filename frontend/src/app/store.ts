/**
 * @file 管理工作区界面与会话交互状态。
 * @implementation 使用 Redux 保存导航、连接状态、草稿、提交状态、临时搜索费用上限、未查看运行结果、输入框聚焦信号以及跨面板动作单一意图通道，草稿引用可请求恢复编辑选区。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { useContext, useSyncExternalStore } from 'react';
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { ReactReduxContext, useDispatch, useSelector } from 'react-redux';
import type { ActionablePanelId, PanelActionMap, UiActionEventPayload } from '@shared/actions';
import type { Draft, RunStatus } from '@shared/types';

export type View =
  | 'chat'
  | 'artifacts'
  | 'runs'
  | 'extensions'
  | 'agents'
  | 'schedules'
  | 'settings';
export type Tab = 'conversation' | 'trace' | 'artifacts';
type UnseenRunOutcome = Extract<RunStatus, 'completed' | 'failed' | 'interrupted'>;

export interface ComposerFocusRequest {
  sessionId: string;
  requestId: number;
  caretToEnd?: boolean;
  restoreSelection?: boolean;
  submit?: boolean;
}

export type PendingPanelIntentPayload = {
  [P in ActionablePanelId]: {
    panelId: P;
    action: PanelActionMap[P];
    projectId?: string;
    sessionId?: string;
  };
}[ActionablePanelId];

export type PendingPanelIntent = PendingPanelIntentPayload & {
  requestId: number;
};

export interface PendingUiActionRequest {
  requestId: number;
  sessionId: string;
  projectId?: string | null;
  target: UiActionEventPayload['target'];
}

interface WorkspaceState {
  drawer?: 'navigation' | 'details';
  connected: boolean;
  drafts: Record<string, Draft>;
  searchChargeLimits: Record<string, string>;
  submitting: Record<string, boolean>;
  unseenRunOutcomes: Record<string, UnseenRunOutcome | undefined>;
  composerFocus?: ComposerFocusRequest;
  composerFocusSeq: number;
  panelIntent?: PendingPanelIntent;
  panelIntentSeq: number;
  uiAction?: PendingUiActionRequest;
  uiActionSeq: number;
}

const initialState: WorkspaceState = {
  connected: false,
  drafts: {},
  searchChargeLimits: {},
  submitting: {},
  unseenRunOutcomes: {},
  composerFocusSeq: 0,
  panelIntentSeq: 0,
  uiActionSeq: 0,
};
const workspace = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    setDrawer(state, action: PayloadAction<WorkspaceState['drawer']>) {
      state.drawer = action.payload;
    },
    setConnected(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
    markRunOutcome(state, action: PayloadAction<{ sessionId: string; status: UnseenRunOutcome }>) {
      state.unseenRunOutcomes[action.payload.sessionId] = action.payload.status;
    },
    acknowledgeRunOutcome(state, action: PayloadAction<string>) {
      delete state.unseenRunOutcomes[action.payload];
    },
    acknowledgeAllRunOutcomes(state) {
      state.unseenRunOutcomes = {};
    },
    setDraft(state, action: PayloadAction<{ id: string; draft: Draft }>) {
      state.drafts[action.payload.id] = action.payload.draft;
    },
    setSearchChargeLimit(state, action: PayloadAction<{ id: string; value?: string }>) {
      if (action.payload.value !== undefined)
        state.searchChargeLimits[action.payload.id] = action.payload.value;
      else delete state.searchChargeLimits[action.payload.id];
    },
    dropDraft(state, action: PayloadAction<string>) {
      delete state.drafts[action.payload];
      delete state.searchChargeLimits[action.payload];
    },
    setSubmitting(state, action: PayloadAction<{ id: string; pending: boolean }>) {
      if (action.payload.pending) state.submitting[action.payload.id] = true;
      else delete state.submitting[action.payload.id];
    },
    requestComposerFocus(state, action: PayloadAction<Omit<ComposerFocusRequest, 'requestId'>>) {
      const requestId = state.composerFocusSeq + 1;
      state.composerFocusSeq = requestId;
      state.composerFocus = {
        sessionId: action.payload.sessionId,
        requestId,
        ...(action.payload.caretToEnd ? { caretToEnd: true } : {}),
        ...(action.payload.restoreSelection ? { restoreSelection: true } : {}),
        ...(action.payload.submit ? { submit: true } : {}),
      };
    },
    acknowledgeComposerFocus(state, action: PayloadAction<number>) {
      if (state.composerFocus?.requestId === action.payload) {
        state.composerFocus = undefined;
      }
    },
    clearComposerFocus(state, action: PayloadAction<{ keepSessionId?: string } | undefined>) {
      const keepSessionId = action.payload?.keepSessionId;
      if (!keepSessionId || state.composerFocus?.sessionId !== keepSessionId) {
        state.composerFocus = undefined;
      }
    },
    requestPanelIntent(state, action: PayloadAction<PendingPanelIntentPayload>) {
      const requestId = state.panelIntentSeq + 1;
      state.panelIntentSeq = requestId;
      state.panelIntent = {
        ...action.payload,
        requestId,
      };
    },
    acknowledgePanelIntent(state, action: PayloadAction<number>) {
      if (state.panelIntent?.requestId === action.payload) {
        state.panelIntent = undefined;
      }
    },
    clearPanelIntent(
      state,
      action: PayloadAction<
        | {
            panelId?: ActionablePanelId;
            keepProjectId?: string;
            keepSessionId?: string;
          }
        | undefined
      >,
    ) {
      if (!state.panelIntent) return;
      const filter = action.payload;
      if (!filter) {
        state.panelIntent = undefined;
        return;
      }
      if (filter.panelId && state.panelIntent.panelId !== filter.panelId) return;
      if (
        filter.keepProjectId !== undefined &&
        state.panelIntent.projectId &&
        state.panelIntent.projectId === filter.keepProjectId
      ) {
        return;
      }
      if (
        filter.keepSessionId !== undefined &&
        state.panelIntent.sessionId &&
        state.panelIntent.sessionId === filter.keepSessionId
      ) {
        return;
      }
      state.panelIntent = undefined;
    },
    requestUiAction(state, action: PayloadAction<Omit<PendingUiActionRequest, 'requestId'>>) {
      const requestId = state.uiActionSeq + 1;
      state.uiActionSeq = requestId;
      state.uiAction = {
        ...action.payload,
        requestId,
      };
    },
    acknowledgeUiAction(state, action: PayloadAction<number>) {
      if (state.uiAction?.requestId === action.payload) {
        state.uiAction = undefined;
      }
    },
  },
});

export const actions = workspace.actions;
export const workspaceReducer = workspace.reducer;
export function createWorkspaceStore() {
  return configureStore({ reducer: { workspace: workspace.reducer } });
}
export const store = createWorkspaceStore();
export type RootState = ReturnType<typeof store.getState>;
export const useWorkspace = useSelector.withTypes<RootState>();
export const useAppDispatch = useDispatch.withTypes<typeof store.dispatch>();

export function useOptionalWorkspaceStore() {
  const context = useContext(ReactReduxContext);
  return (context?.store as typeof store | undefined) ?? store;
}

export function useOptionalWorkspace<T>(selector: (state: RootState) => T): T {
  const activeStore = useOptionalWorkspaceStore();
  return useSyncExternalStore(
    activeStore.subscribe,
    () => selector(activeStore.getState()),
    () => selector(activeStore.getState()),
  );
}
