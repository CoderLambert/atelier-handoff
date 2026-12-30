/**
 * @file 展示工作区路径、连接状态和常用操作。
 * @implementation 消费工作区传入的项目选择、左侧会话抽屉开关、会话导航及快捷操作入口，工作台工具面板入口已统一收口至左侧 ActivityRail。
 * @updated 2026-12-20T19:30:00-08:00
 */
import { useId, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Ellipsis, FolderOpen, Menu, PanelLeft } from 'lucide-react';
import type { Project } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@components/ui/dropdown-menu';
import { SessionDeletionStatusIndicator } from '@features/session-deletion';
import { useUiTranslation } from '@/i18n';
import { AutoTtsMuteToggle } from '@features/voice-tts';
import { WorkspaceSessionBranch } from './session-header';
import { AppTooltip } from '@components/ui/tooltip';

interface WorkspaceToolbarProps {
  projectName?: string;
  projectPath?: string;
  sessionContext?: Pick<Snapshot, 'project' | 'workspace'>;
  openGit: (project: Project, tab: 'worktrees') => void;
  gitBusy?: boolean;
  gitEnabled?: boolean;
  onOpenProjects?: () => void;
  sessionNavigation?: ReactNode;
  sessionTopbar?: ReactNode;
  quickActions?: ReactNode;
  title: string;
  connected: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onForward: () => void;
  onOpenNavigation?: () => void;
  leftDrawer?: {
    open: boolean;
    autoCollapsed?: boolean;
    onToggle: () => void;
  };
}

export function WorkspaceToolbar({
  projectName,
  projectPath,
  sessionContext,
  openGit,
  gitBusy = false,
  gitEnabled = true,
  onOpenProjects,
  sessionNavigation,
  sessionTopbar,
  quickActions,
  title,
  connected,
  canGoBack,
  onBack,
  onForward,
  onOpenNavigation,
  leftDrawer,
}: WorkspaceToolbarProps) {
  const { t } = useUiTranslation('workbench');
  const { t: navigation } = useUiTranslation('navigation');
  const connectionStatusId = useId();
  return (
    <header className="topbar">
      <div className="breadcrumbs">
        {leftDrawer ? (
          <AppTooltip
            content={navigation(
              leftDrawer.open
                ? 'sidebar.collapse'
                : leftDrawer.autoCollapsed
                  ? 'sidebar.autoCollapsedHint'
                  : 'sidebar.expand',
            )}
            side="bottom"
          >
            <Button
              size="icon-sm"
              variant="ghost"
              className="topbar-drawer-toggle"
              data-active={leftDrawer.open || undefined}
              data-auto-collapsed={leftDrawer.autoCollapsed || undefined}
              aria-label={navigation(
                leftDrawer.open
                  ? 'sidebar.collapse'
                  : leftDrawer.autoCollapsed
                    ? 'sidebar.autoCollapsedHint'
                    : 'sidebar.expand',
              )}
              aria-pressed={leftDrawer.open}

              onClick={leftDrawer.onToggle}
            >
              <PanelLeft aria-hidden="true" />
            </Button>
          </AppTooltip>
        ) : onOpenNavigation ? (
          <AppTooltip content={t('navigation.open')} side="bottom">
            <Button
              size="icon-sm"
              variant="ghost"
              className="react-chrome-action navigation"
              aria-label={t('navigation.open')}

              onClick={onOpenNavigation}
            >
              <Menu aria-hidden="true" />
            </Button>
          </AppTooltip>
        ) : null}
        <AppTooltip content={projectPath ?? projectName} side="bottom">
          <Button
            variant="ghost"
            size="sm"
            className="workspace-project-trigger"
            onClick={onOpenProjects}
            aria-label={navigation('sidebar.openWorkspaceSettings')}
            aria-description={projectPath ? `${projectName ?? ''} · ${projectPath}` : projectName}
          >
            <FolderOpen data-icon="inline-start" aria-hidden="true" />
            <span className="truncate">{projectName ?? t('navigation.home')}</span>
          </Button>
        </AppTooltip>
        {sessionContext?.project ? (
          <WorkspaceSessionBranch
            context={sessionContext}
            disabled={gitBusy}
            readOnly={!gitEnabled}
            onOpen={
              gitEnabled && sessionContext.project
                ? () => {
                    if (sessionContext.project) {
                      openGit(sessionContext.project, 'worktrees');
                    }
                  }
                : undefined
            }
          />
        ) : null}
        <span className="breadcrumb-slash" aria-hidden="true">
          /
        </span>
        <AppTooltip content={title} side="bottom">
          <h1 className="truncate">{title}</h1>
        </AppTooltip>
      </div>
      <div className="topbar-actions">
        {sessionNavigation}
        {sessionContext ? <AutoTtsMuteToggle /> : null}
        <SessionDeletionStatusIndicator />
        {!connected ? (
          <span
            className="connection-state"
            data-connected="false"
            tabIndex={0}
            aria-describedby={connectionStatusId}
          >
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-label">{t('events.connectingShort')}</span>
            <span className="connection-tooltip" id={connectionStatusId} role="status">
              {t('events.connectingTitle')}
            </span>
          </span>
        ) : null}
        {sessionTopbar}
        {quickActions}
        <DropdownMenu>
          <AppTooltip content={t('navigation.more')} side="bottom">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('navigation.more')}>
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </AppTooltip>
          <DropdownMenuContent>
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!canGoBack} onSelect={onBack}>
                <ArrowLeft aria-hidden="true" />
                {t('navigation.back')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onForward}>
                <ArrowRight aria-hidden="true" />
                {t('navigation.forward')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
