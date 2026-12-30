/**
 * @file API Studio GraphQL Schema Explorer 交互式文档与查询/变量生成器组件。
 * @implementation 支持一键安全拉取远程 Introspection Schema、从当前响应自动载入或手动粘贴 JSON、按 Queries/Mutations/Subscriptions/Types 分类浏览与实时检索、类型钻取面包屑回退，以及一键生成带变量模板的 GraphQL Operation 或插入字段片段。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileJson,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatGraphqlTypeRef,
  generateGraphqlFieldSnippet,
  getSchemaType,
  generateGraphqlOperation,
  hasGraphqlIntrospectionSchema,
  searchGraphqlSchema,
  unwrapGraphqlTypeRef,
  type GraphqlGeneratedOperation,
  type GraphqlSchemaField,
  type GraphqlSchemaModel,
  type GraphqlSchemaSearchHit,
  type GraphqlSchemaType,
} from '../../shared/graphql.js';
import type { StudioMessageKey } from '../i18n.js';
import type { GraphqlSchemaCacheEntry } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { HostTooltip } from '../host-tooltip.js';

type ExplorerTab = 'queries' | 'mutations' | 'subscriptions' | 'types';

const EXPLORER_TABS: readonly ExplorerTab[] = ['queries', 'mutations', 'subscriptions', 'types'];

interface SelectionTarget {
  kind: 'query' | 'mutation' | 'subscription' | 'type';
  name: string;
}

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
    if (navStack.length === 0) return;
    const prev = navStack[navStack.length - 1]!;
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
      const target = EXPLORER_TABS[nextIdx]!;
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  };

  const activeField: {
    rootKind: 'query' | 'mutation' | 'subscription';
    field: GraphqlSchemaField;
  } | null = useMemo(() => {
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

  const renderTypeLink = (refTypeName: string, formatted: string) => {
    const clickable = Boolean(getSchemaType(schema, refTypeName));
    if (!clickable) {
      return <span className="as-gql-type-token">{formatted}</span>;
    }
    return (
      <button
        type="button"
        className="as-gql-type-link"
        onClick={() => handleJumpToType(refTypeName)}
      >
        {formatted}
      </button>
    );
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
      <div className="as-gql-explorer-header">
        <div className="as-gql-explorer-title">
          <BookOpen size={13} />
          <span>{t('gqlExplorerTitle')}</span>
          {schema && (
            <span className="as-gql-explorer-stats as-tabular">
              {schema.stats.queries} Q · {schema.stats.mutations} M · {schema.stats.totalTypes}{' '}
              {t('gqlExplorerTabTypes')}
            </span>
          )}
        </div>
        <div className="as-gql-explorer-actions">
          <HostTooltip content={t('gqlFetchSchemaTooltip')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={introspecting}
              onClick={() => void onFetchSchema()}
            >
              <RefreshCw size={11} className={introspecting ? 'as-spin' : undefined} />
              <span>{introspecting ? t('gqlFetchingSchema') : t('gqlFetchSchemaBtn')}</span>
            </button>
          </HostTooltip>
          {responseHasSchema && responseBodyText && (
            <button
              type="button"
              className="as-icon-btn"
              onClick={() => onLoadSchemaText(responseBodyText, 'response')}
            >
              <FileJson size={11} />
              <span>{t('gqlLoadFromResponseBtn')}</span>
            </button>
          )}
          <button type="button" className="as-icon-btn" onClick={() => setPasteOpen((v) => !v)}>
            <span>{t('gqlPasteSchemaBtn')}</span>
          </button>
          {schema && (
            <HostTooltip content={t('gqlClearSchemaBtn')}>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('gqlClearSchemaBtn')}
                onClick={() => {
                  onClearSchema();
                  setSelected(null);
                  setNavStack([]);
                }}
              >
                <Trash2 size={11} />
              </button>
            </HostTooltip>
          )}
          <HostTooltip content={t('close')}>
            <button type="button" className="as-icon-btn" aria-label={t('close')} onClick={onClose}>
              <X size={12} />
            </button>
          </HostTooltip>
        </div>
      </div>

      {pasteOpen && (
        <div className="as-gql-paste-box">
          <ui.Textarea
            className="as-textarea as-gql-paste-textarea"
            spellCheck={false}
            aria-label={t('gqlPasteSchemaPlaceholder')}
            placeholder={t('gqlPasteSchemaPlaceholder')}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="as-gql-paste-actions">
            <button
              type="button"
              className="as-icon-btn"
              disabled={!pasteText.trim()}
              onClick={() => {
                const res = onLoadSchemaText(pasteText, 'pasted-json');
                if (res.ok) {
                  setPasteOpen(false);
                  setPasteText('');
                }
              }}
            >
              <span>{t('gqlParseSchemaBtn')}</span>
            </button>
          </div>
        </div>
      )}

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
            <div className="as-gql-explorer-list">
              {searchQuery.trim() ? (
                searchHits.length === 0 ? (
                  <div className="as-gql-list-empty">{t('gqlExplorerNoMatches')}</div>
                ) : (
                  searchHits.map((hit, i) => (
                    <button
                      key={`${hit.category}-${hit.parentType ?? ''}-${hit.name}-${i}`}
                      type="button"
                      className="as-gql-list-item"
                      onClick={() => {
                        if (
                          hit.category === 'query' ||
                          hit.category === 'mutation' ||
                          hit.category === 'subscription'
                        ) {
                          selectWithHistory({ kind: hit.category, name: hit.name });
                        } else if (hit.category === 'type') {
                          selectWithHistory({ kind: 'type', name: hit.name });
                        } else if (hit.parentType) {
                          selectWithHistory({ kind: 'type', name: hit.parentType });
                        }
                      }}
                    >
                      <span className="as-gql-item-main">
                        <span className={`as-gql-kind-badge kind-${hit.category}`}>
                          {hit.kind ?? hit.category.toUpperCase()}
                        </span>
                        <span className="as-gql-item-name">
                          {hit.parentType ? `${hit.parentType}.${hit.name}` : hit.name}
                        </span>
                      </span>
                      <span className="as-gql-item-sig">{hit.signature}</span>
                    </button>
                  ))
                )
              ) : effectiveTab === 'types' ? (
                schema.types.length === 0 ? (
                  <div className="as-gql-list-empty">{t('gqlExplorerNoItems')}</div>
                ) : (
                  schema.types.map((tp) => {
                    const isSelected = selected?.kind === 'type' && selected.name === tp.name;
                    return (
                      <button
                        key={tp.name}
                        type="button"
                        className={`as-gql-list-item ${isSelected ? 'active' : ''}`}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => selectWithHistory({ kind: 'type', name: tp.name })}
                      >
                        <span className="as-gql-item-main">
                          <span className={`as-gql-kind-badge kind-${tp.kind.toLowerCase()}`}>
                            {tp.kind === 'INPUT_OBJECT' ? 'INPUT' : tp.kind}
                          </span>
                          <span className="as-gql-item-name">{tp.name}</span>
                        </span>
                      </button>
                    );
                  })
                )
              ) : (
                (() => {
                  const rootKind: 'query' | 'mutation' | 'subscription' =
                    effectiveTab === 'queries'
                      ? 'query'
                      : effectiveTab === 'mutations'
                        ? 'mutation'
                        : 'subscription';
                  const list =
                    rootKind === 'query'
                      ? schema.queries
                      : rootKind === 'mutation'
                        ? schema.mutations
                        : schema.subscriptions;
                  if (list.length === 0) {
                    return <div className="as-gql-list-empty">{t('gqlExplorerNoItems')}</div>;
                  }
                  return list.map((f) => {
                    const isSelected = selected?.kind === rootKind && selected.name === f.name;
                    return (
                      <button
                        key={f.name}
                        type="button"
                        className={`as-gql-list-item ${isSelected ? 'active' : ''}`}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => selectWithHistory({ kind: rootKind, name: f.name })}
                      >
                        <span className="as-gql-item-main">
                          <span className="as-gql-item-name">{f.name}</span>
                          {f.isDeprecated && (
                            <span className="as-gql-deprecated-badge">{t('gqlDeprecated')}</span>
                          )}
                        </span>
                        <span className="as-gql-item-sig">{formatGraphqlTypeRef(f.type)}</span>
                      </button>
                    );
                  });
                })()
              )}
            </div>

            <div className="as-gql-explorer-detail">
              {navStack.length > 0 && (
                <div className="as-gql-detail-nav">
                  <button type="button" className="as-icon-btn" onClick={handleBack}>
                    <ArrowLeft size={11} />
                    <span>{t('gqlBackBtn')}</span>
                  </button>
                </div>
              )}

              {activeField ? (
                <div className="as-gql-detail-content">
                  <div className="as-gql-detail-head">
                    <div className="as-gql-detail-title">
                      <span className={`as-gql-kind-badge kind-${activeField.rootKind}`}>
                        {activeField.rootKind.toUpperCase()}
                      </span>
                      <strong>{activeField.field.name}</strong>
                      <span className="as-gql-detail-colon">:</span>
                      {renderTypeLink(
                        unwrapGraphqlTypeRef(activeField.field.type).name,
                        formatGraphqlTypeRef(activeField.field.type),
                      )}
                    </div>
                    <div className="as-gql-detail-btns">
                      <button
                        type="button"
                        className="as-icon-btn as-gql-primary-btn"
                        onClick={() =>
                          handleApplyGenerated(activeField.rootKind, activeField.field.name)
                        }
                      >
                        <Sparkles size={11} />
                        <span>{t('gqlGenerateOpBtn')}</span>
                      </button>
                      <button
                        type="button"
                        className="as-icon-btn"
                        onClick={() => handleInsertField(activeField.rootKind, activeField.field)}
                      >
                        <Plus size={11} />
                        <span>{t('gqlInsertFieldBtn')}</span>
                      </button>
                    </div>
                  </div>

                  {activeField.field.isDeprecated && (
                    <div className="as-gql-deprecation-note">
                      {t('gqlDeprecated')}
                      {activeField.field.deprecationReason
                        ? `: ${activeField.field.deprecationReason}`
                        : ''}
                    </div>
                  )}
                  {activeField.field.description && (
                    <p className="as-gql-detail-desc">{activeField.field.description}</p>
                  )}

                  {activeField.field.args.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title">{t('gqlArgumentsTitle')}</div>
                      <ul className="as-gql-field-list">
                        {activeField.field.args.map((arg) => (
                          <li key={arg.name} className="as-gql-field-row">
                            <div className="as-gql-field-sig">
                              <span className="as-gql-arg-name">{arg.name}</span>
                              <span>: </span>
                              {renderTypeLink(
                                unwrapGraphqlTypeRef(arg.type).name,
                                formatGraphqlTypeRef(arg.type),
                              )}
                              {arg.defaultValue !== undefined && arg.defaultValue !== null && (
                                <span className="as-gql-default-val"> = {arg.defaultValue}</span>
                              )}
                            </div>
                            {arg.description && (
                              <div className="as-gql-field-desc">{arg.description}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : activeType ? (
                <div className="as-gql-detail-content">
                  <div className="as-gql-detail-head">
                    <div className="as-gql-detail-title">
                      <span className={`as-gql-kind-badge kind-${activeType.kind.toLowerCase()}`}>
                        {activeType.kind}
                      </span>
                      <strong>{activeType.name}</strong>
                    </div>
                  </div>

                  {activeType.description && (
                    <p className="as-gql-detail-desc">{activeType.description}</p>
                  )}

                  {activeType.interfaces.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title">{t('gqlImplementsTitle')}</div>
                      <div className="as-gql-chip-row">
                        {activeType.interfaces.map((iface) => (
                          <span key={iface}>{renderTypeLink(iface, iface)}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeType.possibleTypes.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title">{t('gqlPossibleTypesTitle')}</div>
                      <div className="as-gql-chip-row">
                        {activeType.possibleTypes.map((pt) => (
                          <span key={pt}>{renderTypeLink(pt, pt)}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeType.fields.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title as-tabular">
                        {t('gqlFieldsTitle')} ({activeType.fields.length})
                      </div>
                      <ul className="as-gql-field-list">
                        {activeType.fields.map((f) => (
                          <li key={f.name} className="as-gql-field-row">
                            <div className="as-gql-field-sig">
                              <span className="as-gql-arg-name">{f.name}</span>
                              {f.args.length > 0 && (
                                <span className="as-gql-arg-summary">
                                  (
                                  {f.args
                                    .map((a) => `${a.name}: ${formatGraphqlTypeRef(a.type)}`)
                                    .join(', ')}
                                  )
                                </span>
                              )}
                              <span>: </span>
                              {renderTypeLink(
                                unwrapGraphqlTypeRef(f.type).name,
                                formatGraphqlTypeRef(f.type),
                              )}
                              {f.isDeprecated && (
                                <span className="as-gql-deprecated-badge">
                                  {t('gqlDeprecated')}
                                </span>
                              )}
                            </div>
                            {f.description && (
                              <div className="as-gql-field-desc">{f.description}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeType.inputFields.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title as-tabular">
                        {t('gqlInputFieldsTitle')} ({activeType.inputFields.length})
                      </div>
                      <ul className="as-gql-field-list">
                        {activeType.inputFields.map((f) => (
                          <li key={f.name} className="as-gql-field-row">
                            <div className="as-gql-field-sig">
                              <span className="as-gql-arg-name">{f.name}</span>
                              <span>: </span>
                              {renderTypeLink(
                                unwrapGraphqlTypeRef(f.type).name,
                                formatGraphqlTypeRef(f.type),
                              )}
                              {f.defaultValue !== undefined && f.defaultValue !== null && (
                                <span className="as-gql-default-val"> = {f.defaultValue}</span>
                              )}
                            </div>
                            {f.description && (
                              <div className="as-gql-field-desc">{f.description}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeType.enumValues.length > 0 && (
                    <div className="as-gql-detail-section">
                      <div className="as-gql-section-title as-tabular">
                        {t('gqlEnumValuesTitle')} ({activeType.enumValues.length})
                      </div>
                      <ul className="as-gql-field-list">
                        {activeType.enumValues.map((ev) => (
                          <li key={ev.name} className="as-gql-field-row">
                            <div className="as-gql-field-sig">
                              <span className="as-gql-enum-val">{ev.name}</span>
                              {ev.isDeprecated && (
                                <span className="as-gql-deprecated-badge">
                                  {t('gqlDeprecated')}
                                </span>
                              )}
                            </div>
                            {ev.description && (
                              <div className="as-gql-field-desc">{ev.description}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="as-gql-detail-empty">{t('gqlExplorerSelectHint')}</div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
