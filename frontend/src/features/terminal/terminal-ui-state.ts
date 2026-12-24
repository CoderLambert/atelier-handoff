/**
 * @file 管理终端面板中按会话隔离的分屏分组选择与工作台空态自动创建状态机。
 * @implementation 单一 reducer 保存按会话隔离的分屏组布局（sessionStorage v2 持久化并兼容 v1 迁移，确保同一 terminalId 不重复挂载），纯函数状态机协调空态自动创建、用户关闭防复活、StrictMode 并发去重与失败止损。
 * @updated 2026-12-23T20:42:00-08:00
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

export type TerminalSplitOrientation = 'horizontal' | 'vertical';

const terminalSplitGroupSchema = z.strictObject({
  id: z.string().min(1),
  orientation: z.enum(['horizontal', 'vertical']),
  terminalIds: z.array(z.uuid()).min(1).max(8),
});

const terminalSessionLayoutSchema = z.strictObject({
  groups: z.array(terminalSplitGroupSchema).min(1).max(8),
  activeTerminalId: z.uuid(),
});

const terminalLayoutSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(z.uuid(), terminalSessionLayoutSchema),
});

export interface TerminalSplitGroup {
  readonly id: string;
  readonly orientation: TerminalSplitOrientation;
  readonly terminalIds: readonly string[];
}

export interface TerminalSessionLayout {
  readonly groups: readonly TerminalSplitGroup[];
  readonly activeTerminalId: string;
}

export interface TerminalLayoutState {
  readonly runtimeId: string;
  readonly sessions: Readonly<Record<string, TerminalSessionLayout>>;
}

export type TerminalLayoutAction =
  | { readonly type: 'runtime'; readonly runtimeId: string }
  | {
      readonly type: 'select';
      readonly runtimeId: string;
      readonly sessionId: string;
      readonly terminalId?: string;
    }
  | {
      readonly type: 'split';
      readonly runtimeId: string;
      readonly sessionId: string;
      readonly anchorTerminalId: string;
      readonly newTerminalId: string;
      readonly orientation: TerminalSplitOrientation;
    }
  | {
      readonly type: 'remove';
      readonly runtimeId: string;
      readonly sessionId: string;
      readonly terminalId: string;
    }
  | {
      readonly type: 'reconcile';
      readonly runtimeId: string;
      readonly sessionId: string;
      readonly liveTerminalIds: readonly string[];
    };

function makeGroupId(firstTerminalId: string): string {
  return `tg:${firstTerminalId}`;
}

function layoutContainsTerminal(layout: TerminalSessionLayout | undefined, id: string): boolean {
  if (!layout) return false;
  return layout.groups.some((group) => group.terminalIds.includes(id));
}

export function findActiveTerminalGroup(
  layout: TerminalSessionLayout | undefined,
): TerminalSplitGroup | undefined {
  if (!layout) return undefined;
  return (
    layout.groups.find((group) => group.terminalIds.includes(layout.activeTerminalId)) ??
    layout.groups[0]
  );
}

export function getAdjacentTerminalPaneId(
  group: TerminalSplitGroup | undefined,
  activeTerminalId: string,
  direction: 'prev' | 'next',
): string | undefined {
  if (!group || group.terminalIds.length <= 1) return undefined;
  const index = group.terminalIds.indexOf(activeTerminalId);
  if (index < 0) return group.terminalIds[0];
  const delta = direction === 'next' ? 1 : -1;
  const nextIndex = (index + delta + group.terminalIds.length) % group.terminalIds.length;
  return group.terminalIds[nextIndex];
}

export function migrateLegacyTerminalSelection(
  legacy: TerminalSelectionState,
): TerminalLayoutState {
  const sessions: Record<string, TerminalSessionLayout> = {};
  for (const [sessionId, terminalId] of Object.entries(legacy.sessions)) {
    sessions[sessionId] = {
      groups: [
        { id: makeGroupId(terminalId), orientation: 'horizontal', terminalIds: [terminalId] },
      ],
      activeTerminalId: terminalId,
    };
  }
  return { runtimeId: legacy.runtimeId, sessions };
}

function layoutsEqual(
  a: TerminalSessionLayout | undefined,
  b: TerminalSessionLayout | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.activeTerminalId !== b.activeTerminalId) return false;
  if (a.groups.length !== b.groups.length) return false;
  for (let i = 0; i < a.groups.length; i++) {
    const ga = a.groups[i];
    const gb = b.groups[i];
    if (!ga || !gb) return false;
    if (ga.id !== gb.id || ga.orientation !== gb.orientation) return false;
    if (ga.terminalIds.length !== gb.terminalIds.length) return false;
    for (let j = 0; j < ga.terminalIds.length; j++) {
      if (ga.terminalIds[j] !== gb.terminalIds[j]) return false;
    }
  }
  return true;
}

export function terminalLayoutReducer(
  state: TerminalLayoutState,
  action: TerminalLayoutAction,
): TerminalLayoutState {
  if (action.type === 'runtime') {
    return state.runtimeId === action.runtimeId
      ? state
      : { runtimeId: action.runtimeId, sessions: {} };
  }
  if (state.runtimeId !== action.runtimeId) return state;

  const existing = state.sessions[action.sessionId];

  if (action.type === 'select') {
    if (!action.terminalId) {
      if (!existing) return state;
      const sessions = { ...state.sessions };
      delete sessions[action.sessionId];
      return { ...state, sessions };
    }
    const targetId = action.terminalId;
    if (existing && layoutContainsTerminal(existing, targetId)) {
      if (existing.activeTerminalId === targetId) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: { ...existing, activeTerminalId: targetId },
        },
      };
    }
    const newGroup: TerminalSplitGroup = {
      id: makeGroupId(targetId),
      orientation: 'horizontal',
      terminalIds: [targetId],
    };
    const nextLayout: TerminalSessionLayout = {
      groups: existing ? [...existing.groups, newGroup] : [newGroup],
      activeTerminalId: targetId,
    };
    return {
      ...state,
      sessions: {
        ...state.sessions,
        [action.sessionId]: nextLayout,
      },
    };
  }

  if (action.type === 'split') {
    const { anchorTerminalId, newTerminalId, orientation } = action;
    if (!anchorTerminalId || !newTerminalId || anchorTerminalId === newTerminalId) return state;
    if (layoutContainsTerminal(existing, newTerminalId)) return state;

    if (!existing || !layoutContainsTerminal(existing, anchorTerminalId)) {
      const group: TerminalSplitGroup = {
        id: makeGroupId(anchorTerminalId),
        orientation,
        terminalIds: [anchorTerminalId, newTerminalId],
      };
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            groups: existing ? [...existing.groups, group] : [group],
            activeTerminalId: newTerminalId,
          },
        },
      };
    }

    const groups = existing.groups.map((group) => {
      const anchorIndex = group.terminalIds.indexOf(anchorTerminalId);
      if (anchorIndex < 0) return group;
      const nextIds = [
        ...group.terminalIds.slice(0, anchorIndex + 1),
        newTerminalId,
        ...group.terminalIds.slice(anchorIndex + 1),
      ];
      const nextOrientation = group.terminalIds.length === 1 ? orientation : group.orientation;
      return {
        ...group,
        orientation: nextOrientation,
        terminalIds: nextIds,
      };
    });

    return {
      ...state,
      sessions: {
        ...state.sessions,
        [action.sessionId]: {
          groups,
          activeTerminalId: newTerminalId,
        },
      },
    };
  }

  if (action.type === 'remove') {
    if (!existing || !layoutContainsTerminal(existing, action.terminalId)) return state;

    let replacementId: string | undefined;
    const nextGroups: TerminalSplitGroup[] = [];

    for (let gi = 0; gi < existing.groups.length; gi++) {
      const group = existing.groups[gi];
      if (!group) continue;
      const idx = group.terminalIds.indexOf(action.terminalId);
      if (idx < 0) {
        nextGroups.push(group);
        continue;
      }
      const remaining = group.terminalIds.filter((id) => id !== action.terminalId);
      if (remaining.length > 0) {
        if (existing.activeTerminalId === action.terminalId) {
          replacementId = remaining[Math.min(idx, remaining.length - 1)] ?? remaining[0];
        }
        nextGroups.push({
          ...group,
          terminalIds: remaining,
        });
      }
    }

    if (nextGroups.length === 0) {
      const sessions = { ...state.sessions };
      delete sessions[action.sessionId];
      return { ...state, sessions };
    }

    const nextActiveId =
      existing.activeTerminalId === action.terminalId
        ? (replacementId ?? nextGroups[0]?.terminalIds[0] ?? '')
        : existing.activeTerminalId;

    return {
      ...state,
      sessions: {
        ...state.sessions,
        [action.sessionId]: {
          groups: nextGroups,
          activeTerminalId: nextActiveId,
        },
      },
    };
  }

  // reconcile
  const liveSet = new Set(action.liveTerminalIds);
  if (liveSet.size === 0) {
    if (!existing) return state;
    const sessions = { ...state.sessions };
    delete sessions[action.sessionId];
    return { ...state, sessions };
  }

  const seen = new Set<string>();
  const nextGroups: TerminalSplitGroup[] = [];
  if (existing) {
    for (const group of existing.groups) {
      const filtered: string[] = [];
      for (const id of group.terminalIds) {
        if (liveSet.has(id) && !seen.has(id)) {
          seen.add(id);
          filtered.push(id);
        }
      }
      if (filtered.length > 0) {
        nextGroups.push({
          ...group,
          terminalIds: filtered,
        });
      }
    }
  }
  for (const liveId of action.liveTerminalIds) {
    if (!seen.has(liveId)) {
      seen.add(liveId);
      nextGroups.push({
        id: makeGroupId(liveId),
        orientation: 'horizontal',
        terminalIds: [liveId],
      });
    }
  }

  const nextActiveId =
    existing && liveSet.has(existing.activeTerminalId)
      ? existing.activeTerminalId
      : (nextGroups[0]?.terminalIds[0] ?? action.liveTerminalIds[0] ?? '');

  const nextLayout: TerminalSessionLayout = {
    groups: nextGroups,
    activeTerminalId: nextActiveId,
  };

  if (layoutsEqual(existing, nextLayout)) return state;
  return {
    ...state,
    sessions: {
      ...state.sessions,
      [action.sessionId]: nextLayout,
    },
  };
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

const legacyStorageKey = 'atelier.terminal-selection.v1';
const storageKey = 'atelier.terminal-selection.v2';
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
      const parsedV2 = terminalLayoutSchema.safeParse(
        JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'),
      );
      if (parsedV2.success && Object.keys(parsedV2.data.sessions).length <= 256) {
        state = parsedV2.data;
      } else {
        const parsedV1 = selectionSchema.safeParse(
          JSON.parse(sessionStorage.getItem(legacyStorageKey) ?? 'null'),
        );
        if (parsedV1.success && Object.keys(parsedV1.data.sessions).length <= 256) {
          state = migrateLegacyTerminalSelection(parsedV1.data);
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
