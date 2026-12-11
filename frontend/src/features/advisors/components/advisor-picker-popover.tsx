/**
 * @file 底部工具栏「顾问」触发按钮与快速选择器 Popover。
 * @implementation 支持受控开关、初始搜索词（如 /advisor 唤起）、关键词与领域过滤、键盘上下选择与回车确认、异常文件折叠提示。
 * @updated 2026-12-11T05:07:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Eye, Search, UserCheck, Wrench } from 'lucide-react';
import type { AdvisorCatalogItem, AdvisorCatalogResponse } from '@shared/advisors';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { filterAdvisorItems } from '../advisor-ui-model';

export function AdvisorPickerTrigger({
  catalog,
  isPending,
  isError,
  onRetry,
  selectedId,
  disabled,
  disabledReason,
  workspaceFree,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  initialQuery,
  onSelect,
}: {
  catalog: AdvisorCatalogResponse | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  selectedId: string | undefined;
  disabled: boolean;
  disabledReason?: string;
  workspaceFree: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialQuery?: string;
  onSelect: (advisor: AdvisorCatalogItem) => void;
}) {
  const { t, locale } = useUiTranslation('chat');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen;
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(
    () => filterAdvisorItems(catalog?.items ?? [], query, domain),
    [catalog?.items, query, domain],
  );
  const isEnglish = locale === 'en';
  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, domain, open]);

  useEffect(() => {
    if (!open) return;
    if (initialQuery !== undefined) setQuery(initialQuery);
    const frame = requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, initialQuery]);

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (items.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (event.key === 'Enter' && clampedIndex >= 0) {
      event.preventDefault();
      const target = items[clampedIndex];
      if (target) {
        onSelect(target);
        setOpen(false);
      }
    }
  }

  return (
    <Popover open={open && !disabled} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={selectedId ? 'secondary' : 'ghost'}
          size="sm"
          disabled={disabled}
          title={disabled && disabledReason ? disabledReason : t('advisors.triggerTooltip')}
          aria-label={t('advisors.triggerLabel')}
          className="h-8 gap-1.5 px-2.5 text-xs font-medium"
        >
          <UserCheck aria-hidden="true" className="size-3.5" />
          <span>{t('advisors.triggerLabel')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-[420px] max-w-[calc(100vw-2rem)] p-0">
        {workspaceFree ? (
          <div className="border-b border-border-subtle bg-sidebar px-3 py-1.5 text-xs text-muted-foreground">
            {t('advisors.workspaceFreeHint')}
          </div>
        ) : null}

        <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('advisors.searchPlaceholder')}
            aria-label={t('advisors.searchPlaceholder')}
            className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-border-subtle px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setDomain('all')}
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
              domain === 'all'
                ? 'bg-selected text-foreground'
                : 'text-muted-foreground hover:bg-accent'
            }`}
          >
            {t('advisors.domainAll')}
          </button>
          {(catalog?.domains ?? []).map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setDomain(entry.id)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
                domain === entry.id
                  ? 'bg-selected text-foreground'
                  : 'text-muted-foreground hover:bg-accent'
              }`}
            >
              {isEnglish ? entry.labelEn : entry.label}
            </button>
          ))}
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5" role="listbox">
          {isPending ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t('advisors.loading')}
            </div>
          ) : isError ? (
            <div className="space-y-2 py-6 text-center text-xs text-muted-foreground">
              <div>{t('advisors.loadFailed')}</div>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                {t('advisors.retry')}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="space-y-2 py-6 text-center text-xs text-muted-foreground">
              <div>{t('advisors.empty')}</div>
              {query || domain !== 'all' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setDomain('all');
                  }}
                >
                  {t('advisors.clearFilter')}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-0.5">
              {items.map((item, index) => {
                const isSelected = item.id === selectedId;
                const isActive = index === clampedIndex;
                const isAdvisory = item.mode === 'advisory';
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                      isSelected ? 'bg-selected' : isActive ? 'bg-accent' : 'hover:bg-accent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-foreground">{item.name}</span>
                        <Badge
                          variant={isAdvisory ? 'secondary' : 'default'}
                          className="gap-1 px-1.5 py-0 text-xs"
                        >
                          {isAdvisory ? (
                            <Eye aria-hidden="true" className="size-3" />
                          ) : (
                            <Wrench aria-hidden="true" className="size-3" />
                          )}
                          <span>
                            {isAdvisory ? t('advisors.modeAdvisory') : t('advisors.modeExecution')}
                          </span>
                        </Badge>
                        {item.source !== 'builtin' ? (
                          <Badge variant="outline" className="px-1.5 py-0 text-xs">
                            {item.source === 'project'
                              ? t('advisors.sourceProject')
                              : t('advisors.sourceUser')}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {item.summary}
                      </div>
                    </div>
                    {isSelected ? (
                      <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {catalog?.issues.length ? (
          <div className="border-t border-border-subtle bg-sidebar px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => setIssuesOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 font-medium text-destructive"
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle aria-hidden="true" className="size-3.5" />
                <span>{t('advisors.issuesCount', { count: catalog.issues.length })}</span>
              </span>
              <span>{issuesOpen ? t('advisors.collapse') : t('advisors.expand')}</span>
            </button>
            {issuesOpen ? (
              <div className="mt-1.5 space-y-1 font-mono text-xs text-muted-foreground">
                {catalog.issues.map((issue) => (
                  <div key={`${issue.source}:${issue.filePath}`}>
                    <div className="text-foreground">{issue.filePath}</div>
                    <div>{issue.message}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
