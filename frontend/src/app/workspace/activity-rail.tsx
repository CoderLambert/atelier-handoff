/**
 * @file 渲染工作台最左侧的三段式统一插件栏（Activity Rail）与主视图/动态插件保活容器。
 * @implementation 单源消费插件注册表派生的 workspace / tools / manage 三组入口，实施主视图（3px 左竖条 + aria-current）与右侧面板开关（胶囊底色 + aria-pressed）双语义隔离、竖向溢出渐变遮罩及跨视图会话上下文衔接。
 * @updated 2026-12-19T21:42:00+08:00
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Search, Settings } from 'lucide-react';
import type { Project } from '@shared/types';
import { cn } from '@components/ui/utils';
import { translateUiMessage, useUiTranslation } from '@/i18n';
import { useRouter } from '@tanstack/react-router';
import type { Snapshot } from '@/api/types';
import type { PrimaryNavId } from '../types';
import { resolveBuiltinPanelId } from '../panels/registry';
import {
  deriveRailPluginGroups,
  pluginSurfaceRegistry,
  trustedPluginLoader,
  PluginViewHost,
  resolveWorkbenchPlugins,
  type ActivityRailPluginEntry,
  type ActivityRailPluginGroups,
  type ResolvedWorkbenchPlugin,
} from '../plugins';
import { subscribeWorkspaceCommand } from '@/utils/workspace-commands';
import {
  RAIL_KEYTIP_FOOTER_KEYS,
  resolveRailKeyTips,
  type ResolvedRailKeyTip,
} from '@features/shortcuts';
import type { View } from '../store';
import './activity-rail.css';

const TicketsWorkspace = lazy(() => import('@features/tickets'));
const SessionChat = lazy(() => import('../session/chat'));

const defaultFallbackGroups: ActivityRailPluginGroups = deriveRailPluginGroups(
  resolveWorkbenchPlugins({
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
  }),
);

export type WorkspaceArea = 'sessions' | 'tickets';

export interface ActivityRailProps {
  activeNav: PrimaryNavId | string;
  openPanelId?: string;
  hasSessionContext?: boolean;
  railGroups?: ActivityRailPluginGroups;
  railKeyTipsById?: ReadonlyMap<string, ResolvedRailKeyTip>;
  needsAttentionCount: number;
  onSelectNav: (id: PrimaryNavId) => void;
  onSelectPluginView?: (viewPath: string) => void;
  onToggleToolPanel?: (panelId: string, button: HTMLButtonElement) => void;
  onToolButtonRef?: (panelId: string, element: HTMLButtonElement | null) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export function ActivityRail({
  activeNav,
  openPanelId,
  hasSessionContext = true,
  railGroups = defaultFallbackGroups,
  railKeyTipsById: externalRailKeyTipsById,
  needsAttentionCount,
  onSelectNav,
  onSelectPluginView,
  onToggleToolPanel,
  onToolButtonRef,
  onOpenSearch,
  onOpenSettings,
}: ActivityRailProps) {
  const { t } = useUiTranslation('tickets');
  const { t: nav } = useUiTranslation('navigation');
  const { t: plug } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const navRef = useRef<HTMLElement | null>(null);
  const surfaceSnapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    pluginSurfaceRegistry.getSnapshot,
    pluginSurfaceRegistry.getSnapshot,
  );
  const [overflow, setOverflow] = useState<{ top: boolean; bottom: boolean }>({
    top: false,
    bottom: false,
  });

  const attentionLabel =
    needsAttentionCount > 0 ? t('rail.attentionBadge', { count: needsAttentionCount }) : undefined;

  const syncOverflow = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setOverflow((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  useEffect(() => {
    syncOverflow();
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncOverflow());
    observer.observe(el);
    return () => observer.disconnect();
  }, [railGroups, syncOverflow]);

  const fallbackRailKeyTipById = useMemo(() => {
    if (externalRailKeyTipsById) return externalRailKeyTipsById;
    const allEntries = [...railGroups.workspace, ...railGroups.tools, ...railGroups.manage];
    return resolveRailKeyTips([
      ...allEntries.map((entry) => {
        const isBuiltin = entry.pluginId.startsWith('atelier.');
        const isRightPanel = entry.kind === 'right-panel' && Boolean(entry.panelId);
        const disabled =
          isRightPanel &&
          (entry.availability === 'unavailable' ||
            (entry.panelScope === 'session' && !hasSessionContext) ||
            !onToggleToolPanel);
        return {
          id: entry.pluginId,
          label: entry.labelKey
            ? translateUiMessage(entry.labelKey)
            : (entry.label ?? entry.pluginId),
          source: isBuiltin ? ('builtin' as const) : ('external' as const),
          quickKey: entry.quickKey,
          disabled,
        };
      }),
      {
        id: 'footer.search',
        label: nav('sidebar.search'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.search,
      },
      {
        id: 'footer.settings',
        label: nav('sidebar.settings'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.settings,
      },
    ]).byId;
  }, [externalRailKeyTipsById, hasSessionContext, nav, onToggleToolPanel, railGroups]);
  const railKeyTipById = externalRailKeyTipsById ?? fallbackRailKeyTipById;

  const renderEntry = (entry: ActivityRailPluginEntry) => {
    const Icon = entry.Icon;
    const baseLabel = entry.labelKey
      ? translateUiMessage(entry.labelKey)
      : (entry.label ?? entry.pluginId);
    const isTickets = entry.badgeKind === 'tickets-attention';
    const ariaLabel = isTickets && attentionLabel ? `${baseLabel}（${attentionLabel}）` : baseLabel;
    const keyTip = railKeyTipById.get(entry.pluginId)?.key;

    if (entry.kind === 'plugin-surface' && entry.surfaceId) {
      const surfaceId = entry.surfaceId;
      const existingTab = surfaceSnapshot.tabs.find(
        (tab) => tab.pluginId === entry.pluginId && tab.surfaceId === surfaceId,
      );
      const isSurfaceOpen = Boolean(existingTab);
      const isSurfaceActive = Boolean(
        existingTab && surfaceSnapshot.activeTabKey === existingTab.key,
      );

      return (
        <button
          key={entry.pluginId}
          type="button"
          data-plugin-id={entry.pluginId}
          data-rail-id={entry.pluginId}
          data-rail-kind="plugin-surface"
          className={cn('activity-rail-btn', isSurfaceOpen && 'is-panel-open')}
          aria-label={ariaLabel}
          aria-pressed={isSurfaceOpen}
          title={baseLabel}
          onClick={() => {
            if (existingTab && isSurfaceActive) {
              pluginSurfaceRegistry.closeTab(existingTab.key);
              return;
            }
            if (existingTab) {
              pluginSurfaceRegistry.focusTab(existingTab.key);
              return;
            }
            pluginSurfaceRegistry.requestOpenSurface(entry.pluginId, {
              surfaceId,
              resourceKey: surfaceId,
              title: entry.surfaceTitle ?? baseLabel,
            });
            void trustedPluginLoader.activateByEvent(`onSurface:${surfaceId}`, entry.pluginId);
          }}
        >
          <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
          {keyTip ? (
            <kbd className="activity-rail-keytip" aria-hidden="true">
              {keyTip}
            </kbd>
          ) : null}
        </button>
      );
    }

    if (entry.kind === 'right-panel' && entry.panelId) {
      const panelId = entry.panelId;
      const isPanelOpen = openPanelId === panelId;
      const envUnavailable = entry.availability === 'unavailable';
      const needsSession = entry.panelScope === 'session' && !hasSessionContext;
      const disabled = envUnavailable || needsSession || !onToggleToolPanel;
      const reason = envUnavailable
        ? entry.missingCapability === 'pty-terminal'
          ? plug('availability.ptyUnavailable')
          : plug('availability.desktopRequired')
        : needsSession
          ? wb('quickActions.reason.noSession')
          : undefined;
      const title = reason ? `${baseLabel} · ${reason}` : baseLabel;

      return (
        <button
          key={entry.pluginId}
          ref={(el) => onToolButtonRef?.(panelId, el)}
          type="button"
          data-plugin-id={entry.pluginId}
          data-rail-id={entry.pluginId}
          data-rail-kind="right-panel"
          className={cn('activity-rail-btn', isPanelOpen && 'is-panel-open')}
          aria-label={ariaLabel}
          aria-pressed={isPanelOpen}
          disabled={disabled}
          title={title}
          onClick={(event) => {
            if (!disabled) onToggleToolPanel?.(panelId, event.currentTarget);
          }}
        >
          <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
          {!disabled && keyTip ? (
            <kbd className="activity-rail-keytip" aria-hidden="true">
              {keyTip}
            </kbd>
          ) : null}
        </button>
      );
    }

    const viewKey = entry.viewId ?? entry.pluginId;
    const isActive = activeNav === viewKey || (entry.viewPath && activeNav === entry.viewPath);
    const title = isTickets && attentionLabel ? `${baseLabel} · ${attentionLabel}` : baseLabel;

    return (
      <button
        key={entry.pluginId}
        type="button"
        data-plugin-id={entry.pluginId}
        data-rail-id={entry.pluginId}
        data-rail-kind="main-view"
        className={cn('activity-rail-btn', isActive && 'is-active')}
        aria-label={ariaLabel}
        aria-current={isActive ? 'page' : undefined}
        title={title}
        onClick={() => {
          if (
            entry.viewId === 'chat' ||
            entry.viewId === 'tickets' ||
            entry.viewId === 'extensions' ||
            entry.viewId === 'agents' ||
            entry.viewId === 'schedules'
          ) {
            onSelectNav(entry.viewId);
            return;
          }
          if (entry.viewPath) {
            onSelectPluginView?.(entry.viewPath);
          }
        }}
      >
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
        {isTickets && needsAttentionCount > 0 ? (
          <span className="activity-rail-badge" aria-hidden="true">
            {needsAttentionCount > 99 ? '99+' : needsAttentionCount}
          </span>
        ) : null}
        {keyTip ? (
          <kbd className="activity-rail-keytip" aria-hidden="true">
            {keyTip}
          </kbd>
        ) : null}
      </button>
    );
  };

  return (
    <aside className="activity-rail" aria-label={t('rail.ariaLabel')}>
      <div className="activity-rail-brand" aria-hidden="true">
        <span className="brand-symbol">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div
        className="activity-rail-scroll-wrap"
        data-overflow-top={overflow.top ? 'true' : 'false'}
        data-overflow-bottom={overflow.bottom ? 'true' : 'false'}
      >
        <nav
          ref={navRef}
          className="activity-rail-nav"
          aria-label={nav('sidebar.mainNavigation')}
          onScroll={syncOverflow}
        >
          {railGroups.workspace.length > 0 ? (
            <div
              className="activity-rail-group"
              role="group"
              aria-label={nav('sidebar.workspaceNavigation')}
            >
              {railGroups.workspace.map(renderEntry)}
            </div>
          ) : null}
          {railGroups.tools.length > 0 ? (
            <>
              <div className="activity-rail-sep" aria-hidden="true" />
              <div
                className="activity-rail-group"
                role="group"
                aria-label={nav('sidebar.toolsNavigation')}
              >
                {railGroups.tools.map(renderEntry)}
              </div>
            </>
          ) : null}
          {railGroups.manage.length > 0 ? (
            <>
              <div className="activity-rail-sep" aria-hidden="true" />
              <div
                className="activity-rail-group"
                role="group"
                aria-label={nav('sidebar.manageNavigation')}
              >
                {railGroups.manage.map(renderEntry)}
              </div>
            </>
          ) : null}
        </nav>
      </div>
      <div className="activity-rail-footer">
        <button
          type="button"
          data-rail-id="footer.search"
          className="activity-rail-btn"
          aria-label={nav('sidebar.search')}
          title={nav('sidebar.search')}
          onClick={onOpenSearch}
        >
          <Search size={18} strokeWidth={1.9} aria-hidden="true" />
          {railKeyTipById.get('footer.search')?.key ? (
            <kbd className="activity-rail-keytip" aria-hidden="true">
              {railKeyTipById.get('footer.search')?.key}
            </kbd>
          ) : null}
        </button>
        <button
          type="button"
          data-rail-id="footer.settings"
          className={cn('activity-rail-btn', activeNav === 'settings' && 'is-active')}
          aria-label={nav('sidebar.settings')}
          aria-current={activeNav === 'settings' ? 'page' : undefined}
          title={nav('sidebar.settings')}
          onClick={onOpenSettings}
        >
          <Settings size={18} strokeWidth={1.9} aria-hidden="true" />
          {railKeyTipById.get('footer.settings')?.key ? (
            <kbd className="activity-rail-keytip" aria-hidden="true">
              {railKeyTipById.get('footer.settings')?.key}
            </kbd>
          ) : null}
        </button>
      </div>
    </aside>
  );
}

const normalizeActivePanelId = resolveBuiltinPanelId;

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
}: {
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
}) {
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
          className={cn('workspace-area-pane', (isTicketsMode || isPluginViewMode) && 'is-hidden')}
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
  );
}
