/**
 * @file 渲染快捷入口浮层内的分组内容：Git 动作网格与可钉选视图条、工作台面板双列卡片及自动化任务折叠区。
 * @implementation 按使用密度采用差异化布局，复用 quick-action-items 基础条目组件并将已暂停任务折叠以释放首屏空间。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { MutableRefObject } from 'react';
import { ChevronRight, GitBranch, LayoutGrid, Sparkles } from 'lucide-react';
import { cn } from '@components/ui/utils';
import type { QuickActionGroup, QuickActionItem } from './registry';
import { ActionCard, PinToggleButton, ScheduleRow } from './quick-action-items';
import { AppTooltip } from '@components/ui/tooltip';

export { QuickActionPinnedStrip } from './quick-action-items';

export interface QuickActionSectionProps {
  group: QuickActionGroup;
  items: readonly QuickActionItem[];
  pinnedIds: readonly string[];
  runningTaskIds: ReadonlySet<string>;
  resolvedActiveId: string | null;
  showPausedTasks: boolean;
  isSearching: boolean;
  itemRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  canRun: (action: QuickActionItem) => { ok: boolean; reasonKey?: string };
  onHighlight: (id: string) => void;
  onTrigger: (action: QuickActionItem) => void;
  onTogglePin: (id: string) => void;
  onToggleConfirm: (id: string, currentValue: boolean) => void;
  onTogglePaused: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const GROUP_META: Record<QuickActionGroup, { titleKey: string; Icon: typeof GitBranch }> = {
  git: { titleKey: 'quickActions.group.git', Icon: GitBranch },
  tools: { titleKey: 'quickActions.group.tools', Icon: LayoutGrid },
  automation: { titleKey: 'quickActions.group.automation', Icon: Sparkles },
};

export function QuickActionSection(props: QuickActionSectionProps) {
  const {
    group,
    items,
    pinnedIds,
    runningTaskIds,
    resolvedActiveId,
    showPausedTasks,
    isSearching,
    itemRefs,
    canRun,
    onHighlight,
    onTrigger,
    onTogglePin,
    onToggleConfirm,
    onTogglePaused,
    t,
  } = props;
  const { titleKey, Icon: SectionIcon } = GROUP_META[group];

  const header = (
    <div className="flex items-center gap-1.5 px-1 text-2xs font-medium text-muted-foreground">
      <SectionIcon className="size-3" aria-hidden="true" />
      <span>{t(titleKey)}</span>
    </div>
  );

  if (group === 'git') {
    const primaryActions = items.filter((item) => !item.isSubView);
    const subViews = items.filter((item) => item.isSubView);
    return (
      <div className="flex flex-col gap-2">
        {header}
        {primaryActions.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            {primaryActions.map((action) => (
              <ActionCard
                key={action.id}
                action={action}
                isPinned={pinnedIds.includes(action.id)}
                isHighlighted={resolvedActiveId === action.id}
                check={canRun(action)}
                itemRefs={itemRefs}
                onHighlight={onHighlight}
                onTrigger={onTrigger}
                onTogglePin={onTogglePin}
                t={t}
              />
            ))}
          </div>
        ) : null}
        {subViews.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {subViews.map((view) => {
              const check = canRun(view);
              const isPinned = pinnedIds.includes(view.id);
              const isHighlighted = resolvedActiveId === view.id;
              const ViewIcon = view.icon;
              return (
                <div
                  key={view.id}
                  className={cn(
                    'group inline-flex h-7 items-center rounded-lg border border-transparent bg-muted/45 pr-0.5 text-muted-foreground transition-colors hover:border-border/80 hover:bg-accent/70 hover:text-foreground',
                    isHighlighted && 'border-primary/40 bg-accent text-foreground',
                    !check.ok && 'opacity-50',
                  )}
                >
                  <AppTooltip content={view.title}>
                    <button
                      ref={(element) => {
                        if (element) itemRefs.current.set(view.id, element);
                        else itemRefs.current.delete(view.id);
                      }}
                      type="button"
                      disabled={!check.ok}
                      onMouseEnter={() => {
                        if (check.ok) onHighlight(view.id);
                      }}
                      onClick={() => onTrigger(view)}
                      className="inline-flex h-full items-center gap-1.5 pl-2.5 pr-1 text-xs font-medium disabled:cursor-not-allowed"
                    >
                      <ViewIcon className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{view.shortTitle ?? view.title}</span>
                    </button>
                  </AppTooltip>
                  <PinToggleButton
                    actionId={view.id}
                    isPinned={isPinned}
                    className="size-5"
                    onTogglePin={onTogglePin}
                    t={t}
                  />
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  if (group === 'tools') {
    return (
      <div className="flex flex-col gap-2">
        {header}
        <div className="grid grid-cols-2 gap-1.5">
          {items.map((action) => (
            <ActionCard
              key={action.id}
              action={action}
              isPinned={pinnedIds.includes(action.id)}
              isHighlighted={resolvedActiveId === action.id}
              check={canRun(action)}
              itemRefs={itemRefs}
              onHighlight={onHighlight}
              onTrigger={onTrigger}
              onTogglePin={onTogglePin}
              t={t}
            />
          ))}
        </div>
      </div>
    );
  }

  const activeTasks = isSearching ? items : items.filter((item) => !item.isPaused);
  const pausedTasks = isSearching ? [] : items.filter((item) => item.isPaused);

  const renderTask = (action: QuickActionItem, allowRunning: boolean) => (
    <ScheduleRow
      key={action.id}
      action={action}
      isPinned={pinnedIds.includes(action.id)}
      isRunning={
        allowRunning &&
        action.target.kind === 'schedule-run' &&
        runningTaskIds.has(action.target.taskId)
      }
      isHighlighted={resolvedActiveId === action.id}
      check={canRun(action)}
      itemRefs={itemRefs}
      onHighlight={onHighlight}
      onTrigger={onTrigger}
      onTogglePin={onTogglePin}
      onToggleConfirm={onToggleConfirm}
      t={t}
    />
  );

  return (
    <div className="flex flex-col gap-1">
      {header}
      <div className="flex flex-col gap-0.5">{activeTasks.map((a) => renderTask(a, true))}</div>
      {pausedTasks.length > 0 ? (
        <div className="pt-0.5">
          <button
            type="button"
            aria-expanded={showPausedTasks}
            onClick={onTogglePaused}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <span>{t('quickActions.pausedTasks', { count: pausedTasks.length })}</span>
            <ChevronRight
              className={cn('size-3 transition-transform', showPausedTasks && 'rotate-90')}
              aria-hidden="true"
            />
          </button>
          {showPausedTasks ? (
            <div className="mt-1 flex flex-col gap-0.5">
              {pausedTasks.map((a) => renderTask(a, false))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
