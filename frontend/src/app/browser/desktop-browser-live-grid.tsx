/**
 * @file 桌面浏览器多宫格实时槽位渲染组件。
 * @implementation 由网格自动换行展示固定尺寸的预览，保留单格放大和接管。失败预填提供原页重试。
 * @updated 2027-01-02T14:51:46+08:00
 */
import { useState, type RefObject } from 'react';
import {
  Bot,
  ExternalLink,
  GitBranch,
  Globe,
  Maximize2,
  Minimize2,
  RotateCw,
  X,
} from 'lucide-react';
import type { ActiveWaveTaskSummary } from '@shared/branch-orchestration';
import type { DesktopBrowserState } from '@shared/desktop/browser';
type DesktopBrowserTab = DesktopBrowserState['tabs'][number];
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  retryPrefillRequest,
  useLaunchWaveCloudTasks,
  useWavePrefillTabs,
} from '@/use-query/branch-orchestration/use-branch-launch-cloud';
import { usePollWaveCloudTasks } from '@/use-query/branch-orchestration/use-branch-orchestration';
import { resolveSlotControlBarModel, type GridLayoutMode } from './multi-slot-control-bar';
import { AppTooltip } from '@components/ui/tooltip';

export interface DesktopBrowserLiveGridProps {
  readonly projectId: string;
  readonly tabIds: string[];
  readonly onRetryStatus: (status: string) => void;
  readonly slotRef: RefObject<HTMLDivElement | null>;
  readonly effectiveGridLayout: GridLayoutMode;
  readonly staging: boolean;
  readonly ariaLabel: string;
  readonly liveGridTabs: readonly DesktopBrowserTab[];
  readonly activeTabId?: string;
  readonly agentTabId?: string;
  readonly maximizedTabId?: string | null;
  readonly tasksByTabId: Readonly<Record<string, ActiveWaveTaskSummary>>;
  readonly disabled: boolean;
  readonly busy: boolean;
  readonly transferring: boolean;
  readonly onSelectTab: (tabId: string) => void;
  readonly onOpenTaskCard: (task: ActiveWaveTaskSummary) => void;
  readonly onToggleControl: (tab: DesktopBrowserTab, controlled: boolean) => void;
  readonly onToggleMaximize: (tabId: string) => void;
  readonly onCloseTab: (tab: DesktopBrowserTab) => void;
}

