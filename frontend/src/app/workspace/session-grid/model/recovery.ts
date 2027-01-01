/**
 * @file 恢复项目布局并修复失效引用与重复标签。
 * @implementation 校验版本和树身份，优先保留焦点会话，等待权限快照完成再清理引用。
 * @updated 2027-01-01T00:24:15+08:00
 */
import { mapPanes, nodes, panes } from './tree';
import { idSchema, layoutSchema, type GridLayout, type GridContext } from './types';

function retainSession(ctx: GridContext, id: string) {
  const access = ctx.sessionAccess(id);
  return access === 'available' || access === 'pending';
}

function initialGrid(ctx: GridContext): GridLayout {
  const id = ctx.initialSessionId;
  const active = id && idSchema.safeParse(id).success && retainSession(ctx, id) ? id : null;
  return {
    version: 1,
    projectId: ctx.projectId,
    root: { kind: 'pane', id: 'p1', tabs: active ? [active] : [], active },
    focus: 'p1',
    git: { open: true, target: null },
  };
}

export function reconcile(grid: GridLayout, ctx: GridContext): GridLayout {
  const leaves = panes(grid.root);
  const focused = leaves.find((p) => p.id === grid.focus) ?? leaves[0];
  if (!focused) return initialGrid(ctx);
  const reserved = focused.active && focused.tabs.includes(focused.active) ? focused.active : null;
  const seen = new Set<string>();
  const root = mapPanes(grid.root, (pane) => {
    const tabs = pane.tabs.filter((id) => {
      if (seen.has(id) || (id === reserved && pane !== focused)) return false;
      if (!retainSession(ctx, id)) return false;
      seen.add(id);
      return true;
    });
    const active = pane.active && tabs.includes(pane.active) ? pane.active : (tabs[0] ?? null);
    return tabs.length === pane.tabs.length && active === pane.active
      ? pane
      : { ...pane, tabs, active };
  });
  const focus = focused.id;
  return root === grid.root && focus === grid.focus ? grid : { ...grid, root, focus };
}

export function restoreGrid(ctx: GridContext, raw: string | null): GridLayout {
  if (!raw) return initialGrid(ctx);
  let grid: GridLayout;
  try {
    const value: unknown = JSON.parse(raw);
    grid = layoutSchema.parse(value);
  } catch {
    return initialGrid(ctx);
  }
  const ids = nodes(grid.root).map((n) => n.id);
  if (grid.projectId !== ctx.projectId || new Set(ids).size !== ids.length) return initialGrid(ctx);
  return reconcile(grid, ctx);
}
