/**
 * @file 编排工作区外壳、布局面板与功能视图组合。
 * @implementation 组合导航、查询缓存、表驱动工作区面板与统一快捷键宿主，将中心区视图、对话主体、输入框焦点和面板插槽委托给独立子模块。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { channelAssistantProjectId } from '@shared/channels/channels';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@components/ui/utils';
import { ShortcutHost } from '@features/shortcuts';
import { useUiTranslation } from '@/i18n';
import { useUpgradeSessionAgent } from '@/use-query/sessions/use-upgrade-session-agent';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { useWorkspaceEvents } from '@/use-query/workspace/use-workspace-events';
import { HOST_PLUGIN_IDS } from '../panels/registry';
import { WorkspaceRightPanel } from '../panels/workspace-right-panel';
import { useWorkspacePanel } from '../panels/use-workspace-panel';
import { WorkbenchHostFrame, WorkspacePluginChrome, useIsWorkbenchAgentDocked } from '../plugins';
import { useWorkbenchPluginBridge } from './use-workbench-plugin-bridge';
import { Sidebar } from '../sidebar/sidebar';
import { actions, useAppDispatch, useWorkspace } from '../store';
import { useSessionManagement } from '../session/use-management';
import { useWorkspaceLayoutSync } from './use-layout-sync';
import { useWorkspaceNavigation } from './use-navigation';
import { usePluginFallbackGuard } from './use-plugin-fallback-guard';
import { useWorkspaceShortcuts } from './use-shortcuts';
import { useLeaderNavigation } from './use-leader-navigation';
import { useSoftCollapse } from './use-soft-collapse';
import { WorkspaceAreaShell } from './activity-rail';
import { WorkspaceOverlays } from './overlays';
import { WorkspacePanels, useWorkspaceViewport } from './panels';
import { WorkspaceCenterContent } from './workspace-center-content';
import { WorkspaceHeaderToolbar } from './workspace-header-toolbar';
import { buildWorkspaceConversationSlot, buildWorkspacePanelSlots } from './workspace-panel-slots';
import { useWorkspaceComposerFocus } from './use-workspace-composer-focus';
import { useWorkspaceContext } from './use-workspace-context';
import { useWorkspaceRailPanelToggle } from './use-workspace-rail-panel-toggle';
import { useWorkspaceShellActions } from './use-workspace-shell-actions';

export default function Workspace() {
  const { t, locale } = useUiTranslation('workbench');
  const router = useRouter();
  const sessionContentId = useId();
  const numberFormat = new Intl.NumberFormat(locale);
  const loading = (
    <p className="empty-text px-5 py-4" role="status">
      {t('loading')}
    </p>
  );

  const dispatch = useAppDispatch();
  const cache = useWorkspaceCache();
  const drawer = useWorkspace((state) => state.workspace.drawer);
  const connected = useWorkspace((state) => state.workspace.connected);
  const ready = useBootstrap();
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const openBrowserRef = useRef<(() => void) | undefined>(undefined);

  const openProjectsOnEmpty = useCallback(() => setProjectsOpen(true), []);
  const nav = useWorkspaceNavigation({
    ready: ready.data,
    onNoProjects: openProjectsOnEmpty,
  });
  const { pathname, sessionId, routePanel, trace, messageId, view, tab, section, canGoBack } = nav;

  const {
    standaloneDraft,
    draftProject,
    session,
    snapshot,
    selectedRun,
    activeProjectId,
    project,
    previewProject,
    desktop,
    nativeExecution,
    workbenchPlugins,
    isPluginEnabled,
    isStreamingRun,
    handleOpenDesktopLink,
  } = useWorkspaceContext({
    bootstrap: ready.data,
    sessionId,
    draftProjectId: nav.draftProjectId,
    contextProjectId: nav.contextProjectId,
    trace,
    view,
    openBrowserRef,
    browserDisabledMessage: t('browser.disabled'),
  });

  const width = useWorkspaceViewport();
  const planEnabled = isPluginEnabled(HOST_PLUGIN_IDS.plan);
  const gitEnabledForProject = (projectId: string) =>
    isPluginEnabled(HOST_PLUGIN_IDS.git, projectId);
  const panel = useWorkspacePanel({
    sessionId,
    snapshot,
    width,
    projects: ready.data?.projects,
    currentProject: project,
    openView: nav.openView,
    terminalEnabled: isPluginEnabled(HOST_PLUGIN_IDS.terminal),
    isPluginEnabled,
    autoPreviewPlans:
      planEnabled &&
      desktop &&
      ready.data?.capabilities.commands === true &&
      view === 'chat' &&
      tab === 'conversation' &&
      !drawer,
  });
  const { gitBoard, gitBusy, openGit, schedulePanel, openSchedule, openBrowser } = panel;
  const browserActive = panel.activePanel === 'browser';
  const terminalActive = panel.activePanel === 'terminal';

  const upgradeAgent = useUpgradeSessionAgent();
  useLayoutEffect(() => {
    openBrowserRef.current = openBrowser;
  });

  const { mainRef, openSessionAction, sessionManagement } = useSessionManagement(nav);
  const { notice, setNotice, drawerTrigger, showSessionError, openDrawer, sideProps } =
    useWorkspaceShellActions({
      project,
      projects: ready.data?.projects,
      sessions: ready.data?.sessions,
      sessionsFailed: ready.isError,
      onRetrySessions: () => void ready.refetch(),
      sessionId,
      view,
      onSessionAction: openSessionAction,
      onOpenDraft: nav.openDraft,
      onOpenSession: nav.openSession,
      onOpenProjects: () => setProjectsOpen(true),
    });
  const { layout, changeLayout, updateLayout } = useWorkspaceLayoutSync(setNotice);
  const showLeft = width >= 768;

  useWorkspaceEvents(ready.data?.cursor, view === 'chat' ? sessionId : undefined);

  usePluginFallbackGuard({
    ready: Boolean(ready.data),
    pathname,
    sessionId,
    fallbackSessionId: ready.data?.workspaceLastSession ?? ready.data?.sessions[0]?.id,
    plugins: workbenchPlugins.plugins,
    isPluginEnabled,
    replaceSession: nav.replaceSession,
    mainRef,
    hasGitBoard: Boolean(gitBoard),
    gitProjectId: gitBoard?.project?.id,
    scheduleProjectId: schedulePanel?.projectId,
    hasPlanPanel: Boolean(panel.planPanel),
    externalPluginId: panel.externalPluginPanel?.pluginId,
    externalPluginProjectId: project?.id,
    clearGit: panel.clearGit,
    clearSchedule: panel.clearSchedule,
    clearPlan: panel.clearPlan,
    clearExternalPlugin: panel.clearExternalPlugin,
  });

  const { canQuoteGit, quoteGitCode, canFocusComposer, focusComposer, openShortcutSession } =
    useWorkspaceComposerFocus({
      bootstrap: ready.data,
      snapshot,
      project,
      draftProject,
      gitBoard,
      gitBusy,
      nativeExecution,
      sessionId,
      messageId,
      view,
      tab,
      canDock: panel.canDock,
      fullWindow: panel.fullWindow,
      dockRight: panel.dockRight,
      collapseRight: panel.collapseRight,
      selectTab: nav.selectTab,
      navigateToConversation: nav.navigateToConversation,
      currentContentPath: nav.currentContentPath,
      openSession: nav.openSession,
    });

  const pendingPermissions =
    snapshot?.permissions.filter((item) => item.status === 'pending').length ?? 0;
  const changesLabel = pendingPermissions
    ? t('changes.pending', { count: pendingPermissions })
    : t('changes.title');

  const panelActions = {
    expanded: panel.fullWindow,
    expandable: panel.canDock,
    onRequestExpand: panel.toggleExpanded,
    onRequestHide: () => panel.collapseRight(),
  };

  const { browserPanel, terminalPanel } = buildWorkspacePanelSlots({
    previewProject,
    browserEnabled: isPluginEnabled(HOST_PLUGIN_IDS.browser),
    browserActive,
    rightCollapsed: panel.rightCollapsed,
    desktop,
    sessionId,
    project,
    terminalEnabled: isPluginEnabled(HOST_PLUGIN_IDS.terminal),
    terminalActive,
    expectedWorkspaceId: panel.expectedWorkspaceId,
    terminalCanCreate: panel.terminalCanCreate,
    snapshot,
    terminalLaunch: panel.terminalLaunch,
    panelActions,
  });

  const sideChatAvailable = Boolean(
    isPluginEnabled(HOST_PLUGIN_IDS.sideChat) &&
    snapshot?.project &&
    snapshot.session.id === sessionId &&
    snapshot.project.id !== channelAssistantProjectId &&
    !snapshot.session.creatingFork,
  );
  const sessionTitle = snapshot?.session.title;
  const rightDockedOpen = Boolean(panel.activePanel) && !panel.rightCollapsed && !panel.fullWindow;
  const { effectiveLeftCollapsed, toggleLeft, leftDrawer } = useSoftCollapse({
    width,
    viewIsChat: view === 'chat',
    layout,
    rightDockedOpen,
    changeLayout,
  });
  const shortcutCommands = useWorkspaceShortcuts({
    sessions: ready.data?.sessions ?? [],
    sessionId,
    project,
    hasSnapshot: Boolean(snapshot),
    showLeft,
    canToggleLeft: view === 'chat',
    drawer,
    activePanel: panel.activePanel,
    isTicketsMode: pathname === '/tickets',
    hasProjects: Boolean(ready.data?.projects.length),
    fullWindow: panel.fullWindow,
    canDock: panel.canDock,
    gitBusy,
    terminalLoading: panel.terminalLoading,
    canFocusComposer,
    toggleLeft,
    closeDrawer: () => dispatch(actions.setDrawer(undefined)),
    openDrawer,
    toggleRight: panel.toggleRight,
    toggleExpanded: panel.toggleExpanded,
    closePanel: () => panel.collapseRight(),
    collapseRight: panel.collapseRight,
    toggleQuickActions: panel.toggleQuickActions,
    openSwitcher: () => setSwitcherOpen(true),
    openShortcutSession,
    showGit: () => panel.showGit(project, ready.data?.projects),
    openTerminal: panel.openTerminal,
    openBrowser,
    focusComposer: () => void focusComposer(),
    openShortcutSettings: () => nav.openSettingsSection('shortcuts'),
    isPluginEnabled,
  });

  const installedPluginIds = useMemo(
    () => workbenchPlugins.installed.map((item) => item.id),
    [workbenchPlugins.installed],
  );
  const handleToggleRailRightPanel = useWorkspaceRailPanelToggle({
    gitBoard,
    project,
    projects: ready.data?.projects,
    installedPluginIds,
    toggleRight: panel.toggleRight,
    showGit: panel.showGit,
    openTerminal: panel.openTerminal,
    toggleTerminal: panel.toggleTerminal,
    openBrowser,
    toggleBrowser: panel.toggleBrowser,
    openPanel: panel.openPanel,
    openExternalPlugin: panel.openExternalPlugin,
    toggleExternalPlugin: panel.toggleExternalPlugin,
  });

  const leaderNav = useLeaderNavigation({
    railGroups: workbenchPlugins.railGroups,
    activeView: view,
    pathname,
    hasSessionContext: Boolean(
      sessionId || ready.data?.workspaceLastSession || ready.data?.sessions[0]?.id,
    ),
    fullWindow: panel.fullWindow,
    shortcutCommands,
    collapseRight: panel.collapseRight,
    onSelectView: nav.openView,
    onSelectPluginView: (viewPath) => void router.navigate({ to: viewPath as '/sessions' }),
    onToggleRightPanel: handleToggleRailRightPanel,
    onOpenSearch: () => setSwitcherOpen(true),
    onOpenSettings: () => nav.openView('settings'),
    onNewSession: () => {
      const targetId = project?.id ?? ready.data?.projects[0]?.id;
      if (targetId) void nav.openDraft(targetId);
    },
  });

  useWorkbenchPluginBridge({
    sessionId,
    activeProjectId,
    snapshotSession: snapshot?.session,
    nativeExecution,
    gitBusy,
    plugins: workbenchPlugins.plugins,
    openPanel: (id, opts) =>
      panel.openPanel(id, { ...opts, fallbackProject: project, projects: ready.data?.projects }),
    openBrowserUrl: desktop ? handleOpenDesktopLink : undefined,
  });

  const isWorkbenchAgentDocked = useIsWorkbenchAgentDocked();
  const renderAgentConversation = buildWorkspaceConversationSlot({
    loading,
    snapshot,
    defaultModel: ready.data?.config.model ?? '',
    nativeExecution,
    planCapability: planEnabled && desktop && ready.data?.capabilities.commands === true,
    onOpenLink: desktop ? handleOpenDesktopLink : undefined,
    focusMessageId: messageId,
    onSent: cache.revalidateSession,
    onError: setNotice,
    sideChatAvailable,
    activePanel: panel.activePanel,
    rightCollapsed: panel.rightCollapsed,
    sideChatTrigger: panel.sideChatTrigger,
    gitBusy,
    toggleSideChat: panel.toggleSideChat,
    openSideChatFromMessage: panel.openSideChatFromMessage,
    planEnabled,
    openPlan: panel.openPlan,
    onTrace: nav.openTrace,
    schedulesEnabled: isPluginEnabled(HOST_PLUGIN_IDS.schedules),
    openSchedule,
    onOpenSession: nav.openSession,
    onOpenVoiceSettings: () => nav.openSettingsSection('voice'),
    getLocationPath: nav.getCurrentPath,
    draftProject,
    standaloneDraft,
    onDraftSent: nav.replaceDraft,
    onBindProject: sideProps.onProjects,
    sessionIsError: session.isError,
    sessionError: session.error,
    sessionIsLoading: Boolean(sessionId || ready.isPending),
    onRetrySession: () => void session.refetch(),
  });

  return (
    <WorkbenchHostFrame
      workbenchPlugins={workbenchPlugins}
      sessionId={sessionId ?? null}
      bootstrap={ready.data}
      snapshot={snapshot}
      projectId={activeProjectId ?? null}
      projectName={project?.name}
      projectNavigation={nav}
      returnPath={pathname}
      isStreamingRun={isStreamingRun}
      fallback={loading}
      onToggleChatTerminal={panel.toggleTerminal}
      renderAgentSidebar={renderAgentConversation}
    >
      <WorkspaceAreaShell
        pathname={pathname}
        activeView={view}
        lastSessionId={ready.data?.workspaceLastSession ?? ready.data?.sessions[0]?.id}
        activeProjectId={activeProjectId}
        hasSessionContext={Boolean(
          sessionId || ready.data?.workspaceLastSession || ready.data?.sessions[0]?.id,
        )}
        activePanel={panel.activePanel}
        rightCollapsed={panel.rightCollapsed}
        railGroups={workbenchPlugins.railGroups}
        railKeyTipsById={leaderNav.railKeyTips.byId}
        resolvedPlugins={workbenchPlugins.plugins}
        isTicketsEnabled={isPluginEnabled(HOST_PLUGIN_IDS.tickets)}
        isGitEnabledForProject={gitEnabledForProject}
        onSelectView={nav.openView}
        onToggleRightPanel={handleToggleRailRightPanel}
        onRegisterRailToolTrigger={panel.registerRailToolTrigger}
        onOpenPluginSettings={() => nav.openSettingsSection('plugins')}
        onOpenSearch={() => setSwitcherOpen(true)}
        projects={ready.data?.projects ?? []}
        needsAttentionCount={ready.data?.ticketsNeedsAttentionCount ?? 0}
        defaultModel={ready.data?.config.model ?? ''}
        nativeExecution={nativeExecution}
        onSentSession={cache.revalidateSession}
        onOpenLink={desktop ? handleOpenDesktopLink : undefined}
        onOpenGitWorktrees={(projectId) => {
          const target = (ready.data?.projects ?? []).find((item) => item.id === projectId);
          if (target) openGit(target, 'worktrees');
        }}
        loading={loading}
      >
        <div className={cn('app react-workspace', desktop && 'desktop-workspace')}>
          <ShortcutHost
            commands={shortcutCommands}
            contextKey={`${pathname}:${project?.id ?? ''}:${gitBoard?.instance.instanceId ?? schedulePanel?.instance.instanceId ?? panel.planPanel?.instance.instanceId ?? panel.externalPluginPanel?.instanceId ?? routePanel ?? ''}:${panel.rightCollapsed}`}
            railKeyTips={leaderNav.railKeyTips}
            leaderWindowActions={leaderNav.leaderWindowActions}
            leaderSessionActions={leaderNav.leaderSessionActions}
            onFocusComposer={canFocusComposer ? () => void focusComposer() : undefined}
            onOpenGlobalSearch={() => setSwitcherOpen(true)}
          />
          <WorkspacePanels
            layout={layout}
            width={width}
            showLeft={showLeft && view === 'chat'}
            leftCollapsed={effectiveLeftCollapsed}
            showRight={Boolean(panel.activePanel)}
            rightCollapsed={panel.rightCollapsed}
            focusRight={!panel.rightCollapsed && panel.fullWindow}
            onChange={changeLayout}
            left={<Sidebar {...sideProps} onToggleCollapsed={toggleLeft} />}
            right={
              <WorkspaceRightPanel
                panel={panel}
                panelActions={panelActions}
                activeProject={project}
                projects={ready.data?.projects ?? []}
                isGitEnabledForProject={gitEnabledForProject}
                sessions={ready.data?.sessions ?? []}
                canQuoteGit={canQuoteGit}
                onQuoteGitCode={quoteGitCode}
                onOpenSession={nav.openSession}
                onGitSessionCreated={(id) => {
                  panel.clearGit();
                  nav.openSession(id);
                  cache.invalidateSessionLists();
                }}
                terminalActive={terminalActive}
                terminalPanel={terminalPanel}
                browserPanel={browserPanel}
                sideChat={{
                  snapshot: sideChatAvailable ? snapshot : undefined,
                  defaultModel: ready.data?.config.model ?? '',
                  onOpenLink: desktop ? handleOpenDesktopLink : undefined,
                }}
                installedExternalPlugins={workbenchPlugins.installed}
                sessionId={sessionId}
              />
            }
            center={
              <main ref={mainRef} className="main" tabIndex={-1}>
                <WorkspaceHeaderToolbar
                  project={project}
                  projects={ready.data?.projects ?? []}
                  activeProjectId={activeProjectId}
                  view={view}
                  sessionId={sessionId}
                  snapshot={snapshot}
                  sessionTitle={sessionTitle}
                  sessionContentId={sessionContentId}
                  tab={tab}
                  numberFormat={numberFormat}
                  connected={connected}
                  canGoBack={canGoBack}
                  gitBusy={gitBusy}
                  gitEnabled={isPluginEnabled(HOST_PLUGIN_IDS.git)}
                  terminalLoading={panel.terminalLoading}
                  quickActionsOpen={panel.quickActionsOpen}
                  onQuickActionsOpenChange={panel.setQuickActionsOpen}
                  isPluginEnabled={isPluginEnabled}
                  openGit={openGit}
                  openView={nav.openView}
                  openPanel={panel.openPanel}
                  onOpenProjects={sideProps.onProjects}
                  onSelectTab={nav.selectTab}
                  onBack={nav.goBack}
                  onForward={nav.goForward}
                  onOpenNavigation={view === 'chat' ? () => openDrawer('navigation') : undefined}
                  leftDrawer={showLeft && view === 'chat' ? leftDrawer : undefined}
                />
                <WorkspacePluginChrome projectId={activeProjectId ?? null}>
                  <WorkspaceCenterContent
                    readyError={ready.error}
                    isReadyError={ready.isError}
                    onRetryReady={() => void ready.refetch()}
                    loading={loading}
                    view={view}
                    section={section}
                    onSectionChange={nav.openSettingsSection}
                    onOpenView={nav.openView}
                    layout={layout}
                    layoutPending={updateLayout.isPending}
                    layoutError={updateLayout.error?.message}
                    onApplyLayout={changeLayout}
                    projects={ready.data?.projects ?? []}
                    sessions={ready.data?.sessions ?? []}
                    project={project}
                    sessionId={sessionId}
                    snapshot={snapshot}
                    draftActive={Boolean(draftProject || standaloneDraft)}
                    tab={tab}
                    sessionContentId={sessionContentId}
                    selectedRunId={selectedRun?.id}
                    pendingPermissions={pendingPermissions}
                    changesLabel={changesLabel}
                    schedulesEnabled={isPluginEnabled(HOST_PLUGIN_IDS.schedules)}
                    gitEnabled={isPluginEnabled(HOST_PLUGIN_IDS.git)}
                    isWorkbenchAgentDocked={isWorkbenchAgentDocked}
                    upgradePending={upgradeAgent.isPending}
                    onUpgradeAgent={(targetSessionId, revisionId) =>
                      upgradeAgent.mutate(
                        { sessionId: targetSessionId, revisionId },
                        { onError: showSessionError },
                      )
                    }
                    onOpenSession={nav.openSession}
                    onStartSkill={nav.startSkillDraft}
                    onShowWorktree={() =>
                      snapshot?.project && openGit(snapshot.project, 'worktrees')
                    }
                    onRefreshWorktree={async () => {
                      if (!snapshot) return;
                      await cache.revalidateSession(snapshot.session.id);
                      void cache.invalidateBootstrap();
                    }}
                    onOpenOriginMessage={nav.openMessage}
                    onOpenDetails={() => openDrawer('details')}
                    onOpenTrace={nav.openTrace}
                    renderAgentConversation={renderAgentConversation}
                  />
                </WorkspacePluginChrome>
              </main>
            }
          />
          <WorkspaceOverlays
            switcherOpen={switcherOpen}
            onSwitcherOpenChange={setSwitcherOpen}
            projectsOpen={projectsOpen}
            onProjectsOpenChange={setProjectsOpen}
            drawer={drawer}
            drawerTrigger={drawerTrigger}
            onCloseDrawer={() => dispatch(actions.setDrawer(undefined))}
            sessions={ready.data?.sessions ?? []}
            projects={ready.data?.projects ?? []}
            currentSessionId={sessionId}
            bootstrapLoading={ready.isPending}
            bootstrapFailed={ready.isError}
            onRetryBootstrap={() => void ready.refetch()}
            onSelectShortcutSession={openShortcutSession}
            sideProps={sideProps}
            snapshot={snapshot}
            sessionError={session.error}
            sessionFailed={session.isError}
            onRetrySession={() => void session.refetch()}
            loading={loading}
            onOpenProjectDraft={nav.openDraft}
            onOpenGit={openGit}
            isGitEnabledForProject={gitEnabledForProject}
            onOpenSession={nav.openSession}
            {...sessionManagement}
            notice={notice}
          />
        </div>
      </WorkspaceAreaShell>
    </WorkbenchHostFrame>
  );
}
