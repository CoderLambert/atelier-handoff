/**
 * @file 渲染工作台顶栏的统一快捷入口浮层、钉选按钮、高危二次确认弹窗与居中执行反馈。
 * @implementation 接入 ShortcutHost 托管开合，支持上下方向键与 IME 安全回车执行，通过 role="dialog" 确认框与居中浮窗规避右侧原生网页视图遮挡。
 * @updated 2026-12-03T21:24:00+08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Pin, Search, ShieldAlert, X, Zap } from 'lucide-react';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { cn } from '@components/ui/utils';
import { uiI18n, useUiTranslation } from '@/i18n';
import type { QuickActionContext, QuickActionGroup, QuickActionItem } from './registry';
import { useQuickActions, type QuickActionHandlers } from './use-quick-actions';

const GROUP_ORDER: readonly QuickActionGroup[] = ['automation', 'git', 'tools'];

const GROUP_TITLE_KEYS: Record<QuickActionGroup, string> = {
  automation: 'quickActions.group.automation',
  git: 'quickActions.group.git',
  tools: 'quickActions.group.tools',
};

export function QuickActionLauncher({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  context,
  sessionId,
  currentProjectId,
  projects,
  handlers,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  context: QuickActionContext;
  sessionId?: string;
  currentProjectId?: string;
  projects: readonly Project[];
  handlers: QuickActionHandlers;
}) {
  const { t } = useUiTranslation('workbench');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen;

  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confirmingAction, setConfirmingAction] = useState<QuickActionItem | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());

  const {
    actions,
    pinnedIds,
    pinnedActions,
    runningTaskIds,
    schedulesLoading,
    feedback,
    dismissFeedback,
    canRun,
    togglePin,
    toggleConfirmOverride,
    dispatch,
  } = useQuickActions({
    context,
    sessionId,
    currentProjectId,
    projects,
    handlers,
  });

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveId(null);
      return;
    }
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filteredGroups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const matched = actions.filter(
      (item) =>
        !normalized ||
        item.title.toLowerCase().includes(normalized) ||
        (item.subtitle?.toLowerCase().includes(normalized) ?? false),
    );
    return GROUP_ORDER.map((group) => ({
      group,
      items: matched.filter((item) => item.group === group),
    })).filter((section) => section.items.length > 0);
  }, [actions, query]);

  const navigableItems = useMemo(
    () =>
      filteredGroups
        .flatMap((section) => section.items)
        .filter((item) => {
          const check = canRun(item);
          const running =
            item.target.kind === 'schedule-run' && runningTaskIds.has(item.target.taskId);
          return check.ok && !running;
        }),
    [canRun, filteredGroups, runningTaskIds],
  );

  const resolvedActiveId = useMemo(() => {
    if (activeId && navigableItems.some((item) => item.id === activeId)) {
      return activeId;
    }
    return navigableItems[0]?.id ?? null;
  }, [activeId, navigableItems]);

  async function triggerAction(action: QuickActionItem, closeLauncher: boolean) {
    const check = canRun(action);
    if (!check.ok) return;
    if (action.requiresConfirm) {
      if (closeLauncher) setOpen(false);
      setConfirmingAction(action);
      return;
    }
    const ok = await dispatch(action);
    if (ok && closeLauncher) {
      setOpen(false);
    }
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (navigableItems.length === 0) return;
      event.preventDefault();
      const currentIndex = navigableItems.findIndex((item) => item.id === resolvedActiveId);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex =
        currentIndex < 0
          ? 0
          : (currentIndex + delta + navigableItems.length) % navigableItems.length;
      const nextItem = navigableItems[nextIndex];
      if (nextItem) {
        setActiveId(nextItem.id);
        itemRefs.current.get(nextItem.id)?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (event.key === 'Enter') {
      const target = navigableItems.find((item) => item.id === resolvedActiveId);
      if (!target) return;
      event.preventDefault();
      void triggerAction(target, true);
    }
  }

  const confirmTitle = confirmingAction?.confirm?.titleKey
    ? String(uiI18n.t(confirmingAction.confirm.titleKey as never))
    : t('quickActions.confirmTitle');
  const confirmDescription = confirmingAction
    ? confirmingAction.confirm?.descriptionKey
      ? String(uiI18n.t(confirmingAction.confirm.descriptionKey as never))
      : confirmingAction.source === 'schedule'
        ? t('quickActions.confirmScheduleBody', { title: confirmingAction.title })
        : t('quickActions.confirmGenericBody', { title: confirmingAction.title })
    : '';
  const confirmButtonLabel = confirmingAction?.confirm?.confirmLabelKey
    ? String(uiI18n.t(confirmingAction.confirm.confirmLabelKey as never))
    : t('quickActions.confirmRun');

  return (
    <div className="flex items-center gap-1">
      {pinnedActions.length > 0 ? (
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label={t('quickActions.pinnedGroup')}
        >
          {pinnedActions.map((action) => {
            const check = canRun(action);
            const isRunning =
              action.target.kind === 'schedule-run' && runningTaskIds.has(action.target.taskId);
            const Icon = action.icon;
            return (
              <Button
                key={action.id}
                type="button"
                variant="ghost"
                size="sm"
                className={cn(
                  'h-7 max-w-36 gap-1.5 rounded-md border border-border/70 bg-card/80 px-2 text-xs font-medium hover:bg-accent',
                  isRunning && 'border-primary/50 bg-primary/10 text-primary',
                )}
                disabled={!check.ok || isRunning}
                title={
                  check.ok
                    ? action.title
                    : `${action.title} · ${check.reasonKey ? t(check.reasonKey as never) : ''}`
                }
                onClick={() => void triggerAction(action, false)}
              >
                {isRunning ? (
                  <Loader2
                    className="size-3.5 shrink-0 animate-spin text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                <span className="truncate">{action.title}</span>
              </Button>
            );
          })}
        </div>
      ) : null}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              'h-7 gap-1 rounded-md border border-border/70 bg-card/80 px-2 text-xs font-medium hover:bg-accent',
              open && 'bg-accent',
            )}
            aria-label={t('quickActions.trigger')}
            title={t('quickActions.triggerHint')}
          >
            <Zap className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="hidden sm:inline">{t('quickActions.trigger')}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          data-shortcut-surface="quick-actions"
          side="bottom"
          align="end"
          sideOffset={6}
          className="w-80 overflow-hidden rounded-xl border border-border bg-popover p-0 shadow-lg sm:w-96"
        >
          <div className="flex items-center gap-2 border-b border-border/70 bg-muted/20 px-3 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              ref={searchInputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('quickActions.searchPlaceholder')}
              aria-label={t('quickActions.searchPlaceholder')}
              className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
            />
          </div>

          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto p-2">
            {filteredGroups.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {schedulesLoading ? t('quickActions.loading') : t('quickActions.empty')}
              </p>
            ) : (
              filteredGroups.map(({ group, items }) => (
                <div key={group} className="flex flex-col gap-0.5">
                  <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                    {t(GROUP_TITLE_KEYS[group] as never)}
                  </div>
                  {items.map((action) => {
                    const check = canRun(action);
                    const isPinned = pinnedIds.includes(action.id);
                    const isRunning =
                      action.target.kind === 'schedule-run' &&
                      runningTaskIds.has(action.target.taskId);
                    const isHighlighted = resolvedActiveId === action.id;
                    const Icon = action.icon;
                    return (
                      <div
                        key={action.id}
                        className={cn(
                          'flex items-center gap-0.5 rounded-lg pr-1 transition-colors hover:bg-accent/70',
                          isHighlighted && 'bg-accent',
                          !check.ok && 'opacity-55',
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
                            if (check.ok && !isRunning) setActiveId(action.id);
                          }}
                          onClick={() => void triggerAction(action, true)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left disabled:cursor-not-allowed"
                        >
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                            {isRunning ? (
                              <Loader2
                                className="size-3.5 animate-spin text-primary"
                                aria-hidden="true"
                              />
                            ) : (
                              <Icon className="size-3.5" aria-hidden="true" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-foreground">
                              {action.title}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {check.ok
                                ? action.subtitle
                                : check.reasonKey
                                  ? t(check.reasonKey as never)
                                  : ''}
                            </span>
                          </span>
                        </button>
                        {action.source === 'schedule' ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className={cn(
                              'size-6 shrink-0',
                              action.requiresConfirm
                                ? 'bg-destructive/15 text-destructive'
                                : 'text-muted-foreground',
                            )}
                            aria-label={t(
                              action.requiresConfirm
                                ? 'quickActions.disableConfirm'
                                : 'quickActions.requireConfirm',
                            )}
                            title={t(
                              action.requiresConfirm
                                ? 'quickActions.disableConfirm'
                                : 'quickActions.requireConfirm',
                            )}
                            aria-pressed={Boolean(action.requiresConfirm)}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleConfirmOverride(action.id, Boolean(action.requiresConfirm));
                            }}
                          >
                            <ShieldAlert className="size-3" aria-hidden="true" />
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className={cn(
                            'size-6 shrink-0',
                            isPinned ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
                          )}
                          aria-label={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
                          title={t(isPinned ? 'quickActions.unpin' : 'quickActions.pin')}
                          aria-pressed={isPinned}
                          onClick={(event) => {
                            event.stopPropagation();
                            togglePin(action.id);
                          }}
                        >
                          <Pin className="size-3" aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border/70 bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground">
            <span>{t('quickActions.footerHint')}</span>
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                handlers.openView('schedules');
                setOpen(false);
              }}
            >
              {t('quickActions.manageSchedules')}
            </button>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog
        open={confirmingAction !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmingAction(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{confirmTitle}</DialogTitle>
            <DialogDescription>{confirmDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setConfirmingAction(null)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant={confirmingAction?.confirm?.destructive === false ? 'default' : 'destructive'}
              onClick={() => {
                const pending = confirmingAction;
                setConfirmingAction(null);
                if (pending) void dispatch(pending);
              }}
            >
              {confirmButtonLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'fixed bottom-4 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-sm',
            feedback.kind === 'error'
              ? 'border-destructive/40 bg-card text-destructive'
              : feedback.kind === 'success'
                ? 'border-primary/40 bg-card text-foreground'
                : 'border-border bg-card text-foreground',
          )}
        >
          {feedback.kind === 'running' ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
          ) : feedback.kind === 'success' ? (
            <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 break-words">{feedback.text}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-5 shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={t('quickActions.dismissFeedback')}
            onClick={dismissFeedback}
          >
            <X className="size-3" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
