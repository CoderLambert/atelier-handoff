/**
 * @file 组合工作区顶部工具栏、会话标签切换与快捷动作启动器。
 * @implementation 投影分屏入口、会话标签、Git 面板状态及项目级权限，向顶栏传递共享面板与快捷动作入口。
 * @updated 2027-01-01T16:46:00+08:00
 */
import type { useSessionGrid } from './session-grid/use-session-grid';
import { SessionGridPresetButton } from './session-grid/panes';
import type { Project } from '@shared/types';
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { SessionTopbarEntry } from '../plugins';
import { QuickActionLauncher } from '../quick-actions/quick-action-launcher';
import type { View } from '../store';
import type { GitPanelFileTarget } from '../panels/git-board-request';
import { WorkspaceSessionTabs } from './session-tabs';
import { WorkspaceToolbar } from './toolbar';
import { workspaceSectionNames } from './workspace-center-content';

export interface WorkspaceHeaderToolbarProps {
  grid?: ReturnType<typeof useSessionGrid>;
  project?: Project;
  projects: readonly Project[];
  activeProjectId?: string;
  view: View;
  sessionId?: string;
  snapshot?: Snapshot;
  sessionTitle?: string;
  sessionContentId: string;
  tab: 'conversation' | 'trace' | 'artifacts';
  numberFormat: Intl.NumberFormat;
  connected: boolean;
  canGoBack: boolean;
  gitBusy: boolean;
  gitOpen: boolean;
  onToggleGit: () => void;
  gitEnabled: boolean;
  terminalLoading: boolean;
  quickActionsOpen: boolean;
  onQuickActionsOpenChange: (open: boolean) => void;
  isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  openGit: (
    target?: Project,
    tab?: GitPanelTab,
    fileTarget?: GitPanelFileTarget,
    commitOid?: string,
  ) => void;
  openView: (view: View) => void;
  openPanel: (
    panelId: WorkbenchPanelId,
    options?: {
      tab?: GitPanelTab;
      fallbackProject?: Project;
      projects?: readonly Project[];
      forceProject?: Project;
      skipAutoLaunch?: boolean;
    },
  ) => { projectId?: string };
  onOpenProjects: () => void;
  onSelectTab: (tab: 'conversation' | 'trace' | 'artifacts') => void;
  onBack: () => void;
  onForward: () => void;
  onOpenNavigation?: () => void;
  leftDrawer?: { open: boolean; autoCollapsed?: boolean; onToggle: () => void };
}

export function WorkspaceHeaderToolbar({
  grid,
  project,
  projects,
  activeProjectId,
  view,
  sessionId,
  snapshot,
  sessionTitle,
  sessionContentId,
  tab,
  numberFormat,
  connected,
  canGoBack,
  gitBusy,
  gitOpen,
  onToggleGit,
  gitEnabled,
  terminalLoading,
  quickActionsOpen,
  onQuickActionsOpenChange,
  isPluginEnabled,
  openGit,
  openView,
  openPanel,
  onOpenProjects,
  onSelectTab,
  onBack,
  onForward,
  onOpenNavigation,
  leftDrawer,
}: WorkspaceHeaderToolbarProps) {
  const { t } = useUiTranslation('workbench');
  return (
    <WorkspaceToolbar
      chat={view === 'chat'}
      gitOpen={gitOpen}
      onToggleGit={project && gitEnabled ? onToggleGit : undefined}
      projectName={project?.name}
      projectPath={project?.path}
      sessionContext={view === 'chat' && sessionId ? snapshot : undefined}
      openGit={openGit}
      onOpenProjects={onOpenProjects}
      sessionNavigation={
        view === 'chat' && (sessionId || grid) ? (
          <>
            {grid && tab === 'conversation' ? (
              <SessionGridPresetButton layout={grid.layout} dispatch={grid.dispatch} />
            ) : null}
            {sessionId && (
              <WorkspaceSessionTabs
                sessionContentId={sessionContentId}
                tab={tab}
                toolCount={snapshot?.tools.length ?? 0}
                artifactCount={snapshot?.artifacts.length ?? 0}
                numberFormat={numberFormat}
                onSelectTab={onSelectTab}
              />
            )}
          </>
        ) : undefined
      }
      title={view === 'chat' ? sessionTitle || t('tab.newSession') : t(workspaceSectionNames[view])}
      connected={connected}
      canGoBack={canGoBack}
      sessionTopbar={
        view === 'chat' ? <SessionTopbarEntry projectId={activeProjectId ?? null} /> : undefined
      }
      quickActions={
        <QuickActionLauncher
          open={quickActionsOpen}
          onOpenChange={onQuickActionsOpenChange}
          context={{
            hasSession: Boolean(sessionId),
            hasSnapshot: Boolean(snapshot),
            projectAvailable: Boolean(project?.available),
            gitBusy,
            terminalLoading,
          }}
          sessionId={sessionId}
          currentProjectId={project?.id}
          projects={projects}
          isPluginEnabled={isPluginEnabled}
          handlers={{
            openView,
            openPanel: (panelId, opts) =>
              openPanel(panelId, {
                tab: opts?.tab,
                fallbackProject: project,
                projects,
                forceProject: opts?.preferCurrentProject ? project : undefined,
                skipAutoLaunch: opts?.skipAutoLaunch,
              }),
          }}
        />
      }
      gitBusy={gitBusy}
      gitEnabled={gitEnabled}
      onBack={onBack}
      onForward={onForward}
      onOpenNavigation={onOpenNavigation}
      leftDrawer={leftDrawer}
    />
  );
}
