/**
 * @file 计算 Git 功能面板打开、同仓库子视图无损切换与文件预览打开请求。
 * @implementation 当目标仓库未改变时复用既有 instanceId 与 selectionId 并递增 tabRequestSeq/fileRequest.seq，避免 GitBoard 卸载重挂载丢失文件标签与草稿。
 * @updated 2026-12-20T01:47:00-08:00
 */
import type { GitPanelTab } from '@shared/actions';
import type { Project } from '@shared/types';
import type { PanelInstance, WorkspacePanelTarget } from '@/panel-sdk';

export interface GitPanelFileRequest {
  readonly path: string;
  readonly source: 'worktree' | 'index' | 'head';
  readonly seq: number;
}

export interface GitPanelRequest {
  instance: PanelInstance<'atelier.git', WorkspacePanelTarget>;
  selectionId: string;
  project?: Project;
  tree?: string;
  tab?: GitPanelTab;
  tabRequestSeq: number;
  fileRequest?: GitPanelFileRequest;
}

export function resolveNextGitBoardRequest(
  current: GitPanelRequest | undefined,
  target: Project | undefined,
  tab: GitPanelTab | undefined,
  linkedWorkspaceId: string | undefined,
  createId: () => string = () => crypto.randomUUID(),
  filePath?: string,
): { next: GitPanelRequest; reusedSelection: boolean } {
  const nextFileRequest: GitPanelFileRequest | undefined = filePath
    ? {
        path: filePath,
        source: 'worktree',
        seq: (current?.fileRequest?.seq ?? 0) + 1,
      }
    : current?.fileRequest;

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
        ...(filePath ? { fileRequest: nextFileRequest } : {}),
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
      ...(filePath ? { fileRequest: nextFileRequest } : {}),
    },
  };
}