export function DesktopBrowserLiveGrid({
  projectId,
  tabIds,
  onRetryStatus,
  slotRef,
  effectiveGridLayout,
  staging,
  ariaLabel,
  liveGridTabs,
  activeTabId,
  agentTabId,
  maximizedTabId,
  tasksByTabId,
  disabled,
  busy,
  transferring,
  onSelectTab,
  onOpenTaskCard,
  onToggleControl,
  onToggleMaximize,
  onCloseTab,
}: DesktopBrowserLiveGridProps) {
  const { t } = useUiTranslation('browser');
  const [pollingTaskId, setPollingTaskId] = useState<string | null>(null);
  const retry = useLaunchWaveCloudTasks(projectId);
  const prefilling = useWavePrefillTabs(projectId).some(Boolean);
  const pollWaveTasks = usePollWaveCloudTasks(projectId);

  return (
    <div
      className="desktop-browser-slot"
      data-maximized={maximizedTabId ? 'true' : undefined}
      data-grid={maximizedTabId || effectiveGridLayout === '1x1' ? undefined : effectiveGridLayout}
      ref={slotRef}
      aria-label={ariaLabel}
    >
      {staging ? (
        <div className="grid h-full place-items-center text-sm text-muted-foreground" role="status">
          {t('desktop.prefillingWave')}
        </div>
      ) : null}
      {liveGridTabs.map((tab) => {
        const isActiveCell = tab.id === activeTabId;
        const isAgentCell = tab.id === agentTabId;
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
              <AppTooltip content={model.tooltip}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="desktop-browser-live-cell-title"
                  aria-label={t('desktop.focusSlot', { title: model.primaryLabel })}
                  disabled={disabled}
                  onClick={() => onSelectTab(tab.id)}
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
              </AppTooltip>
              <div className="desktop-browser-live-cell-actions">
                {model.kind === 'branch-task' ? (
                  <>
                    {model.task.retryPrefillVersion && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={
                          disabled ||
                          busy ||
                          transferring ||
                          tabControlled ||
                          retry.isPending ||
                          prefilling ||
                          isTaskPolling
                        }
                        onClick={() => {
                          const { waveId, taskId, retryPrefillVersion, branchName } = model.task;
                          if (!retryPrefillVersion || model.task.tabId !== tab.id) return;
                          onRetryStatus(t('cloudSessions.launchingStatus'));
                          retry.mutate(
                            retryPrefillRequest(
                              waveId,
                              taskId,
                              tab.id,
                              retryPrefillVersion,
                              tabIds,
                            ),
                            {
                              onSuccess: ({ results }) =>
                                onRetryStatus(
                                  t(
                                    results[0]?.status === 'prefilled'
                                      ? 'branchWaves.slot.retried'
                                      : 'branchWaves.slot.retryFailed',
                                    { branch: branchName },
                                  ),
                                ),
                              onError: () =>
                                onRetryStatus(
                                  t('branchWaves.slot.retryFailed', { branch: branchName }),
                                ),
                            },
                          );
                        }}
                      >
                        {t('branchWaves.slot.retryPrefill')}
                      </Button>
                    )}
                    <AppTooltip
                      content={t('branchWaves.slot.refresh', {
                        branch: model.task.branchName,
                      })}
                    >
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="desktop-browser-live-cell-icon"
                        aria-label={t('branchWaves.slot.refresh', {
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
                    </AppTooltip>
                    <AppTooltip
                      content={t('branchWaves.slot.openCard', {
                        branch: model.task.branchName,
                      })}
                    >
                      <Button
                        type="button"
                        size="icon-xs"
                        variant={model.needsAttention ? 'secondary' : 'ghost'}
                        className="desktop-browser-live-cell-icon"
                        data-attention={model.needsAttention ? 'true' : undefined}
                        aria-label={t('branchWaves.slot.openCard', {
                          branch: model.task.branchName,
                        })}
                        onClick={() => onOpenTaskCard(model.task)}
                      >
                        <ExternalLink aria-hidden="true" />
                      </Button>
                    </AppTooltip>
                  </>
                ) : null}
                <AppTooltip content={t(tabControlled ? 'control.releaseHint' : 'control.takeHint')}>
                  <Button
                    type="button"
                    size="xs"
                    variant={tabControlled ? 'default' : 'outline'}
                    className="desktop-browser-live-cell-control"
                    aria-label={t(
                      tabControlled ? 'desktop.releaseSlotControl' : 'desktop.takeSlotControl',
                      { title: model.primaryLabel },
                    )}
                    disabled={disabled}
                    onClick={() => onToggleControl(tab, tabControlled)}
                  >
                    {transferring
                      ? t('control.transferring')
                      : tabControlled
                        ? t('control.return')
                        : t('control.take')}
                  </Button>
                </AppTooltip>
                <AppTooltip
                  content={t(
                    maximizedTabId === tab.id
                      ? 'branchWaves.slot.restoreHint'
                      : 'branchWaves.slot.maximizeHint',
                  )}
                >
                  <Button
                    type="button"
                    size="icon-xs"
                    variant={maximizedTabId === tab.id ? 'secondary' : 'ghost'}
                    className="desktop-browser-live-cell-icon"
                    aria-pressed={maximizedTabId === tab.id}
                    aria-label={t(
                      maximizedTabId === tab.id
                        ? 'branchWaves.slot.restore'
                        : 'branchWaves.slot.maximize',
                      { title: model.primaryLabel },
                    )}
                    disabled={disabled}
                    onClick={() => onToggleMaximize(tab.id)}
                  >
                    {maximizedTabId === tab.id ? (
                      <Minimize2 aria-hidden="true" />
                    ) : (
                      <Maximize2 aria-hidden="true" />
                    )}
                  </Button>
                </AppTooltip>
                <AppTooltip content={t('branchWaves.slot.closeTabHint')}>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="desktop-browser-live-cell-icon"
                    aria-label={t('branchWaves.slot.closeTab', { title: model.primaryLabel })}
                    disabled={disabled || busy}
                    onClick={() => onCloseTab(tab)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </div>
            </div>
            <div className="desktop-browser-live-cell-body" data-live-slot-tab-id={tab.id} />
          </div>
        );
      })}
    </div>
  );
}
