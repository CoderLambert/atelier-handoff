/**
 * @file 编排工作区外壳、布局面板与功能视图组合。
 * @implementation 组合导航、查询缓存、表驱动工作区面板与统一快捷键宿主，将会话头部、快捷入口和弹窗抽屉委托给独立子模块。
 * @updated 2026-12-17T22:30:00+08:00
 */
import { channelAssistantProjectId } from '@shared/channels/channels';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { FileDiff, FolderOpen } from 'lucide-react';
import type { Run } from '@shared/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import type { QuoteGitCode } from '@features/git';
import { ShortcutHost } from '@features/shortcuts';
import { translateError, useUiTranslation } from '@/i18n';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { useUpgradeSessionAgent } from '@/use-query/sessions/use-upgrade-session-agent';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { useWorkspaceEvents } from '@/use-query/workspace/use-workspace-events';
import {
  appendFileQuote,
  defaultNewSessionDraft,
  lastSession,
  newSessionDraftId,
  standaloneDraftKey,
} from '../drafts';
import { PanelHost } from '../panels/panel-host';
import { WorkspaceRightPanel } from '../panels/workspace-right-panel';
import { panels } from '../panels/registry';
import { useWorkspacePanel } from '../panels/use-workspace-panel';
import { WorkspacePluginChrome, useTrustedHostPluginSync, useWorkbenchPlugins } from '../plugins';
import { useWorkbenchPluginBridge } from './use-workbench-plugin-bridge';
import { Sidebar } from '../sidebar/sidebar';
import { actions, useAppDispatch, useWorkspace } from '../store';
import { useSessionManagement } from '../session/use-management';
import { WorkspaceSessionTabs } from './session-tabs';
import { useWorkspaceLayoutSync } from './use-layout-sync';
import { useWorkspaceNavigation } from './use-navigation';
import {
  resolveWorkspaceActiveProjectId,
  usePluginFallbackGuard,
} from './use-plugin-fallback-guard';
import { QuickActionLauncher } from '../quick-actions/quick-action-launcher';
import { useWorkspaceShortcuts } from './use-shortcuts';
import { useSoftCollapse } from './use-soft-collapse';
import { WorkspaceAreaShell } from './activity-rail';
import { WorkspaceOverlays } from './overlays';
import { WorkspacePanels, useWorkspaceViewport } from './panels';
import { WorkspaceSessionHeader } from './session-header';
import { composerSession } from './state';
import { WorkspaceToolbar } from './toolbar';

const NewSessionChat = lazy(() => import('../session/new-chat'));
const SessionChat = lazy(() => import('../session/chat'));
const ExtensionsPage = lazy(() => import('@features/extensions'));
const AgentsPage = lazy(() => import('@features/agents'));
const SchedulesPage = lazy(() => import('@features/schedules'));

const RunTrace = lazy(() =>
  import('@features/inspector').then(({ RunTrace }) => ({ default: RunTrace })),
);
const Collections = lazy(() =>
  import('@features/inspector').then(({ Collections }) => ({ default: Collections })),
);
const Settings = lazy(() =>
  import('@features/inspector').then(({ SettingsPage }) => ({ default: SettingsPage })),
);

const sectionNames = {
  runs: 'section.runs',
  artifacts: 'section.artifacts',
  extensions: 'section.extensions',
  agents: 'section.agents',
  schedules: 'section.schedules',
  settings: 'section.settings',
} as const;

const active = new Set(['queued', 'running', 'awaiting_permission', 'stopping']);

