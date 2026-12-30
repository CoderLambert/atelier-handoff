/**
 * @file 渲染 API Studio 请求体编辑面板（JSON/GraphQL/Form-Data/URL-Encoded/Binary/Raw）。
 * @implementation 支持 GraphQL Schema Explorer 联动、multipart 文件上传与大小校验、以及表单键值行管理。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { BookOpen, Plus, Trash2, Upload } from 'lucide-react';
import {
  MAX_UPLOAD_FILE_BYTES,
  type ApiEndpoint,
  type BodyMode,
  type FormDataFieldRow,
} from '../../../shared/types.js';
import { GRAPHQL_INTROSPECTION_QUERY, insertGraphqlFieldSnippet } from '../../../shared/graphql.js';
import type { StudioMessageKey } from '../../i18n.js';
import type {
  ApiStudioStoreController,
  ApiStudioStoreState,
  RequestTabState,
} from '../../store.js';
import { GraphqlSchemaExplorer } from '../GraphqlSchemaExplorer.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';
export interface RequestBodyPanelProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  gqlExplorerOpen: boolean;
  setGqlExplorerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  makeRowId: (prefix: string) => string;
}
export function RequestBodyPanel({
  store,
  activeTab,
  ep,
  actions,
  sdk,
  ui,
  t,
  gqlExplorerOpen,
  setGqlExplorerOpen,
  makeRowId,
}: RequestBodyPanelProps): React.ReactElement {
  const { Input } = ui;
  const readFileAsBase64 = (
    file: File,
    onLoaded: (meta: {
      fileName: string;
      mimeType: string;
      base64Data: string;
      sizeBytes: number;
    }) => void,
  ) => {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      sdk.ui.toast({ message: t('formDataSizeLimitError'), tone: 'error', durationMs: 3000 });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      const base64Data = commaIdx >= 0 ? res.slice(commaIdx + 1) : res;
      onLoaded({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
      <div
        className="as-body-mode-group"
        role="radiogroup"
        aria-label={t('tabBody')}
        onKeyDown={(e) => {
          const modes: BodyMode[] = [
            'none',
            'json',
            'graphql',
            'form-data',
            'form-urlencoded',
            'binary',
            'text',
          ];
          const idx = modes.indexOf(ep.body.mode);
          if (idx < 0) return;
          let nextIdx = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % modes.length;
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
            nextIdx = (idx - 1 + modes.length) % modes.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = modes.length - 1;
          if (nextIdx >= 0) {
            e.preventDefault();
            const nextMode = modes[nextIdx]!;
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              method: nextMode === 'graphql' && cur.method === 'GET' ? 'POST' : cur.method,
              body: {
                ...cur.body,
                mode: nextMode,
                ...(nextMode === 'graphql' && !cur.body.graphql
                  ? { graphql: { query: '', variables: '' } }
                  : {}),
              },
            }));
            const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
            btns[nextIdx]?.focus();
          }
        }}
      >
        {(
          [
            'none',
            'json',
            'graphql',
            'form-data',
            'form-urlencoded',
            'binary',
            'text',
          ] as BodyMode[]
        ).map((mode) => {
          const active = ep.body.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              className="as-body-mode-btn"
              data-active={active ? 'true' : 'false'}
              onClick={() =>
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
            >
              {mode === 'graphql' ? 'GraphQL' : mode}
            </button>
          );
        })}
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
                      const nextQuery = insertGraphqlFieldSnippet(
                        existing,
                        snippet,
                        rootKind,
                        field,
                      );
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
                    placeholder={
                      'query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n    name\n  }\n}'
                    }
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
        })()
      ) : ep.body.mode === 'json' || ep.body.mode === 'text' || ep.body.mode === 'raw' ? (
        <ui.Textarea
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
              <ui.Checkbox
                checked={row.enabled}
                onCheckedChange={(checked) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      formRows: (cur.body.formRows ?? []).map((r) =>
                        r.id === row.id ? { ...r, enabled: checked } : r,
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
      ) : ep.body.mode === 'form-data' ? (
        <div className="as-formdata-wrap">
          {(ep.body.formDataRows ?? []).map((row) => (
            <div key={row.id} className="as-formdata-row">
              <ui.Checkbox
                checked={row.enabled}
                aria-label={`Enable ${row.key || 'field'}`}
                onCheckedChange={(checked) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                        r.id === row.id ? { ...r, enabled: checked } : r,
                      ),
                    },
                  }))
                }
              />
              <Input
                value={row.key}
                placeholder="Field"
                spellCheck={false}
                className="h-7 text-xs as-mono"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                        r.id === row.id ? { ...r, key: e.target.value } : r,
                      ),
                    },
                  }))
                }
              />
              <StudioSelect
                size="xs"
                ariaLabel="Field Type"
                value={row.fieldType}
                options={[
                  { value: 'text', label: t('formDataTypeText') },
                  { value: 'file', label: t('formDataTypeFile') },
                ]}
                onChange={(val) => {
                  const nextType = val === 'file' ? 'file' : 'text';
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                        r.id === row.id ? { ...r, fieldType: nextType } : r,
                      ),
                    },
                  }));
                }}
              />
              {row.fieldType === 'file' ? (
                <div className="as-file-picker-cell">
                  <label className="as-file-pick-btn">
                    <Upload size={11} aria-hidden="true" />
                    <span>{row.fileName ? t('formDataReplaceFile') : t('formDataPickFile')}</span>
                    <input
                      type="file"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        readFileAsBase64(file, (meta) => {
                          actions.updateActiveEndpoint((cur) => ({
                            ...cur,
                            body: {
                              ...cur.body,
                              formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                                r.id === row.id ? { ...r, ...meta } : r,
                              ),
                            },
                          }));
                        });
                      }}
                    />
                  </label>
                  {row.fileName ? (
                    <HostTooltip content={row.fileName}>
                      <span className="as-file-chip as-tabular">
                        {row.fileName} ({Math.max(1, Math.round((row.sizeBytes ?? 0) / 1024))} KB)
                      </span>
                    </HostTooltip>
                  ) : (
                    <span className="as-muted-text" style={{ fontSize: 11 }}>
                      {t('formDataNoFile')}
                    </span>
                  )}
                </div>
              ) : (
                <Input
                  value={row.value}
                  placeholder="Value or {{var}}"
                  spellCheck={false}
                  className="h-7 text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      body: {
                        ...cur.body,
                        formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                          r.id === row.id ? { ...r, value: e.target.value } : r,
                        ),
                      },
                    }))
                  }
                />
              )}
              <button
                type="button"
                className="as-icon-btn"
                aria-label="Remove field"
                onClick={() =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      formDataRows: (cur.body.formDataRows ?? []).filter((r) => r.id !== row.id),
                    },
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
                actions.updateActiveEndpoint((cur) => {
                  const newRow: FormDataFieldRow = {
                    id: makeRowId('fd'),
                    key: '',
                    fieldType: 'text',
                    value: '',
                    enabled: true,
                  };
                  return {
                    ...cur,
                    body: {
                      ...cur.body,
                      formDataRows: [...(cur.body.formDataRows ?? []), newRow],
                    },
                  };
                })
              }
            >
              <Plus size={11} aria-hidden="true" />
              <span>{t('formDataAddField')}</span>
            </button>
          </div>
        </div>
      ) : ep.body.mode === 'binary' ? (
        <div className="as-binary-upload-box">
          <div className="as-muted-text" style={{ fontSize: 12 }}>
            {t('binaryPickPrompt')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label className="as-file-pick-btn">
              <Upload size={12} aria-hidden="true" />
              <span>
                {ep.body.binary?.fileName ? t('formDataReplaceFile') : t('formDataPickFile')}
              </span>
              <input
                type="file"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  readFileAsBase64(file, (meta) => {
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      body: { ...cur.body, mode: 'binary', binary: meta },
                    }));
                  });
                }}
              />
            </label>
            {ep.body.binary?.fileName ? (
              <>
                <span className="as-file-chip as-tabular">
                  {ep.body.binary.fileName} ·{' '}
                  {ep.body.binary.mimeType || 'application/octet-stream'} ·{' '}
                  {Math.max(1, Math.round((ep.body.binary.sizeBytes ?? 0) / 1024))} KB
                </span>
                <button
                  type="button"
                  className="as-icon-btn"
                  onClick={() =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      body: { ...cur.body, binary: undefined },
                    }))
                  }
                >
                  {t('formDataClearFile')}
                </button>
              </>
            ) : (
              <span className="as-muted-text" style={{ fontSize: 11.5 }}>
                {t('formDataNoFile')}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 11.5 }}>
          This request does not have a body.
        </div>
      )}
    </div>
  );
}
