/**
 * @file 管理工作台 1280–1679px 宽度下的三栏软折叠状态机。
 * @implementation 右侧面板展开时临时软折叠左侧会话栏且不改写持久化 layout.collapsed，关闭后自动恢复，支持用户手动覆盖。
 * @updated 2026-12-14T22:41:00-08:00
 */
import { useCallback, useLayoutEffect, useState } from 'react';
import type { WorkspaceLayout } from '@shared/workspace/workspace-layout';

export const SOFT_COLLAPSE_MIN_WIDTH = 1280;
export const SOFT_COLLAPSE_MAX_WIDTH = 1679;

export interface SoftCollapseState {
  autoCollapsedByPanel: boolean;
  userOverridden: boolean;
}

export interface SoftCollapseInput {
  width: number;
  viewIsChat: boolean;
  persistedCollapsed: boolean;
  rightDockedOpen: boolean;
}

export const INITIAL_SOFT_COLLAPSE_STATE: SoftCollapseState = {
  autoCollapsedByPanel: false,
  userOverridden: false,
};

export function isSoftCollapseWidth(width: number): boolean {
  return width >= SOFT_COLLAPSE_MIN_WIDTH && width <= SOFT_COLLAPSE_MAX_WIDTH;
}

export function transitionSoftCollapse(
  state: SoftCollapseState,
  input: SoftCollapseInput,
): SoftCollapseState {
  if (!input.rightDockedOpen) {
    if (!state.autoCollapsedByPanel && !state.userOverridden) return state;
    return INITIAL_SOFT_COLLAPSE_STATE;
  }

  if (!input.viewIsChat || !isSoftCollapseWidth(input.width)) {
    if (!state.autoCollapsedByPanel) return state;
    return { ...state, autoCollapsedByPanel: false };
  }

  if (input.persistedCollapsed || state.userOverridden) {
    if (!state.autoCollapsedByPanel) return state;
    return { ...state, autoCollapsedByPanel: false };
  }

  if (state.autoCollapsedByPanel) return state;
  return { autoCollapsedByPanel: true, userOverridden: false };
}

export function resolveEffectiveLeftCollapsed(
  persistedCollapsed: boolean,
  state: SoftCollapseState,
): boolean {
  return persistedCollapsed || state.autoCollapsedByPanel;
}

export function useSoftCollapse({
  width,
  viewIsChat,
  layout,
  rightDockedOpen,
  changeLayout,
}: {
  width: number;
  viewIsChat: boolean;
  layout: WorkspaceLayout;
  rightDockedOpen: boolean;
  changeLayout: (next: WorkspaceLayout) => void;
}) {
  const [state, setState] = useState<SoftCollapseState>(INITIAL_SOFT_COLLAPSE_STATE);

  useLayoutEffect(() => {
    setState((prev) =>
      transitionSoftCollapse(prev, {
        width,
        viewIsChat,
        persistedCollapsed: layout.collapsed,
        rightDockedOpen,
      }),
    );
  }, [width, viewIsChat, layout.collapsed, rightDockedOpen]);

  const effectiveLeftCollapsed = resolveEffectiveLeftCollapsed(layout.collapsed, state);

  const toggleLeft = useCallback(() => {
    if (state.autoCollapsedByPanel) {
      setState({ autoCollapsedByPanel: false, userOverridden: true });
      if (layout.collapsed) {
        changeLayout({ ...layout, collapsed: false });
      }
      return;
    }
    setState((prev) => ({ ...prev, autoCollapsedByPanel: false, userOverridden: rightDockedOpen }));
    changeLayout({ ...layout, collapsed: !layout.collapsed });
  }, [changeLayout, layout, rightDockedOpen, state.autoCollapsedByPanel]);

  return {
    effectiveLeftCollapsed,
    autoCollapsedByPanel: state.autoCollapsedByPanel,
    toggleLeft,
    leftDrawer: {
      open: !effectiveLeftCollapsed,
      autoCollapsed: state.autoCollapsedByPanel,
      onToggle: toggleLeft,
    },
  };
}
