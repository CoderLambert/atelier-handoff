/**
 * @file 内置浏览器中的并行分支编排工作台弹窗外壳。
 * @implementation 采用三段式固定框架（顶部波次切换与工具栏常驻、中间任务看板/监控墙/时间线独立滚动、底部合入与批量发射操作栏常驻），避免验收与合入时反复滚动找按钮。
 * @updated 2027-01-02T12:55:00+08:00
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
import { AppTooltip } from '@components/ui/tooltip';
import { formatAttentionBadge } from '@/app/browser/multi-slot-control-bar';
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';
import { BranchWaveJsonImportPanel } from './branch-wave-json-import';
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
    syncLocalParent,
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
      <DialogContent className="branch-wave-workbench-dialog">
        {/* Sticky Top Chrome: Compact Title + Wave Switcher + Streamlined Wave Toolbar */}
        <div className="shrink-0 space-y-2 pb-2 border-b border-border">
          <DialogHeader className="space-y-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <DialogTitle className="shrink-0 text-base">{t('branchWaves.title')}</DialogTitle>
                <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto ">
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
                          syncLocalParent.reset();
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
            <DialogDescription className="sr-only">
              {t('branchWaves.description')}
            </DialogDescription>
          </DialogHeader>

          {localError ? (
            <p className="text-xs text-destructive" role="alert">
              {localError}
            </p>
          ) : null}

          {!importing && !creating && detail ? (
            <WaveHeaderPanels
              detail={detail}
              waveState={waveState}
              actions={actions}
              section="toolbar"
            />
          ) : null}
        </div>

        {/* Scrollable Middle Viewport */}
        <div className="flex-1 min-h-0 overflow-y-auto py-3 pr-1">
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
              <WaveHeaderPanels
                detail={detail}
                waveState={waveState}
                actions={actions}
                section="alerts"
              />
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
            </div>
          )}
        </div>

        {/* Sticky Bottom Action Bar */}
        {!importing && !creating && detail ? (
          <div className="shrink-0 space-y-2">
            <WaveFooterActions detail={detail} waveState={waveState} actions={actions} />
          </div>
        ) : null}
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
