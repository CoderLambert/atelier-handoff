/**
 * @file 提供快捷入口浮层的基础条目组件：钉选按钮、已钉选胶囊条、动作卡片及自动化任务行。
 * @implementation 保持无嵌套按钮与无障碍属性，供分组视图与快捷入口浮层复用。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { MutableRefObject } from 'react';
import { Loader2, Pin, ShieldAlert } from 'lucide-react';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import type { QuickActionItem } from './registry';
import { AppTooltip } from '@components/ui/tooltip';

export function PinToggleButton({
  actionId,
  isPinned,
  className,
  onTogglePin,
  t,
}: {
  actionId: string;
  isPinned: boolean;
  className?: string;
  onTogglePin: (id: string) => void;
  t: (key: string) => string;
}) {
  const label = t(isPinned ? 'quickActions.unpin' : 'quickActions.pin');
  return (
    <AppTooltip content={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={cn(
          'shrink-0 transition-opacity',
          isPinned
            ? 'bg-primary/15 text-primary opacity-100'
            : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
          className,
        )}
        aria-label={label}
        aria-pressed={isPinned}
        onClick={(event) => {
          event.stopPropagation();
          onTogglePin(actionId);
        }}
      >
        <Pin className="size-3" aria-hidden="true" />
      </Button>
    </AppTooltip>
  );
}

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
      <div className="flex items-center gap-1.5 px-1 text-2xs font-medium text-muted-foreground">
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
            <AppTooltip
              key={action.id}
              content={
                check.ok
                  ? action.title
                  : `${action.title} · ${check.reasonKey ? t(check.reasonKey) : ''}`
              }
            >
              <button
                type="button"
                disabled={!check.ok || isRunning}
                onClick={() => onTrigger(action)}
                className={cn(
                  'inline-flex h-7 max-w-44 items-center gap-1.5 rounded-lg border border-border/80 bg-muted/45 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/35 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50',
                  isRunning && 'border-primary/40 bg-primary/10 text-primary',
                )}
              >
                {isRunning ? (
                  <Loader2
                    className="size-3 shrink-0 animate-spin text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <Icon className="size-3 shrink-0 text-primary/80" aria-hidden="true" />
                )}
                <span className="truncate">{action.shortTitle ?? action.title}</span>
                {action.badge ? (
                  <span className="rounded bg-primary/12 px-1 py-0.5 text-2xs font-semibold leading-none text-primary">
                    {action.badge}
                  </span>
                ) : null}
              </button>
            </AppTooltip>
          );
        })}
      </div>
    </div>
  );
}

export function ActionCard({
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
              <span className="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-2xs font-semibold leading-none text-primary">
                {action.badge}
              </span>
            ) : null}
          </span>
          {description ? (
            <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
              {description}
            </span>
          ) : null}
        </span>
      </button>
      <PinToggleButton
        actionId={action.id}
        isPinned={isPinned}
        className="absolute top-1.5 right-1.5 size-5"
        onTogglePin={onTogglePin}
        t={t}
      />
    </div>
  );
}

export function ScheduleRow({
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
  const confirmLabel = t(
    action.requiresConfirm ? 'quickActions.disableConfirm' : 'quickActions.requireConfirm',
  );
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
            <span className="block truncate text-2xs text-muted-foreground">{secondaryText}</span>
          ) : null}
        </span>
        {action.badge ? (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
            {action.badge}
          </span>
        ) : null}
      </button>
      <AppTooltip content={confirmLabel}>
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
          aria-label={confirmLabel}
          aria-pressed={Boolean(action.requiresConfirm)}
          onClick={(event) => {
            event.stopPropagation();
            onToggleConfirm(action.id, Boolean(action.requiresConfirm));
          }}
        >
          <ShieldAlert className="size-3" aria-hidden="true" />
        </Button>
      </AppTooltip>
      <PinToggleButton
        actionId={action.id}
        isPinned={isPinned}
        className="size-6"
        onTogglePin={onTogglePin}
        t={t}
      />
    </div>
  );
}
