/**
 * @file 管理终端面板中按会话隔离的嵌套分屏树与工作台空态自动创建状态机。
 * @implementation 单一 reducer 维护每个会话的分屏组与递归横/纵分屏树（支持任意组合向右/向下分屏、消除 create->reconcile 竞态并兼容 v1/v2 持久化迁移），纯函数状态机协调空态自动创建、用户关闭防复活、StrictMode 并发去重与失败止损。
 * @updated 2026-12-23T21:20:00-08:00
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

export interface TerminalPaneLeaf {
  readonly type: 'leaf';
  readonly terminalId: string;
}

export interface TerminalPaneBranch {
  readonly type: 'branch';
  readonly id: string;
  readonly orientation: TerminalSplitOrientation;
  readonly children: readonly TerminalSplitNode[];
}

export type TerminalSplitNode = TerminalPaneLeaf | TerminalPaneBranch;

export interface TerminalSplitGroup {
  readonly id: string;
  readonly orientation: TerminalSplitOrientation;
  readonly terminalIds: readonly string[];
  readonly root: TerminalSplitNode;
}

export interface TerminalSessionLayout {
  readonly groups: readonly TerminalSplitGroup[];
  readonly activeTerminalId: string;
}

export interface TerminalLayoutState {
  readonly runtimeId: string;
  readonly sessions: Readonly<Record<string, TerminalSessionLayout>>;
}

const terminalSplitNodeSchema: z.ZodType<TerminalSplitNode> = z.lazy(() =>
  z.union([
    z.strictObject({
      type: z.literal('leaf'),
      terminalId: z.uuid(),
    }),
    z.strictObject({
      type: z.literal('branch'),
      id: z.string().min(1),
      orientation: z.enum(['horizontal', 'vertical']),
      children: z.array(terminalSplitNodeSchema).min(2).max(8),
    }),
  ]),
);

const terminalSplitGroupSchema = z.strictObject({
  id: z.string().min(1),
  orientation: z.enum(['horizontal', 'vertical']),
  terminalIds: z.array(z.uuid()).min(1).max(8),
  root: terminalSplitNodeSchema,
});

const terminalSessionLayoutSchema = z.strictObject({
  groups: z.array(terminalSplitGroupSchema).min(1).max(8),
  activeTerminalId: z.uuid(),
});

const terminalLayoutSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(z.uuid(), terminalSessionLayoutSchema),
});

const legacyV2GroupSchema = z.strictObject({
  id: z.string().min(1),
  orientation: z.enum(['horizontal', 'vertical']),
  terminalIds: z.array(z.uuid()).min(1).max(8),
});

const legacyV2LayoutSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(
    z.uuid(),
    z.strictObject({
      groups: z.array(legacyV2GroupSchema).min(1).max(8),
      activeTerminalId: z.uuid(),
    }),
  ),
});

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

function makeBranchId(anchorId: string, orientation: TerminalSplitOrientation): string {
  return `tb:${anchorId}:${orientation}`;
}

export function flattenTerminalSplitNode(node: TerminalSplitNode): readonly string[] {
  if (node.type === 'leaf') return [node.terminalId];
  const ids: string[] = [];
  for (const child of node.children) {
    ids.push(...flattenTerminalSplitNode(child));
  }
  return ids;
}

function buildGroupFromRoot(id: string, root: TerminalSplitNode): TerminalSplitGroup {
  const terminalIds = flattenTerminalSplitNode(root);
  const orientation: TerminalSplitOrientation =
    root.type === 'branch' ? root.orientation : 'horizontal';
  return { id, orientation, terminalIds, root };
}

function createSingleGroup(terminalId: string): TerminalSplitGroup {
  return buildGroupFromRoot(makeGroupId(terminalId), { type: 'leaf', terminalId });
}

function splitNodeAtAnchor(
  node: TerminalSplitNode,
  anchorTerminalId: string,
  newTerminalId: string,
  orientation: TerminalSplitOrientation,
): TerminalSplitNode {
  if (node.type === 'leaf') {
    if (node.terminalId !== anchorTerminalId) return node;
    return {
      type: 'branch',
      id: makeBranchId(anchorTerminalId, orientation),
      orientation,
      children: [node, { type: 'leaf', terminalId: newTerminalId }],
    };
  }

  if (node.orientation === orientation) {
    const directLeafIdx = node.children.findIndex(
      (child) => child.type === 'leaf' && child.terminalId === anchorTerminalId,
    );
    if (directLeafIdx >= 0) {
      return {
        ...node,
        children: [
          ...node.children.slice(0, directLeafIdx + 1),
          { type: 'leaf', terminalId: newTerminalId },
          ...node.children.slice(directLeafIdx + 1),
        ],
      };
    }
  }

  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = splitNodeAtAnchor(child, anchorTerminalId, newTerminalId, orientation);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

function pruneNode(
  node: TerminalSplitNode,
  keep: (terminalId: string) => boolean,
): TerminalSplitNode | null {
  if (node.type === 'leaf') {
    return keep(node.terminalId) ? node : null;
  }
  const nextChildren: TerminalSplitNode[] = [];
  for (const child of node.children) {
    const pruned = pruneNode(child, keep);
    if (pruned) nextChildren.push(pruned);
  }
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0] ?? null;
  return { ...node, children: nextChildren };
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
      groups: [createSingleGroup(terminalId)],
      activeTerminalId: terminalId,
    };
  }
  return { runtimeId: legacy.runtimeId, sessions };
}

function nodesEqual(a: TerminalSplitNode, b: TerminalSplitNode): boolean {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  if (a.type === 'leaf' && b.type === 'leaf') return a.terminalId === b.terminalId;
  if (a.type === 'branch' && b.type === 'branch') {
    if (a.id !== b.id || a.orientation !== b.orientation) return false;
    if (a.children.length !== b.children.length) return false;
    for (let i = 0; i < a.children.length; i++) {
      const ca = a.children[i];
      const cb = b.children[i];
      if (!ca || !cb || !nodesEqual(ca, cb)) return false;
    }
    return true;
  }
  return false;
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
    if (!nodesEqual(ga.root, gb.root)) return false;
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
    const newGroup = createSingleGroup(targetId);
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

    // If newTerminalId is already present:
    // - If it's already in a multi-pane group (or the anchor's own group), reject duplicate split.
    // - If reconcile added it as a standalone 1-pane group (create.onSuccess race), absorb it cleanly!
    let baseGroups: readonly TerminalSplitGroup[] = existing?.groups ?? [];
    if (existing && layoutContainsTerminal(existing, newTerminalId)) {
      const existingGroup = existing.groups.find((g) => g.terminalIds.includes(newTerminalId));
      if (!existingGroup || existingGroup.terminalIds.length > 1) return state;
      if (existingGroup.terminalIds.includes(anchorTerminalId)) return state;
      baseGroups = existing.groups.filter((g) => g.id !== existingGroup.id);
    }

    const hasAnchor = baseGroups.some((g) => g.terminalIds.includes(anchorTerminalId));
    if (!hasAnchor) {
      const root: TerminalSplitNode = {
        type: 'branch',
        id: makeBranchId(anchorTerminalId, orientation),
        orientation,
        children: [
          { type: 'leaf', terminalId: anchorTerminalId },
          { type: 'leaf', terminalId: newTerminalId },
        ],
      };
      const group = buildGroupFromRoot(makeGroupId(anchorTerminalId), root);
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            groups: [...baseGroups, group],
            activeTerminalId: newTerminalId,
          },
        },
      };
    }

    const groups = baseGroups.map((group) => {
      if (!group.terminalIds.includes(anchorTerminalId)) return group;
      const nextRoot = splitNodeAtAnchor(group.root, anchorTerminalId, newTerminalId, orientation);
      return buildGroupFromRoot(group.id, nextRoot);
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

    for (const group of existing.groups) {
      const idx = group.terminalIds.indexOf(action.terminalId);
      if (idx < 0) {
        nextGroups.push(group);
        continue;
      }
      const nextRoot = pruneNode(group.root, (id) => id !== action.terminalId);
      if (nextRoot) {
        const rebuilt = buildGroupFromRoot(group.id, nextRoot);
        if (existing.activeTerminalId === action.terminalId) {
          replacementId =
            rebuilt.terminalIds[Math.min(idx, rebuilt.terminalIds.length - 1)] ??
            rebuilt.terminalIds[0];
        }
        nextGroups.push(rebuilt);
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
      const nextRoot = pruneNode(group.root, (id) => {
        if (!liveSet.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (nextRoot) {
        nextGroups.push(buildGroupFromRoot(group.id, nextRoot));
      }
    }
  }
  for (const liveId of action.liveTerminalIds) {
    if (!seen.has(liveId)) {
      seen.add(liveId);
      nextGroups.push(createSingleGroup(liveId));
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
