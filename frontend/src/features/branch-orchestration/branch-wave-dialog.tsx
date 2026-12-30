/**
 * @file 内置浏览器中的并行分支编排工作台弹窗外壳。
 * @implementation 组合 useBranchWaveState、useBranchWaveActions 及各阶段子视图，提供波次切换、JSON 导入、创建表单、详情概览、时间线/监控/卡片视图与全屏日志弹窗。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { FileJson, GitBranch, Plus } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { EmptyState } from '@components/ui/empty-state';
import { formatAttentionBadge } from '@/app/browser/multi-slot-control-bar';
import { BranchWaveJsonImportPanel } from './branch-wave-json-import';
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';
import { type BranchWaveFocusTarget } from './branch-wave/types';
import { useBranchWaveActions } from './branch-wave/use-branch-wave-actions';
import { useBranchWaveState } from './branch-wave/use-branch-wave-state';
import { VerificationLogDialog } from './branch-wave/verification-log-dialog';
import { WaveCreateForm } from './branch-wave/wave-create-form';
import { WaveFooterActions } from './branch-wave/wave-footer-actions';
import { WaveHeaderPanels } from './branch-wave/wave-header-panels';
import { WaveMonitorGrid } from './branch-wave/wave-monitor-grid';
import { WaveTaskListSection } from './branch-wave/wave-task-list-section';
import { WaveTimelinePanel } from './branch-wave/wave-timeline-panel';
import { AppTooltip } from '@components/ui/tooltip';

export type { BranchWaveFocusTarget };

export interface BranchWaveDialogProps {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  focusTarget?: BranchWaveFocusTarget | null;
  onFocusTargetHandled?: () => void;
  attentionCount?: number;
}

export function BranchWaveDialog({
  projectId,
  state,
  bridge,
  onStatusChange,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  focusTarget,
  onFocusTargetHandled,
  attentionCount = 0,
}: BranchWaveDialogProps) {
  const waveState = useBranchWaveState({
    projectId,
    controlledOpen,
    onControlledOpenChange,
    focusTarget,
    onFocusTargetHandled,
  });
  const actions = useBranchWaveActions({
    projectId,
    state,
    bridge,
    onStatusChange,
    waveState,
  });

  const {
    t,
    open,
    setOpen,
    waves,
    creating,
    setCreating,
    importing,
    setImporting,
    batchImporting,
    activeWaveId,
    setSelectedBranchGroup,
    setSelectedWaveId,
    setLocalError,
    preflight,
    setPreflightWaveId,
    setPendingConfirm,
    setConfirmCloseTaskId,
    setActionNotice,
    setCopiedCmd,
    localError,
    detail,
    parentBranch,
    createWave,
    viewMode,
    timelineTaskFilterId,
    setTimelineTaskFilterId,
    inspectedLogStream,
    setInspectedLogStream,
  } = waveState;
  const { handleImportWaves, navigateToSession } = actions;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <AppTooltip
          content={
            attentionCount > 0
              ? t('branchWaves.triggerAttention', { count: attentionCount })
              : t('branchWaves.trigger')
          }
        >
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="desktop-browser-icon desktop-browser-branch-trigger"
            aria-label={
              attentionCount > 0
                ? t('branchWaves.triggerAttention', { count: attentionCount })
                : t('branchWaves.trigger')
            }
          >
            <GitBranch data-icon="inline-start" aria-hidden="true" />
            {formatAttentionBadge(attentionCount) ? (
              <span className="desktop-browser-branch-badge" aria-hidden="true">
                {formatAttentionBadge(attentionCount)}
              </span>
            ) : null}
          </Button>
        </AppTooltip>
      </DialogTrigger>
      <DialogContent className="branch-wave-workbench-dialog overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('branchWaves.title')}</DialogTitle>
          <DialogDescription>{t('branchWaves.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {waves.map((wave) => {
                const selected = !creating && !importing && wave.id === activeWaveId;
                return (
                  <Button
                    key={wave.id}
                    type="button"
                    size="xs"
                    variant={selected ? 'secondary' : 'outline'}
                    className="whitespace-nowrap shrink-0"
                    onClick={() => {
                      setCreating(false);
                      setImporting(false);
                      setSelectedBranchGroup(null);
                      setSelectedWaveId(wave.id);
                      setLocalError(null);
                      preflight.reset();
                      setPreflightWaveId(null);
                      setPendingConfirm(null);
                      setConfirmCloseTaskId(null);
                      setActionNotice(null);
                      setCopiedCmd(false);
                    }}
                  >
                    {wave.title}
                  </Button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="xs"
                variant={importing ? 'secondary' : 'outline'}
                onClick={() => {
                  setImporting((prev) => !prev);
                  setCreating(false);
                  setLocalError(null);
                }}
              >
                <FileJson className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {t('branchWaves.importJsonButton')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={creating ? 'secondary' : 'outline'}
                onClick={() => {
                  setCreating((prev) => !prev);
                  setImporting(false);
                  setLocalError(null);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {t('branchWaves.newWave')}
              </Button>
            </div>
          </div>

          {localError ? (
            <p className="text-xs text-destructive" role="alert">
              {localError}
            </p>
          ) : null}

          {importing ? (
            <BranchWaveJsonImportPanel
              defaultParentBranch={detail?.wave.parentBranch ?? parentBranch}
              isSubmitting={batchImporting || createWave.isPending}
              onCancel={() => {
                setImporting(false);
                setLocalError(null);
              }}
              onImportWaves={handleImportWaves}
            />
          ) : creating ? (
            <WaveCreateForm waveState={waveState} actions={actions} />
          ) : !detail ? (
            <EmptyState
              title={t('branchWaves.emptyTitle')}
              description={t('branchWaves.emptyDescription')}
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setImporting(false);
                      setCreating(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {t('branchWaves.newWave')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCreating(false);
                      setImporting(true);
                    }}
                  >
                    <FileJson className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {t('branchWaves.importJsonButton')}
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              <WaveHeaderPanels detail={detail} waveState={waveState} actions={actions} />

              {viewMode === 'timeline' ? (
                <WaveTimelinePanel
                  projectId={projectId}
                  detail={detail}
                  taskFilterId={timelineTaskFilterId}
                  onClearTaskFilter={() => setTimelineTaskFilterId(null)}
                  onOpenLogStream={(streamId, title) => setInspectedLogStream({ streamId, title })}
                  onOpenCoordinatorSessionById={navigateToSession}
                />
              ) : viewMode === 'monitor' ? (
                <WaveMonitorGrid
                  detail={detail}
                  state={state}
                  waveState={waveState}
                  actions={actions}
                />
              ) : (
                <WaveTaskListSection
                  detail={detail}
                  state={state}
                  waveState={waveState}
                  actions={actions}
                />
              )}

              <WaveFooterActions detail={detail} waveState={waveState} actions={actions} />
            </div>
          )}
        </div>
      </DialogContent>
      <VerificationLogDialog
        streamId={inspectedLogStream?.streamId ?? null}
        fallbackTitle={inspectedLogStream?.title}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setInspectedLogStream(null);
        }}
      />
    </Dialog>
  );
}
