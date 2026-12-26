/**
 * @file 渲染波次顶部的父分支主工作区协调与一键父分支向子分支流式同步控制条。
 * @implementation 展示父分支领先活跃子分支的漂移状态，提供主分支协调会话一键跳转（创建/复用）、隔离临时 worktree 流式同步父分支（含同步后自动复验开关）以及实时同步日志预览。
 * @updated 2026-12-26T15:45:00+08:00
 */
import { useState } from 'react';
import type { BranchWaveDetail } from '@shared/branch-orchestration';
import { LogStreamViewer } from '@components/log-stream';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { useLogStream } from '@/use-query/log-streams';
import { GitMerge, TerminalSquare } from 'lucide-react';

export interface WaveCoordinationBarProps {
  readonly detail: BranchWaveDetail;
  readonly isOpeningCoordinator: boolean;
  readonly isStartingParentSync: boolean;
  readonly onOpenCoordinatorSession: () => void;
  readonly onStartParentSync: (options: { reverifyAfterSync: boolean }) => void;
  readonly onOpenFullLog: (streamId: string, title: string) => void;
}

export function WaveCoordinationBar({
  detail,
  isOpeningCoordinator,
  isStartingParentSync,
  onOpenCoordinatorSession,
  onStartParentSync,
  onOpenFullLog,
}: WaveCoordinationBarProps) {
  const { t } = useUiTranslation('browser');
  const [reverifyAfterSync, setReverifyAfterSync] = useState(false);

  const syncSnapshot = detail.latestParentSync ?? undefined;
  const isStreaming =
    Boolean(syncSnapshot?.streamId) &&
    (syncSnapshot?.status === 'running' || syncSnapshot?.status === 'failed');
  const stream = useLogStream(syncSnapshot?.streamId, { enabled: isStreaming });

  const outdatedCount = detail.parentSyncStatus?.outdatedTaskIds.length ?? 0;
  const activeTaskCount = detail.tasks.filter(
    (task) => task.status !== 'merged' && task.status !== 'closed',
  ).length;
  const hasCoordinator = Boolean(detail.wave.coordinatorSessionId);
  const effectiveSyncStatus =
    syncSnapshot?.status === 'running' ? stream.status : syncSnapshot?.status;

  return (
    <div className="rounded-lg border border-border-subtle bg-muted/20 px-3 py-2 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-muted-foreground">
            {detail.wave.parentBranch}
            {detail.parentSyncStatus?.parentHead
              ? ` @ ${detail.parentSyncStatus.parentHead.slice(0, 7)}`
              : ''}
          </span>
          {outdatedCount > 0 ? (
            <Badge variant="outline" className="border-warning/50 text-warning text-[11px]">
              {t('branchWaves.coordination.parentDriftBadge', { count: outdatedCount })}
            </Badge>
          ) : detail.parentSyncStatus ? (
            <Badge variant="outline" className="text-muted-foreground text-[11px]">
              {t('branchWaves.coordination.parentUpToDate')}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isOpeningCoordinator}
            onClick={onOpenCoordinatorSession}
          >
            <TerminalSquare className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {isOpeningCoordinator
              ? t('branchWaves.coordination.openingSession')
              : hasCoordinator
                ? t('branchWaves.coordination.openSession')
                : t('branchWaves.coordination.createSession')}
          </Button>

          {activeTaskCount > 0 ? (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                <Switch
                  checked={reverifyAfterSync}
                  onCheckedChange={setReverifyAfterSync}
                  className="scale-75 origin-left"
                />
                <span>{t('branchWaves.coordination.reverifyAfterSync')}</span>
              </label>

              <Button
                type="button"
                size="xs"
                variant={outdatedCount > 0 ? 'default' : 'outline'}
                disabled={isStartingParentSync || effectiveSyncStatus === 'running'}
                onClick={() => onStartParentSync({ reverifyAfterSync })}
              >
                <GitMerge className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {isStartingParentSync || effectiveSyncStatus === 'running'
                  ? t('branchWaves.coordination.syncingParent')
                  : t('branchWaves.coordination.syncParentAction')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {syncSnapshot ? (
        <div className="space-y-1.5">
          {syncSnapshot.results.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {syncSnapshot.results.map((item) => (
                <Badge
                  key={item.taskId}
                  variant={item.ok ? 'outline' : 'destructive'}
                  className="font-mono text-[11px]"
                >
                  {item.branchName}:{' '}
                  {item.alreadyUpToDate
                    ? t('branchWaves.coordination.syncStatusUpToDate')
                    : item.ok
                      ? t('branchWaves.coordination.syncStatusSynced')
                      : t('branchWaves.coordination.syncStatusConflict')}
                </Badge>
              ))}
            </div>
          ) : null}

          {effectiveSyncStatus === 'running' || effectiveSyncStatus === 'failed' ? (
            <LogStreamViewer
              variant="compact"
              maxCompactLines={6}
              text={stream.text || syncSnapshot.error || ''}
              status={effectiveSyncStatus}
              title={stream.meta?.title}
              steps={stream.steps}
              activeStepIndex={stream.activeStepIndex}
              truncated={stream.truncated}
              isLoading={stream.isLoading}
              error={stream.error}
              startedAt={syncSnapshot.startedAt}
              finishedAt={syncSnapshot.finishedAt}
              onCancel={effectiveSyncStatus === 'running' ? stream.cancel : undefined}
              isCancelling={stream.isCancelling}
              onExpand={() =>
                onOpenFullLog(
                  syncSnapshot.streamId,
                  `${detail.wave.parentBranch} → ${detail.wave.title}`,
                )
              }
              onRetry={stream.retry}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
