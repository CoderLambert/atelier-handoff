/**
 * @file 提供桌面浏览器控件与网页显示区域。
 * @implementation 以两行组织标签、下载、布局与导航操作；结合项目授权和人工控制同步原生网页视图，并将槽位观测与状态推导拆出到独立模块。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useActiveBranchWaveSummary } from '@/use-query/branch-orchestration/use-branch-orchestration';
import { useDesktopBrowserAccess } from '@/use-query/browser/use-desktop-browser-access';
import { useUpdateDesktopBrowserAccess } from '@/use-query/browser/use-update-desktop-browser-access';
import { ArrowLeft, ArrowRight, Bot, Globe, Home, Plus, RotateCw, X } from 'lucide-react';
import { BrowserDownloads } from './downloads';
import { CloudSessionLauncherDialog } from './cloud-session-launcher-dialog';
import { BranchWaveDialog, type BranchWaveFocusTarget } from '@features/branch-orchestration';
import { DesktopBrowserLiveGrid } from './desktop-browser-live-grid';
import { DesktopBrowserSettingsDialog } from './desktop-browser-settings-dialog';
import { SegmentedRadioGroup } from './segmented-radio-group';
import { readBrowserHomeUrl } from './home-url';
import { deriveDesktopBrowserStatus } from './desktop-browser-status';
import {
  useDesktopBrowser,
  useDesktopBrowserGridLayout,
  useDesktopBrowserPanelActions,
} from './use-desktop-browser';
export { useDesktopBrowser };
import { useNativeBrowserSlot } from './use-native-browser-slot';
import {
  resolveDesktopBrowserInput,
  type DesktopBrowserAction as BrowserAction,
  type DesktopBrowserState as DesktopState,
} from '@shared/desktop/browser';
import { Input } from '@components/ui/input';
import { AppTooltip } from '@components/ui/tooltip';

export function DesktopBrowser({
  projectId,
  state,
  panelActions,
}: {
  projectId: string;
  state?: DesktopState;
  panelActions: ReactNode;
}) {
  const { t } = useUiTranslation('browser');
  const slot = useRef<HTMLDivElement>(null);
  const selectedTab = useRef<HTMLButtonElement>(null);
  const newTab = useRef<HTMLButtonElement>(null);
  const shouldFocusTabAfterClose = useRef(false);
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [homeUrl, setHomeUrl] = useState<string>(() => readBrowserHomeUrl());
  const [cloudLaunchStatus, setCloudLaunchStatus] = useState<string | null>(null);

  const [waveDialogOpen, setWaveDialogOpen] = useState(false);
  const [waveFocusTarget, setWaveFocusTarget] = useState<BranchWaveFocusTarget | null>(null);
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [pending, setPending] = useState<BrowserAction | null>(null);
  const bridge = window.atelierDesktop;
  const access = useDesktopBrowserAccess(projectId);
  const activeWaveSummary = useActiveBranchWaveSummary(projectId, Boolean(bridge && projectId));
  const tasksByTabId = activeWaveSummary.data?.tasksByTabId ?? {};
  const waveAttentionCount = activeWaveSummary.data?.unacknowledgedEventCount ?? 0;
  const updateAccess = useUpdateDesktopBrowserAccess();
  const accessError = updateAccess.variables?.projectId === projectId ? updateAccess.error : null;
  const agentEnabled = access.data?.enabled === true;
  const agentAvailable = access.data?.available === true && !access.isError;
  const tabs = state?.tabs ?? [];
  const activeTab = tabs.find((tab) => tab.id === state?.activeTabId);
  const { effectiveGridLayout, gridPresentation, setGridLayout, clearMaximized, toggleMaximize } =
    useDesktopBrowserGridLayout(projectId, tabs, activeTab?.id);
  const liveGridTabs = gridPresentation.liveGridTabs;
  const activeMaximizedTabId = gridPresentation.maximizedTabId;
  const agentTab = state?.tabs.find((tab) => tab.id === state.agentTabId);
  const differentAgentTab = Boolean(agentTab && agentTab.id !== state?.activeTabId);
  const transferring = Boolean(state?.transferring) || pending === 'take' || pending === 'release';
  const disabled = !state || Boolean(pending) || transferring;
  const address = activeTab ? (addresses[activeTab.id] ?? state?.url ?? '') : '';
  const accessFailure = access.error || accessError;
  const statusError = error
    ? translateError(error.cause, t('errors.operationFailed'))
    : accessFailure
      ? translateError(accessFailure, t('errors.accessFailed'))
      : '';
  const derivedStatus = deriveDesktopBrowserStatus({
    state,
    hasError: Boolean(statusError),
    transferring,
    accessPending: access.isPending,
    agentAvailable,
    agentEnabled,
    hasAgentTab: Boolean(agentTab),
    differentAgentTab,
  });
  const status = cloudLaunchStatus ?? (derivedStatus.key ? t(derivedStatus.key) : statusError);
  const statusTone = derivedStatus.tone;
  const showAgentTarget = derivedStatus.showAgentTarget && Boolean(agentTab);

  useEffect(() => {
    setWaveDialogOpen(false);
    setWaveFocusTarget(null);
  }, [projectId]);

  useEffect(() => {
    selectedTab.current
      ?.closest('.desktop-browser-tab')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (shouldFocusTabAfterClose.current) {
      shouldFocusTabAfterClose.current = false;
      requestAnimationFrame(() => (selectedTab.current ?? newTab.current)?.focus());
    }
  }, [state?.activeTabId, state?.tabs]);

  useNativeBrowserSlot(slot, projectId, bridge);
  const { run: runBrowserAction } = useDesktopBrowserPanelActions({
    projectId,
    hasBridge: Boolean(bridge),
    hasState: Boolean(state),
    pending: Boolean(pending),
    transferring,
    canReload: Boolean(state?.control && activeTab),
    onNewTab: () => void command('open-tab', homeUrl),
    onReload: () => void command('reload'),
  });

  async function command(action: BrowserAction, value?: string) {
    if (!bridge || disabled) return;
    const tabId = activeTab?.id;
    setError(null);
    setPending(action);
    try {
      await bridge.command(projectId, action, value);
      if ((action === 'navigate' && tabId) || (action === 'close-tab' && value)) {
        const draftId = action === 'close-tab' ? value : tabId;
        setAddresses((current) => {
          const next = { ...current };
          if (draftId) delete next[draftId];
          return next;
        });
      }
      if (action === 'close-tab') {
        if (value && activeMaximizedTabId === value) clearMaximized();
        shouldFocusTabAfterClose.current = true;
        requestAnimationFrame(() => (selectedTab.current ?? newTab.current)?.focus());
      }
    } catch (cause) {
      setError({ cause });
    } finally {
      setPending(null);
    }
  }

  return (
    <section
      className="desktop-browser"
      aria-label={t('desktop.label')}
      aria-busy={Boolean(transferring)}
    >
      <div className="desktop-browser-tabbar">
        <div className="desktop-browser-tabs" role="group" aria-label={t('tabs.label')}>
          {state?.tabs.map((tab) => {
            const active = tab.id === state.activeTabId;
            const label = tab.title || tab.url || t('tabs.untitled');
            const agent = tab.id === state.agentTabId;
            return (
              <div className="desktop-browser-tab" key={tab.id} data-active={active}>
                <AppTooltip content={[label, tab.url].filter(Boolean).join('\n')}>
                  <Button
                    ref={active ? selectedTab : undefined}
                    type="button"
                    size="xs"
                    variant={active ? 'secondary' : 'ghost'}
                    className="desktop-browser-tab-select"
                    aria-label={agent ? t('tabs.agentLabel', { label }) : label}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => {
                      if (!active) void command('select-tab', tab.id);
                    }}
                  >
                    {agent ? (
                      <Bot data-icon="inline-start" aria-hidden="true" />
                    ) : (
                      <Globe data-icon="inline-start" aria-hidden="true" />
                    )}
                    <span className="desktop-browser-tab-title">{label}</span>
                  </Button>
                </AppTooltip>
                <AppTooltip content={t('tabs.close', { label })}>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="desktop-browser-icon"
                    aria-label={t('tabs.close', { label })}
                    disabled={disabled || state.busy}
                    onClick={() => void command('close-tab', tab.id)}
                  >
                    <X data-icon="inline-start" aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </div>
            );
          })}
        </div>
        <AppTooltip content={t('tabs.new')}>
          <Button
            ref={newTab}
            type="button"
            size="icon-xs"
            variant="ghost"
            className="desktop-browser-icon"
            aria-label={t('tabs.new')}
            disabled={disabled}
            onClick={() => runBrowserAction('new-tab')}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
          </Button>
        </AppTooltip>
        {bridge ? (
          <>
            <CloudSessionLauncherDialog
              key={`cloud-${projectId}-${homeUrl}`}
              projectId={projectId}
              state={state}
              bridge={bridge}
              defaultEntryUrl={homeUrl}
              onStatusChange={setCloudLaunchStatus}
            />
            <BranchWaveDialog
              key={`waves-${projectId}`}
              projectId={projectId}
              state={state}
              bridge={bridge}
              onStatusChange={setCloudLaunchStatus}
              open={waveDialogOpen}
              onOpenChange={(nextOpen) => {
                setWaveDialogOpen(nextOpen);
                if (!nextOpen) setWaveFocusTarget(null);
              }}
              focusTarget={waveFocusTarget}
              onFocusTargetHandled={() => setWaveFocusTarget(null)}
              attentionCount={waveAttentionCount}
            />
            <BrowserDownloads key={projectId} projectId={projectId} state={state} bridge={bridge} />
          </>
        ) : null}
        <DesktopBrowserSettingsDialog
          projectId={projectId}
          homeUrl={homeUrl}
          onHomeUrlChange={setHomeUrl}
          access={access}
          updateAccess={updateAccess}
        />
        <span className="desktop-browser-divider" aria-hidden="true" />
        {panelActions}
      </div>
      <form
        className="desktop-browser-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          const destination = resolveDesktopBrowserInput(address);
          if (!disabled && activeTab && destination) void command('navigate', destination);
        }}
      >
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label={t('navigation.back')}
          disabled={!state?.control || disabled || !activeTab}
          onClick={() => void command('back')}
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label={t('navigation.forward')}
          disabled={!state?.control || disabled || !activeTab}
          onClick={() => void command('forward')}
        >
          <ArrowRight data-icon="inline-start" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label={t('navigation.reload')}
          disabled={!state?.control || disabled || !activeTab}
          onClick={() => runBrowserAction('reload')}
        >
          <RotateCw data-icon="inline-start" aria-hidden="true" />
        </Button>
        <AppTooltip content={t('navigation.home')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="desktop-browser-icon"
            aria-label={t('navigation.home')}
            disabled={disabled || !activeTab}
            onClick={() => void command('navigate', homeUrl)}
          >
            <Home data-icon="inline-start" aria-hidden="true" />
          </Button>
        </AppTooltip>
        <Input
          aria-label={t('navigation.address')}
          title={address || undefined}
          placeholder={t('navigation.placeholder')}
          value={address}
          disabled={disabled || !activeTab}
          onChange={(event) => {
            if (activeTab) {
              const value = event.target.value;
              setAddresses((current) => ({ ...current, [activeTab.id]: value }));
            }
          }}
        />
        {tabs.length >= 2 ? (
          <div className="desktop-browser-grid-switch">
            <SegmentedRadioGroup
              ariaLabel={t('desktop.layoutMode')}
              size="sm"
              value={effectiveGridLayout}
              onChange={setGridLayout}
              options={[
                { value: '1x1', label: t('desktop.layoutSingle') },
                { value: '2x1', label: t('desktop.layoutSplit') },
                { value: '2x2', label: t('desktop.layoutQuad') },
                { value: 'all', label: t('desktop.layoutAll') },
              ]}
            />
          </div>
        ) : null}
        <AppTooltip content={t(state?.control ? 'control.releaseHint' : 'control.takeHint')}>
          <Button
            type="button"
            size="xs"
            variant={state?.control ? 'default' : 'outline'}
            className="desktop-browser-control"
            aria-label={
              state?.control
                ? t(differentAgentTab ? 'control.releaseTab' : 'control.release')
                : t('control.take')
            }
            disabled={disabled || (state?.control && state.busy)}
            onClick={() => void command(state?.control ? 'release' : 'take')}
          >
            {transferring
              ? t('control.transferring')
              : state?.control
                ? t('control.return')
                : t('control.take')}
          </Button>
        </AppTooltip>
      </form>
      <AppTooltip content={status}>
        <div
          className="desktop-browser-status"
          data-tone={statusTone}
          role={statusError ? 'alert' : 'status'}
        >
          {statusTone === 'busy' ? (
            <span className="desktop-browser-status-dot" aria-hidden="true" />
          ) : null}
          {showAgentTarget && agentTab ? (
            <AppTooltip
              content={t('tabs.agentTitle', {
                label: agentTab.title || agentTab.url || t('tabs.untitled'),
              })}
            >
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={t('tabs.showAgent')}
                disabled={disabled}
                onClick={() => void command('select-tab', agentTab.id)}
              >
                <Bot data-icon="inline-start" aria-hidden="true" />
                <span className="truncate">{status}</span>
              </Button>
            </AppTooltip>
          ) : (
            <span className="truncate">{status}</span>
          )}
        </div>
      </AppTooltip>
      <DesktopBrowserLiveGrid
        projectId={projectId}
        slotRef={slot}
        effectiveGridLayout={effectiveGridLayout}
        gridCols={gridPresentation.cols}
        gridRows={gridPresentation.rows}
        ariaLabel={state?.title || t('desktop.pageArea')}
        liveGridTabs={liveGridTabs}
        activeTabId={activeTab?.id}
        agentTabId={agentTab?.id}
        maximizedTabId={activeMaximizedTabId}
        tasksByTabId={tasksByTabId}
        disabled={disabled}
        busy={Boolean(state?.busy)}
        transferring={transferring}
        onSelectTab={(tabId) => void command('select-tab', tabId)}
        onOpenTaskCard={(task) => {
          setWaveFocusTarget({ waveId: task.waveId, taskId: task.taskId });
          setWaveDialogOpen(true);
        }}
        onToggleControl={(tab, controlled) => void command(controlled ? 'release' : 'take', tab.id)}
        onToggleMaximize={(tabId) => {
          if (toggleMaximize(tabId) && activeTab?.id !== tabId) {
            void command('select-tab', tabId);
          }
        }}
        onCloseTab={(tab) => {
          if (activeMaximizedTabId === tab.id) clearMaximized();
          void command('close-tab', tab.id);
        }}
      />
    </section>
  );
}
