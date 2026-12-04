/**
 * @file 计算 Git 功能面板打开与同仓库子视图无损切换请求。
 * @implementation 当目标仓库未改变时复用既有 instanceId 与 selectionId 并递增 tabRequestSeq，避免 GitBoard 卸载重挂载丢失文件标签与草稿。
 * @updated 2026-12-03T21:31:00+08:00
 */
import type { GitPanelTab } from '@shared/actions';
import type { Project } from '@shared/types';
import type { PanelInstance, WorkspacePanelTarget } from '@/panel-sdk';

export interface GitPanelRequest {
  instance: PanelInstance<'atelier.git', WorkspacePanelTarget>;
  selectionId: string;
  project?: Project;
  tree?: string;
  tab?: GitPanelTab;
  tabRequestSeq: number;
}

export function resolveNextGitBoardRequest(
  current: GitPanelRequest | undefined,
  target: Project | undefined,
  tab: GitPanelTab | undefined,
  linkedWorkspaceId: string | undefined,
  createId: () => string = () => crypto.randomUUID(),
): { next: GitPanelRequest; reusedSelection: boolean } {
  const sameRepository =
    Boolean(current) &&
    (current?.project?.id !== undefined
      ? current.project.id === target?.id
      : current?.project === undefined && target === undefined);

  if (sameRepository && current) {
    return {
      reusedSelection: true,
      next: {
        ...current,
        project: target ?? current.project,
        ...(tab ? { tab, tabRequestSeq: current.tabRequestSeq + 1 } : {}),
      },
    };
  }

  return {
    reusedSelection: false,
    next: {
      instance: {
        instanceId: current?.instance.instanceId ?? createId(),
        panelId: 'atelier.git',
        target: { scope: 'workspace' },
      },
      selectionId: createId(),
      project: target,
      tab,
      tabRequestSeq: 1,
      tree: linkedWorkspaceId,
    },
  };
}
