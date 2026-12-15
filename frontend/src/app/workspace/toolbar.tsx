/**
 * @file 展示工作区路径、连接状态和常用操作。
 * @implementation 消费工作区传入的项目选择、左侧会话抽屉开关、会话导航及面板动作，提供工作空间管理、浏览器、终端和 Git 入口，并反馈选中、禁用和连接状态。
 * @updated 2026-12-15T13:20:00+08:00
 */
import { useId, type ReactNode, type Ref } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  FolderOpen,
  GitBranch,
  Globe,
  Menu,
  PanelLeft,
  TerminalSquare,
} from 'lucide-react';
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

interface WorkspaceToolbarProps {
  projectName?: string;
  projectPath?: string;
  sessionContext?: Pick<Snapshot, 'project' | 'workspace'>;
  openGit: (project: Project, tab: 'worktrees') => void;
  onOpenProjects?: () => void;
  sessionNavigation?: ReactNode;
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
  gitAction?: {
    open: boolean;
    busy: boolean;
    trigger: Ref<HTMLButtonElement>;
    onToggle: () => void;
  };
  sessionActions?: {
    browserOpen: boolean;
    browserTrigger: Ref<HTMLButtonElement>;
    onToggleBrowser: () => void;
    terminalOpen: boolean;
    terminalTrigger: Ref<HTMLButtonElement>;
    terminalDisabled: boolean;
    onToggleTerminal: () => void;
  };
}

export function WorkspaceToolbar({
  projectName,
  projectPath,
  sessionContext,
  openGit,
  onOpenProjects,
  sessionNavigation,
  quickActions,
  title,
  connected,
  canGoBack,
  onBack,
  onForward,
  onOpenNavigation,
  leftDrawer,
  gitAction,
  sessionActions,
}: WorkspaceToolbarProps) {
  const { t } = useUiTranslation('workbench');
  const { t: git } = useUiTranslation('git');
  const { t: terminal } = useUiTranslation('terminal');
  const { t: navigation } = useUiTranslation('navigation');
  const connectionStatusId = useId();
  return (
    <header className="topbar">
      <div className="breadcrumbs">
        {leftDrawer ? (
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
            title={navigation(
              leftDrawer.open
                ? 'sidebar.collapse'
                : leftDrawer.autoCollapsed
                  ? 'sidebar.autoCollapsedHint'
                  : 'sidebar.expand',
            )}
            onClick={leftDrawer.onToggle}
          >
            <PanelLeft aria-hidden="true" />
          </Button>
        ) : onOpenNavigation ? (
          <Button
            size="icon-sm"
            variant="ghost"
            className="react-chrome-action navigation"
            aria-label={t('navigation.open')}
            title={t('navigation.open')}
            onClick={onOpenNavigation}
          >
            <Menu aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="workspace-project-trigger"
          onClick={onOpenProjects}
          aria-label={navigation('sidebar.openWorkspaceSettings')}
          aria-description={projectPath ? `${projectName ?? ''} · ${projectPath}` : projectName}
          title={projectPath ?? projectName}
        >
          <FolderOpen data-icon="inline-start" aria-hidden="true" />
          <span className="truncate">{projectName ?? t('navigation.home')}</span>
        </Button>
        {sessionContext?.project ? (
          <WorkspaceSessionBranch
            context={sessionContext}
            disabled={gitAction?.busy}
            onOpen={() => sessionContext.project && openGit(sessionContext.project, 'worktrees')}
          />
        ) : null}
        <span className="breadcrumb-slash" aria-hidden="true">
          /
        </span>
        <h1 className="truncate" title={title}>
          {title}
        </h1>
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
        {gitAction || sessionActions ? (
          <div className="topbar-tool-group" role="group" aria-label={t('toolbar.workspaceTools')}>
            {gitAction ? (
              <Button
                ref={gitAction.trigger}
                size="sm"
                variant="ghost"
                className="topbar-tool-btn"
                data-active={gitAction.open || undefined}
                aria-label={git('title')}
                aria-pressed={gitAction.open}
                title={git('title')}
                disabled={gitAction.busy}
                onClick={gitAction.onToggle}
              >
                <GitBranch data-icon="inline-start" aria-hidden="true" />
                <span className="topbar-tool-label">{git('title')}</span>
              </Button>
            ) : null}
            {sessionActions ? (
              <>
                <Button
                  ref={sessionActions.terminalTrigger}
                  variant="ghost"
                  size="sm"
                  className="topbar-tool-btn"
                  data-active={sessionActions.terminalOpen || undefined}
                  aria-label={terminal('title')}
                  title={terminal(sessionActions.terminalOpen ? 'hide' : 'open')}
                  aria-pressed={sessionActions.terminalOpen}
                  disabled={sessionActions.terminalDisabled}
                  onClick={sessionActions.onToggleTerminal}
                >
                  <TerminalSquare data-icon="inline-start" aria-hidden="true" />
                  <span className="topbar-tool-label">{terminal('title')}</span>
                </Button>
                <Button
                  ref={sessionActions.browserTrigger}
                  variant="ghost"
                  size="sm"
                  className="topbar-tool-btn"
                  data-active={sessionActions.browserOpen || undefined}
                  aria-label={t('browser.title')}
                  title={t(sessionActions.browserOpen ? 'browser.collapse' : 'browser.open')}
                  aria-pressed={sessionActions.browserOpen}
                  onClick={sessionActions.onToggleBrowser}
                >
                  <Globe data-icon="inline-start" aria-hidden="true" />
                  <span className="topbar-tool-label">{t('browser.title')}</span>
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
        {quickActions}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('navigation.more')}
              title={t('navigation.more')}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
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
