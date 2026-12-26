/**
 * @file 渲染新建分支编排波次的表单视图。
 * @implementation 支持波次标题、父分支、设计文档路径及多条并行分支任务的独占路径与 Prompt 编辑。
 * @updated 2026-12-26T02:45:00-06:00
 */
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import { SegmentedRadioGroup } from '@/app/browser/segmented-radio-group';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';

export function WaveCreateForm({
  waveState,
  actions,
}: {
  waveState: BranchWaveState;
  actions: BranchWaveActions;
}) {
  const {
    t,
    waveTitle,
    setWaveTitle,
    parentBranch,
    setParentBranch,
    designDocPath,
    setDesignDocPath,
    draftTasks,
    createWave,
    setCreating,
  } = waveState;
  const { addDraftTask, updateDraftTask, removeDraftTask, handleCreateWave } = actions;

  return (
    <div className="space-y-3 rounded-md border border-border p-3 bg-muted/20">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="wave-title">
            {t('branchWaves.waveTitleLabel')}
          </label>
          <Input
            id="wave-title"
            value={waveTitle}
            onChange={(e) => setWaveTitle(e.target.value)}
            placeholder={t('branchWaves.waveTitlePlaceholder')}
            disabled={createWave.isPending}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="wave-parent-branch">
            {t('branchWaves.parentBranchLabel')}
          </label>
          <Input
            id="wave-parent-branch"
            value={parentBranch}
            onChange={(e) => setParentBranch(e.target.value)}
            placeholder={t('branchWaves.parentBranchPlaceholder')}
            spellCheck={false}
            disabled={createWave.isPending}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="wave-design-doc-path">
          {t('branchWaves.designDocPathLabel')}
        </label>
        <Input
          id="wave-design-doc-path"
          value={designDocPath}
          onChange={(e) => setDesignDocPath(e.target.value)}
          placeholder={t('branchWaves.designDocPathPlaceholder')}
          spellCheck={false}
          disabled={createWave.isPending}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {t('cloudSessions.tasksHeading', { count: draftTasks.length })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={createWave.isPending || draftTasks.length >= 6}
            onClick={addDraftTask}
          >
            <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('cloudSessions.addTask')}
          </Button>
        </div>

        {draftTasks.map((task, idx) => (
          <div
            key={task.id}
            className="rounded-md border border-border p-2.5 space-y-2 bg-background"
          >
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
              <Input
                value={task.title}
                onChange={(e) => updateDraftTask(task.id, { title: e.target.value })}
                placeholder={t('branchWaves.taskTitlePlaceholder')}
                disabled={createWave.isPending}
              />
              <Input
                value={task.branchName}
                onChange={(e) => updateDraftTask(task.id, { branchName: e.target.value })}
                placeholder={t('cloudSessions.branchPlaceholder', { index: idx + 1 })}
                spellCheck={false}
                disabled={createWave.isPending}
              />
              {draftTasks.length > 1 ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('cloudSessions.removeTask')}
                  onClick={() => removeDraftTask(task.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <SegmentedRadioGroup
              ariaLabel={t('branchWaves.executorLabel')}
              size="xs"
              value={task.executor}
              disabled={createWave.isPending}
              options={[
                { value: 'cloud-web', label: t('branchWaves.executor.cloud') },
                { value: 'local-worktree', label: t('branchWaves.executor.local') },
              ]}
              onChange={(executor) => updateDraftTask(task.id, { executor })}
            />
            <Input
              value={task.exclusivePathsText}
              onChange={(e) => updateDraftTask(task.id, { exclusivePathsText: e.target.value })}
              placeholder={t('branchWaves.exclusivePathsPlaceholder')}
              spellCheck={false}
              disabled={createWave.isPending}
            />
            <Textarea
              rows={2}
              value={task.promptText}
              onChange={(e) => updateDraftTask(task.id, { promptText: e.target.value })}
              placeholder={t('cloudSessions.promptPlaceholder')}
              disabled={createWave.isPending}
            />
          </div>
        ))}
      </div>

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={createWave.isPending}
          onClick={() => setCreating(false)}
        >
          {t('branchWaves.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={createWave.isPending}
          onClick={() => void handleCreateWave()}
        >
          {createWave.isPending ? t('branchWaves.creatingWave') : t('branchWaves.createWave')}
        </Button>
      </div>
    </div>
  );
}
