/**
 * @file 从分屏偏好与当下可用空间计算可见会话和工具目标。
 * @implementation 临时折叠与最大化不改持久状态，按当前项目权限过滤内容和可用目标。
 * @updated 2027-01-01T00:24:15+08:00
 */
import { panes } from './tree';
import type { GridContext, GridLayout } from './types';

export function selectGrid(
  grid: GridLayout,
  ctx: GridContext,
  temporary: { focusOnly?: boolean; hideGit?: boolean } = {},
) {
  const current = grid.projectId === ctx.projectId;
  const all = current ? panes(grid.root) : [];
  const visible = temporary.focusOnly ? all.filter((p) => p.id === grid.focus) : all;
  const visibleSessionIds: string[] = [];
  let focusedSessionId: string | null = null;
  for (const pane of visible) {
    if (!pane.active || ctx.sessionAccess(pane.active) !== 'available') continue;
    visibleSessionIds.push(pane.active);
    if (pane.id === grid.focus) focusedSessionId = pane.active;
  }
  const target = current ? grid.git.target : null;
  const gitStatus: ReturnType<GridContext['gitAccess']> | 'unselected' = target
    ? ctx.gitAccess(target)
    : 'unselected';
  return {
    panes: all,
    visiblePaneIds: visible.map((p) => p.id),
    visibleSessionIds,
    focusedSessionId,
    gitVisible: current && grid.git.open && !temporary.hideGit,
    gitStatus,
    resolvedGitTarget: gitStatus === 'available' ? target : null,
  };
}
