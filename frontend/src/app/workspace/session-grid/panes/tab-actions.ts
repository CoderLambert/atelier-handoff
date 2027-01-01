/**
 * @file 把网格内部拖放位置与最近关闭标签转换为 SG01 动作。
 * @implementation 从当前面板列表验证拖放源与目标，标签索引使用移除源之后的位置。
 * @updated 2027-01-01T16:44:51+08:00
 */
import type { GridAction, Pane } from '../model/types';
import type { ClosedGridTab, GridDrag } from './types';

export const gridDragType = 'application/x-atelier-grid-item';

export function gridDropAction(
  panes: readonly Pane[],
  drag: GridDrag | null,
  destination: Pane,
  anchor?: string,
): GridAction | null {
  if (!drag) return null;
  const source = panes.find((pane) => pane.id === drag.paneId);
  if (!source) return null;
  if (drag.kind === 'pane')
    return source.id === destination.id
      ? null
      : { type: 'swap', paneId: source.id, otherId: destination.id };
  if (!source.tabs.includes(drag.sessionId) || drag.sessionId === anchor) return null;
  const tabs = destination.tabs.filter((id) => id !== drag.sessionId);
  const index = anchor === undefined ? tabs.length : tabs.indexOf(anchor);
  if (index < 0 || (source.id === destination.id && source.tabs.indexOf(drag.sessionId) === index))
    return null;
  return { type: 'move', paneId: destination.id, sessionId: drag.sessionId, index };
}

export function reopenGridTab(
  panes: readonly Pane[],
  focus: string,
  closed: ClosedGridTab,
): GridAction {
  return {
    type: 'open',
    paneId: panes.some((pane) => pane.id === closed.paneId) ? closed.paneId : focus,
    sessionId: closed.sessionId,
    index: closed.index,
  };
}
