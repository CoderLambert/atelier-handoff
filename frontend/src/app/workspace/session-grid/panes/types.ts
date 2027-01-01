/**
 * @file 约束分栏组件及宿主传入的会话内容插槽。
 * @implementation 以 SG01 布局和动作作为受控输入，跨栏拖放只引用当前布局中的标识。
 * @updated 2027-01-01T16:44:51+08:00
 */
import type { ReactNode } from 'react';
import type { GridAction, GridLayout, Pane } from '../model/types';

export interface SessionGridPanesProps {
  layout: GridLayout;
  dispatch: (action: GridAction) => void;
  focusOnly?: boolean;
  draftActive?: boolean;
  tabLabel: (sessionId: string) => string;
  renderContent: (pane: Pick<Pane, 'id' | 'active'>, focused: boolean) => ReactNode;
  onSelectSession?: (paneId: string) => void;
  onInsufficientSpaceChange?: (insufficient: boolean) => void;
}

export interface ClosedGridTab {
  paneId: string;
  sessionId: string;
  index: number;
}

export type GridDrag =
  | { kind: 'pane'; paneId: string }
  | { kind: 'tab'; paneId: string; sessionId: string };
