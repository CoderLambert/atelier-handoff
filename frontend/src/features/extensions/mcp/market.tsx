/**
 * @file 提供全屏 MCP 市场：分类推荐、官方 Registry 检索与 GitHub 配置导入。
 * @implementation 复用 SkillHub 市场全屏布局，默认展示 6 类实测兼容的精选推荐，搜索时融合本地精选、官方 Registry 与 GitHub 链接解析。
 * @updated 2026-12-09T01:25:00-06:00
 */
import {
  BookOpen,
  Braces,
  ChevronRight,
  Cloud,
  Database,
  Globe,
  Plug,
  Search,
  Users,
} from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import type { Extension } from '@shared/types';
import {
  MCP_MARKET_CATEGORIES,
  filterCuratedMcpCatalog,
  isGithubMcpUrl,
  sortMcpPreviewEntries,
  type McpCuratedItem,
  type McpMarketCategory,
} from '@shared/extensions/mcp-catalog';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { usePublicExtensionPreview } from '@/use-query/extensions/use-public-extension-preview';
import {
  extensionKeys,
  messageOf,
  useScopedExtensions,
  type ExtensionScope,
  type PublicEntry,
} from '../api';
import { ActionButton, ErrorMessage, FeatureDialog } from '../components';
import { McpMarketDetail, type McpMarketSelection } from './market-detail';
import {
  curatedSummary,
  mcpCategoryLabelKeys,
  mcpCategoryTone,
  mcpTransportHintKeys,
} from './market-model';

const mcpCategoryIcons = {
  'docs-search': BookOpen,
  'dev-engineering': Braces,
  'browser-automation': Globe,
  'database-data': Database,
  'collaboration-docs': Users,
  'cloud-ops': Cloud,
} as const satisfies Record<McpMarketCategory, typeof BookOpen>;

function McpCategoryIcon({ category }: { category?: McpMarketCategory }) {
  const Icon = category ? mcpCategoryIcons[category] : Plug;
  const tone = category ? mcpCategoryTone[category] : 'default';
  return (
    <span className="market-category-icon" data-tone={tone} aria-hidden="true">
      <Icon aria-hidden="true" />
    </span>
  );
}

