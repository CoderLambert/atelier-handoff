/**
 * @file 展示工作区路径、连接状态和常用操作。
 * @implementation 依据会话容器宽度收拢分支、用量与辅助操作，复用活动栏的 Git 切换入口，插件槽位只挂载一次。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  FolderOpen,
  GitFork,
  Menu,
  PanelLeft,
} from 'lucide-react';
import type { Project } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { SessionControlOutlet } from '@components/session-controls/session-control-slot';
import './session-chrome.css';
import { SessionDeletionStatusIndicator } from '@features/session-deletion';
import { useUiTranslation } from '@/i18n';
import { AutoTtsMuteToggle } from '@features/voice-tts';
import { WorkspaceSessionBranch } from './session-header';
import { AppTooltip } from '@components/ui/tooltip';

interface WorkspaceToolbarProps {
  chat: boolean;
  gitOpen: boolean;
  onToggleGit?: () => void;
  projectName?: string;
  projectPath?: string;
  sessionContext?: Pick<Snapshot, 'project' | 'workspace' | 'session'>;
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
  chat,
  gitOpen,
  onToggleGit,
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
  const header = useRef<HTMLElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [showMore, setShowMore] = useState(false);
  useLayoutEffect(() => {
    setShowMore(false);
  }, [sessionContext?.session.id, chat]);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element || !chat) return;
    const measure = () => setNarrow(element.clientWidth < 680);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [chat]);
  const projectButton = (
    <AppTooltip content={projectPath ?? projectName} side="bottom">
      <Button
        variant="ghost"
        size="sm"
        className="workspace-project-trigger"
        onClick={() => {
          setShowMore(false);
          onOpenProjects?.();
        }}
        aria-label={navigation('sidebar.openWorkspaceSettings')}
        aria-description={projectPath ? `${projectName ?? ''} · ${projectPath}` : projectName}
      >
        <FolderOpen data-icon="inline-start" aria-hidden="true" />
        <span className="truncate">{projectName ?? t('navigation.home')}</span>
      </Button>
    </AppTooltip>
  );
  const branch = sessionContext?.project ? (
    <WorkspaceSessionBranch
      context={sessionContext}
      disabled={gitBusy}
      readOnly={!gitEnabled}
      onOpen={
        gitEnabled && sessionContext.project
          ? () => {
              if (sessionContext.project) {
                setShowMore(false);
                openGit(sessionContext.project, 'worktrees');
              }
            }
          : undefined
      }
    />
  ) : null;
  const compactBranch = narrow || gitOpen;
  const navigate = (action: () => void) => {
    setShowMore(false);
    action();
  };
  const gitLabel = t(gitOpen ? 'toolbar.collapseGit' : 'toolbar.openGit');
  return (
    <header className="topbar" ref={header}>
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
        {!chat && projectButton}
        {!chat && (
          <span className="breadcrumb-slash" aria-hidden="true">
            /
          </span>
        )}
        <AppTooltip content={title} side="bottom">
          <h1 className="truncate">{title}</h1>
        </AppTooltip>
        {!compactBranch && branch}
      </div>
      <div className="topbar-actions">
        {!narrow && <SessionControlOutlet name="usage" />}
        <SessionControlOutlet name="activity" />
        {sessionNavigation}
        {sessionContext && !narrow ? <AutoTtsMuteToggle /> : null}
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
        {chat && onToggleGit && (
          <AppTooltip content={gitLabel} side="bottom">
            <Button
              size="xs"
              variant={gitOpen ? 'secondary' : 'ghost'}
              className="session-git-toggle"
              aria-label={gitLabel}
              aria-pressed={gitOpen}
              disabled={gitBusy && !gitOpen}
              onClick={onToggleGit}
            >
              <GitFork aria-hidden="true" />
              <span>{t('toolbar.gitShort')}</span>
            </Button>
          </AppTooltip>
        )}
        <Popover open={showMore} onOpenChange={setShowMore}>
          <AppTooltip content={t('navigation.more')} side="bottom">
            <PopoverTrigger asChild>
              <Button
                className="workspace-more-trigger"
                variant="ghost"
                size="icon-sm"
                aria-label={t('navigation.more')}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </PopoverTrigger>
          </AppTooltip>
          <PopoverContent
            aria-label={t('navigation.more')}
            side="bottom"
            className="session-actions-popover"
          >
            {chat && (
              <>
                <h2 className="wrap-anywhere">{title}</h2>
                {projectButton}
                {compactBranch && branch}
                {narrow && (
                  <>
                    <SessionControlOutlet name="usage" />
                    {sessionContext && <AutoTtsMuteToggle />}
                  </>
                )}
                <SessionControlOutlet name="plugins" />
              </>
            )}
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={!canGoBack}
                onClick={() => navigate(onBack)}
              >
                <ArrowLeft aria-hidden="true" />
                {t('navigation.back')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => navigate(onForward)}>
                <ArrowRight aria-hidden="true" />
                {t('navigation.forward')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
}
