/**
 * @file 底部工具栏「顾问」触发按钮与宽版主从双栏选择器 Popover。
 * @implementation 支持受控开关、/advisor 唤起、搜索与领域筛选、键盘导航、右侧实时详情预览与异常文件折叠提示。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Eye,
  Layers,
  Search,
  UserCheck,
  Wrench,
} from 'lucide-react';
import type { AdvisorCatalogItem, AdvisorCatalogResponse } from '@shared/advisors';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { filterAdvisorItems } from '../advisor-ui-model';
import { AdvisorCopyPromptButton } from './advisor-copy-prompt-button';
import { AdvisorDetailSections, AdvisorDomainIcon } from './advisor-detail-content';
import { AppTooltip } from '@components/ui/tooltip';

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
  onOpenImport,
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
  onOpenImport?: () => void;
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
  const listboxRef = useRef<HTMLDivElement>(null);
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const navSourceRef = useRef<'keyboard' | 'pointer'>('pointer');

  const issues = catalog?.issues ?? [];
  const items = useMemo(
    () => filterAdvisorItems(catalog?.items ?? [], query, domain),
    [catalog?.items, query, domain],
  );
  const isEnglish = locale === 'en';
  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;
  const previewItem = clampedIndex >= 0 ? items[clampedIndex] : undefined;

  useEffect(() => {
    if (!open) return;
    const selectedIdx = selectedId ? items.findIndex((item) => item.id === selectedId) : -1;
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [query, domain, open, selectedId, items]);

  useEffect(() => {
    if (!open) return;
    if (initialQuery !== undefined) setQuery(initialQuery);
    const frame = requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open || clampedIndex < 0 || navSourceRef.current !== 'keyboard') return;
    const activeEl = listboxRef.current?.querySelector<HTMLElement>(
      `[data-advisor-index="${clampedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, clampedIndex]);

  useEffect(() => {
    if (previewScrollRef.current) {
      previewScrollRef.current.scrollTop = 0;
    }
  }, [previewItem?.id]);

  function commitSelection(target: AdvisorCatalogItem) {
    onSelect(target);
    setOpen(false);
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (items.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      navSourceRef.current = 'keyboard';
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      navSourceRef.current = 'keyboard';
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (event.key === 'Enter' && previewItem) {
      event.preventDefault();
      commitSelection(previewItem);
    }
  }

  const triggerTooltip = open
    ? undefined
    : disabled && disabledReason
      ? disabledReason
      : t('advisors.triggerTooltip');

  return (
    <Popover open={open && !disabled} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <AppTooltip content={triggerTooltip}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={t('advisors.triggerLabel')}
            data-active={selectedId || open ? 'true' : undefined}
            className="composer-advisor-trigger"
          >
            <UserCheck aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{t('advisors.triggerLabel')}</span>
          </Button>
        </AppTooltip>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={10}
        className="flex h-[min(480px,var(--radix-popover-content-available-height))] w-[min(680px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-popover p-0 shadow-(--ui-shadow-overlay)"
      >
        {workspaceFree ? (
          <div className="border-b border-border-subtle bg-sidebar px-4 py-1.5 text-xs text-muted-foreground">
            {t('advisors.workspaceFreeHint')}
          </div>
        ) : null}

        <div className="flex shrink-0 items-center gap-2.5 border-b border-border-subtle px-4 py-2.5">
          <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('advisors.searchPlaceholder')}
            aria-label={t('advisors.searchPlaceholder')}
            className="h-7 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          {onOpenImport ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenImport();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border-subtle bg-sidebar px-2 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <Download aria-hidden="true" className="size-3" />
              <span>{t('advisors.importButton')}</span>
            </button>
          ) : null}
          <kbd className="hidden shrink-0 rounded-md border border-border-subtle bg-sidebar px-1.5 py-0.5 font-mono text-2xs text-muted-foreground sm:inline-block">
            {t('advisors.escHint')}
          </kbd>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle px-3.5 py-2">
          <button
            type="button"
            onClick={() => setDomain('all')}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
              domain === 'all'
                ? 'bg-selected text-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            }`}
          >
            {t('advisors.domainAll')}
          </button>
          {(catalog?.domains ?? []).map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setDomain(entry.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                domain === entry.id
                  ? 'bg-selected text-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {isEnglish ? entry.labelEn : entry.label}
            </button>
          ))}
        </div>

        {isPending ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-muted-foreground">
            {t('advisors.loading')}
          </div>
        ) : isError ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
            <div>{t('advisors.loadFailed')}</div>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              {t('advisors.retry')}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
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
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden md:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
            <div
              ref={listboxRef}
              className="min-h-0 overflow-y-auto overscroll-contain p-2"
              role="listbox"
            >
              <div className="space-y-1">
                {items.map((item, index) => {
                  const isSelected = item.id === selectedId;
                  const isActive = index === clampedIndex;
                  const isAdvisory = item.mode === 'advisory';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      data-advisor-index={index}
                      aria-selected={isSelected}
                      onMouseEnter={() => {
                        navSourceRef.current = 'pointer';
                        setActiveIndex(index);
                      }}
                      onClick={() => commitSelection(item)}
                      className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                        isActive ? 'bg-selected' : 'hover:bg-accent/70'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border-subtle ${
                          isActive ? 'bg-card text-foreground' : 'bg-sidebar text-muted-foreground'
                        }`}
                      >
                        <AdvisorDomainIcon domain={item.domain} className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {item.name}
                          </span>
                          <Badge
                            variant={isAdvisory ? 'secondary' : 'default'}
                            className="h-4.5 gap-1 rounded-md px-1.5 py-0 text-2xs font-normal"
                          >
                            {isAdvisory ? (
                              <Eye aria-hidden="true" className="size-2.5" />
                            ) : (
                              <Wrench aria-hidden="true" className="size-2.5" />
                            )}
                            <span>
                              {isAdvisory
                                ? t('advisors.modeAdvisory')
                                : t('advisors.modeExecution')}
                            </span>
                          </Badge>
                          {item.members?.length ? (
                            <Badge
                              variant="outline"
                              className="h-4.5 gap-1 rounded-md px-1.5 py-0 text-2xs font-normal"
                            >
                              <Layers aria-hidden="true" className="size-2.5" />
                              <span>
                                {t('advisors.compositeBadge', { count: item.members.length })}
                              </span>
                            </Badge>
                          ) : null}
                          {item.source !== 'builtin' ? (
                            <Badge
                              variant="outline"
                              className="h-4.5 rounded-md px-1.5 py-0 text-2xs"
                            >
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
            </div>

            {previewItem ? (
              <div className="hidden min-h-0 flex-col overflow-hidden border-l border-border-subtle bg-sidebar/40 md:flex">
                <div
                  ref={previewScrollRef}
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5"
                >
                  <div className="mb-3">
                    <div className="text-sm font-semibold text-foreground">{previewItem.name}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={previewItem.mode === 'advisory' ? 'secondary' : 'default'}
                        className="rounded-md px-2 py-0.5 text-2xs font-normal"
                      >
                        {previewItem.mode === 'advisory'
                          ? t('advisors.modeAdvisoryDetail')
                          : t('advisors.modeExecutionDetail')}
                      </Badge>
                      {previewItem.members?.length ? (
                        <Badge
                          variant="outline"
                          className="gap-1 rounded-md px-2 py-0.5 text-2xs font-normal"
                        >
                          <Layers aria-hidden="true" className="size-3" />
                          <span>
                            {t('advisors.compositeBadge', { count: previewItem.members.length })}
                          </span>
                        </Badge>
                      ) : null}
                      <span className="rounded-md bg-sidebar px-2 py-0.5 text-2xs text-muted-foreground">
                        {t('advisors.tokenEstimate', { count: previewItem.estimatedTokens })}
                      </span>
                    </div>
                  </div>
                  <AdvisorDetailSections
                    advisor={previewItem}
                    catalogItems={catalog?.items}
                    compact
                  />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border-subtle px-4 py-2.5">
                  <AdvisorCopyPromptButton advisor={previewItem} catalogItems={catalog?.items} />
                  <Button
                    type="button"
                    size="sm"
                    variant={previewItem.id === selectedId ? 'secondary' : 'default'}
                    onClick={() => commitSelection(previewItem)}
                    className="h-7.5 rounded-lg px-3 text-xs"
                  >
                    {previewItem.id === selectedId
                      ? t('advisors.attachedAction')
                      : t('advisors.attachAction')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {issues.length ? (
          <div className="border-t border-border-subtle bg-sidebar px-4 py-2 text-xs">
            <button
              type="button"
              onClick={() => setIssuesOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 font-medium text-destructive"
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle aria-hidden="true" className="size-3.5" />
                <span>{t('advisors.issuesCount', { count: issues.length })}</span>
              </span>
              <span>{issuesOpen ? t('advisors.collapse') : t('advisors.expand')}</span>
            </button>
            {issuesOpen ? (
              <div className="mt-1.5 space-y-1 font-mono text-xs text-muted-foreground">
                {issues.map((issue) => (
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
