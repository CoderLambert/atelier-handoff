/**
 * @file 渲染波次详情底部的合并确认条、启动模式切换器及合并/云端启动主操作栏。
 * @implementation 承接波次级合入父分支二次确认、prefill/auto-send 模式切换与批量启动云端任务按钮。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { GitMerge } from 'lucide-react';
import { Button } from '@components/ui/button';
import type { BranchWaveDetail } from '@shared/branch-orchestration';
import { SegmentedRadioGroup } from '@/app/browser/segmented-radio-group';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';

export function WaveFooterActions({
  detail,
  waveState,
  actions,
}: {
  detail: BranchWaveDetail;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
}) {
  const {
    t,
    activeConfirm,
    verifiedTasks,
    isGitActionPending,
    setPendingConfirm,
    setLocalError,
    setActionNotice,
    mergeWave,
    launchMode,
    setLaunchMode,
    launchCloud,
    conflicts,
    eligibleCloudTasks,
  } = waveState;
  const { handleLaunchWaveCloud } = actions;

  const sendingMain = mergeWave.isPending && mergeWave.variables?.payload?.target === 'github-main';
  const main = activeConfirm === 'main';
  const ready = verifiedTasks.filter((task) => {
    const snapshot = detail.taskVerifications?.[task.id];
    return (
      snapshot?.status === 'succeeded' &&
      snapshot.diffBase &&
      snapshot.headCommit &&
      snapshot.headCommit === task.gitState?.latestCommit
    );
  }).length;
  const mainDisabled =
    isGitActionPending ||
    conflicts.length > 0 ||
    ready === 0 ||
    ready !== detail.tasks.length ||
    !!detail.wave.checkpointCommit ||
    ['merged', 'archived', 'verifying'].includes(detail.wave.status);
  return (
    <>
      {main || activeConfirm === 'merge' ? (
        <div
          className="rounded-md border border-primary/40 bg-primary/5 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
          role="region"
          aria-live="polite"
        >
          <span className="text-foreground">
            {main
              ? t('branchWaves.confirmMain', { count: ready })
              : t('branchWaves.confirmMergePrompt', {
                  count: verifiedTasks.length,
                  branch: detail.wave.parentBranch,
                })}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={isGitActionPending}
              onClick={() => setPendingConfirm(null)}
            >
              {t('branchWaves.cancelAction')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={main ? mainDisabled : isGitActionPending}
              onClick={() => {
                const targetWaveId = detail.wave.id;
                setPendingConfirm(null);
                setLocalError(null);
                setActionNotice(null);
                void mergeWave
                  .mutateAsync({
                    waveId: targetWaveId,
                    ...(main ? { payload: { target: 'github-main' } } : {}),
                  })
                  .then((res) => {
                    setActionNotice(
                      res.prUrl
                        ? t(res.ok ? 'branchWaves.mainMerged' : 'branchWaves.mainPending', {
                            url: res.prUrl,
                          })
                        : t('branchWaves.mergeSuccess', {
                            count: res.mergedTaskIds.length,
                            branch: res.parentBranch,
                            sha: res.checkpointCommit.slice(0, 8),
                          }),
                      targetWaveId,
                    );
                  })
                  .catch((err) => {
                    setLocalError(err instanceof Error ? err.message : String(err), targetWaveId);
                  });
              }}
            >
              {t('branchWaves.confirmMergeAction')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <SegmentedRadioGroup
          ariaLabel={t('cloudSessions.modeLabel')}
          size="xs"
          value={launchMode}
          disabled={launchCloud.isPending}
          options={[
            { value: 'prefill', label: t('cloudSessions.mode.prefill') },
            { value: 'auto-send', label: t('cloudSessions.mode.autoSend') },
          ]}
          onChange={setLaunchMode}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={main ? 'secondary' : 'outline'}
            disabled={mainDisabled}
            onClick={() => {
              setLocalError(null);
              setPendingConfirm(main ? null : { waveId: detail.wave.id, kind: 'main' });
            }}
          >
            {sendingMain
              ? t('branchWaves.mergingToParent')
              : t('branchWaves.mergeMain', { count: ready, total: detail.tasks.length })}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeConfirm === 'merge' ? 'secondary' : 'outline'}
            disabled={isGitActionPending || conflicts.length > 0 || verifiedTasks.length === 0}
            onClick={() => {
              setLocalError(null);
              setPendingConfirm((cur) =>
                cur?.waveId === detail.wave.id && cur.kind === 'merge'
                  ? null
                  : { waveId: detail.wave.id, kind: 'merge' },
              );
            }}
          >
            <GitMerge className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {mergeWave.isPending && !sendingMain
              ? t('branchWaves.mergingToParent')
              : t('branchWaves.mergeToParent')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              launchCloud.isPending ||
              isGitActionPending ||
              conflicts.length > 0 ||
              eligibleCloudTasks.length === 0
            }
            onClick={() => void handleLaunchWaveCloud()}
          >
            {launchCloud.isPending ? t('branchWaves.launchingCloud') : t('branchWaves.launchCloud')}
          </Button>
        </div>
      </div>
    </>
  );
}
