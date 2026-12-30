/**
 * @file 渲染工作台最外层区域壳层，组合左侧 Activity Rail 与主会话/工单/动态插件保活容器。
 * @implementation 协调主视图路由切换、跨视图右侧工具面板延迟打开、插件路由宿主及工单与会话区的保活挂载。
 * @updated 2026-12-29T21:24:00-08:00
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from '@tanstack/react-router';
import type { Project } from '@shared/types';
import { GlobalTitleTooltipBridge } from '@components/ui/global-title-tooltip';
import { TooltipProvider } from '@components/ui/tooltip';
import { cn } from '@components/ui/utils';
import type { ResolvedRailKeyTip } from '@features/shortcuts';
import type { Snapshot } from '@/api/types';
import { subscribeWorkspaceCommand } from '@/utils/workspace-commands';
import { resolveBuiltinPanelId } from '../panels/registry';
import {
  pluginSurfaceRegistry,
  PluginViewHost,
  type ActivityRailPluginGroups,
  type ResolvedWorkbenchPlugin,
} from '../plugins';
import type { View } from '../store';
import type { PrimaryNavId } from '../types';
import { ActivityRail } from './activity-rail';

const TicketsWorkspace = lazy(() => import('@features/tickets'));
const SessionChat = lazy(() => import('../session/chat'));

const normalizeActivePanelId = resolveBuiltinPanelId;

export interface WorkspaceAreaShellProps {
  pathname: string;
  activeView: View;
  lastSessionId?: string | null;
  activeProjectId?: string;
  hasSessionContext?: boolean;
  activePanel?: string;
  rightCollapsed?: boolean;
  railGroups?: ActivityRailPluginGroups;
  railKeyTipsById?: ReadonlyMap<string, ResolvedRailKeyTip>;
  resolvedPlugins?: readonly ResolvedWorkbenchPlugin[];
  isTicketsEnabled?: boolean;
  isGitEnabledForProject?: (projectId: string) => boolean;
  projects: readonly Project[];
  needsAttentionCount: number;
  defaultModel: string;
  nativeExecution: boolean;
  onSelectView: (view: View) => void;
  onToggleRightPanel?: (panelId: string, mode?: 'toggle' | 'open') => void;
  onRegisterRailToolTrigger?: (panelId: string, element: HTMLButtonElement | null) => void;
  onOpenPluginSettings?: () => void;
  onOpenSearch: () => void;
  onSentSession: (id: string) => Promise<void>;
  onOpenLink?: (url: string, destination: 'internal' | 'external') => Promise<void>;
  onOpenGitWorktrees?: (projectId: string) => void;
  loading: ReactNode;
  children: ReactNode;
}

export function WorkspaceAreaShell({
  pathname,
  activeView,
  lastSessionId,
  activeProjectId,
  hasSessionContext = true,
  activePanel,
  rightCollapsed,
  railGroups,
  railKeyTipsById,
  resolvedPlugins,
  isTicketsEnabled = true,
  isGitEnabledForProject,
  projects,
  needsAttentionCount,
  defaultModel,
  nativeExecution,
  onSelectView,
  onToggleRightPanel,
  onRegisterRailToolTrigger,
  onOpenPluginSettings,
  onOpenSearch,
  onSentSession,
  onOpenLink,
  onOpenGitWorktrees,
  loading,
  children,
}: WorkspaceAreaShellProps) {
  const router = useRouter();
  const isTicketsMode = isTicketsEnabled && pathname === '/tickets';
  const dynamicPluginMatch = /^\/plugins\/([^/]+)$/u.exec(pathname);
  const dynamicPluginId = dynamicPluginMatch?.[1]
    ? decodeURIComponent(dynamicPluginMatch[1])
    : undefined;
  const isPluginViewMode = Boolean(dynamicPluginId);

  const lastSessionsPathRef = useRef<string>(
    lastSessionId ? `/sessions/${lastSessionId}` : '/sessions',
  );
  const [ticketsMounted, setTicketsMounted] = useState(isTicketsMode);

  useEffect(() => {
    if (!isTicketsEnabled) {
      setTicketsMounted(false);
      return;
    }
    if (isTicketsMode) {
      setTicketsMounted(true);
    }
  }, [isTicketsEnabled, isTicketsMode]);

  useEffect(() => {
    if (
      !isTicketsMode &&
      !isPluginViewMode &&
      (pathname.startsWith('/sessions') || pathname.startsWith('/drafts'))
    ) {
      lastSessionsPathRef.current = pathname;
    } else if (lastSessionsPathRef.current === '/sessions' && lastSessionId) {
      lastSessionsPathRef.current = `/sessions/${lastSessionId}`;
    }
  }, [isPluginViewMode, isTicketsMode, lastSessionId, pathname]);

  const navigateToSessions = useCallback(() => {
    void router.navigate({
      to: (lastSessionsPathRef.current || '/sessions') as '/sessions',
    });
  }, [router]);

  const pendingToolPanelRef = useRef<string | null>(null);
  const inSessionWorkspace = !isTicketsMode && !isPluginViewMode && activeView === 'chat';

  useEffect(() => {
    const pendingPanel = pendingToolPanelRef.current;
    if (!pendingPanel || !inSessionWorkspace) return;
    pendingToolPanelRef.current = null;
    onToggleRightPanel?.(pendingPanel, 'open');
  }, [inSessionWorkspace, onToggleRightPanel, pathname]);

  const handleSelectNav = (id: PrimaryNavId) => {
    pendingToolPanelRef.current = null;
    if (id === 'tickets') {
      if (!isTicketsEnabled) return;
      if (!isTicketsMode) void router.navigate({ to: '/tickets' });
      return;
    }
    if (id === 'chat') {
      if (isTicketsMode || isPluginViewMode || activeView !== 'chat') {
        const target = lastSessionsPathRef.current;
        if (isTicketsMode || isPluginViewMode || (target && target !== '/sessions')) {
          navigateToSessions();
        } else {
          onSelectView('chat');
        }
      }
      return;
    }
    onSelectView(id);
  };

  const handleToggleToolPanel = (panelId: string, button: HTMLButtonElement) => {
    onRegisterRailToolTrigger?.(panelId, button);
    if (!inSessionWorkspace) {
      pendingToolPanelRef.current = panelId;
      navigateToSessions();
      return;
    }
    onToggleRightPanel?.(panelId, 'toggle');
  };

  const handleOpenSearch = () => {
    if (isTicketsMode || isPluginViewMode) {
      navigateToSessions();
    }
    onOpenSearch();
  };

  const handleOpenSettings = () => {
    pendingToolPanelRef.current = null;
    onSelectView('settings');
  };

  useEffect(
    () =>
      pluginSurfaceRegistry.onOpenRouteSurface((pluginId) => {
        void router.navigate({ to: `/plugins/${pluginId}` as '/sessions' });
      }),
    [router],
  );

  useEffect(
    () =>
      subscribeWorkspaceCommand((command) => {
        if (command === 'view.chat') {
          if (isTicketsMode || isPluginViewMode || activeView !== 'chat') {
            const targetPath = lastSessionsPathRef.current;
            if (isTicketsMode || isPluginViewMode || (targetPath && targetPath !== '/sessions')) {
              void router.navigate({ to: (targetPath || '/sessions') as '/sessions' });
            } else {
              onSelectView('chat');
            }
          }
        } else if (command === 'view.tickets' && isTicketsEnabled && !isTicketsMode) {
          void router.navigate({ to: '/tickets' });
        }
      }),
    [activeView, isPluginViewMode, isTicketsEnabled, isTicketsMode, onSelectView, router],
  );

  const openPanelId = useMemo(() => {
    if (isTicketsMode || isPluginViewMode || activeView !== 'chat' || rightCollapsed) {
      return undefined;
    }
    return normalizeActivePanelId(activePanel);
  }, [activePanel, activeView, isPluginViewMode, isTicketsMode, rightCollapsed]);

  const activeNavKey = isTicketsMode ? 'tickets' : dynamicPluginId ? dynamicPluginId : activeView;

  const activeDynamicPlugin = dynamicPluginId
    ? resolvedPlugins?.find((item) => item.manifest.id === dynamicPluginId)
    : undefined;

  return (
    <TooltipProvider delayDuration={250} skipDelayDuration={120}>
      <div className="workspace-root-grid">
        <ActivityRail
          activeNav={activeNavKey}
          openPanelId={openPanelId}
          hasSessionContext={hasSessionContext}
          railGroups={railGroups}
          railKeyTipsById={railKeyTipsById}
          needsAttentionCount={needsAttentionCount}
          onSelectNav={handleSelectNav}
          onSelectPluginView={(viewPath) => void router.navigate({ to: viewPath as '/sessions' })}
          onToggleToolPanel={onToggleRightPanel ? handleToggleToolPanel : undefined}
          onToolButtonRef={onRegisterRailToolTrigger}
          onOpenSearch={handleOpenSearch}
          onOpenSettings={handleOpenSettings}
        />
        <div className="workspace-area-host">
          <div
            className={cn(
              'workspace-area-pane',
              (isTicketsMode || isPluginViewMode) && 'is-hidden',
            )}
            inert={isTicketsMode || isPluginViewMode ? true : undefined}
          >
            {children}
          </div>
          {isPluginViewMode && dynamicPluginId ? (
            <div className="workspace-area-pane">
              <PluginViewHost
                pluginId={dynamicPluginId}
                plugin={activeDynamicPlugin}
                installed={activeDynamicPlugin?.installed}
                projects={projects}
                activeProjectId={activeProjectId}
                onOpenPluginSettings={() => {
                  if (onOpenPluginSettings) onOpenPluginSettings();
                  else void router.navigate({ to: '/settings/plugins' as '/settings/models' });
                }}
              />
            </div>
          ) : null}
          {ticketsMounted && isTicketsEnabled ? (
            <div
              className={cn('workspace-area-pane', !isTicketsMode && 'is-hidden')}
              inert={!isTicketsMode ? true : undefined}
            >
              <Suspense fallback={loading}>
                <TicketsWorkspace
                  projects={projects}
                  activeProjectId={activeProjectId}
                  active={isTicketsMode}
                  onOpenWorktreeSettings={() => void router.navigate({ to: '/settings/layout' })}
                  isGitEnabledForProject={isGitEnabledForProject}
                  onOpenGitWorktrees={
                    onOpenGitWorktrees
                      ? (projectId) => {
                          if (isGitEnabledForProject && !isGitEnabledForProject(projectId)) return;
                          navigateToSessions();
                          onOpenGitWorktrees(projectId);
                        }
                      : undefined
                  }
                  renderSessionChat={(snapshot: Snapshot, onError: (message: string) => void) => (
                    <Suspense fallback={loading}>
                      <SessionChat
                        key={snapshot.session.id}
                        snapshot={snapshot}
                        defaultModel={defaultModel}
                        nativeExecution={nativeExecution}
                        planCapability={false}
                        onOpenLink={onOpenLink}
                        onSent={onSentSession}
                        onError={onError}
                      />
                    </Suspense>
                  )}
                />
              </Suspense>
            </div>
          ) : null}
        </div>
      </div>
      <GlobalTitleTooltipBridge />
    </TooltipProvider>
  );
}
