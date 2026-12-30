/**
 * @file API Studio GraphQL Schema Explorer 交互式文档与查询/变量生成器组件。
 * @implementation 编排 graphql-explorer 子模块（ExplorerHeader、ExplorerList、ExplorerDetail），维护标签页/搜索/导航历史状态与查询生成回调。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  generateGraphqlFieldSnippet,
  generateGraphqlOperation,
  getSchemaType,
  hasGraphqlIntrospectionSchema,
  searchGraphqlSchema,
  type GraphqlGeneratedOperation,
  type GraphqlSchemaField,
  type GraphqlSchemaModel,
  type GraphqlSchemaSearchHit,
  type GraphqlSchemaType,
} from '../../shared/graphql.js';
import type { StudioMessageKey } from '../i18n.js';
import type { GraphqlSchemaCacheEntry } from '../store.js';
import { ExplorerDetail } from './graphql-explorer/ExplorerDetail.js';
import { ExplorerHeader } from './graphql-explorer/ExplorerHeader.js';
import { ExplorerList } from './graphql-explorer/ExplorerList.js';
import {
  EXPLORER_TABS,
  type ActiveFieldSelection,
  type ExplorerTab,
  type SelectionTarget,
} from './graphql-explorer/types.js';
import type { HostUiKit } from './ui-types.js';

export interface GraphqlSchemaExplorerProps {
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  schemaEntry: GraphqlSchemaCacheEntry | null;
  introspecting: boolean;
  error: string | null;
  responseBodyText: string | null;
  onFetchSchema: () => Promise<{ ok: boolean; error?: string }>;
  onLoadSchemaText: (raw: string, sourceLabel?: string) => { ok: boolean; error?: string };
  onClearSchema: () => void;
  onApplyOperation: (generated: GraphqlGeneratedOperation) => void;
  onInsertSnippet: (
    snippet: string,
    rootKind: 'query' | 'mutation' | 'subscription',
    field: GraphqlSchemaField,
  ) => void;
  onClose: () => void;
}

export function GraphqlSchemaExplorer({
  ui,
  t,
  schemaEntry,
  introspecting,
  error,
  responseBodyText,
  onFetchSchema,
  onLoadSchemaText,
  onClearSchema,
  onApplyOperation,
  onInsertSnippet,
  onClose,
}: GraphqlSchemaExplorerProps): React.ReactElement {
  const { Input } = ui;

  const [activeTab, setActiveTab] = useState<ExplorerTab>('queries');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<SelectionTarget | null>(null);
  const [navStack, setNavStack] = useState<SelectionTarget[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const tabRefs = useRef<Partial<Record<ExplorerTab, HTMLButtonElement | null>>>({});

  const schema: GraphqlSchemaModel | null = schemaEntry?.schema ?? null;
  const responseHasSchema = useMemo(
    () => Boolean(responseBodyText && hasGraphqlIntrospectionSchema(responseBodyText)),
    [responseBodyText],
  );

  const searchHits = useMemo<GraphqlSchemaSearchHit[]>(() => {
    if (!schema || !searchQuery.trim()) return [];
    return searchGraphqlSchema(schema, searchQuery, 60);
  }, [schema, searchQuery]);

  const effectiveTab: ExplorerTab = useMemo(() => {
    if (!schema) return activeTab;
    if (activeTab === 'queries' && schema.queries.length === 0) {
      if (schema.mutations.length > 0) return 'mutations';
      if (schema.types.length > 0) return 'types';
    }
    return activeTab;
  }, [schema, activeTab]);

  const selectWithHistory = (next: SelectionTarget) => {
    if (selected && (selected.kind !== next.kind || selected.name !== next.name)) {
      setNavStack((prev) => [...prev.slice(-15), selected]);
    }
    setSelected(next);
  };

  const handleJumpToType = (typeName: string) => {
    if (!getSchemaType(schema, typeName)) return;
    setActiveTab('types');
    selectWithHistory({ kind: 'type', name: typeName });
  };

  const handleBack = () => {
    const prev = navStack[navStack.length - 1];
    if (!prev) return;
    setNavStack((s) => s.slice(0, -1));
    setSelected(prev);
    if (prev.kind === 'query') setActiveTab('queries');
    else if (prev.kind === 'mutation') setActiveTab('mutations');
    else if (prev.kind === 'subscription') setActiveTab('subscriptions');
    else setActiveTab('types');
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: ExplorerTab) => {
    const idx = EXPLORER_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % EXPLORER_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + EXPLORER_TABS.length) % EXPLORER_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = EXPLORER_TABS.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const target = EXPLORER_TABS[nextIdx];
      if (!target) return;
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  };

  const activeField: ActiveFieldSelection | null = useMemo(() => {
    if (!schema || !selected || selected.kind === 'type') return null;
    const list =
      selected.kind === 'query'
        ? schema.queries
        : selected.kind === 'mutation'
          ? schema.mutations
          : schema.subscriptions;
    const field = list.find((f) => f.name === selected.name);
    return field ? { rootKind: selected.kind, field } : null;
  }, [schema, selected]);

  const activeType: GraphqlSchemaType | null = useMemo(() => {
    if (!schema || !selected || selected.kind !== 'type') return null;
    return getSchemaType(schema, selected.name) ?? null;
  }, [schema, selected]);

  const handleApplyGenerated = (
    rootKind: 'query' | 'mutation' | 'subscription',
    fieldName: string,
  ) => {
    if (!schema) return;
    const generated = generateGraphqlOperation(schema, rootKind, fieldName, { maxDepth: 2 });
    if (!generated) return;
    onApplyOperation(generated);
  };

  const handleInsertField = (
    rootKind: 'query' | 'mutation' | 'subscription',
    field: GraphqlSchemaField,
  ) => {
    if (!schema) return;
    const snippet = generateGraphqlFieldSnippet(schema, field, { maxDepth: 2 });
    onInsertSnippet(snippet, rootKind, field);
  };

  const tabCounts: Record<ExplorerTab, number> = {
    queries: schema?.stats.queries ?? 0,
    mutations: schema?.stats.mutations ?? 0,
    subscriptions: schema?.stats.subscriptions ?? 0,
    types: schema?.stats.totalTypes ?? 0,
  };

  const tabLabels: Record<ExplorerTab, string> = {
    queries: t('gqlExplorerTabQueries'),
    mutations: t('gqlExplorerTabMutations'),
    subscriptions: t('gqlExplorerTabSubscriptions'),
    types: t('gqlExplorerTabTypes'),
  };

  return (
    <section
      id="as-gql-explorer-panel"
      className="as-gql-explorer"
      aria-label={t('gqlExplorerTitle')}
    >
      <ExplorerHeader
        ui={ui}
        t={t}
        schema={schema}
        introspecting={introspecting}
        responseHasSchema={responseHasSchema}
        responseBodyText={responseBodyText}
        pasteOpen={pasteOpen}
        pasteText={pasteText}
        onTogglePaste={() => setPasteOpen((v) => !v)}
        onPasteTextChange={setPasteText}
        onFetchSchema={onFetchSchema}
        onLoadSchemaText={onLoadSchemaText}
        onParsePastedSchema={() => {
          const res = onLoadSchemaText(pasteText, 'pasted-json');
          if (res.ok) {
            setPasteOpen(false);
            setPasteText('');
          }
        }}
        onClear={() => {
          onClearSchema();
          setSelected(null);
          setNavStack([]);
        }}
        onClose={onClose}
      />

      {error && (
        <div className="as-ws-inline-error" role="alert" style={{ margin: '6px 10px' }}>
          {error}
        </div>
      )}

      {!schema ? (
        <div className="as-gql-explorer-empty">
          <span>{t('gqlExplorerEmpty')}</span>
        </div>
      ) : (
        <>
          <div className="as-gql-explorer-controls">
            <div className="as-gql-explorer-search">
              <Search size={12} className="as-gql-search-icon" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('gqlExplorerSearchPlaceholder')}
                aria-label={t('gqlExplorerSearchPlaceholder')}
                className="h-7 flex-1 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="as-icon-btn"
                  aria-label={t('gqlClearSearch')}
                  onClick={() => setSearchQuery('')}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {!searchQuery.trim() && (
              <div
                className="as-gql-explorer-tabs"
                role="tablist"
                aria-label={t('gqlExplorerTitle')}
              >
                {EXPLORER_TABS.map((tab) => {
                  const isActive = effectiveTab === tab;
                  return (
                    <button
                      key={tab}
                      ref={(el) => {
                        tabRefs.current[tab] = el;
                      }}
                      id={`as-gql-tab-${tab}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-controls={`as-gql-panel-${tab}`}
                      tabIndex={isActive ? 0 : -1}
                      className={`as-gql-explorer-tab ${isActive ? 'active' : ''}`}
                      onClick={() => setActiveTab(tab)}
                      onKeyDown={(e) => handleTabKeyDown(e, tab)}
                    >
                      <span>{tabLabels[tab]}</span>
                      <span className="as-gql-tab-count as-tabular">{tabCounts[tab]}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            id={searchQuery.trim() ? 'as-gql-panel-search' : `as-gql-panel-${effectiveTab}`}
            role={searchQuery.trim() ? 'region' : 'tabpanel'}
            aria-label={searchQuery.trim() ? t('gqlExplorerSearchPlaceholder') : undefined}
            aria-labelledby={searchQuery.trim() ? undefined : `as-gql-tab-${effectiveTab}`}
            className="as-gql-explorer-body"
          >
            <ExplorerList
              t={t}
              schema={schema}
              searchQuery={searchQuery}
              searchHits={searchHits}
              effectiveTab={effectiveTab}
              selected={selected}
              onSelect={selectWithHistory}
            />

            <ExplorerDetail
              t={t}
              schema={schema}
              activeField={activeField}
              activeType={activeType}
              canGoBack={navStack.length > 0}
              onBack={handleBack}
              onJumpToType={handleJumpToType}
              onApplyGenerated={handleApplyGenerated}
              onInsertField={handleInsertField}
            />
          </div>
        </>
      )}
    </section>
  );
}
