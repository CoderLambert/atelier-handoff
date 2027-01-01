/**
 * @file Orca 官方与社区扩展列表。
 * @implementation Matches reviewed editor releases by official catalog identity and provides their direct installation preview.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, ScanSearch } from 'lucide-react';
import { reviewedOrcaEditors } from '@shared/plugins/orca-editors';
import type { OrcaMarketEntry } from '@shared/plugins/orca-market';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useOrcaMarket } from '@/use-query/plugins/use-orca-market';
import { verifiedAdapter } from './verified-adapters';

const pageSize = 10;
const sourceOptions = ['all', 'official', 'community'] as const;
const compatibilityOptions = ['all', 'reviewedRelease', 'verified', 'unverified'] as const;
const noEntries: readonly OrcaMarketEntry[] = [];
function Filter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (
    | 'all'
    | 'official'
    | 'community'
    | 'reviewedRelease'
    | 'verified'
    | 'unverified'
  )[];
  onChange: (value: string) => void;
}) {
  const { t } = useUiTranslation('plugins');
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="h-8 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`market.${option}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function releaseStatus(entry: OrcaMarketEntry) {
  if (
    entry.source === 'official' &&
    reviewedOrcaEditors.some(
      (editor) =>
        editor.url === entry.url &&
        editor.commit === entry.commit &&
        editor.version === entry.version &&
        entry.id === 'stablyai.orca-' + editor.kind,
    )
  )
    return 'reviewedRelease';
  return verifiedAdapter(entry.id, entry.version, entry.url, entry.commit)
    ? 'verified'
    : 'unverified';
}
export function MarketCatalog({
  onInspect,
  onInstall,
}: {
  onInspect: (url: string) => void;
  onInstall: (source: string) => void;
}) {
  const { t, locale } = useUiTranslation('plugins');
  const catalog = useOrcaMarket();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('all');
  const [compatibility, setCompatibility] = useState('all');
  const [page, setPage] = useState(1);
  const entries = catalog.data?.entries ?? noEntries;
  const rows = useMemo(() => {
    const term = search.toLowerCase().trim();
    return entries.filter((entry) => {
      if (source !== 'all' && source !== entry.source) return false;
      if (compatibility !== 'all' && compatibility !== releaseStatus(entry)) return false;
      return (
        !term ||
        [entry.name, entry.id, entry.description, ...entry.categories, ...entry.contributes]
          .join(' ')
          .toLowerCase()
          .includes(term)
      );
    });
  }, [entries, search, source, compatibility]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    current = Math.min(pages, page);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {catalog.data?.sources.map((item) => (
          <div
            key={item.source}
            className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs"
          >
            <span className="text-foreground font-medium">{t(`market.${item.source}`)}</span>
            <span>
              {t(
                item.error || item.stale
                  ? item.updatedAt
                    ? 'market.stale'
                    : 'market.unavailable'
                  : 'market.fresh',
              )}
            </span>
            {item.updatedAt ? (
              <time dateTime={item.updatedAt}>
                {new Date(item.updatedAt).toLocaleString(locale, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
            ) : null}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={catalog.isFetching}
          onClick={catalog.refresh}
        >
          <RefreshCw className={catalog.isFetching ? 'animate-spin' : undefined} />
          {t('market.refresh')}
        </Button>
      </div>
      <div className="grid grid-cols-[minmax(10rem,1fr)_minmax(6rem,0.35fr)_minmax(9rem,0.5fr)] gap-3">
        <label className="grid gap-1.5 text-xs font-medium">
          {t('market.search')}
          <Input
            type="search"
            value={search}
            placeholder={t('market.searchHint')}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <Filter
          label={t('market.source')}
          value={source}
          options={sourceOptions}
          onChange={(value) => {
            setSource(value);
            setPage(1);
          }}
        />
        <Filter
          label={t('market.compatibility')}
          value={compatibility}
          options={compatibilityOptions}
          onChange={(value) => {
            setCompatibility(value);
            setPage(1);
          }}
        />
      </div>
      {catalog.error ? (
        <p role="alert" className="settings-notice settings-notice-error">
          {t('market.failed')} · {catalog.error.message}
        </p>
      ) : null}
      {catalog.isFetching ? (
        <p role="status" className="text-muted-foreground text-xs">
          {t('market.loading')}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border">
        {rows.length ? (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {rows.slice((current - 1) * pageSize, current * pageSize).map((entry) => {
              const status = releaseStatus(entry);
              return (
                <li
                  key={entry.source + ':' + entry.id + ':' + entry.url}
                  className="flex items-center gap-4 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <strong className="text-sm font-semibold break-words">
                        {entry.name || entry.id}
                      </strong>
                      <span className="text-muted-foreground font-mono text-xs">
                        {t('market.version', { version: entry.version })}
                      </span>
                      {status !== 'unverified' ? (
                        <Badge variant="secondary">{t(`market.${status}`)}</Badge>
                      ) : null}
                    </div>
                    {entry.description ? (
                      <p className="text-muted-foreground line-clamp-2 text-xs leading-relaxed break-words">
                        {entry.description}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground break-all text-xs">
                      {t(`market.${entry.source}`)} · {entry.id}
                    </p>
                  </div>
                  {status === 'reviewedRelease' ? (
                    <Button type="button" size="sm" onClick={() => onInstall('orca:' + entry.url)}>
                      {t('market.preview')}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t('market.inspect', { name: entry.name || entry.id })}
                    onClick={() => onInspect(entry.url)}
                  >
                    <ScanSearch />
                    {t('market.analyze')}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : catalog.data ? (
          <p className="text-muted-foreground p-6 text-sm">{t('market.empty')}</p>
        ) : null}
      </div>
      <div className="flex items-center gap-3 text-xs">
        <span className="text-muted-foreground mr-auto" role="status">
          {t('market.total', { count: rows.length })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={current === 1}
          aria-label={t('market.prev')}
          onClick={() => setPage(current - 1)}
        >
          <ChevronLeft />
        </Button>
        <span>{t('market.page', { page: current, total: pages })}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={current === pages}
          aria-label={t('market.next')}
          onClick={() => setPage(current + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