export default function Workspace() {
  const { t, locale } = useUiTranslation('workbench');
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
  const [notice, setNotice] = useState('');

  const openProjectsOnEmpty = useCallback(() => setProjectsOpen(true), []);
  const nav = useWorkspaceNavigation({
    ready: ready.data,
    onNoProjects: openProjectsOnEmpty,
  });
  const { pathname, sessionId, routePanel, trace, messageId, view, tab, section, canGoBack } = nav;
  const standaloneDraft = nav.draftProjectId === standaloneDraftKey;
  const draftProject = standaloneDraft
    ? undefined
    : ready.data?.projects.find(({ id }) => id === nav.draftProjectId);

  const session = useSessionSnapshot(sessionId);
  const snapshot = session.data;
  const selectedRun =
    snapshot?.runs.find((run) => run.id === trace) ??
    snapshot?.runs.find((run) => active.has(run.status)) ??
    snapshot?.runs.at(-1);
  const sessionProjectId = ready.data?.sessions.find((item) => item.id === sessionId)?.projectId;
  const activeProjectId = resolveWorkspaceActiveProjectId({
    snapshotProjectId: snapshot?.project?.id,
    draftProjectId: draftProject?.id,
    sessionProjectId,
    contextProjectId: nav.contextProjectId,
    fallbackProjectId: ready.data?.projects[0]?.id,
  });
  const project =
    snapshot?.project ??
    draftProject ??
    ready.data?.projects.find((item) => item.id === activeProjectId) ??
    ready.data?.projects[0];
  const previewProject = view === 'chat' ? project?.id : undefined;
  const desktop = Boolean(window.atelierDesktop);
  const nativeExecution = ready.data?.capabilities.nativeExecution === true;
  const workbenchPlugins = useWorkbenchPlugins({
    bootstrap: ready.data,
    activeProjectId,
  });
  const { isPluginEnabled } = workbenchPlugins;
  useTrustedHostPluginSync({
    preferences: workbenchPlugins.preferences,
    installed: workbenchPlugins.installed,
    isPluginEnabled,
    activeProjectId: activeProjectId ?? null,
    isStreamingRun: snapshot?.runs.some((r) => active.has(r.status)) ?? false,
  });

  const width = useWorkspaceViewport();
  const panel = useWorkspacePanel({
    sessionId,
    snapshot,
    width,
    projects: ready.data?.projects,
    currentProject: project,
    openView: nav.openView,
    terminalEnabled: isPluginEnabled('atelier.terminal'),
    isPluginEnabled,
    autoPreviewPlans:
      isPluginEnabled('atelier.plan') &&
      desktop &&
      ready.data?.capabilities.commands === true &&
      view === 'chat' &&
      tab === 'conversation' &&
      !drawer,
  });
  const { gitBoard, gitBusy, openGit, schedulePanel, openSchedule, openBrowser } = panel;
  const browserActive = panel.activePanel === 'browser';
  const terminalActive = panel.activePanel === 'terminal';

  const { layout, changeLayout, updateLayout } = useWorkspaceLayoutSync(setNotice);
  const showLeft = width >= 768;

  const upgradeAgent = useUpgradeSessionAgent();
  const focusGeneration = useRef(0);
  const drawerTrigger = useRef<HTMLElement | null>(null);
  const openBrowserRef = useRef(openBrowser);
  useLayoutEffect(() => {
    openBrowserRef.current = openBrowser;
  });

  const { mainRef, openSessionAction, sessionManagement } = useSessionManagement(nav);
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

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const showSessionError = useCallback(
    (error: unknown) => {
      setNotice(translateError(error, t('session.actionFailed')));
    },
    [t],
  );

  const openDrawer = useCallback(
    (next: 'navigation' | 'details') => {
      drawerTrigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dispatch(actions.setDrawer(next));
    },
    [dispatch],
  );

  const snapshotProjectId = snapshot?.project?.id;
  const handleOpenDesktopLink = useCallback(
    async (url: string, destination: 'internal' | 'external') => {
      const bridge = window.atelierDesktop;
      if (!bridge || !snapshotProjectId) throw new Error(t('browser.disabled'));
      const openInternally = destination === 'internal' && isPluginEnabled('atelier.browser');
      if (openInternally) openBrowserRef.current();
      await bridge.command(snapshotProjectId, openInternally ? 'open-tab' : 'open-external', url);
    },
    [isPluginEnabled, snapshotProjectId, t],
  );

  const canQuoteGit =
    view === 'chat' &&
    Boolean(gitBoard?.project && gitBoard.project.id === project?.id) &&
    (Boolean(draftProject) ||
      (snapshot?.session.id === sessionId && snapshot?.session.status === 'active'));

  const quoteGitCode: QuoteGitCode = (file, text) => {
    if (!canQuoteGit) return 'unavailable';
    const target = draftProject
      ? {
          id: `new:${newSessionDraftId(draftProject.id)}`,
          draft: defaultNewSessionDraft(nativeExecution),
        }
      : snapshot?.session;
    if (!target) return 'unavailable';
    const result = appendFileQuote(target.id, target.draft, file, text);
    if (result === 'added' || result === 'duplicate') {
      if (tab !== 'conversation') nav.selectTab('conversation');
      if (panel.canDock && panel.fullWindow) panel.dockRight();
      if (panel.canDock && tab === 'conversation') {
        dispatch(actions.requestComposerFocus({ sessionId: target.id }));
      }
    }
    return result;
  };

  const inputTarget = snapshot?.session ?? composerSession(ready.data, sessionId, lastSession());
  const inputSubmitting = useWorkspace((state) =>
    Boolean(!draftProject && inputTarget && state.workspace.submitting[inputTarget.id]),
  );

  async function focusComposer() {
    if (draftProject && !gitBusy) {
      if (panel.fullWindow) panel.collapseRight(false);
      dispatch(
        actions.requestComposerFocus({ sessionId: `new:${newSessionDraftId(draftProject.id)}` }),
      );
      return;
    }
    if (
      !inputTarget ||
      inputTarget.status === 'archived' ||
      inputTarget.creatingFork ||
      inputSubmitting ||
      gitBusy
    )
      return;
    const targetId = inputTarget.id;
    const generation = ++focusGeneration.current;
    dispatch(actions.setDrawer(undefined));
    if (panel.fullWindow) panel.collapseRight(false);
    if (targetId !== sessionId || tab !== 'conversation' || messageId || view !== 'chat') {
      await nav.navigateToConversation(targetId);
    }
    if (
      focusGeneration.current === generation &&
      nav.currentContentPath(targetId) === `/sessions/${targetId}`
    ) {
      dispatch(actions.requestComposerFocus({ sessionId: targetId }));
    }
  }

  function openShortcutSession(id: string) {
    if (gitBusy) return;
    focusGeneration.current++;
    dispatch(actions.clearComposerFocus());
    if (panel.fullWindow) panel.collapseRight(false);
    nav.openSession(id);
  }

  const sideProps = {
    project,
    current: sessionId,
    view,
    projects: ready.data?.projects,
    onSessionAction: openSessionAction,
    onNewProject: (id: string) => void nav.openDraft(id).catch(showSessionError),
    onNewStandalone: () => void nav.openDraft(standaloneDraftKey).catch(showSessionError),
    sessions: ready.data?.sessions,
    sessionsFailed: ready.isError,
    onRetrySessions: () => void ready.refetch(),
    onSession: nav.openSession,
    onNew: () =>
      project?.available && ready.data?.projects.some(({ id }) => id === project.id)
        ? void nav.openDraft(project.id).catch(showSessionError)
        : setProjectsOpen(true),
    onProjects: () => {
      dispatch(actions.setDrawer(undefined));
      setProjectsOpen(true);
    },
  };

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

  const browserPanel =
    previewProject && isPluginEnabled('atelier.browser') ? (
      <PanelHost
        definition={panels.browser}
        view={{
          instance: {
            instanceId: `browser:${previewProject}`,
            panelId: 'atelier.browser',
            target: { scope: 'project', projectId: previewProject },
          },
          visible: browserActive,
          collapsed: panel.rightCollapsed,
          ...panelActions,
          desktop,
        }}
      />
    ) : null;

  const terminalPanel =
    sessionId && project && isPluginEnabled('atelier.terminal') ? (
      <PanelHost
        definition={panels.terminal}
        view={{
          instance: {
            instanceId: `terminal:${sessionId}`,
            panelId: 'atelier.terminal',
            target: { scope: 'session', projectId: project.id, sessionId },
          },
          visible: terminalActive,
          ...panelActions,
          expectedWorkspaceId: panel.expectedWorkspaceId,
          canCreate: panel.terminalCanCreate,
          archived: snapshot?.session.status === 'archived',
          launch: panel.terminalLaunch,
        }}
      />
    ) : null;

  const sideChatAvailable = Boolean(
    isPluginEnabled('atelier.side-chat') &&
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
    gitBusy,
    terminalLoading: panel.terminalLoading,
    canFocusComposer:
      Boolean(draftProject || (inputTarget?.status === 'active' && !inputTarget.creatingFork)) &&
      !inputSubmitting &&
      !gitBusy,
    toggleLeft,
    closeDrawer: () => dispatch(actions.setDrawer(undefined)),
    openDrawer,
    toggleRight: panel.toggleRight,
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

  const handleToggleRailRightPanel = useCallback(
    (panelId: string, mode: 'toggle' | 'open' = 'toggle') => {
      if (panelId === 'atelier.git') {
        if (mode === 'toggle' && gitBoard) panel.toggleRight();
        else panel.showGit(project, ready.data?.projects);
        return;
      }
      if (panelId === 'atelier.terminal') {
        if (mode === 'open') panel.openTerminal();
        else panel.toggleTerminal();
        return;
      }
      if (panelId === 'atelier.browser') {
        if (mode === 'open') openBrowser();
        else panel.toggleBrowser();
        return;
      }
      if (
        panelId === 'atelier.side-chat' ||
        panelId === 'atelier.schedule' ||
        panelId === 'atelier.plan'
      ) {
        panel.openPanel(panelId, {
          fallbackProject: project,
          projects: ready.data?.projects,
        });
        return;
      }
      if (workbenchPlugins.installed.some((item) => item.id === panelId)) {
        if (mode === 'open') panel.openExternalPlugin(panelId);
        else panel.toggleExternalPlugin(panelId);
      }
    },
    [gitBoard, openBrowser, panel, project, ready.data?.projects, workbenchPlugins.installed],
  );

  useWorkbenchPluginBridge({
    sessionId, activeProjectId, snapshotSession: snapshot?.session, nativeExecution, gitBusy,
    plugins: workbenchPlugins.plugins,
    openPanel: (id, opts) => panel.openPanel(id, { ...opts, fallbackProject: project, projects: ready.data?.projects }),
    openBrowserUrl: desktop ? handleOpenDesktopLink : undefined,
  });

  return (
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
      resolvedPlugins={workbenchPlugins.plugins}
      isTicketsEnabled={isPluginEnabled('atelier.tickets')}
      isGitEnabledForProject={(projectId) => isPluginEnabled('atelier.git', projectId)}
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
              isGitEnabledForProject={(projectId) => isPluginEnabled('atelier.git', projectId)}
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
              <WorkspaceToolbar
                projectName={project?.name}
                projectPath={project?.path}
                sessionContext={view === 'chat' && sessionId ? snapshot : undefined}
                openGit={openGit}
                onOpenProjects={sideProps.onProjects}
                sessionNavigation={
                  view === 'chat' && sessionId ? (
                    <WorkspaceSessionTabs
                      sessionContentId={sessionContentId}
                      tab={tab}
                      toolCount={snapshot?.tools.length ?? 0}
                      artifactCount={snapshot?.artifacts.length ?? 0}
                      numberFormat={numberFormat}
                      onSelectTab={nav.selectTab}
                    />
                  ) : undefined
                }
                title={
                  view === 'chat' ? sessionTitle || t('tab.newSession') : t(sectionNames[view])
                }
                connected={connected}
                canGoBack={canGoBack}
                quickActions={
                  <QuickActionLauncher
                    open={panel.quickActionsOpen}
                    onOpenChange={panel.setQuickActionsOpen}
                    context={{
                      hasSession: Boolean(sessionId),
                      hasSnapshot: Boolean(snapshot),
                      projectAvailable: Boolean(project?.available),
                      gitBusy,
                      terminalLoading: panel.terminalLoading,
                    }}
                    sessionId={sessionId}
                    currentProjectId={project?.id}
                    projects={ready.data?.projects ?? []}
                    isPluginEnabled={isPluginEnabled}
                    handlers={{
                      openView: nav.openView,
                      openPanel: (panelId, opts) =>
                        panel.openPanel(panelId, {
                          tab: opts?.tab,
                          fallbackProject: project,
                          projects: ready.data?.projects,
                          forceProject: opts?.preferCurrentProject ? project : undefined,
                          skipAutoLaunch: opts?.skipAutoLaunch,
                        }),
                    }}
                  />
                }
                gitBusy={gitBusy}
                gitEnabled={isPluginEnabled('atelier.git')}
                onBack={nav.goBack}
                onForward={nav.goForward}
                onOpenNavigation={view === 'chat' ? () => openDrawer('navigation') : undefined}
                leftDrawer={showLeft && view === 'chat' ? leftDrawer : undefined}
              />
              <WorkspacePluginChrome projectId={activeProjectId ?? null}>
              <div className="react-center">
                {ready.isError ? (
                  <div className="px-5 py-4" role="alert">
                    <p>{translateError(ready.error, t('connection.failed'))}</p>
                    <Button variant="secondary" onClick={() => void ready.refetch()}>
                      {t('retry')}
                    </Button>
                  </div>
                ) : null}
                <Suspense fallback={loading}>
                  {view === 'settings' && (
                    <Settings
                      section={section}
                      onSectionChange={nav.openSettingsSection}
                      onBack={() => nav.openView('chat')}
                      layout={{
                        layout,
                        pending: updateLayout.isPending,
                        error: updateLayout.error?.message,
                        onApply: changeLayout,
                      }}
                    />
                  )}
                  {view === 'agents' ? (
                    <div className="react-collections">
                      <AgentsPage
                        projects={ready.data?.projects ?? []}
                        projectId={project?.id}
                        onOpenSession={(id) => nav.openSession(id)}
                      />
                    </div>
                  ) : null}
                  {view === 'schedules' && isPluginEnabled('atelier.schedules') && (
                    <div className="react-collections">
                      <SchedulesPage
                        projects={ready.data?.projects ?? []}
                        sessions={ready.data?.sessions ?? []}
                        projectId={project?.id}
                        onOpenSession={nav.openSession}
                      />
                    </div>
                  )}
                  {view === 'extensions' ? (
                    <div className="react-collections">
                      <ExtensionsPage
                        projects={ready.data?.projects ?? []}
                        projectId={project?.id}
                        onStartSkill={nav.startSkillDraft}
                      />
                    </div>
                  ) : null}
                  {view === 'runs' || view === 'artifacts' ? (
                    <div className="react-collections">
                      <Collections
                        view={view}
                        projects={ready.data?.projects ?? []}
                        onOpenRun={(run) => nav.openSession(run.sessionId, run.id)}
                      />
                    </div>
                  ) : null}
                  {view === 'chat' ? (
                    <section
                      className="conversation-screen"
                      aria-label={t('session.workspace')}
                      data-has-session={Boolean(sessionId || draftProject || standaloneDraft)}
                    >
                      {sessionId && snapshot ? (
                        <WorkspaceSessionHeader
                          snapshot={snapshot}
                          sessions={ready.data?.sessions ?? []}
                          upgradePending={upgradeAgent.isPending}
                          onUpgradeAgent={(targetSessionId, revisionId) =>
                            upgradeAgent.mutate(
                              { sessionId: targetSessionId, revisionId },
                              { onError: showSessionError },
                            )
                          }
                          onOpenAgents={() => nav.openView('agents')}
                          onShowWorktree={
                            isPluginEnabled('atelier.git') && snapshot.project
                              ? () => snapshot.project && openGit(snapshot.project, 'worktrees')
                              : undefined
                          }
                          onRefreshWorktree={async () => {
                            await cache.revalidateSession(snapshot.session.id);
                            void cache.invalidateBootstrap();
                          }}
                          onOpenOriginMessage={nav.openMessage}
                        />
                      ) : null}
                      <div
                        className="react-conversation-body"
                        id={sessionId ? `${sessionContentId}-panel` : undefined}
                        role={sessionId ? 'tabpanel' : undefined}
                        aria-labelledby={sessionId ? `${sessionContentId}-${tab}` : undefined}
                      >
                        {sessionId && tab === 'trace' ? (
                          <div className="flex shrink-0 items-center py-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="session-changes-button"
                              data-pending={pendingPermissions > 0 || undefined}
                              aria-label={t('changes.title')}
                              aria-description={pendingPermissions ? changesLabel : undefined}
                              aria-haspopup="dialog"
                              onClick={() => openDrawer('details')}
                            >
                              <FileDiff data-icon="inline-start" aria-hidden="true" />
                              {changesLabel}
                            </Button>
                          </div>
                        ) : null}
                        <Suspense fallback={loading}>
                          {snapshot && tab === 'conversation' ? (
                            <SessionChat
                              key={snapshot.session.id}
                              snapshot={snapshot}
                              defaultModel={ready.data?.config.model ?? ''}
                              nativeExecution={nativeExecution}
                              planCapability={
                                isPluginEnabled('atelier.plan') &&
                                desktop &&
                                ready.data?.capabilities.commands === true
                              }
                              onOpenLink={desktop ? handleOpenDesktopLink : undefined}
                              focusMessageId={messageId}
                              onSent={cache.revalidateSession}
                              onError={setNotice}
                              sideChatToggle={
                                sideChatAvailable
                                  ? {
                                      pressed:
                                        panel.activePanel === 'side-chat' && !panel.rightCollapsed,
                                      triggerRef: panel.sideChatTrigger,
                                      disabled: gitBusy,
                                      onToggle: panel.toggleSideChat,
                                    }
                                  : undefined
                              }
                              onStartSideChat={
                                sideChatAvailable &&
                                snapshot.session.status === 'active' &&
                                !gitBusy
                                  ? panel.openSideChatFromMessage
                                  : undefined
                              }
                              onOpenPlan={
                                isPluginEnabled('atelier.plan') && !gitBusy
                                  ? panel.openPlan
                                  : undefined
                              }
                              onTrace={nav.openTrace}
                              onOpenSchedule={
                                isPluginEnabled('atelier.schedules')
                                  ? (taskId) =>
                                      snapshot.project && openSchedule(snapshot.project.id, taskId)
                                  : undefined
                              }
                              onOpenSession={nav.openSession}
                              onOpenVoiceSettings={() => nav.openSettingsSection('voice')}
                              getLocationPath={nav.getCurrentPath}
                            />
                          ) : null}
                          {snapshot && tab === 'trace' ? (
                            <div className="react-scroll-view">
                              <RunTrace
                                snapshot={snapshot}
                                runId={selectedRun?.id}
                                onSelect={nav.openTrace}
                              />
                            </div>
                          ) : null}
                          {snapshot && tab === 'artifacts' ? (
                            <div className="react-scroll-view">
                              <Collections
                                view="artifacts"
                                projects={snapshot.project ? [snapshot.project] : []}
                                sessionId={snapshot.session.id}
                                onOpenRun={(run: Run) => nav.openSession(run.sessionId, run.id)}
                              />
                            </div>
                          ) : null}
                          {draftProject || standaloneDraft ? (
                            <NewSessionChat
                              key={standaloneDraft ? standaloneDraftKey : draftProject?.id}
                              project={standaloneDraft ? null : (draftProject ?? null)}
                              defaultModel={ready.data?.config.model ?? ''}
                              nativeExecution={nativeExecution}
                              onSent={nav.replaceDraft}
                              onError={setNotice}
                              onBindProject={sideProps.onProjects}
                            />
                          ) : null}
                          {!snapshot && !draftProject && !standaloneDraft ? (
                            session.isError ? (
                              <div role="alert" className="empty-text">
                                <p>{translateError(session.error, t('session.loadFailed'))}</p>
                                <Button variant="secondary" onClick={() => void session.refetch()}>
                                  {t('retry')}
                                </Button>
                              </div>
                            ) : sessionId || ready.isPending ? (
                              loading
                            ) : (
                              <div className="workspace-welcome">
                                <span className="workspace-welcome-icon" aria-hidden="true">
                                  <FolderOpen />
                                </span>
                                <h1>{t('home.title')}</h1>
                                <p>{t('home.description')}</p>
                                <Button onClick={sideProps.onProjects}>
                                  {t('home.bindProject')}
                                </Button>
                              </div>
                            )
                          ) : null}
                        </Suspense>
                      </div>
                    </section>
                  ) : null}
                </Suspense>
              </div>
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
          isGitEnabledForProject={(projectId) => isPluginEnabled('atelier.git', projectId)}
          onOpenSession={nav.openSession}
          {...sessionManagement}
          notice={notice}
        />
      </div>
    </WorkspaceAreaShell>
  );
}
