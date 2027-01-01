/**
 * @file 协调会话分屏与已有 Git 面板。
 * @implementation 按项目恢复 Git 对象和手动开关，空间不足只临时收起现有实例。
 * @updated 2027-01-01T16:50:00+08:00
 */
import { useEffect, useRef } from 'react';
import type { Project } from '@shared/types';
import type { useWorkspacePanel } from '@/app/panels/use-workspace-panel';
import { SOFT_COLLAPSE_WIDE_BREAKPOINT } from '@/app/workspace/use-soft-collapse';
import type { GridLayout } from '../model';

type GitPanel = Pick<
  ReturnType<typeof useWorkspacePanel>,
  | 'gitBoard'
  | 'rightCollapsed'
  | 'activePanel'
  | 'fullWindow'
  | 'canDock'
  | 'gitBusy'
  | 'collapseRight'
  | 'toggleRight'
  | 'openGit'
>;

interface BoardState {
  readonly id: string;
  readonly projectId: string;
  readonly worktreeId: string;
  readonly visible: boolean;
  readonly canDock: boolean;
}

export function useGridGit(
  panel: GitPanel,
  project: Project | undefined,
  layout: GridLayout | undefined,
  enabled: boolean,
  width: number,
  onChange: (git: GridLayout['git']) => void,
): (short: boolean) => void {
  const previous = useRef<BoardState | undefined>(undefined);
  const temporary = useRef<{ id: string; width: number; undocked: boolean } | undefined>(undefined);
  const lastProjectOpened = useRef<string | undefined>(undefined);
  const implicitOpen = useRef<string | undefined>(undefined);
  const board = panel.gitBoard;
  const id = board?.selectionId;
  const boardProjectId = board?.project?.id;
  const visible = Boolean(board && !panel.rightCollapsed);

  useEffect(() => {
    if (!enabled || !id || !boardProjectId) {
      previous.current = undefined;
      temporary.current = undefined;
      return;
    }

    const worktreeId = board?.tree ?? boardProjectId;
    const next = { id, projectId: boardProjectId, worktreeId, visible, canDock: panel.canDock };
    const old = previous.current;
    previous.current = next;

    if (temporary.current?.id !== id) temporary.current = undefined;
    const hidden = temporary.current;
    if (hidden && !visible) {
      if (
        panel.canDock &&
        !panel.gitBusy &&
        (hidden.undocked || width > hidden.width || layout?.root.kind === 'pane')
      ) {
        temporary.current = undefined;
        panel.toggleRight();
      }
      return;
    }
    if (visible) {
      temporary.current = undefined;
      if (old?.id === id && old.visible && old.canDock && !panel.canDock && !panel.gitBusy) {
        temporary.current = { id, width, undocked: true };
        panel.collapseRight(false);
        return;
      }
    }

    // A still-open repository follows the tool, independent of the focused conversation.
    if (!layout || layout.projectId !== boardProjectId) return;
    if (old?.id === id && old.visible === visible && old.worktreeId === worktreeId) return;
    const current = layout.git.target;
    if (implicitOpen.current === boardProjectId) {
      implicitOpen.current = undefined;
      if (visible && !current && worktreeId === boardProjectId) return;
    }
    if (
      layout.git.open !== visible ||
      current?.worktreeId !== worktreeId ||
      current.projectId !== boardProjectId
    ) {
      onChange({ open: visible, target: { projectId: boardProjectId, worktreeId } });
    }
  });

  useEffect(() => {
    if (
      !enabled ||
      !layout ||
      !project?.available ||
      !panel.canDock ||
      project.id !== layout.projectId
    )
      return;
    if (
      lastProjectOpened.current === project.id ||
      panel.activePanel ||
      !layout.git.open ||
      panel.gitBusy
    )
      return;
    const saved = layout.git.target;
    if (saved && saved.projectId !== project.id) return;
    if (!saved && width < SOFT_COLLAPSE_WIDE_BREAKPOINT) return;
    lastProjectOpened.current = project.id;
    implicitOpen.current = saved ? undefined : project.id;
    const worktreeId = saved && saved.worktreeId !== 'root' ? saved.worktreeId : project.id;
    panel.openGit(project, undefined, undefined, undefined, worktreeId);
  });

  return (short) => {
    if (
      short &&
      enabled &&
      visible &&
      id &&
      !panel.gitBusy &&
      layout?.root.kind === 'split' &&
      !panel.fullWindow &&
      !temporary.current
    ) {
      temporary.current = { id, width, undocked: false };
      panel.collapseRight(false);
    }
  };
}
