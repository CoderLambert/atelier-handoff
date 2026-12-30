/**
 * @file 渲染 GraphQL 请求体编辑子面板（操作名、Introspection、Schema Explorer 与 Query/Variables 分栏）。
 * @implementation 支持变量 JSON 校验与格式化、字段片段插入与 Schema 浏览器联动。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import { BookOpen } from 'lucide-react';
import {
  GRAPHQL_INTROSPECTION_QUERY,
  insertGraphqlFieldSnippet,
} from '../../../../shared/graphql.js';
import type { ApiEndpoint } from '../../../../shared/types.js';
import { HostTooltip } from '../../../host-tooltip.js';
import type { StudioMessageKey } from '../../../i18n.js';
import type {
  ApiStudioStoreController,
  ApiStudioStoreState,
  RequestTabState,
} from '../../../store.js';
import { GraphqlSchemaExplorer } from '../../GraphqlSchemaExplorer.js';
import type { HostUiKit } from '../../ui-types.js';

interface GraphqlBodyPaneProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  gqlExplorerOpen: boolean;
  setGqlExplorerOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function GraphqlBodyPane({
  store,
  activeTab,
  ep,
  actions,
  ui,
  t,
  gqlExplorerOpen,
  setGqlExplorerOpen,
}: GraphqlBodyPaneProps): React.ReactElement {
  const { Input } = ui;
  const gql = ep.body.graphql ?? { query: '', variables: '', operationName: '' };
  let varsError: string | null = null;
  if (gql.variables && gql.variables.trim()) {
    try {
      const parsed = JSON.parse(gql.variables) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        varsError = t('gqlVariablesObjectError');
      }
    } catch (err) {
      varsError = err instanceof Error ? err.message : t('gqlVariablesInvalidJson');
    }
  }

  return (
    <div className="as-gql-editor">
      <div className="as-gql-toolbar">
        <Input
          value={gql.operationName ?? ''}
          placeholder={t('gqlOperationNamePlaceholder')}
          aria-label={t('gqlOperationNameLabel')}
          spellCheck={false}
          className="h-7 flex-1 font-mono text-xs"
          onChange={(e) =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              body: {
                ...cur.body,
                graphql: {
                  query: cur.body.graphql?.query ?? '',
                  variables: cur.body.graphql?.variables ?? '',
                  operationName: e.target.value,
                },
              },
            }))
          }
        />
        <HostTooltip content={t('gqlIntrospectTooltip')}>
          <button
            type="button"
            className="as-icon-btn"
            onClick={() =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                method: cur.method === 'GET' ? 'POST' : cur.method,
                body: {
                  ...cur.body,
                  mode: 'graphql',
                  graphql: {
                    query: GRAPHQL_INTROSPECTION_QUERY,
                    variables: cur.body.graphql?.variables ?? '',
                    operationName: 'IntrospectionQuery',
                  },
                },
              }))
            }
          >
            <span>{t('gqlIntrospectBtn')}</span>
          </button>
        </HostTooltip>
        <button
          type="button"
          className={`as-icon-btn ${gqlExplorerOpen ? 'as-gql-schema-btn-active' : ''}`}
          aria-expanded={gqlExplorerOpen}
          aria-controls={gqlExplorerOpen ? 'as-gql-explorer-panel' : undefined}
          onClick={() => setGqlExplorerOpen((v) => !v)}
        >
          <BookOpen size={11} />
          <span>{t('gqlSchemaBtn')}</span>
          {store.graphqlSchemas[activeTab.tabId] && (
            <span className="as-gql-schema-count as-tabular">
              {store.graphqlSchemas[activeTab.tabId]?.schema.stats.totalTypes}
            </span>
          )}
        </button>
        <button
          type="button"
          className="as-icon-btn"
          disabled={!gql.variables?.trim() || Boolean(varsError)}
          onClick={() => {
            if (!gql.variables?.trim()) return;
            try {
              const formatted = JSON.stringify(JSON.parse(gql.variables), null, 2);
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  graphql: {
                    query: cur.body.graphql?.query ?? '',
                    variables: formatted,
                    operationName: cur.body.graphql?.operationName,
                  },
                },
              }));
            } catch {
              /* disabled when invalid */
            }
          }}
        >
          <span>{t('gqlFormatVarsBtn')}</span>
        </button>
      </div>

      {gqlExplorerOpen && (
        <GraphqlSchemaExplorer
          key={activeTab.tabId}
          ui={ui}
          t={t}
          schemaEntry={store.graphqlSchemas[activeTab.tabId] ?? null}
          introspecting={store.graphqlIntrospectingTabId === activeTab.tabId}
          error={store.graphqlSchemaErrors[activeTab.tabId] ?? null}
          responseBodyText={activeTab.response?.body ?? null}
          onFetchSchema={actions.introspectActiveGraphql}
          onLoadSchemaText={actions.loadGraphqlSchemaFromText}
          onClearSchema={actions.clearActiveGraphqlSchema}
          onApplyOperation={(generated) =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              method: cur.method === 'GET' ? 'POST' : cur.method,
              body: {
                ...cur.body,
                mode: 'graphql',
                graphql: {
                  query: generated.query,
                  variables: generated.variables,
                  operationName: generated.operationName,
                },
              },
            }))
          }
          onInsertSnippet={(snippet, rootKind, field) =>
            actions.updateActiveEndpoint((cur) => {
              const existing = cur.body.graphql?.query ?? '';
              const nextQuery = insertGraphqlFieldSnippet(existing, snippet, rootKind, field);
              return {
                ...cur,
                method: cur.method === 'GET' ? 'POST' : cur.method,
                body: {
                  ...cur.body,
                  mode: 'graphql',
                  graphql: {
                    query: nextQuery,
                    variables: cur.body.graphql?.variables ?? '',
                    operationName: cur.body.graphql?.operationName,
                  },
                },
              };
            })
          }
          onClose={() => setGqlExplorerOpen(false)}
        />
      )}
      <div className="as-gql-split">
        <div className="as-gql-pane">
          <div className="as-gql-pane-label">{t('gqlQueryLabel')}</div>
          <ui.Textarea
            className="as-textarea as-gql-textarea"
            spellCheck={false}
            autoComplete="off"
            aria-label={t('gqlQueryLabel')}
            placeholder={'query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n    name\n  }\n}'}
            value={gql.query}
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  graphql: {
                    query: e.target.value,
                    variables: cur.body.graphql?.variables ?? '',
                    operationName: cur.body.graphql?.operationName,
                  },
                },
              }))
            }
          />
        </div>
        <div className="as-gql-pane">
          <div className="as-gql-pane-label">{t('gqlVariablesLabel')}</div>
          <ui.Textarea
            className="as-textarea as-gql-textarea"
            spellCheck={false}
            autoComplete="off"
            aria-label={t('gqlVariablesLabel')}
            placeholder={'{\n  "id": "1"\n}'}
            value={gql.variables ?? ''}
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  graphql: {
                    query: cur.body.graphql?.query ?? '',
                    variables: e.target.value,
                    operationName: cur.body.graphql?.operationName,
                  },
                },
              }))
            }
          />
          {varsError && (
            <div className="as-ws-inline-error" role="alert">
              {varsError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
