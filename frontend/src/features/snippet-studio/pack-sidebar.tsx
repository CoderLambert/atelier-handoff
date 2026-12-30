/**
 * @file 渲染代码片段工作台左侧片段包导航栏（四源分层筛选、关键词检索、新建片段包与 VS Code 导入入口）。
 * @implementation 复用共享 Button、Input、Badge、AppTooltip 与 SegmentedRadioGroup，保持高密度静默克制的 Operate 视觉风格。
 * @updated 2026-12-30T16:26:00+08:00
 */
import { FileUp, Plus, Search } from 'lucide-react';
import type { SnippetPackSourceLayer, SnippetPackSummary } from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

export type LayerFilter = 'all' | SnippetPackSourceLayer;

export interface PackSidebarProps {
  readonly packs: readonly SnippetPackSummary[];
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

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-muted/20">
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={t('snippetStudio.searchPlaceholder')}
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div
          className="flex flex-wrap gap-1"
          role="tablist"
          aria-label={t('snippetStudio.field.scope')}
        >
          {LAYER_OPTIONS.map((layer) => {
            const active = layerFilter === layer;
            return (
              <Button
                key={layer}
                type="button"
                role="tab"
                aria-selected={active}
                size="xs"
                variant={active ? 'secondary' : 'ghost'}
                className="h-6 px-2 text-xs"
                onClick={() => onLayerFilterChange(layer)}
              >
                {t(`snippetStudio.layer.${layer}`)}
              </Button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="flex-1 justify-center gap-1 text-xs"
            onClick={onCreateNewPack}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('snippetStudio.newPack')}
          </Button>
          <AppTooltip content={t('snippetStudio.importVscode')}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-label={t('snippetStudio.importVscode')}
              onClick={onOpenImportDialog}
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {t('snippetStudio.emptyPacks')}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {filtered.map((pack) => {
              const key = packKeyOf(pack.layer, pack.id);
              const selected = key === selectedKey;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onSelectPack(pack)}
                    className={`flex w-full flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'border-primary/40 bg-accent text-accent-foreground'
                        : 'border-transparent hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-medium">{pack.name}</span>
                      <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-xs">
                        {t(`snippetStudio.layer.${pack.layer}`)}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate font-mono">{pack.languages.join(', ')}</span>
                      <span className="shrink-0 tabular-nums">{pack.snippetCount}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
