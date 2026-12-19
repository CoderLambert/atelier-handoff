/**
 * @file 渲染右侧多标签页请求编排区。
 * @implementation 支持多 Tab 切换与未保存提示点、Method+URL 栏、{{var}} 变量芯片悬浮解析预览（Secret 打码）、Params/Headers/Auth/Body（含 Format 与 Generate Example）/提取与断言子 Tab，以及底部常驻一行规则摘要条。
 * @updated 2026-12-18T12:40:00-08:00
 */
import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Loader2,
  Lock,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { GRAPHQL_INTROSPECTION_QUERY, insertGraphqlFieldSnippet } from '../../shared/graphql.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import { extractTemplateTokens, syncPathParams } from '../../shared/template.js';
import {
  HTTP_METHODS,
  type AssertionRule,
  type AssertionType,
  type BodyMode,
  type ExtractionRule,
  type HttpMethod,
  type KeyValueRow,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { GraphqlSchemaExplorer } from './GraphqlSchemaExplorer.js';
import type { HostUiKit } from './ui-types.js';

type RequestSubTab = 'params' | 'headers' | 'auth' | 'body' | 'rules';

interface RequestEditorProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function RequestEditor({
  store,
  activeTab,
  actions,
  ui,
  t,
}: RequestEditorProps): React.ReactElement {
  const { Button, Input } = ui;
  const [subTab, setSubTab] = useState<RequestSubTab>('params');
  const [gqlExplorerOpen, setGqlExplorerOpen] = useState(false);
  const ep = activeTab.endpoint;

  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;

  const templateTokens = useMemo(() => {
    const vars: Record<string, string> = {};
    const secretKeys = new Set<string>();
    if (activeEnv) {
      if (activeEnv.baseUrl) vars.baseUrl = activeEnv.baseUrl;
      for (const v of activeEnv.variables) {
        if (!v.enabled || !v.key.trim()) continue;
        if (v.secret) secretKeys.add(v.key.trim());
        else vars[v.key.trim()] = v.value;
      }
    }
    return extractTemplateTokens(ep.url, { variables: vars, secretKeys });
  }, [ep.url, activeEnv]);

  const effectivePathParams = useMemo(
    () => syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters),
    [ep.url, ep.pathParams, ep.docMeta?.parameters],
  );

  const updatePathParamValue = (key: string, value: string) => {
    actions.updateActiveEndpoint((cur) => {
      const synced = syncPathParams(cur.url, cur.pathParams, cur.docMeta?.parameters);
      return {
        ...cur,
        pathParams: synced.map((row) => (row.key === key ? { ...row, value, enabled: true } : row)),
      };
    });
  };

  const activeExtractionCount = ep.extractions.filter((r) => r.enabled && r.targetVar.trim()).length;
  const activeAssertionCount = ep.assertions.filter((r) => r.enabled).length;

  const updateRows = (
    field: 'params' | 'headers',
    updater: (rows: KeyValueRow[]) => KeyValueRow[],
  ) => {
    actions.updateActiveEndpoint((cur) => ({ ...cur, [field]: updater(cur[field]) }));
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(ep.body.content);
      actions.updateActiveEndpoint((cur) => ({
        ...cur,
        body: { ...cur.body, content: JSON.stringify(parsed, null, 2) },
      }));
    } catch {
      /* Ignore invalid JSON during format */
    }
  };

  const handleGenerateExample = () => {
    const example = ep.requestSchema
      ? generateExampleFromSchema(ep.requestSchema)
      : { id: 1, name: 'example', active: true };
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      body: { ...cur.body, mode: 'json', content: JSON.stringify(example, null, 2) },
    }));
  };

  const renderKvEditor = (rows: KeyValueRow[], field: 'params' | 'headers') => (
    <div className="as-kv-grid">
      {rows.map((row) => (
        <div key={row.id} className="as-kv-row">
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) =>
              updateRows(field, (list) =>
                list.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)),
              )
            }
          />
          <Input
            value={row.key}
            placeholder="Key"
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              updateRows(field, (list) =>
                list.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
              )
            }
          />
          <Input
            value={row.value}
            placeholder="Value (supports {{var}})"
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              updateRows(field, (list) =>
                list.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
              )
            }
          />
          <button
            type="button"
            className="as-icon-btn"
            aria-label={t('tryItRemoveRow')}
            title={t('tryItRemoveRow')}
            onClick={() =>
              updateRows(field, (list) => list.filter((r) => r.id !== row.id))
            }
          >
            <Trash2 size={11} aria-hidden="true" />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="as-icon-btn"
          onClick={() =>
            updateRows(field, (list) => [
              ...list,
              { id: makeRowId(field), key: '', value: '', enabled: true },
            ])
          }
        >
          <Plus size={11} />
          <span>Add Row</span>
        </button>
      </div>
    </div>
  );

  return (
    <section className="as-pane" aria-label="Request Editor">
      {/* Multi-Tab Bar */}
      <div className="as-tabbar" role="tablist" aria-label="Open Requests">
        {store.tabs.map((tab) => (
          <div
            key={tab.tabId}
            role="tab"
            aria-selected={tab.tabId === store.activeTabId}
            className="as-req-tab"
            data-active={tab.tabId === store.activeTabId}
            onClick={() => actions.selectTab(tab.tabId)}
          >
            <span className="as-method" data-method={tab.endpoint.method}>
              {tab.endpoint.method}
            </span>
            <span className="as-tree-label">{tab.endpoint.name || t('unsavedRequest')}</span>
            {tab.dirty && <span className="as-dirty-dot" title="Unsaved changes" />}
            <button
              type="button"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                padding: 0,
                display: 'inline-flex',
              }}
              aria-label={`Close ${tab.endpoint.name}`}
              onClick={(e) => {
                e.stopPropagation();
                actions.closeTab(tab.tabId);
              }}
            >
              <X size={11} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="as-icon-btn"
          style={{ height: 24, padding: '0 6px', marginBottom: 3 }}
          title="New Scratch Request"
          aria-label="New Scratch Request"
          onClick={() => actions.openScratchTab({ name: t('unsavedRequest') })}
        >
          <Plus size={12} />
        </button>
      </div>

      {/* Method + URL + Send / Save */}
      <div className="as-url-bar">
        <select
          aria-label="HTTP Method"
          className="as-method-select"
          value={ep.method}
          onChange={(e) =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              method: e.target.value as HttpMethod,
            }))
          }
        >
          {HTTP_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <Input
          value={ep.url}
          spellCheck={false}
          placeholder="https://api.example.com/v1/users or {{baseUrl}}/items"
          aria-label="Request URL"
          className="h-8 flex-1 font-mono text-xs"
          onChange={(e) =>
            actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value }))
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !activeTab.sending && ep.url.trim()) {
              e.preventDefault();
              void actions.sendActiveRequest();
            }
          }}
        />

        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={activeTab.sending || !ep.url.trim()}
          onClick={() => void actions.sendActiveRequest()}
        >
          {activeTab.sending ? (
            <Loader2 size={13} className="as-spin" aria-hidden="true" />
          ) : (
            <Send size={13} aria-hidden="true" />
          )}
          <span>{activeTab.sending ? t('sending') : t('send')}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!ep.url.trim()}
          title={t('sseStreamCurrent')}
          aria-label={t('sseStreamCurrent')}
          onClick={() => actions.openSseFromEndpoint(ep)}
        >
          <Activity size={13} aria-hidden="true" />
          <span>{t('sseBtn')}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void actions.saveActiveEndpoint()}
        >
          <Save size={13} aria-hidden="true" />
          <span>{t('save')}</span>
        </Button>
      </div>

      {/* Highlighted {{var}} Chips with Hover Resolved Preview */}
      {templateTokens.length > 0 && (
        <div className="as-var-chips" aria-label="Template Variables">
          {templateTokens.map((tok) => (
            <span
              key={tok.name}
              className="as-var-chip"
              data-resolved={tok.resolved}
              title={`${tok.raw} → ${tok.preview}`}
            >
              {tok.isSecret && <Lock size={9} aria-hidden="true" />}
              <span>{tok.raw}</span>
              <span style={{ opacity: 0.75 }}>→ {tok.preview.slice(0, 32)}</span>
            </span>
          ))}
        </div>
      )}

      {/* Request Sub-Tabs */}
      <div className="as-subtabs">
        <div className="as-subtabs-left" role="tablist">
          {(
            [
              ['params', `${t('tabParams')} (${effectivePathParams.length + ep.params.filter((p) => p.enabled && p.key).length})`],
              ['headers', `${t('tabHeaders')} (${ep.headers.filter((h) => h.enabled && h.key).length})`],
              ['auth', `${t('tabAuth')}${ep.auth.type !== 'none' ? ` · ${ep.auth.type}` : ''}`],
              ['body', t('tabBody')],
              ['rules', `${t('tabRules')} (${activeExtractionCount + activeAssertionCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              className="as-subtab-btn"
              data-active={subTab === id}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === 'body' && ep.body.mode !== 'graphql' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="as-icon-btn" onClick={handleFormatJson}>
              <Wand2 size={11} />
              <span>{t('format')}</span>
            </button>
            <button type="button" className="as-icon-btn" onClick={handleGenerateExample}>
              <Sparkles size={11} />
              <span>{t('generateExample')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tab Content */}
      <div className="as-pane-scroll">
        {subTab === 'params' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {effectivePathParams.length > 0 && (
              <div className="as-kv-grid" aria-label={t('docPathParams')}>
                <div className="as-param-section-head">
                  <span>{t('docPathParams')}</span>
                  <span className="as-param-section-count">{effectivePathParams.length}</span>
                </div>
                {effectivePathParams.map((row) => (
                  <div key={row.key} className="as-kv-row">
                    <div
                      className="as-path-param-key"
                      title={row.description ? `${row.key}: ${row.description}` : row.key}
                    >
                      <span className="font-mono">{`{${row.key}}`}</span>
                      {row.required !== false && (
                        <span className="as-path-param-req" aria-hidden="true">*</span>
                      )}
                    </div>
                    <Input
                      value={row.value}
                      placeholder={row.description || 'Value (supports {{var}})'}
                      aria-label={`Path param ${row.key}`}
                      className="h-7 flex-1 font-mono text-xs"
                      onChange={(e) => updatePathParamValue(row.key, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {effectivePathParams.length > 0 && (
                <div className="as-param-section-head">
                  <span>{t('docQueryParams')}</span>
                  <span className="as-param-section-count">
                    {ep.params.filter((p) => p.enabled && p.key).length}
                  </span>
                </div>
              )}
              {renderKvEditor(ep.params, 'params')}
            </div>
          </div>
        )}
        {subTab === 'headers' && renderKvEditor(ep.headers, 'headers')}

        {subTab === 'auth' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 460 }}>
            <select
              aria-label="Auth Type"
              className="as-env-select"
              style={{ maxWidth: 200 }}
              value={ep.auth.type}
              onChange={(e) => {
                const nextType = e.target.value;
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  auth:
                    nextType === 'bearer'
                      ? { type: 'bearer', token: '{{token}}' }
                      : nextType === 'basic'
                        ? { type: 'basic', username: '', password: '' }
                        : nextType === 'apikey'
                          ? { type: 'apikey', key: 'X-API-Key', value: '', in: 'header' }
                          : { type: 'none' },
                }));
              }}
            >
              <option value="none">No Auth</option>
              <option value="bearer">Bearer Token</option>
              <option value="basic">Basic Auth</option>
              <option value="apikey">API Key</option>
            </select>

            {ep.auth.type === 'bearer' && (
              <Input
                value={ep.auth.token}
                placeholder="Bearer token or {{accessToken}}"
                className="h-8 font-mono text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    auth: { type: 'bearer', token: e.target.value },
                  }))
                }
              />
            )}

            {ep.auth.type === 'basic' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <Input
                  value={ep.auth.username}
                  placeholder="Username"
                  className="h-8 flex-1 text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      auth:
                        cur.auth.type === 'basic'
                          ? { ...cur.auth, username: e.target.value }
                          : { type: 'basic', username: e.target.value, password: '' },
                    }))
                  }
                />
                <Input
                  type="password"
                  value={ep.auth.password}
                  placeholder="Password or {{secretPassword}}"
                  className="h-8 flex-1 text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      auth:
                        cur.auth.type === 'basic'
                          ? { ...cur.auth, password: e.target.value }
                          : { type: 'basic', username: '', password: e.target.value },
                    }))
                  }
                />
              </div>
            )}

            {ep.auth.type === 'apikey' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <Input
                  value={ep.auth.key}
                  placeholder="Key (e.g. X-API-Key)"
                  className="h-8 flex-1 text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      auth:
                        cur.auth.type === 'apikey'
                          ? { ...cur.auth, key: e.target.value }
                          : { type: 'apikey', key: e.target.value, value: '', in: 'header' },
                    }))
                  }
                />
                <Input
                  value={ep.auth.value}
                  placeholder="Value or {{apiKey}}"
                  className="h-8 flex-1 text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      auth:
                        cur.auth.type === 'apikey'
                          ? { ...cur.auth, value: e.target.value }
                          : { type: 'apikey', key: 'X-API-Key', value: e.target.value, in: 'header' },
                    }))
                  }
                />
                <select
                  className="as-env-select"
                  value={ep.auth.in}
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      auth:
                        cur.auth.type === 'apikey'
                          ? { ...cur.auth, in: e.target.value === 'query' ? 'query' : 'header' }
                          : { type: 'apikey', key: 'X-API-Key', value: '', in: 'header' },
                    }))
                  }
                >
                  <option value="header">Header</option>
                  <option value="query">Query</option>
                </select>
              </div>
            )}
          </div>
        )}

        {subTab === 'body' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {(['none', 'json', 'graphql', 'text', 'form-urlencoded'] as BodyMode[]).map((mode) => (
                <label key={mode} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                  <input
                    type="radio"
                    name={`body-mode-${activeTab.tabId}`}
                    checked={ep.body.mode === mode}
                    onChange={() =>
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        method: mode === 'graphql' && cur.method === 'GET' ? 'POST' : cur.method,
                        body: {
                          ...cur.body,
                          mode,
                          ...(mode === 'graphql' && !cur.body.graphql
                            ? { graphql: { query: '', variables: '' } }
                            : {}),
                        },
                      }))
                    }
                  />
                  <span>{mode === 'graphql' ? 'GraphQL' : mode}</span>
                </label>
              ))}
            </div>

            {ep.body.mode === 'graphql' ? (
              (() => {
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
                      <button
                        type="button"
                        className="as-icon-btn"
                        title={t('gqlIntrospectTooltip')}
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
                            {store.graphqlSchemas[activeTab.tabId]!.schema.stats.totalTypes}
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
                        <textarea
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
                        <textarea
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
              })()
            ) : ep.body.mode === 'json' || ep.body.mode === 'text' || ep.body.mode === 'raw' ? (
              <textarea
                className="as-textarea"
                spellCheck={false}
                value={ep.body.content}
                placeholder={ep.body.mode === 'json' ? '{\n  "key": "value"\n}' : 'Raw body…'}
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: { ...cur.body, content: e.target.value },
                  }))
                }
              />
            ) : ep.body.mode === 'form-urlencoded' ? (
              <div className="as-kv-grid">
                {(ep.body.formRows ?? []).map((row) => (
                  <div key={row.id} className="as-kv-row">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          body: {
                            ...cur.body,
                            formRows: (cur.body.formRows ?? []).map((r) =>
                              r.id === row.id ? { ...r, enabled: e.target.checked } : r,
                            ),
                          },
                        }))
                      }
                    />
                    <Input
                      value={row.key}
                      placeholder="Field"
                      className="h-7 flex-1 text-xs"
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          body: {
                            ...cur.body,
                            formRows: (cur.body.formRows ?? []).map((r) =>
                              r.id === row.id ? { ...r, key: e.target.value } : r,
                            ),
                          },
                        }))
                      }
                    />
                    <Input
                      value={row.value}
                      placeholder="Value"
                      className="h-7 flex-1 text-xs"
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          body: {
                            ...cur.body,
                            formRows: (cur.body.formRows ?? []).map((r) =>
                              r.id === row.id ? { ...r, value: e.target.value } : r,
                            ),
                          },
                        }))
                      }
                    />
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    className="as-icon-btn"
                    onClick={() =>
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        body: {
                          ...cur.body,
                          formRows: [
                            ...(cur.body.formRows ?? []),
                            { id: makeRowId('form'), key: '', value: '', enabled: true },
                          ],
                        },
                      }))
                    }
                  >
                    <Plus size={11} />
                    <span>Add Field</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 11.5 }}>
                This request does not have a body.
              </div>
            )}
          </div>
        )}

        {subTab === 'rules' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Post-Response Extractions */}
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>
                Post-Response Extractions (JSONPath / Header → Active Env)
              </div>
              <div className="as-kv-grid">
                {ep.extractions.map((rule: ExtractionRule) => (
                  <div key={rule.id} className="as-kv-row">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          extractions: cur.extractions.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                          ),
                        }))
                      }
                    />
                    <select
                      className="as-env-select"
                      value={rule.source}
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          extractions: cur.extractions.map((r) =>
                            r.id === rule.id
                              ? { ...r, source: e.target.value as ExtractionRule['source'] }
                              : r,
                          ),
                        }))
                      }
                    >
                      <option value="jsonpath">JSONPath</option>
                      <option value="header">Header</option>
                      <option value="status">Status</option>
                    </select>
                    <Input
                      value={rule.expression}
                      placeholder="$.data.token"
                      className="h-7 flex-1 font-mono text-xs"
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          extractions: cur.extractions.map((r) =>
                            r.id === rule.id ? { ...r, expression: e.target.value } : r,
                          ),
                        }))
                      }
                    />
                    <Input
                      value={rule.targetVar}
                      placeholder="targetVar"
                      className="h-7 w-28 font-mono text-xs"
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          extractions: cur.extractions.map((r) =>
                            r.id === rule.id ? { ...r, targetVar: e.target.value } : r,
                          ),
                        }))
                      }
                    />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(rule.secret)}
                        onChange={(e) =>
                          actions.updateActiveEndpoint((cur) => ({
                            ...cur,
                            extractions: cur.extractions.map((r) =>
                              r.id === rule.id ? { ...r, secret: e.target.checked } : r,
                            ),
                          }))
                        }
                      />
                      <span>Secret</span>
                    </label>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t('tryItRemoveRow')}
                      title={t('tryItRemoveRow')}
                      onClick={() =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          extractions: cur.extractions.filter((r) => r.id !== rule.id),
                        }))
                      }
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    className="as-icon-btn"
                    onClick={() =>
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        extractions: [
                          ...cur.extractions,
                          {
                            id: makeRowId('ext'),
                            enabled: true,
                            source: 'jsonpath',
                            expression: '$.data.token',
                            targetVar: 'token',
                            secret: true,
                          },
                        ],
                      }))
                    }
                  >
                    <Plus size={11} />
                    <span>Add Extraction</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Assertions */}
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Assertions</div>
              <div className="as-kv-grid">
                {ep.assertions.map((rule: AssertionRule) => (
                  <div key={rule.id} className="as-kv-row">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          assertions: cur.assertions.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                          ),
                        }))
                      }
                    />
                    <select
                      className="as-env-select"
                      value={rule.type}
                      onChange={(e) =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          assertions: cur.assertions.map((r) =>
                            r.id === rule.id
                              ? { ...r, type: e.target.value as AssertionType }
                              : r,
                          ),
                        }))
                      }
                    >
                      <option value="status">Status ==</option>
                      <option value="jsonpath-exists">JSONPath Exists</option>
                      <option value="jsonpath-equals">JSONPath ==</option>
                      <option value="jsonpath-contains">JSONPath Contains</option>
                      <option value="latency-lt">Latency &lt; (ms)</option>
                    </select>
                    {rule.type.startsWith('jsonpath') && (
                      <Input
                        value={rule.expression ?? ''}
                        placeholder="$.code"
                        className="h-7 flex-1 font-mono text-xs"
                        onChange={(e) =>
                          actions.updateActiveEndpoint((cur) => ({
                            ...cur,
                            assertions: cur.assertions.map((r) =>
                              r.id === rule.id ? { ...r, expression: e.target.value } : r,
                            ),
                          }))
                        }
                      />
                    )}
                    {rule.type !== 'jsonpath-exists' && (
                      <Input
                        value={rule.expected}
                        placeholder={rule.type === 'status' ? '200' : 'expected'}
                        className="h-7 w-28 font-mono text-xs"
                        onChange={(e) =>
                          actions.updateActiveEndpoint((cur) => ({
                            ...cur,
                            assertions: cur.assertions.map((r) =>
                              r.id === rule.id ? { ...r, expected: e.target.value } : r,
                            ),
                          }))
                        }
                      />
                    )}
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t('tryItRemoveRow')}
                      title={t('tryItRemoveRow')}
                      onClick={() =>
                        actions.updateActiveEndpoint((cur) => ({
                          ...cur,
                          assertions: cur.assertions.filter((r) => r.id !== rule.id),
                        }))
                      }
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    className="as-icon-btn"
                    onClick={() =>
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        assertions: [
                          ...cur.assertions,
                          { id: makeRowId('asr'), enabled: true, type: 'status', expected: '200' },
                        ],
                      }))
                    }
                  >
                    <Plus size={11} />
                    <span>Add Assertion</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Persistent 1-Line Summary Bar for Active Extractions & Assertions */}
      <div className="as-rules-bar">
        <span>
          {activeExtractionCount === 0 && activeAssertionCount === 0
            ? t('rulesSummaryEmpty')
            : `Extractions: ${activeExtractionCount} · Assertions: ${activeAssertionCount}${
                ep.extractions
                  .filter((r) => r.enabled && r.targetVar)
                  .slice(0, 2)
                  .map((r) => ` | ${r.expression}→{{${r.targetVar}}}`)
                  .join('')
              }`}
        </span>
        {ep.responseSchema && (
          <span style={{ fontSize: 10.5, color: 'var(--ui-primary, #2563eb)' }}>
            OpenAPI Schema Linked
          </span>
        )}
      </div>
    </section>
  );
}
