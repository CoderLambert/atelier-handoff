/**
 * @file 渲染快捷入口浮层内的分组内容：已钉选胶囊条、Git 动作网格与视图条、工作台面板双列卡片及自动化任务折叠区。
 * @implementation 按使用密度采用差异化布局，保持无嵌套按钮与无障碍语义，将已暂停任务折叠以释放首屏空间。
 * @updated 2026-12-11T06:45:00-08:00
 */
import type { MutableRefObject } from 'react';
import {
  ChevronRight,
  GitBranch,
  LayoutGrid,
  Loader2,
  Pin,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import type { QuickActionGroup, QuickActionItem } from './registry';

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
  t: (key: string, params?: Record<string, unknown>) => string;
}

const GROUP_META: Record<QuickActionGroup, { titleKey: string; Icon: typeof GitBranch }> = {
  git: { titleKey: 'quickActions.group.git', Icon: GitBranch },
  tools: { titleKey: 'quickActions.group.tools', Icon: LayoutGrid },
  automation: { titleKey: 'quickActions.group.automation', Icon: Sparkles },
};

export function QuickActionPinnedStrip({
  pinnedActions,
  runningTaskIds,
  canRun,
  onTrigger,
  t,
}: {
  pinnedActions: readonly QuickActionItem[];
  runningTaskIds: ReadonlySet<string>;
  canRun: (action: QuickActionItem) => { ok: boolean; reasonKey?: string };
  onTrigger: (action: QuickActionItem) => void;
  t: (key: string) => string;
}) {
  if (pinnedActions.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
        <Pin className="size-3" aria-hidden="true" />
        <span>{t('quickActions.pinnedSection')}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {pinnedActions.map((action) => {
          const check = canRun(action);
          const isRunning =
            action.target.kind === 'schedule-run' && runningTaskIds.has(action.target.taskId);
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              disabled={!check.ok || isRunning}
              onClick={() => onTrigger(action)}
              title={
                check.ok
                  ? action.title
                  : `${action.title} · ${check.reasonKey ? t(check.reasonKey) : ''}`
              }
              className={cn(
                'inline-flex h-7 max-w-44 items-center gap-1.5 rounded-lg border border-border/80 bg-muted/45 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/35 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50',
                isRunning && 'border-primary/40 bg-primary/10 text-primary',
              )}
            >
              {isRunning ? (
                <Loader2 className="size-3 shrink-0 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <Icon className="size-3 shrink-0 text-primary/80" aria-hidden="true" />
              )}
              <span className="truncate">{action.shortTitle ?? action.title}</span>
              {action.badge ? (
                <span className="rounded bg-primary/12 px-1 py-0.5 text-[10px] font-semibold leading-none text-primary">
                  {action.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ActionCard({
  action,
  isPinned,
  isHighlighted,
  check,
  itemRefs,
  onHighlight,
  onTrigger,
  onTogglePin,
  t,
}: {
  action: QuickActionItem;
  isPinned: boolean;
  isHighlighted: boolean;
  check: { ok: boolean; reasonKey?: string };
  itemRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  onHighlight: (id: string) => void;
  onTrigger: (action: QuickActionItem) => void;
  onTogglePin: (id: string) => void;
  t: (key: string) => string;
}) {
  const Icon = action.icon;
  const description = check.ok ? action.subtitle : check.reasonKey ? t(check.reasonKey) : undefined;
  return (
    <div
      className={cn(
        'group relative flex items-stretch rounded-xl border border-border/75 bg-card/70 transition-colors hover:border-primary/35 hover:bg-accent/55',
        isHighlighted && 'border-primary/45 bg-accent/80 ring-1 ring-primary/20',
        !check.ok && 'opacity-55',
      )}
    >
      <button
        ref={(element) => {
          if (element) itemRefs.current.set(action.id, element);
          else itemRefs.current.delete(action.id);
        }}
        type="button"
        disabled={!check.ok}
        onMouseEnter={() => {
          if (check.ok) onHighlight(action.id);
        }}
        onClick={() => onTrigger(action)}
        className="flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-2 pr-7 text-left disabled:cursor-not-allowed"
      >
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted/80 text-foreground">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-foreground">{action.title}</span>
            {action.badge ? (
              <span className="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary">
                {action.badge}
              </span>
            ) : null}
          </span>
          {description ? (
            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {description}
            </span>
          ) : null}
        </span>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={cn(
          'absolute top-1.5 right-1.5 size-5 transition-opacity',
          isPinned
            ? 'bg-primary/15 text-primary opacity-100'
            : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
        aria-label={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
        title={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
        aria-pressed={isPinned}
        onClick={(event) => {
          event.stopPropagation();
          onTogglePin(action.id);
        }}
      >
        <Pin className="size-3" aria-hidden="true" />
      </Button>
    </div>
  );
}

function ScheduleRow({
  action,
  isPinned,
  isRunning,
  isHighlighted,
  check,
  itemRefs,
  onHighlight,
  onTrigger,
  onTogglePin,
  onToggleConfirm,
  t,
}: {
  action: QuickActionItem;
  isPinned: boolean;
  isRunning: boolean;
  isHighlighted: boolean;
  check: { ok: boolean; reasonKey?: string };
  itemRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  onHighlight: (id: string) => void;
  onTrigger: (action: QuickActionItem) => void;
  onTogglePin: (id: string) => void;
  onToggleConfirm: (id: string, currentValue: boolean) => void;
  t: (key: string) => string;
}) {
  const Icon = action.icon;
  const secondaryText = !check.ok && check.reasonKey ? t(check.reasonKey) : action.subtitle;
  return (
    <div
      className={cn(
        'group flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-accent/65',
        isHighlighted && 'bg-accent',
        !check.ok && 'opacity-60',
      )}
    >
      <button
        ref={(element) => {
          if (element) itemRefs.current.set(action.id, element);
          else itemRefs.current.delete(action.id);
        }}
        type="button"
        disabled={!check.ok || isRunning}
        onMouseEnter={() => {
          if (check.ok && !isRunning) onHighlight(action.id);
        }}
        onClick={() => onTrigger(action)}
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left disabled:cursor-not-allowed"
      >
        <span className="flex size-5 shrink-0 items-center justify-center rounded bg-muted/80 text-muted-foreground">
          {isRunning ? (
            <Loader2 className="size-3 animate-spin text-primary" aria-hidden="true" />
          ) : (
            <Icon className="size-3" aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-foreground">{action.title}</span>
          {secondaryText ? (
            <span className="block truncate text-[11px] text-muted-foreground">
              {secondaryText}
            </span>
          ) : null}
        </span>
        {action.badge ? (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {action.badge}
          </span>
        ) : null}
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={cn(
          'size-6 shrink-0',
          action.requiresConfirm
            ? 'bg-destructive/12 text-destructive'
            : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
        aria-label={t(
          action.requiresConfirm ? 'quickActions.disableConfirm' : 'quickActions.requireConfirm',
        )}
        title={t(
          action.requiresConfirm ? 'quickActions.disableConfirm' : 'quickActions.requireConfirm',
        )}
        aria-pressed={Boolean(action.requiresConfirm)}
        onClick={(event) => {
          event.stopPropagation();
          onToggleConfirm(action.id, Boolean(action.requiresConfirm));
        }}
      >
        <ShieldAlert className="size-3" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={cn(
          'size-6 shrink-0',
          isPinned
            ? 'bg-primary/15 text-primary'
            : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
        aria-label={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
        title={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
        aria-pressed={isPinned}
        onClick={(event) => {
          event.stopPropagation();
          onTogglePin(action.id);
        }}
      >
        <Pin className="size-3" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function QuickActionSection({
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
}: QuickActionSectionProps) {
  const { titleKey, Icon: SectionIcon } = GROUP_META[group];

  if (group === 'git') {
    const primaryActions = items.filter((item) => !item.isSubView);
    const subViews = items.filter((item) => item.isSubView);
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
          <SectionIcon className="size-3" aria-hidden="true" />
          <span>{t(titleKey)}</span>
        </div>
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
              const isHighlighted = resolvedActiveId === view.id;
              const ViewIcon = view.icon;
              return (
                <button
                  key={view.id}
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
                  title={view.title}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent bg-muted/45 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-accent/70 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50',
                    isHighlighted && 'border-primary/40 bg-accent text-foreground',
                  )}
                >
                  <ViewIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{view.shortTitle ?? view.title}</span>
                </button>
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
        <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
          <SectionIcon className="size-3" aria-hidden="true" />
          <span>{t(titleKey)}</span>
        </div>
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

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
        <SectionIcon className="size-3" aria-hidden="true" />
        <span>{t(titleKey)}</span>
      </div>
      <div className="flex flex-col gap-0.5">
        {activeTasks.map((action) => (
          <ScheduleRow
            key={action.id}
            action={action}
            isPinned={pinnedIds.includes(action.id)}
            isRunning={
              action.target.kind === 'schedule-run' && runningTaskIds.has(action.target.taskId)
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
        ))}
      </div>
      {pausedTasks.length > 0 ? (
        <div className="pt-0.5">
          <button
            type="button"
            aria-expanded={showPausedTasks}
            onClick={onTogglePaused}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <span>{t('quickActions.pausedTasks', { count: pausedTasks.length })}</span>
            <ChevronRight
              className={cn('size-3 transition-transform', showPausedTasks && 'rotate-90')}
              aria-hidden="true"
            />
          </button>
          {showPausedTasks ? (
            <div className="mt-1 flex flex-col gap-0.5">
              {pausedTasks.map((action) => (
                <ScheduleRow
                  key={action.id}
                  action={action}
                  isPinned={pinnedIds.includes(action.id)}
                  isRunning={false}
                  isHighlighted={resolvedActiveId === action.id}
                  check={canRun(action)}
                  itemRefs={itemRefs}
                  onHighlight={onHighlight}
                  onTrigger={onTrigger}
                  onTogglePin={onTogglePin}
                  onToggleConfirm={onToggleConfirm}
                  t={t}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
