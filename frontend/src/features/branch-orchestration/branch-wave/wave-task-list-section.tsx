/**
 * @file 渲染分支编排波次的分组筛选条与任务卡片双列网格。
 * @implementation 按分支前缀分组筛选可见任务，将单卡渲染与折叠交互委托给 WaveTaskCard。
 * @updated 2027-01-02T12:45:00+08:00
 */
import { Button } from '@components/ui/button';
import {
  groupTasksByBranch,
  parseBranchNameGroup,
  type BranchWaveDetail,
} from '@shared/branch-orchestration';
import type { DesktopBrowserState } from '@shared/desktop/browser';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';
import { WaveTaskCard } from './wave-task-card';

export function WaveTaskListSection({
  detail,
  state,
  waveState,
  actions,
}: {
  detail: BranchWaveDetail;
  state?: DesktopBrowserState;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
}) {
  const { t, softHiddenTaskIds, selectedBranchGroup, setSelectedBranchGroup } = waveState;

  const visibleTasks = detail.tasks.filter((task) => !softHiddenTaskIds.has(task.id));
  const branchGroups = groupTasksByBranch(visibleTasks);
  const activeGroupKey =
    selectedBranchGroup && branchGroups.some((bucket) => bucket.groupKey === selectedBranchGroup)
      ? selectedBranchGroup
      : null;
  const filteredTasks = activeGroupKey
    ? visibleTasks.filter(
        (task) => parseBranchNameGroup(task.branchName).groupKey === activeGroupKey,
      )
    : visibleTasks;

  return (
    <div className="space-y-2">
      {branchGroups.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1.5 pb-1">
          <Button
            type="button"
            size="xs"
            variant={activeGroupKey === null ? 'secondary' : 'outline'}
            className="font-mono tabular-nums whitespace-nowrap shrink-0"
            onClick={() => setSelectedBranchGroup(null)}
          >
            {t('branchWaves.branchGroupAll', { count: visibleTasks.length })}
          </Button>
          {branchGroups.map((bucket) => (
            <Button
              key={bucket.groupKey}
              type="button"
              size="xs"
              variant={activeGroupKey === bucket.groupKey ? 'secondary' : 'outline'}
              className="font-mono tabular-nums whitespace-nowrap shrink-0"
              onClick={() => setSelectedBranchGroup(bucket.groupKey)}
            >
              {bucket.groupKey} ({bucket.tasks.length})
            </Button>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {filteredTasks.map((task) => (
          <WaveTaskCard
            key={task.id}
            task={task}
            detail={detail}
            state={state}
            waveState={waveState}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}
