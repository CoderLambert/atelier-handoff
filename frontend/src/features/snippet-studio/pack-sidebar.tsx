/**
 * @file 渲染代码片段工作台左侧片段包导航栏（关键词检索、四源分层筛选、骨架/错误/空态引导及底部新建与导入操作栏）。
 * @implementation 采用固定 264px Operate 侧栏骨架，支持 tablist 键盘方向键导航、搜索一键清除与无原生表单控件约束。
 * @updated 2026-12-30T19:15:00+08:00
 */
import { useRef, type KeyboardEvent } from 'react';
import { AlertCircle, FileUp, Plus, RotateCw, Search, X } from 'lucide-react';
import type { SnippetPackSourceLayer, SnippetPackSummary } from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

export type LayerFilter = 'all' | SnippetPackSourceLayer;

export interface PackSidebarProps {
  readonly packs: readonly SnippetPackSummary[];
  readonly isLoading?: boolean;
  readonly isError?: boolean;
  readonly onRetry?: () => void;
  readonly selectedKey: string | null;
  readonly layerFilter: LayerFilter;
  readonly searchQuery: string;
  readonly onLayerFilterChange: (layer: LayerFilter) => void;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onSelectPack: (pack: SnippetPackSummary) => void;
  readonly onCreateNewPack: () => void;
  readonly onOpenImportDialog: () => void;
}

const LAYER_OPTIONS: readonly LayerFilter[] = ['all', 'project', 'user', 'plugin', 'builtin'];

export function packKeyOf(layer: SnippetPackSourceLayer, id: string): string {
  return `${layer}:${id}`;
}

export function PackSidebar({
  packs,
  isLoading = false,
  isError = false,
  onRetry,
  selectedKey,
  layerFilter,
  searchQuery,
  onLayerFilterChange,
  onSearchQueryChange,
  onSelectPack,
  onCreateNewPack,
  onOpenImportDialog,
}: PackSidebarProps) {
  const { t } = useUiTranslation('workbench');
  const layerTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const q = searchQuery.trim().toLowerCase();

  const filtered = packs.filter((pack) => {
    if (layerFilter !== 'all' && pack.layer !== layerFilter) return false;
    if (!q) return true;
    return (
      pack.id.toLowerCase().includes(q) ||
      pack.name.toLowerCase().includes(q) ||
      pack.languages.some((l) => l.toLowerCase().includes(q)) ||
      (pack.description?.toLowerCase().includes(q) ?? false)
    );
  });

  const handleLayerKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % LAYER_OPTIONS.length;
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + LAYER_OPTIONS.length) % LAYER_OPTIONS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = LAYER_OPTIONS.length - 1;
    else return;
    event.preventDefault();
    const target = LAYER_OPTIONS[nextIdx];
    if (target) {
      onLayerFilterChange(target);
      layerTabRefs.current[nextIdx]?.focus();
    }
  };

  const hasActiveFilter = layerFilter !== 'all' || q.length > 0;

  return (
    <aside className="flex min-h-0 flex-col border-r border-border bg-muted/20">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            spellCheck={false}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={t('snippetStudio.searchPlaceholder')}
            aria-label={t('snippetStudio.searchPlaceholder')}
            className="h-8 pr-7 pl-8 text-xs"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label={t('snippetStudio.clearSearch')}
              onClick={() => onSearchQueryChange('')}
              className="absolute top-1/2 right-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div
          className="flex min-w-0 items-center gap-0.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label={t('snippetStudio.field.scope')}
        >
          {LAYER_OPTIONS.map((layer, idx) => {
            const active = layerFilter === layer;
            return (
              <button
                key={layer}
                ref={(el) => {
                  layerTabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onLayerFilterChange(layer)}
                onKeyDown={(ev) => handleLayerKeyDown(ev, idx)}
                className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'bg-secondary text-secondary-foreground'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }`}
              >
                {t(`snippetStudio.layer.${layer}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isLoading && packs.length === 0 ? (
          <div className="flex flex-col gap-1.5 p-1" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex flex-col gap-1.5 rounded-md border border-border/50 bg-background/60 px-2.5 py-2.5"
              >
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
              </div>
            ))}
          </div>
        ) : isError && packs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">{t('snippetStudio.loadFailed')}</p>
            {onRetry ? (
              <Button type="button" size="xs" variant="outline" onClick={onRetry}>
                <RotateCw className="mr-1 h-3 w-3" aria-hidden="true" />
                {t('snippetStudio.retry')}
              </Button>
            ) : null}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <p className="text-xs text-muted-foreground">{t('snippetStudio.emptyPacks')}</p>
            {hasActiveFilter ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  onLayerFilterChange('all');
                  onSearchQueryChange('');
                }}
              >
                {t('snippetStudio.resetFilter')}
              </Button>
            ) : (
              <Button type="button" size="xs" variant="outline" onClick={onCreateNewPack}>
                <Plus className="mr-1 h-3 w-3" aria-hidden="true" />
                {t('snippetStudio.newPack')}
              </Button>
            )}
          </div>
        ) : (
          <ul className="snippet-studio-pack-list flex flex-col gap-1">
            {filtered.map((pack) => {
              const key = packKeyOf(pack.layer, pack.id);
              const selected = key === selectedKey;
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelectPack(pack)}
                    className={`group relative flex w-full flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected
                        ? 'border-primary/35 bg-accent/80 text-accent-foreground'
                        : 'border-transparent hover:border-border/60 hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium leading-tight">
                        {pack.name}
                      </span>
                      <Badge
                        variant="outline"
                        className="shrink-0 whitespace-nowrap px-1.5 py-0 text-xs font-normal"
                      >
                        {t(`snippetStudio.layer.${pack.layer}`)}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate font-mono">{pack.languages.join(', ')}</span>
                      <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 font-mono tabular-nums">
                        {pack.snippetCount}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-t border-border bg-card/50 p-2.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="flex-1 justify-center gap-1 whitespace-nowrap text-xs"
          onClick={onCreateNewPack}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('snippetStudio.newPack')}
        </Button>
        <AppTooltip content={t('snippetStudio.importVscode')}>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            aria-label={t('snippetStudio.importVscode')}
            onClick={onOpenImportDialog}
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
    </aside>
  );
}
