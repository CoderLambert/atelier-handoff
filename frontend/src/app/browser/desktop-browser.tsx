/**
 * @file 提供桌面浏览器控件与网页显示区域。
 * @implementation 以两行组织标签、下载、布局与导航操作；结合项目授权和人工控制同步原生网页视图，并将槽位观测与状态推导拆出到独立模块。
 * @updated 2026-12-23T06:02:00-08:00
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import {
  useActiveBranchWaveSummary,
  usePollWaveCloudTasks,
} from '@/use-query/browser/use-branch-orchestration';
import { useDesktopBrowserAccess } from '@/use-query/browser/use-desktop-browser-access';
import { useUpdateDesktopBrowserAccess } from '@/use-query/browser/use-update-desktop-browser-access';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ExternalLink,
  GitBranch,
  Globe,
  Home,
  Plus,
  RotateCw,
  X,
} from 'lucide-react';
import { BrowserDownloads } from './downloads';
import { CloudSessionLauncherDialog } from './cloud-session-launcher-dialog';
import { BranchWaveDialog, type BranchWaveFocusTarget } from './branch-wave-dialog';
import {
  readProjectGridLayout,
  resolveSlotControlBarModel,
  writeProjectGridLayout,
  type GridLayoutMode,
} from './multi-slot-control-bar';
import { DesktopBrowserSettingsDialog } from './desktop-browser-settings-dialog';
import { SegmentedRadioGroup } from './segmented-radio-group';
import { readBrowserHomeUrl } from './home-url';
import { deriveDesktopBrowserStatus } from './desktop-browser-status';
import { useDesktopBrowser, useDesktopBrowserPanelActions } from './use-desktop-browser';
export { useDesktopBrowser };
import { useNativeBrowserSlot } from './use-native-browser-slot';
import {
  resolveDesktopBrowserInput,
  selectLiveGridTabs,
  type DesktopBrowserAction as BrowserAction,
  type DesktopBrowserState as DesktopState,
} from '@shared/desktop/browser';
import { Input } from '@components/ui/input';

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
  const [gridLayoutsByProject, setGridLayoutsByProject] = useState<Record<string, GridLayoutMode>>(
    {},
  );
  const gridLayout = readProjectGridLayout(gridLayoutsByProject, projectId);
  const setGridLayout = (next: GridLayoutMode) => {
    setGridLayoutsByProject((current) => writeProjectGridLayout(current, projectId, next));
  };
  const [waveDialogOpen, setWaveDialogOpen] = useState(false);
  const [waveFocusTarget, setWaveFocusTarget] = useState<BranchWaveFocusTarget | null>(null);
  const [pollingTaskId, setPollingTaskId] = useState<string | null>(null);
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [pending, setPending] = useState<BrowserAction | null>(null);
  const bridge = window.atelierDesktop;
  const access = useDesktopBrowserAccess(projectId);
  const activeWaveSummary = useActiveBranchWaveSummary(projectId, Boolean(bridge && projectId));
  const pollWaveTasks = usePollWaveCloudTasks(projectId);
  const tasksByTabId = activeWaveSummary.data?.tasksByTabId ?? {};
  const waveAttentionCount = activeWaveSummary.data?.unacknowledgedEventCount ?? 0;
  const updateAccess = useUpdateDesktopBrowserAccess();
  const accessError = updateAccess.variables?.projectId === projectId ? updateAccess.error : null;
  const agentEnabled = access.data?.enabled === true;
  const agentAvailable = access.data?.available === true && !access.isError;
  const tabs = state?.tabs ?? [];
  const activeTab = tabs.find((tab) => tab.id === state?.activeTabId);
  const effectiveGridLayout = tabs.length < 2 ? '1x1' : gridLayout;
  const liveGridTabs =
    effectiveGridLayout === '1x1'
      ? []
      : selectLiveGridTabs(tabs, activeTab?.id, effectiveGridLayout === '2x1' ? 2 : 4);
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
                <Button
                  ref={active ? selectedTab : undefined}
                  type="button"
                  size="xs"
                  variant={active ? 'secondary' : 'ghost'}
                  className="desktop-browser-tab-select"
                  aria-label={agent ? t('tabs.agentLabel', { label }) : label}
                  aria-pressed={active}
                  title={[label, tab.url].filter(Boolean).join('\n')}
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
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="desktop-browser-icon"
                  aria-label={t('tabs.close', { label })}
                  title={t('tabs.close', { label })}
                  disabled={disabled || state.busy}
                  onClick={() => void command('close-tab', tab.id)}
                >
                  <X data-icon="inline-start" aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>
        <Button
          ref={newTab}
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label={t('tabs.new')}
          title={t('tabs.new')}
          disabled={disabled}
          onClick={() => runBrowserAction('new-tab')}
        >
          <Plus data-icon="inline-start" aria-hidden="true" />
        </Button>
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
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label={t('navigation.home')}
          title={t('navigation.home')}
          disabled={disabled || !activeTab}
          onClick={() => void command('navigate', homeUrl)}
        >
          <Home data-icon="inline-start" aria-hidden="true" />
        </Button>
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
              ]}
            />
          </div>
        ) : null}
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
          title={t(state?.control ? 'control.releaseHint' : 'control.takeHint')}
          disabled={disabled || (state?.control && state.busy)}
          onClick={() => void command(state?.control ? 'release' : 'take')}
        >
          {transferring
            ? t('control.transferring')
            : state?.control
              ? t('control.return')
              : t('control.take')}
        </Button>
      </form>
      <div
        className="desktop-browser-status"
        data-tone={statusTone}
        role={statusError ? 'alert' : 'status'}
        title={status}
      >
        {statusTone === 'busy' ? (
          <span className="desktop-browser-status-dot" aria-hidden="true" />
        ) : null}
        {showAgentTarget && agentTab ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('tabs.showAgent')}
            title={t('tabs.agentTitle', {
              label: agentTab.title || agentTab.url || t('tabs.untitled'),
            })}
            disabled={disabled}
            onClick={() => void command('select-tab', agentTab.id)}
          >
            <Bot data-icon="inline-start" aria-hidden="true" />
            <span className="truncate">{status}</span>
          </Button>
        ) : (
          <span className="truncate">{status}</span>
        )}
      </div>
      <div
        className="desktop-browser-slot"
        data-grid={effectiveGridLayout === '1x1' ? undefined : effectiveGridLayout}
        ref={slot}
        aria-label={state?.title || t('desktop.pageArea')}
      >
        {liveGridTabs.map((tab) => {
          const isActiveCell = tab.id === activeTab?.id;
          const isAgentCell = tab.id === agentTab?.id;
          const tabControlled = Boolean(tab.control);
          const boundTask = tasksByTabId[tab.id];
          const model = resolveSlotControlBarModel(tab, boundTask, t('tabs.untitled'));
          const isTaskPolling =
            model.kind === 'branch-task' &&
            pollingTaskId === model.task.taskId &&
            pollWaveTasks.isPending;
          return (
            <div
              key={tab.id}
              className="desktop-browser-live-cell"
              data-active={isActiveCell ? 'true' : undefined}
              data-attention={
                model.kind === 'branch-task' && model.needsAttention ? 'true' : undefined
              }
            >
              <div className="desktop-browser-live-cell-header">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="desktop-browser-live-cell-title"
                  aria-label={t('desktop.focusSlot', { title: model.primaryLabel })}
                  title={model.tooltip}
                  disabled={disabled}
                  onClick={() => void command('select-tab', tab.id)}
                >
                  {model.kind === 'branch-task' ? (
                    <GitBranch data-icon="inline-start" aria-hidden="true" />
                  ) : isAgentCell ? (
                    <Bot data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <Globe data-icon="inline-start" aria-hidden="true" />
                  )}
                  <span
                    className={
                      model.kind === 'branch-task'
                        ? 'desktop-browser-live-cell-branch truncate'
                        : 'truncate'
                    }
                  >
                    {model.primaryLabel}
                  </span>
                  {model.kind === 'branch-task' ? (
                    <span className="desktop-browser-live-cell-badge" data-tone={model.badgeTone}>
                      {t(model.badgeKey)}
                    </span>
                  ) : null}
                </Button>
                <div className="desktop-browser-live-cell-actions">
                  {model.kind === 'branch-task' ? (
                    <>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="desktop-browser-live-cell-icon"
                        aria-label={t('branchWaves.slot.refresh', {
                          branch: model.task.branchName,
                        })}
                        title={t('branchWaves.slot.refresh', {
                          branch: model.task.branchName,
                        })}
                        disabled={disabled || isTaskPolling}
                        onClick={() => {
                          setPollingTaskId(model.task.taskId);
                          pollWaveTasks.mutate(
                            {
                              waveId: model.task.waveId,
                              payload: {
                                taskIds: [model.task.taskId],
                                captureThumbnails: false,
                              },
                            },
                            {
                              onSettled: () => {
                                setPollingTaskId((current) =>
                                  current === model.task.taskId ? null : current,
                                );
                              },
                            },
                          );
                        }}
                      >
                        <RotateCw
                          className={isTaskPolling ? 'animate-spin' : undefined}
                          aria-hidden="true"
                        />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant={model.needsAttention ? 'secondary' : 'ghost'}
                        className="desktop-browser-live-cell-icon"
                        data-attention={model.needsAttention ? 'true' : undefined}
                        aria-label={t('branchWaves.slot.openCard', {
                          branch: model.task.branchName,
                        })}
                        title={t('branchWaves.slot.openCard', {
                          branch: model.task.branchName,
                        })}
                        onClick={() => {
                          setWaveFocusTarget({
                            waveId: model.task.waveId,
                            taskId: model.task.taskId,
                          });
                          setWaveDialogOpen(true);
                        }}
                      >
                        <ExternalLink aria-hidden="true" />
                      </Button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    variant={tabControlled ? 'default' : 'outline'}
                    className="desktop-browser-live-cell-control"
                    aria-label={t(
                      tabControlled ? 'desktop.releaseSlotControl' : 'desktop.takeSlotControl',
                      { title: model.primaryLabel },
                    )}
                    title={t(tabControlled ? 'control.releaseHint' : 'control.takeHint')}
                    disabled={disabled}
                    onClick={() => void command(tabControlled ? 'release' : 'take', tab.id)}
                  >
                    {transferring
                      ? t('control.transferring')
                      : tabControlled
                        ? t('control.return')
                        : t('control.take')}
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="desktop-browser-live-cell-icon"
                    aria-label={t('branchWaves.slot.closeTab', { title: model.primaryLabel })}
                    title={t('branchWaves.slot.closeTabHint')}
                    disabled={disabled || Boolean(state?.busy)}
                    onClick={() => void command('close-tab', tab.id)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className="desktop-browser-live-cell-body" data-live-slot-tab-id={tab.id} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
