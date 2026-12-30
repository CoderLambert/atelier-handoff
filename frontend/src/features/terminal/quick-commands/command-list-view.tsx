/**
 * @file 快捷命令下拉面板的搜索栏、作用域筛选标签与分组列表视图。
 * @implementation 支持键盘左右/Home/End 切换作用域 Tab、悬停操作浮层（运行/插入/新标签/编辑/AI优化/打开脚本/删除）及状态反馈。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useRef, type KeyboardEvent } from 'react';
import {
  CornerDownLeft,
  FileCode2,
  Pencil,
  Play,
  Plus,
  Sparkles,
  SquarePlus,
  Trash2,
} from 'lucide-react';
import type {
  QuickCommandMode,
  QuickCommandScope,
  TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export type ScopeFilter = 'all' | QuickCommandScope;

export const SCOPE_FILTERS: readonly ScopeFilter[] = ['all', 'project', 'global', 'builtin'];
export const GROUP_ORDER: readonly QuickCommandScope[] = ['project', 'global', 'builtin'];

export interface QuickCommandGroup {
  readonly scope: QuickCommandScope;
  readonly items: readonly TerminalQuickCommandWithBody[];
}

export interface QuickCommandListViewProps {
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly scopeFilter: ScopeFilter;
  readonly onScopeFilterChange: (scope: ScopeFilter) => void;
  readonly scopeLabel: (scope: ScopeFilter) => string;
  readonly grouped: readonly QuickCommandGroup[];
  readonly filteredCount: number;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly runError?: string;
  readonly hasClient: boolean;
  readonly canCreateNewTab: boolean;
  readonly deleting: boolean;
  readonly onAskAiGenerate: () => void;
  readonly onOpenCreateDialog: () => void;
  readonly onTriggerItem: (item: TerminalQuickCommandWithBody, mode: QuickCommandMode) => void;
  readonly onEditItem: (item: TerminalQuickCommandWithBody) => void;
  readonly onAskAiOptimize: (item: TerminalQuickCommandWithBody) => void;
  readonly onOpenInEditor: (item: TerminalQuickCommandWithBody) => void;
  readonly onDeleteItem: (item: TerminalQuickCommandWithBody) => void;
}

export function QuickCommandListView({
  query,
  onQueryChange,
  scopeFilter,
  onScopeFilterChange,
  scopeLabel,
  grouped,
  filteredCount,
  isLoading,
  isError,
  runError,
  hasClient,
  canCreateNewTab,
  deleting,
  onAskAiGenerate,
  onOpenCreateDialog,
  onTriggerItem,
  onEditItem,
  onAskAiOptimize,
  onOpenInEditor,
  onDeleteItem,
}: QuickCommandListViewProps) {
  const { t } = useUiTranslation('terminal');
  const scopeTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleScopeTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | undefined;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % SCOPE_FILTERS.length;
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + SCOPE_FILTERS.length) % SCOPE_FILTERS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = SCOPE_FILTERS.length - 1;
    if (nextIdx === undefined) return;
    event.preventDefault();
    const target = SCOPE_FILTERS[nextIdx];
    if (target) {
      onScopeFilterChange(target);
      scopeTabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <>
      <div className="mb-2 flex items-center gap-1.5">
        <Input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('quickCommands.searchPlaceholder')}
          aria-label={t('quickCommands.searchPlaceholder')}
          className="h-8 flex-1 text-xs"
        />
        <AppTooltip content={t('quickCommands.aiGenerateTooltip')}>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            aria-label={t('quickCommands.aiGenerateTooltip')}
            onClick={onAskAiGenerate}
          >
            <Sparkles className="size-3" aria-hidden="true" />
            <span>{t('quickCommands.aiGenerate')}</span>
          </Button>
        </AppTooltip>
        <AppTooltip content={t('quickCommands.create')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('quickCommands.create')}
            onClick={onOpenCreateDialog}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>

      <div
        role="tablist"
        aria-label={t('quickCommands.scopeLabel')}
        className="mb-2 flex items-center gap-1 rounded-md bg-muted/40 p-0.5"
      >
        {SCOPE_FILTERS.map((scope, idx) => {
          const active = scopeFilter === scope;
          return (
            <button
              key={scope}
              ref={(el) => {
                scopeTabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onScopeFilterChange(scope)}
              onKeyDown={(event) => handleScopeTabKeyDown(event, idx)}
              className={`flex-1 rounded-sm px-2 py-1 text-2xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none ${
                active
                  ? 'bg-card font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {scopeLabel(scope)}
            </button>
          );
        })}
      </div>

      {runError && (
        <p role="alert" className="mb-1.5 px-1 text-2xs text-destructive">
          {runError}
        </p>
      )}

      <div className="max-h-72 overflow-y-auto">
        {isLoading ? (
          <p className="px-2 py-4 text-xs text-muted-foreground">{t('quickCommands.loading')}</p>
        ) : isError ? (
          <p className="px-2 py-4 text-xs text-destructive">{t('quickCommands.loadFailed')}</p>
        ) : filteredCount === 0 ? (
          <p className="px-2 py-4 text-xs text-muted-foreground">{t('quickCommands.noMatches')}</p>
        ) : (
          <div
            className="flex flex-col gap-2"
            role="list"
            aria-label={t('quickCommands.listLabel')}
          >
            {grouped.map((group) => (
              <div key={group.scope} className="flex flex-col gap-0.5">
                {scopeFilter === 'all' && (
                  <div className="px-2 py-0.5 text-2xs font-medium text-muted-foreground">
                    {scopeLabel(group.scope)}
                  </div>
                )}
                {group.items.map((item) => {
                  const requiresConfirm =
                    item.scope === 'project' || Boolean(item.confirmBeforeRun);
                  const paramCount = item.params?.length ?? 0;
                  return (
                    <div
                      key={`${item.scope}:${item.id}`}
                      role="listitem"
                      className="group relative flex items-center rounded-sm px-2 py-1.5 hover:bg-accent"
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 rounded-xs text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        onClick={() => onTriggerItem(item, item.defaultMode ?? 'run')}
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-foreground">
                            {item.label}
                          </span>
                          {item.kind === 'script' && (
                            <Badge variant="info" className="px-1.5 py-0 text-2xs">
                              {t('quickCommands.scriptBadge')}
                            </Badge>
                          )}
                          {paramCount > 0 && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-2xs">
                              {t('quickCommands.paramsBadge', { count: paramCount })}
                            </Badge>
                          )}
                          {requiresConfirm && (
                            <Badge variant="warning" className="px-1.5 py-0 text-2xs">
                              {t('quickCommands.confirmBadge')}
                            </Badge>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate font-mono text-2xs text-muted-foreground">
                          {item.kind === 'script'
                            ? (item.scriptPath ?? item.interpreter ?? '')
                            : (item.command ?? '')}
                        </span>
                      </button>

                      <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-r-sm bg-gradient-to-l from-accent via-accent to-transparent pl-6 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 motion-reduce:transition-none">
                        <AppTooltip content={t('quickCommands.runNow')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.runNow')}
                            onClick={() => onTriggerItem(item, 'run')}
                          >
                            <Play className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content={t('quickCommands.insertOnly')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.insertOnly')}
                            disabled={!hasClient}
                            onClick={() => onTriggerItem(item, 'insert')}
                          >
                            <CornerDownLeft className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content={t('quickCommands.runInNewTab')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.runInNewTab')}
                            disabled={!canCreateNewTab}
                            onClick={() => onTriggerItem(item, 'new-tab')}
                          >
                            <SquarePlus className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content={t('quickCommands.edit')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.edit')}
                            onClick={() => onEditItem(item)}
                          >
                            <Pencil className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        <AppTooltip content={t('quickCommands.aiOptimize')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.aiOptimize')}
                            onClick={() => onAskAiOptimize(item)}
                          >
                            <Sparkles className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                        {item.scope === 'project' && item.scriptPath && (
                          <AppTooltip content={t('quickCommands.openInEditor')}>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={t('quickCommands.openInEditor')}
                              onClick={() => onOpenInEditor(item)}
                            >
                              <FileCode2 className="size-3" aria-hidden="true" />
                            </Button>
                          </AppTooltip>
                        )}
                        <AppTooltip content={t('quickCommands.remove')}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('quickCommands.remove')}
                            disabled={deleting}
                            onClick={() => onDeleteItem(item)}
                          >
                            <Trash2 className="size-3" aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
