/**
 * @file 将现有 Git 工作区接入功能面板合同。
 * @implementation 将 Git 业务属性与公共布局操作传入 Git 工作区，业务状态由 Git 工作区和宿主管理。
 * @updated 2026-11-27T02:41:56+08:00
 */
import type { ComponentProps } from 'react';
import GitWorkspace from '@features/git';
import {
  BUILTIN_PANEL_IDS,
  type PanelInstance,
  type PanelViewProps,
  type WorkspacePanelTarget,
} from '@/panel-sdk';
export interface GitPanelProps extends PanelViewProps<
  PanelInstance<typeof BUILTIN_PANEL_IDS.git, WorkspacePanelTarget>
> {
  board: Omit<ComponentProps<typeof GitWorkspace>, 'layout'>;
}
export default function GitPanel({ board, ...view }: GitPanelProps) {
  return <GitWorkspace {...board} layout={view} />;
}
