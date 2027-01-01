/**
 * @file 装配工作区右侧面板槽位的具体内容视图。
 * @implementation 装配 Git、定时任务、方案预览和路由面板，分屏模式下校验 Git 项目并传递工作树选择。
 * @updated 2027-01-01T16:50:00+08:00
 */
import type { ReactNode } from 'react';
import type { Snapshot } from '@/api/types';
import type { SideChatPanelProps } from '@features/side-chat';
import type { InstalledExternalPlugin } from '@shared/plugins';
import type { Project, Session } from '@shared/types';
import type { GitPanelProps } from './git-panel';
import type { PanelViewProps } from '@/panel-sdk';
import { ExternalPluginPanel } from './external-plugin-panel';
import { PanelHost } from './panel-host';
import { BUILTIN_PANEL_IDS, panels } from './registry';
import type { useWorkspacePanel } from './use-workspace-panel';

type PanelActions = Omit<PanelViewProps, 'instance' | 'visible'>;

export function WorkspaceRightPanel({
  panel,
  panelActions,
  activeProject,
  projects,
  isGitEnabledForProject,
  gitTargetLocked = false,
  sessions,
  canQuoteGit,
  onQuoteGitCode,
  onOpenSession,
  onGitSessionCreated,
  terminalActive,
  terminalPanel,
  browserPanel,
  sideChat,
  installedExternalPlugins = [],
  sessionId,
}: {
  panel: ReturnType<typeof useWorkspacePanel>;
  panelActions: PanelActions;
  activeProject?: Project;
  projects: readonly Project[];
  isGitEnabledForProject?: (projectId: string) => boolean;
  gitTargetLocked?: boolean;
  sessions: readonly Session[];
  canQuoteGit?: boolean;
  onQuoteGitCode?: GitPanelProps['board']['onQuoteCode'];
  onOpenSession: (sessionId: string) => void;
  onGitSessionCreated: (sessionId: string) => void;
  terminalActive: boolean;
  terminalPanel: ReactNode;
  browserPanel: ReactNode;
  sideChat: Pick<SideChatPanelProps, 'defaultModel' | 'onOpenLink'> & { snapshot?: Snapshot };
  installedExternalPlugins?: readonly InstalledExternalPlugin[];
  sessionId?: string;
}) {
  if (panel.gitBoard) {
    const board = panel.gitBoard;
    const allowedProjects = isGitEnabledForProject
      ? projects.filter((item) => isGitEnabledForProject(item.id))
      : projects;
    const project = gitTargetLocked
      ? allowedProjects.find((item) => item.id === board.project?.id && item.available)
      : board.project;
    return (
      <PanelHost
        definition={panels.git}
        view={{
          instance: board.instance,
          visible: true,
          ...panelActions,
          board: {
            project,
            activeProject,
            projects: allowedProjects,
            selectionId: board.selectionId,
            onSelect: (project) => panel.selectGit(board.selectionId, project),
            initialTree: board.tree,
            lockTree: gitTargetLocked,
            onTreeSelection: (tree) => panel.selectGitTree(board.selectionId, tree),
            initialTab: board.tab,
            tabRequestSeq: board.tabRequestSeq,
            fileRequest: board.fileRequest,
            commitRequest: board.commitRequest,
            busy: panel.gitBusy,
            onBusy: (busy) => panel.reportGitBusy(board.selectionId, busy),
            onQuoteCode: canQuoteGit ? onQuoteGitCode : undefined,
            onCreated: onGitSessionCreated,
          },
        }}
      />
    );
  }
  if (panel.schedulePanel) {
    return (
      <PanelHost
        definition={panels.schedule}
        view={panel.buildScheduleView(
          panel.schedulePanel,
          panelActions,
          projects,
          sessions,
          onOpenSession,
        )}
      />
    );
  }
  if (panel.planPanel) {
    const { instance, runId, revision, automatic } = panel.planPanel;
    return (
      <PanelHost
        definition={panels.plan}
        view={{
          ...panelActions,
          instance,
          runId,
          revision,
          automatic,
          visible: true,
          onClose: panel.closePlan,
        }}
      />
    );
  }
  if (panel.externalPluginPanel) {
    const ext = installedExternalPlugins.find(
      (item) => item.id === panel.externalPluginPanel?.pluginId,
    );
    if (!ext) return null;
    return (
      <ExternalPluginPanel
        key={ext.id}
        installed={ext}
        projects={projects}
        projectId={activeProject?.id ?? null}
        sessionId={sessionId ?? null}
        layout={panelActions}
        onClose={panel.closeExternalPlugin}
      />
    );
  }
  if (panel.activePanel === 'side-chat') {
    const { snapshot, ...sideChatProps } = sideChat;
    if (!snapshot?.project) return null;
    const { id } = snapshot.session;
    const projectId = snapshot.project.id;
    return (
      <PanelHost
        definition={panels.sideChat}
        view={{
          instance: {
            instanceId: `side-chat:${projectId}:${id}`,
            panelId: BUILTIN_PANEL_IDS.sideChat,
            target: { scope: 'session', projectId, sessionId: id },
          },
          ...panelActions,
          ...sideChatProps,
          visible: true,
          parent: snapshot.session,
          parentWorkspaceId: snapshot.workspace?.id,
          anchor: panel.sideChatAnchor,
          onAnchorConsumed: panel.clearSideChatAnchor,
          onOpenSession,
        }}
      />
    );
  }
  if (sideChat.snapshot && !sideChat.snapshot.project) return null;
  return terminalActive ? terminalPanel : browserPanel;
}
