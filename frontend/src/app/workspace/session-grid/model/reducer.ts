/**
 * @file 处理单项目分屏、标签、焦点和显式 Git 偏好变更。
 * @implementation 解析动作并核对当前项目，递归替换目标节点；关闭和合并只变更布局引用。
 * @updated 2027-01-01T00:24:15+08:00
 */
import { reconcile } from './recovery';
import { applyPreset } from './presets';
import { mapPanes, createNodeIdAllocator, panes, removePane } from './tree';
import {
  actionSchema,
  type GridAction,
  type GridContext,
  type GridLayout,
  type GridNode,
  type Pane,
} from './types';

function withoutTab(pane: Pane, id: string): Pane {
  const at = pane.tabs.indexOf(id);
  if (at < 0) return pane;
  const tabs = pane.tabs.toSpliced(at, 1);
  const active = pane.active === id ? (tabs[at] ?? tabs.at(-1) ?? null) : pane.active;
  return { ...pane, tabs, active };
}

function resize(node: GridNode, id: string, ratio: number): GridNode {
  if (node.kind === 'pane') return node;
  if (node.id === id) return { ...node, ratio };
  const first = resize(node.first, id, ratio);
  const second = resize(node.second, id, ratio);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

function placeTab(
  grid: GridLayout,
  action: Extract<GridAction, { type: 'open' | 'move' }>,
  ctx: GridContext,
): GridLayout {
  const { sessionId, paneId, index } = action;
  if (ctx.sessionAccess(sessionId) !== 'available') return grid;
  const groups = panes(grid.root);
  const owner = groups.find((p) => p.tabs.includes(sessionId));
  if (action.type === 'open' && owner) {
    const root = mapPanes(grid.root, (p) => (p === owner ? { ...p, active: sessionId } : p));
    return { ...grid, root, focus: owner.id };
  }
  if ((action.type === 'move' && !owner) || !groups.some((p) => p.id === paneId)) return grid;
  const root = mapPanes(grid.root, (p) => {
    const next = p === owner ? withoutTab(p, sessionId) : p;
    if (p.id !== paneId) return next;
    return {
      ...next,
      tabs: next.tabs.toSpliced(index ?? next.tabs.length, 0, sessionId),
      active: sessionId,
    };
  });
  return { ...grid, root, focus: paneId };
}

export function reduceGrid(grid: GridLayout, input: GridAction, ctx: GridContext): GridLayout {
  if (grid.projectId !== ctx.projectId) return grid;
  const parsed = actionSchema.safeParse(input);
  if (!parsed.success) return grid;
  const action = parsed.data;
  switch (action.type) {
    case 'reconcile':
      return reconcile(grid, ctx);
    case 'reset':
      return { ...applyPreset(grid, 'one'), git: { ...grid.git, open: true } };
    case 'preset':
      return applyPreset(grid, action.preset);
    case 'gitOpen':
      return { ...grid, git: { ...grid.git, open: action.open } };
    case 'gitTarget':
      return ctx.gitAccess(action.target) === 'available'
        ? { ...grid, git: { ...grid.git, target: action.target } }
        : grid;
    case 'open':
    case 'move':
      return placeTab(grid, action, ctx);
    case 'close':
      return { ...grid, root: mapPanes(grid.root, (p) => withoutTab(p, action.sessionId)) };
    case 'resize':
      return { ...grid, root: resize(grid.root, action.id, action.ratio) };
  }
  const leaves = panes(grid.root);
  const pane = leaves.find((p) => p.id === action.paneId);
  if (!pane) return grid;
  switch (action.type) {
    case 'focus':
      return { ...grid, focus: pane.id };
    case 'split': {
      const allocate = createNodeIdAllocator(grid.root);
      const second: Pane = { kind: 'pane', id: allocate('p'), active: null, tabs: [] };
      const root = mapPanes(grid.root, (p) =>
        p !== pane
          ? p
          : { kind: 'split', id: allocate('s'), axis: action.axis, ratio: 0.5, first: p, second },
      );
      return { ...grid, root, focus: second.id };
    }
    case 'swap': {
      const other = leaves.find((p) => p.id === action.otherId);
      if (!other) return grid;
      const root = mapPanes(grid.root, (p) => (p === pane ? other : p === other ? pane : p));
      return { ...grid, root };
    }
    case 'merge': {
      const into = leaves.find((p) => p.id === action.into);
      if (!into || into === pane) return grid;
      const focused = grid.focus === pane.id;
      const active = focused ? (pane.active ?? into.active) : (into.active ?? pane.active);
      const merged = { ...into, tabs: [...into.tabs, ...pane.tabs], active };
      const root = mapPanes(removePane(grid.root, pane.id), (p) => (p === into ? merged : p));
      return { ...grid, root, focus: focused ? into.id : grid.focus };
    }
  }
}
