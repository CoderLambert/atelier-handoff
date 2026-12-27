/**
 * @file 计算 Git 功能面板打开、同仓库子视图无损切换与文件预览打开请求。
 * @implementation 当目标仓库未改变时复用既有 instanceId 与 selectionId 并递增 tabRequestSeq/fileRequest.seq，避免 GitBoard 卸载重挂载丢失文件标签与草稿。
 * @updated 2026-12-22T13:10:00-08:00
 */
import type { GitPanelTab } from '@shared/actions';
import type { Project } from '@shared/types';
import type { PanelInstance, WorkspacePanelTarget } from '@/panel-sdk';
import { BUILTIN_PANEL_IDS } from './registry';

export interface GitPanelFileTarget {
  readonly path: string;
  readonly ref?: string;
  readonly line?: number;
  readonly column?: number;
}

export interface GitPanelFileRequest extends GitPanelFileTarget {
  readonly seq: number;
}

export interface GitPanelCommitRequest {
  readonly oid: string;
  readonly seq: number;
}

export interface GitPanelRequest {
  instance: PanelInstance<typeof BUILTIN_PANEL_IDS.git, WorkspacePanelTarget>;
  selectionId: string;
  project?: Project;
  tree?: string;
  tab?: GitPanelTab;
  tabRequestSeq: number;
  fileRequest?: GitPanelFileRequest;
  commitRequest?: GitPanelCommitRequest;
}

export function resolveNextGitBoardRequest(
  current: GitPanelRequest | undefined,
  target: Project | undefined,
  tab: GitPanelTab | undefined,
  linkedWorkspaceId: string | undefined,
  createId: () => string = () => crypto.randomUUID(),
  fileTarget?: GitPanelFileTarget,
  commitOid?: string,
): { next: GitPanelRequest; reusedSelection: boolean } {
  const nextFileRequest: GitPanelFileRequest | undefined = fileTarget
    ? {
        ...fileTarget,
        seq: (current?.fileRequest?.seq ?? 0) + 1,
      }
    : current?.fileRequest;

  const nextCommitRequest: GitPanelCommitRequest | undefined = commitOid
    ? {
        oid: commitOid,
        seq: (current?.commitRequest?.seq ?? 0) + 1,
      }
    : current?.commitRequest;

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
        ...(fileTarget ? { fileRequest: nextFileRequest } : {}),
        ...(commitOid ? { commitRequest: nextCommitRequest } : {}),
      },
    };
  }

  return {
    reusedSelection: false,
    next: {
      instance: {
        instanceId: current?.instance.instanceId ?? createId(),
        panelId: BUILTIN_PANEL_IDS.git,
        target: { scope: 'workspace' },
      },
      selectionId: createId(),
      project: target,
      tab,
      tabRequestSeq: 1,
      tree: linkedWorkspaceId,
      ...(fileTarget ? { fileRequest: nextFileRequest } : {}),
      ...(commitOid ? { commitRequest: { oid: commitOid, seq: 1 } } : {}),
    },
  };
}
