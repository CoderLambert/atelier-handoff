/**
 * @file 终端嵌套分屏树数据结构、Zod 校验 Schema 与纯树操作辅助函数。
 * @implementation 定义分屏树节点、v1/v2/v3 持久化 Schema 以及扁平化、插入、裁剪和等价比较逻辑。
 * @updated 2026-12-26T06:36:00-08:00
 */
import { z } from 'zod';

export const selectionSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(z.uuid(), z.uuid()),
});
export type TerminalSelectionState = z.infer<typeof selectionSchema>;

export type SelectionAction =
  | { type: 'runtime'; runtimeId: string }
  | { type: 'select'; runtimeId: string; sessionId: string; terminalId?: string };

export function terminalSelectionReducer(
  state: TerminalSelectionState,
  action: SelectionAction,
): TerminalSelectionState {
  if (action.type === 'runtime') {
    return state.runtimeId === action.runtimeId
      ? state
      : { runtimeId: action.runtimeId, sessions: {} };
  }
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

export const terminalLayoutSchema = z.strictObject({
  runtimeId: z.uuid(),
  sessions: z.record(z.uuid(), terminalSessionLayoutSchema),
});

const legacyV2GroupSchema = z.strictObject({
  id: z.string().min(1),
  orientation: z.enum(['horizontal', 'vertical']),
  terminalIds: z.array(z.uuid()).min(1).max(8),
});

export const legacyV2LayoutSchema = z.strictObject({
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

export function makeGroupId(firstTerminalId: string): string {
  return `tg:${firstTerminalId}`;
}

export function makeBranchId(anchorId: string, orientation: TerminalSplitOrientation): string {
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

export function buildGroupFromRoot(id: string, root: TerminalSplitNode): TerminalSplitGroup {
  const terminalIds = flattenTerminalSplitNode(root);
  const orientation: TerminalSplitOrientation =
    root.type === 'branch' ? root.orientation : 'horizontal';
  return { id, orientation, terminalIds, root };
}

export function createSingleGroup(terminalId: string): TerminalSplitGroup {
  return buildGroupFromRoot(makeGroupId(terminalId), { type: 'leaf', terminalId });
}

export function splitNodeAtAnchor(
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

export function pruneNode(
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

export function layoutContainsTerminal(
  layout: TerminalSessionLayout | undefined,
  id: string,
): boolean {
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

export function layoutsEqual(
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