export function McpMarket({
  scope,
  projectName,
  onClose,
  onSaved,
  onOpenAndTest,
}: {
  scope: ExtensionScope;
  projectName?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onOpenAndTest?: (item: Extension) => void;
}) {
  const { t, locale } = useUiTranslation('extensions');
  const busy = useIsMutating({ mutationKey: extensionKeys.mutations(scope) }) > 0;
  const detailId = useId();
  const resultScroll = useRef<HTMLDivElement>(null);
  const detailScroll = useRef<HTMLDivElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const restoring = useRef(false);
  const resultPosition = useRef(0);

  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<McpMarketCategory | ''>('');
  const [selected, setSelected] = useState<McpMarketSelection>();
  const [statusMessage, setStatusMessage] = useState('');

  const extensions = useScopedExtensions(scope);
  const installedKeys = new Set(
    (extensions.data ?? [])
      .filter((item) => item.kind === 'mcp')
      .flatMap((item) => [item.origin?.key, item.name].filter(Boolean) as string[]),
  );

  const isGithub = isGithubMcpUrl(query);
  const remoteSource = !query ? '' : isGithub ? query : `registry:${query}`;
  const remoteQuery = usePublicExtensionPreview(scope, {
    source: remoteSource,
    kind: 'mcp',
  });

  const curatedItems = isGithub ? [] : filterCuratedMcpCatalog(query, category);
  const curatedIds = new Set(curatedItems.map((item) => item.id));
  const remoteEntries = sortMcpPreviewEntries(
    (remoteQuery.data ?? []).filter((entry) => isGithub || !curatedIds.has(entry.key)),
  );
  const totalCount = curatedItems.length + (query ? remoteEntries.length : 0);

  const selectedKey = selected
    ? selected.kind === 'curated'
      ? selected.item.id
      : `${selected.source}:${selected.entry.key}`
    : undefined;

  useLayoutEffect(() => {
    if (selectedKey) {
      detailHeading.current?.focus({ preventScroll: true });
      if (detailScroll.current) detailScroll.current.scrollTop = 0;
    } else if (restoring.current) {
      restoring.current = false;
      if (resultScroll.current) resultScroll.current.scrollTop = resultPosition.current;
      opener.current?.focus({ preventScroll: true });
    }
  }, [selectedKey]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = input.trim();
    setCategory('');
    setSelected(undefined);
    setStatusMessage('');
    if (resultScroll.current) resultScroll.current.scrollTop = 0;
    if (next === query && remoteSource) void remoteQuery.refetch();
    else setQuery(next);
  }

  function handleBack() {
    restoring.current = true;
    setSelected(undefined);
  }

  function openCurated(item: McpCuratedItem, button: HTMLButtonElement) {
    opener.current = button;
    resultPosition.current = resultScroll.current?.scrollTop ?? 0;
    setSelected({ kind: 'curated', item });
  }

  function openRemote(entry: PublicEntry, button: HTMLButtonElement) {
    opener.current = button;
    resultPosition.current = resultScroll.current?.scrollTop ?? 0;
    setSelected({ kind: 'entry', entry, source: entry.location });
  }

  function handleSaved(message: string) {
    setStatusMessage(message);
    onSaved(message);
  }

  return (
    <FeatureDialog
      title={t('mcpMarket.title')}
      className="market-catalog-dialog"
      description={t('market.installTo', {
        name: projectName ?? (scope.type === 'project' ? scope.projectId : ''),
      })}
      busy={busy}
      onClose={onClose}
    >
      <div className="market-catalog-content">
        <div className="ext-market skillhub-market">
          <div
            className="market-categories"
            role="group"
            aria-label={t('mcpMarket.categoryLabel')}
            hidden={Boolean(selected) || isGithub}
          >
            {(['', ...MCP_MARKET_CATEGORIES] as const).map((value) => (
              <ActionButton
                key={value || 'all'}
                variant={value === category ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={value === category}
                onClick={() => {
                  setCategory(value);
                  if (resultScroll.current) resultScroll.current.scrollTop = 0;
                }}
              >
                {value ? t(mcpCategoryLabelKeys[value]) : t('market.allCategories')}
              </ActionButton>
            ))}
          </div>

          <form className="skillhub-search" onSubmit={handleSearch} hidden={Boolean(selected)}>
            <label className="ext-search">
              <Search aria-hidden="true" />
              <Input
                type="search"
                name="q"
                autoComplete="off"
                placeholder={t('mcpMarket.searchPlaceholder')}
                aria-label={t('mcpMarket.searchLabel')}
                value={input}
                maxLength={240}
                onChange={(event) => {
                  const next = event.target.value;
                  setInput(next);
                  if (!next.trim() && query) setQuery('');
                }}
              />
            </label>
            <ActionButton type="submit" variant="default" disabled={busy}>
              {t('market.search')}
            </ActionButton>
          </form>

          <p className="sr-only" role="status">
            {statusMessage}
          </p>

          <div className="skillhub-browser">
            <section
              className="skillhub-results"
              aria-label={t('market.resultsLabel')}
              aria-busy={remoteQuery.isFetching}
              hidden={Boolean(selected)}
            >
              <p className="market-result-count" role="status">
                {remoteQuery.isFetching
                  ? t('market.searching')
                  : t('market.resultsCount', {
                      label: query
                        ? isGithub
                          ? t('mcpMarket.githubResults')
                          : `「${query}」`
                        : t('mcpMarket.recommended'),
                      count: totalCount,
                    })}
              </p>

              <div ref={resultScroll} className="skillhub-result-scroll">
                <ErrorMessage
                  error={remoteQuery.error && messageOf(remoteQuery.error, scope.type)}
                />

                {!remoteQuery.isFetching && totalCount === 0 ? (
                  <p className="skillhub-empty">{t('mcpMarket.empty')}</p>
                ) : null}

                {curatedItems.length > 0 ? (
                  <>
                    {query ? (
                      <p className="mcp-market-section-label">{t('mcpMarket.curatedSection')}</p>
                    ) : null}
                    <ul className="market-catalog-list">
                      {curatedItems.map((item) => {
                        const isInstalled = installedKeys.has(item.id);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              className="market-result"
                              aria-controls={detailId}
                              disabled={busy}
                              onClick={(event) => openCurated(item, event.currentTarget)}
                            >
                              <McpCategoryIcon category={item.category} />
                              <span className="market-result-copy">
                                <span className="market-result-title">
                                  <strong>{item.title}</strong>
                                  <span className="market-row-category">
                                    {t(mcpCategoryLabelKeys[item.category])}
                                  </span>
                                  {item.official ? (
                                    <span className="market-row-category">
                                      {t('mcpMarket.officialBadge')}
                                    </span>
                                  ) : null}
                                  {isInstalled ? (
                                    <span className="market-row-category">
                                      {t('market.imported')}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="market-result-summary">
                                  {curatedSummary(item, locale)}
                                </span>
                              </span>
                              <span className="market-result-meta">
                                <span>{item.publisher}</span>
                                <span>{t(mcpTransportHintKeys[item.transportHint])}</span>
                              </span>
                              <ChevronRight aria-hidden="true" className="market-result-arrow" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : null}

                {query && remoteEntries.length > 0 ? (
                  <>
                    <p className="mcp-market-section-label">
                      {t(isGithub ? 'mcpMarket.githubSection' : 'mcpMarket.registrySection')}
                    </p>
                    <ul className="market-catalog-list">
                      {remoteEntries.map((entry) => {
                        const isInstalled = installedKeys.has(entry.key);
                        const transportMode = entry.transport?.type;
                        return (
                          <li key={`${entry.location}:${entry.key}`}>
                            <button
                              type="button"
                              className="market-result"
                              aria-controls={detailId}
                              disabled={busy}
                              onClick={(event) => openRemote(entry, event.currentTarget)}
                            >
                              <McpCategoryIcon />
                              <span className="market-result-copy">
                                <span className="market-result-title">
                                  <strong>{entry.name}</strong>
                                  {entry.issue ? (
                                    <span className="market-row-category">
                                      {t('mcpMarket.incompatibleBadge')}
                                    </span>
                                  ) : null}
                                  {isInstalled ? (
                                    <span className="market-row-category">
                                      {t('market.imported')}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="market-result-summary">
                                  {entry.description || entry.key}
                                </span>
                              </span>
                              <span className="market-result-meta">
                                <span>{entry.key}</span>
                                <span>
                                  {transportMode
                                    ? t(
                                        transportMode === 'http'
                                          ? 'mcpMarket.transportHttp'
                                          : 'mcpMarket.transportStdio',
                                      )
                                    : t('mcpMarket.viewDetails')}
                                </span>
                              </span>
                              <ChevronRight aria-hidden="true" className="market-result-arrow" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : null}
              </div>
            </section>

            {selected ? (
              <McpMarketDetail
                scope={scope}
                selection={selected}
                detailId={detailId}
                detailHeading={detailHeading}
                detailScroll={detailScroll}
                onBack={handleBack}
                onSaved={handleSaved}
                onOpenAndTest={
                  onOpenAndTest
                    ? (item) => {
                        onClose();
                        onOpenAndTest(item);
                      }
                    : undefined
                }
              />
            ) : null}
          </div>
        </div>
      </div>
    </FeatureDialog>
  );
}
