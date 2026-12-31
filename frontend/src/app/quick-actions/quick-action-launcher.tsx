/**
 * @file 渲染工作台顶栏的统一快捷入口浮层、分组 Tab、钉选按钮、高危二次确认弹窗与居中执行反馈。
 * @implementation 按上下文筛选快捷动作与确认状态，紧凑会话将固定动作放入顶栏更多操作，快捷键保持同一命令路径。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { SessionControlSlot } from '@components/session-controls/session-control-slot';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Search, X, Zap } from 'lucide-react';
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
import { translateDynamic, translateUiMessage, useUiTranslation } from '@/i18n';
import {
  filterQuickActionGroups,
  QUICK_ACTION_TAB_ORDER,
  type QuickActionContext,
  type QuickActionItem,
  type QuickActionTab,
} from './registry';
import { QuickActionPinnedStrip, QuickActionSection } from './quick-action-sections';
import { useQuickActions, type QuickActionHandlers } from './use-quick-actions';
import { AppTooltip } from '@components/ui/tooltip';

const TAB_ORDER = QUICK_ACTION_TAB_ORDER;

const TAB_LABEL_KEYS: Record<QuickActionTab, string> = {
  all: 'quickActions.tab.all',
  git: 'quickActions.tab.git',
  tools: 'quickActions.tab.tools',
  automation: 'quickActions.tab.automation',
};

export function QuickActionLauncher({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  context,
  sessionId,
  currentProjectId,
  projects,
  handlers,
  isPluginEnabled,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  context: QuickActionContext;
  sessionId?: string;
  currentProjectId?: string;
  projects: readonly Project[];
  handlers: QuickActionHandlers;
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
}) {
  const { t } = useUiTranslation('workbench');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen;

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<QuickActionTab>('all');
  const [showPausedTasks, setShowPausedTasks] = useState(false);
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
    isPluginEnabled,
  });

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveTab('all');
      setShowPausedTasks(false);
      setActiveId(null);
      return;
    }
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const isSearching = query.trim().length > 0;

  const filteredGroups = useMemo(
    () => filterQuickActionGroups(actions, { query, activeTab }),
    [actions, activeTab, query],
  );

  const navigableItems = useMemo(
    () =>
      filteredGroups
        .flatMap((section) => {
          if (section.group === 'automation' && !isSearching && !showPausedTasks) {
            return section.items.filter((item) => !item.isPaused);
          }
          return section.items;
        })
        .filter((item) => {
          const check = canRun(item);
          const running =
            item.target.kind === 'schedule-run' && runningTaskIds.has(item.target.taskId);
          return check.ok && !running;
        }),
    [canRun, filteredGroups, isSearching, runningTaskIds, showPausedTasks],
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
    if (event.key === 'Tab' && !isSearching) {
      event.preventDefault();
      const idx = TAB_ORDER.indexOf(activeTab);
      const delta = event.shiftKey ? -1 : 1;
      const nextTab = TAB_ORDER[(idx + delta + TAB_ORDER.length) % TAB_ORDER.length] ?? 'all';
      setActiveTab(nextTab);
      setActiveId(null);
      return;
    }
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
    ? translateUiMessage(confirmingAction.confirm.titleKey)
    : t('quickActions.confirmTitle');
  const confirmDescription = confirmingAction
    ? confirmingAction.confirm?.descriptionKey
      ? translateUiMessage(confirmingAction.confirm.descriptionKey)
      : confirmingAction.source === 'schedule'
        ? t('quickActions.confirmScheduleBody', { title: confirmingAction.title })
        : t('quickActions.confirmGenericBody', { title: confirmingAction.title })
    : '';
  const confirmButtonLabel = confirmingAction?.confirm?.confirmLabelKey
    ? translateUiMessage(confirmingAction.confirm.confirmLabelKey)
    : t('quickActions.confirmRun');

  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/iu.test(navigator.platform ?? '');

  return (
    <div className="workspace-quick-actions flex items-center gap-1">
      <SessionControlSlot name="plugins">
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
                <AppTooltip
                  key={action.id}
                  content={
                    check.ok
                      ? action.title
                      : `${action.title} · ${check.reasonKey ? translateDynamic('workbench', check.reasonKey) : ''}`
                  }
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(
                      'h-7 max-w-40 gap-1.5 rounded-md border border-border/70 bg-card/80 px-2 text-xs font-medium hover:bg-accent',
                      isRunning && 'border-primary/50 bg-primary/10 text-primary',
                    )}
                    disabled={!check.ok || isRunning}
                    onClick={() => void triggerAction(action, false)}
                  >
                    {isRunning ? (
                      <Loader2
                        className="size-3.5 shrink-0 animate-spin text-primary"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{action.shortTitle ?? action.title}</span>
                    {action.badge ? (
                      <span className="rounded bg-primary/12 px-1 py-0.5 text-2xs font-semibold leading-none text-primary">
                        {action.badge}
                      </span>
                    ) : null}
                  </Button>
                </AppTooltip>
              );
            })}
          </div>
        ) : null}
      </SessionControlSlot>

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <AppTooltip content={t('quickActions.triggerHint')}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'h-7 gap-1.5 rounded-full border border-border/70 bg-muted/60 px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
                open && 'bg-accent text-foreground',
              )}
              aria-label={t('quickActions.trigger')}
            >
              <Zap className="size-3.5 shrink-0" aria-hidden="true" />
              <kbd className="hidden font-mono text-2xs leading-none sm:inline">
                {t(isMac ? 'quickActions.shortcutMac' : 'quickActions.shortcutOther')}
              </kbd>
            </Button>
          </AppTooltip>
        </PopoverTrigger>
        <PopoverContent
          data-shortcut-surface="quick-actions"
          side="bottom"
          align="end"
          sideOffset={6}
          className="w-[min(468px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border bg-popover p-0 shadow-xl"
        >
          <div className="flex flex-col gap-2 border-b border-border/70 bg-muted/20 px-3 py-2.5">
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/90 px-2.5">
              <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Input
                ref={searchInputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t('quickActions.searchPlaceholder')}
                aria-label={t('quickActions.searchPlaceholder')}
                className="h-8 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
              />
              <kbd className="hidden shrink-0 rounded border border-border/80 bg-muted/70 px-1.5 py-0.5 font-sans text-2xs font-medium text-muted-foreground sm:inline-block">
                {t(isMac ? 'quickActions.shortcutMac' : 'quickActions.shortcutOther')}
              </kbd>
            </div>
            <div
              role="tablist"
              aria-label={t('quickActions.trigger')}
              className="grid grid-cols-4 gap-1 rounded-lg bg-muted/60 p-0.5"
            >
              {TAB_ORDER.map((tab) => {
                const selected = !isSearching && activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setQuery('');
                      setActiveTab(tab);
                      setActiveId(null);
                      searchInputRef.current?.focus();
                    }}
                    className={cn(
                      'rounded-md px-2 py-1 text-xs font-medium transition-colors',
                      selected
                        ? 'bg-primary/15 text-primary shadow-2xs'
                        : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
                    )}
                  >
                    {translateDynamic('workbench', TAB_LABEL_KEYS[tab])}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex max-h-[min(64vh,460px)] flex-col gap-3.5 overflow-y-auto p-3">
            {!isSearching && activeTab === 'all' ? (
              <QuickActionPinnedStrip
                pinnedActions={pinnedActions}
                runningTaskIds={runningTaskIds}
                canRun={canRun}
                onTrigger={(action) => void triggerAction(action, true)}
                t={(key) => translateDynamic('workbench', key)}
              />
            ) : null}

            {filteredGroups.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                {schedulesLoading ? t('quickActions.loading') : t('quickActions.empty')}
              </p>
            ) : (
              filteredGroups.map(({ group, items }) => (
                <QuickActionSection
                  key={group}
                  group={group}
                  items={items}
                  pinnedIds={pinnedIds}
                  runningTaskIds={runningTaskIds}
                  resolvedActiveId={resolvedActiveId}
                  showPausedTasks={showPausedTasks}
                  isSearching={isSearching}
                  itemRefs={itemRefs}
                  canRun={canRun}
                  onHighlight={setActiveId}
                  onTrigger={(action) => void triggerAction(action, true)}
                  onTogglePin={togglePin}
                  onToggleConfirm={toggleConfirmOverride}
                  onTogglePaused={() => setShowPausedTasks((prev) => !prev)}
                  t={(key, params) => translateDynamic('workbench', key, params)}
                />
              ))
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border/70 bg-muted/20 px-3 py-2 text-2xs text-muted-foreground">
            <span>{t('quickActions.footerHint')}</span>
            {(!isPluginEnabled || isPluginEnabled('atelier.schedules', currentProjectId)) && (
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
            )}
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
            'fixed bottom-4 left-1/2 z-(--z-toast) flex max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-sm',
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
          {feedback.action ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="shrink-0 text-primary hover:text-primary"
              onClick={feedback.action.onClick}
            >
              {feedback.action.label}
            </Button>
          ) : null}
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
