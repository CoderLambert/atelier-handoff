/**
 * @file 渲染单接口「设计」（Design View）可视化契约与 JSON Schema 编辑器（P3-01）。
 * @implementation 支持编辑接口基础信息（Method/URL/名称/说明/标签/Deprecated）、请求参数定义及多状态码响应 Schema；复用 design-view/SchemaFieldEditor 进行可视化字段树编辑。
 * @updated 2026-12-26T19:52:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Check, Eye, PenTool, RefreshCw, Plus, Save, Trash2, X } from 'lucide-react';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { syncPathParams } from '../../shared/template.js';
import {
  HTTP_METHODS,
  type ApiEndpoint,
  type EndpointParameterDoc,
  type EndpointParameterLocation,
  type EndpointResponseDoc,
  type HttpMethod,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { MarkdownText } from './MarkdownText.js';
import { StudioSelect } from './StudioSelect.js';
import type { HostUiKit } from './ui-types.js';
import { SchemaFieldEditor } from './design-view/SchemaFieldEditor.js';
import { FIELD_TYPES, PARAM_LOCATIONS } from './design-view/schema-tree.js';

export { SchemaFieldEditor };

interface DesignViewProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function DesignView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: DesignViewProps): React.ReactElement {
  const { Button, Input, Switch } = ui;
  const ep = activeTab.endpoint;
  const activeColId = activeTab.collectionId ?? store.activeCollectionId ?? '';
  const availableModels = useMemo(
    () => (activeColId ? (store.schemasByCollection?.[activeColId] ?? []) : []),
    [activeColId, store.schemasByCollection],
  );
  const schemaRootDoc = useMemo(
    () =>
      activeColId ? buildSchemaRootDoc(store.schemaMapByCollection?.[activeColId]) : undefined,
    [activeColId, store.schemaMapByCollection],
  );
  const handleJumpToSchema = (name: string) => {
    if (activeColId) void actions.jumpToSchemaByName(activeColId, name);
  };
  const docMeta = ep.docMeta ?? {};
  const parameters = docMeta.parameters ?? [];
  const tags = docMeta.tags ?? [];

  const responses: EndpointResponseDoc[] = useMemo(() => {
    if (docMeta.responses && docMeta.responses.length > 0) return docMeta.responses;
    return [
      {
        statusCode: '200',
        description: 'OK',
        contentType: 'application/json',
        ...(ep.responseSchema ? { schema: ep.responseSchema } : {}),
      },
    ];
  }, [docMeta.responses, ep.responseSchema]);

  const [selectedStatus, setSelectedStatus] = useState<string>(responses[0]?.statusCode ?? '200');
  const [tagDraft, setTagDraft] = useState('');
  const [newStatusDraft, setNewStatusDraft] = useState('');
  const [addingStatus, setAddingStatus] = useState(false);
  const [descEditing, setDescEditing] = useState(!ep.description?.trim());
  const epDescriptionRef = useRef(ep.description);
  epDescriptionRef.current = ep.description;

  useEffect(() => {
    // Only reset description edit mode when switching endpoints, not while typing description.
    setDescEditing(!epDescriptionRef.current?.trim());
  }, [ep.id]);

  useEffect(() => {
    if (!responses.some((r) => r.statusCode === selectedStatus)) {
      setSelectedStatus(responses[0]?.statusCode ?? '200');
    }
  }, [ep.id, responses, selectedStatus]);

  const activeResp = responses.find((r) => r.statusCode === selectedStatus) ?? responses[0]!;

  const updateDocMeta = (patch: Partial<NonNullable<ApiEndpoint['docMeta']>>) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      docMeta: { ...(cur.docMeta ?? {}), ...patch },
    }));
  };

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const clean = tagDraft.trim();
    if (!clean || tags.includes(clean)) {
      setTagDraft('');
      return;
    }
    updateDocMeta({ tags: [...tags, clean] });
    setTagDraft('');
  };

  const handleSyncParamsFromDebug = () => {
    const syncedPath = syncPathParams(ep.url, ep.pathParams, docMeta.parameters);
    const nextParams: EndpointParameterDoc[] = [
      ...syncedPath.map((r) => ({
        name: r.key,
        in: 'path' as const,
        required: true,
        type: r.type || 'string',
        example: r.value || undefined,
        description: r.description,
      })),
      ...ep.params
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'query' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
      ...ep.headers
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'header' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
      ...(ep.cookies ?? [])
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'cookie' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
    ];
    updateDocMeta({ parameters: nextParams });
  };

  const updateResponseEntry = (
    statusCode: string,
    updater: (r: EndpointResponseDoc) => EndpointResponseDoc,
  ) => {
    actions.updateActiveEndpoint((cur) => {
      const existingList =
        cur.docMeta?.responses && cur.docMeta.responses.length > 0
          ? cur.docMeta.responses
          : responses;
      const nextList = existingList.map((r) => (r.statusCode === statusCode ? updater(r) : r));
      const updatedTarget = nextList.find((r) => r.statusCode === statusCode);
      const is2xx = /^2\d\d$/u.test(statusCode);
      const has200 = nextList.some((r) => r.statusCode === '200');
      const shouldSyncPrimary = is2xx && (statusCode === '200' || !has200);
      return {
        ...cur,
        ...(shouldSyncPrimary && updatedTarget?.schema
          ? { responseSchema: updatedTarget.schema }
          : {}),
        docMeta: {
          ...(cur.docMeta ?? {}),
          responses: nextList,
        },
      };
    });
  };

  const handleAddStatusCode = () => {
    const code = newStatusDraft.trim();
    if (!/^[1-5]\d\d$/u.test(code)) return;
    if (responses.some((r) => r.statusCode === code)) {
      setSelectedStatus(code);
      setAddingStatus(false);
      setNewStatusDraft('');
      return;
    }
    const nextList: EndpointResponseDoc[] = [
      ...responses,
      {
        statusCode: code,
        description: code.startsWith('2')
          ? 'Success'
          : code.startsWith('4')
            ? 'Client Error'
            : 'Error',
        contentType: 'application/json',
        schema: { type: 'object', properties: {} },
      },
    ];
    updateDocMeta({ responses: nextList });
    setSelectedStatus(code);
    setAddingStatus(false);
    setNewStatusDraft('');
  };

  const handleDeleteStatusCode = (code: string) => {
    if (responses.length <= 1) return;
    const nextList = responses.filter((r) => r.statusCode !== code);
    const fallback = nextList[0];
    if (!fallback) return;
    actions.updateActiveEndpoint((cur) => {
      const curMeta = cur.docMeta ?? {};
      const nextPrimary2xx =
        nextList.find((r) => r.statusCode === '200') ??
        nextList.find((r) => /^2\d\d$/u.test(r.statusCode));
      return {
        ...cur,
        docMeta: { ...curMeta, responses: nextList },
        ...(nextPrimary2xx ? { responseSchema: nextPrimary2xx.schema } : {}),
      };
    });
    if (selectedStatus === code) {
      setSelectedStatus(fallback.statusCode);
    }
  };

  const handleSaveDesign = async () => {
    await actions.saveActiveEndpoint();
    sdk.ui.toast({ message: t('designSavedToast'), tone: 'success', durationMs: 2000 });
  };

  return (
    <div className="as-design-root">
      <div className="as-design-inner">
        {/* Top Action Bar */}
        <div className="as-design-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PenTool size={14} aria-hidden="true" />
            <h2 className="as-design-title">{t('designBasicInfo')}</h2>
          </div>
          <Button type="button" variant="default" size="sm" onClick={() => void handleSaveDesign()}>
            <Save size={13} aria-hidden="true" />
            <span>{t('designSaveBtn')}</span>
          </Button>
        </div>

        {activeTab.activeCaseId && (
          <div className="as-case-banner" role="status">
            <span>
              <strong>{t('caseBannerLabel')}:</strong> {activeTab.activeCaseName}
            </span>
            <button type="button" className="as-link-btn" onClick={() => actions.exitActiveCase()}>
              {t('caseExitBtn')}
            </button>
          </div>
        )}

        {/* 1. Basic Info Section */}
        <section className="as-design-card" aria-label={t('designBasicInfo')}>
          <div className="as-design-url-row">
            <StudioSelect
              size="sm"
              ariaLabel="HTTP Method"
              triggerClassName="as-capsule-method"
              dataMethod={ep.method}
              value={ep.method}
              options={HTTP_METHODS.map((m) => ({ value: m, label: m, dataMethod: m }))}
              onChange={(val) =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  method: val as HttpMethod,
                }))
              }
            />
            <Input
              value={ep.url}
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value }))
              }
              placeholder="{{baseUrl}}/v1/resource/{id}"
              className="flex-1 font-mono"
              spellCheck={false}
            />
          </div>

          <div className="as-design-meta-grid">
            <label className="as-design-field-label">
              <span>{t('designEndpointName')}</span>
              <Input
                value={ep.name}
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({ ...cur, name: e.target.value }))
                }
              />
            </label>

            <div className="as-design-field-label">
              <span>{t('designDeprecated')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 32 }}>
                <Switch
                  checked={Boolean(docMeta.deprecated)}
                  onCheckedChange={(checked) => updateDocMeta({ deprecated: checked })}
                  aria-label={t('designDeprecated')}
                />
                <span className="as-muted-note" style={{ fontSize: 12 }}>
                  {docMeta.deprecated ? t('deprecatedBadge') : 'Active'}
                </span>
              </div>
            </div>
          </div>

          <div className="as-design-field-label">
            <div className="as-design-desc-head">
              <span>{t('designEndpointDesc')}</span>
              <div
                className="as-body-mode-group"
                role="tablist"
                aria-label={t('designEndpointDesc')}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!descEditing}
                  className="as-body-mode-btn"
                  data-active={!descEditing ? 'true' : 'false'}
                  onClick={() => setDescEditing(false)}
                >
                  <Eye
                    size={11}
                    aria-hidden="true"
                    style={{ marginRight: 4, verticalAlign: '-1px' }}
                  />
                  Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={descEditing}
                  className="as-body-mode-btn"
                  data-active={descEditing ? 'true' : 'false'}
                  onClick={() => setDescEditing(true)}
                >
                  <PenTool
                    size={11}
                    aria-hidden="true"
                    style={{ marginRight: 4, verticalAlign: '-1px' }}
                  />
                  Markdown
                </button>
              </div>
            </div>
            {descEditing ? (
              <textarea
                className="as-design-desc-input"
                rows={5}
                value={ep.description ?? ''}
                placeholder="Supports Markdown: `code`, **bold**, lists, and > [!NOTE] callouts"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({ ...cur, description: e.target.value }))
                }
              />
            ) : ep.description?.trim() ? (
              <div
                className="as-design-desc-preview"
                onDoubleClick={() => setDescEditing(true)}
                title="Double-click to edit"
              >
                <MarkdownText text={ep.description} />
              </div>
            ) : (
              <button
                type="button"
                className="as-design-desc-empty"
                onClick={() => setDescEditing(true)}
              >
                + {t('designEndpointDesc')}
              </button>
            )}
          </div>

          <div className="as-design-field-label">
            <span>{t('designTags')}</span>
            <div className="as-design-tags-wrap">
              {tags.map((tag) => (
                <span key={tag} className="as-design-tag-pill">
                  <span>{tag}</span>
                  <button
                    type="button"
                    className="as-design-tag-rm"
                    aria-label={`${t('delete')} ${tag}`}
                    onClick={() => updateDocMeta({ tags: tags.filter((x) => x !== tag) })}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                className="as-design-tag-input"
                value={tagDraft}
                placeholder={t('designTagsPlaceholder')}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={handleAddTag}
              />
            </div>
          </div>
        </section>

        {/* 2. Request Parameters Contract */}
        <section className="as-design-card" aria-label={t('designParamsTitle')}>
          <div className="as-design-sec-head">
            <h3 className="as-design-h3">{t('designParamsTitle')}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Button type="button" variant="outline" size="xs" onClick={handleSyncParamsFromDebug}>
                <RefreshCw size={11} aria-hidden="true" />
                <span>{t('designSyncFromDebug')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  updateDocMeta({
                    parameters: [
                      ...parameters,
                      { name: '', in: 'query', required: false, type: 'string' },
                    ],
                  })
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('designAddParam')}</span>
              </Button>
            </div>
          </div>

          {parameters.length > 0 && (
            <div className="as-design-param-table">
              <div className="as-design-param-head">
                <span>{t('designFieldName')}</span>
                <span>In</span>
                <span>{t('designFieldType')}</span>
                <span style={{ textAlign: 'center' }}>{t('designFieldReq')}</span>
                <span>{t('docExample')}</span>
                <span>{t('designFieldDesc')}</span>
                <span />
              </div>
              {parameters.map((param, idx) => (
                <div key={`${param.in}-${idx}`} className="as-design-param-row">
                  <input
                    type="text"
                    className="as-design-cell-input font-mono"
                    value={param.name}
                    placeholder={t('designFieldName')}
                    spellCheck={false}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, name: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <StudioSelect
                    size="xs"
                    ariaLabel="Parameter location"
                    value={param.in}
                    options={PARAM_LOCATIONS.map((loc) => ({ value: loc, label: loc }))}
                    onChange={(val) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, in: val as EndpointParameterLocation } : p,
                        ),
                      })
                    }
                  />
                  <StudioSelect
                    size="xs"
                    className="font-mono"
                    ariaLabel="Parameter type"
                    value={param.type || 'string'}
                    options={FIELD_TYPES.map((ft) => ({ value: ft, label: ft }))}
                    onChange={(val) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) => (i === idx ? { ...p, type: val } : p)),
                      })
                    }
                  />
                  <label className="as-design-chk-cell" title={t('designFieldReq')}>
                    <input
                      type="checkbox"
                      checked={param.required}
                      onChange={(e) =>
                        updateDocMeta({
                          parameters: parameters.map((p, i) =>
                            i === idx ? { ...p, required: e.target.checked } : p,
                          ),
                        })
                      }
                    />
                  </label>
                  <input
                    type="text"
                    className="as-design-cell-input font-mono"
                    value={param.example ?? ''}
                    placeholder="example"
                    spellCheck={false}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, example: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <input
                    type="text"
                    className="as-design-cell-input"
                    value={param.description ?? ''}
                    placeholder={t('designFieldDesc')}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, description: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="as-icon-btn"
                    aria-label={t('delete')}
                    onClick={() =>
                      updateDocMeta({
                        parameters: parameters.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Request Body Schema */}
        {ep.method !== 'GET' && ep.method !== 'HEAD' && (
          <section className="as-design-card" aria-label={t('designRequestSchema')}>
            <div className="as-design-sec-head">
              <h3 className="as-design-h3">{t('designRequestSchema')}</h3>
            </div>
            <SchemaFieldEditor
              schema={ep.requestSchema}
              onChangeSchema={(next) =>
                actions.updateActiveEndpoint((cur) => ({ ...cur, requestSchema: next }))
              }
              ui={ui}
              t={t}
              availableModels={availableModels}
              schemaRootDoc={schemaRootDoc}
              onJumpToSchema={handleJumpToSchema}
            />
          </section>
        )}

        {/* 4. Multi-Status Responses Contract */}
        <section className="as-design-card" aria-label={t('designResponsesTitle')}>
          <div className="as-design-sec-head">
            <h3 className="as-design-h3">{t('designResponsesTitle')}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {responses.map((resp) => (
                <span key={resp.statusCode} className="as-doc-resp-pill-wrap">
                  <button
                    type="button"
                    className="as-doc-resp-pill"
                    data-active={resp.statusCode === activeResp.statusCode}
                    aria-pressed={resp.statusCode === activeResp.statusCode}
                    onClick={() => setSelectedStatus(resp.statusCode)}
                  >
                    <span className="as-tabular">{resp.statusCode}</span>
                  </button>
                  {responses.length > 1 && (
                    <button
                      type="button"
                      className="as-doc-resp-del"
                      aria-label={`${t('delete')} ${resp.statusCode}`}
                      title={`${t('delete')} ${resp.statusCode}`}
                      onClick={() => handleDeleteStatusCode(resp.statusCode)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  )}
                </span>
              ))}
              {addingStatus ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="text"
                    className="as-design-mini-input font-mono"
                    style={{ width: 64 }}
                    aria-label={t('designAddStatus')}
                    value={newStatusDraft}
                    placeholder="201"
                    spellCheck={false}
                    autoFocus
                    onChange={(e) => setNewStatusDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddStatusCode();
                      else if (e.key === 'Escape') setAddingStatus(false);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label={t('designAddStatus')}
                    onClick={handleAddStatusCode}
                  >
                    <Check size={11} aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setAddingStatus(true)}
                >
                  <Plus size={11} aria-hidden="true" />
                  <span>{t('designAddStatus')}</span>
                </Button>
              )}
            </div>
          </div>

          <div className="as-design-resp-meta">
            <Input
              aria-label={t('designStatusDescPlaceholder')}
              value={activeResp.description ?? ''}
              placeholder={t('designStatusDescPlaceholder')}
              onChange={(e) =>
                updateResponseEntry(activeResp.statusCode, (r) => ({
                  ...r,
                  description: e.target.value,
                }))
              }
            />
            <StudioSelect
              size="sm"
              className="as-cselect--block font-mono"
              ariaLabel="Content-Type"
              value={activeResp.contentType || 'application/json'}
              options={Array.from(
                new Set([
                  'application/json',
                  'text/plain',
                  'application/xml',
                  'text/html',
                  'text/event-stream',
                  'application/octet-stream',
                  ...(activeResp.contentType ? [activeResp.contentType] : []),
                ]),
              ).map((ct) => ({ value: ct, label: ct }))}
              onChange={(val) =>
                updateResponseEntry(activeResp.statusCode, (r) => ({
                  ...r,
                  contentType: val,
                }))
              }
            />
          </div>

          <SchemaFieldEditor
            schema={activeResp.schema}
            onChangeSchema={(next) =>
              updateResponseEntry(activeResp.statusCode, (r) => ({ ...r, schema: next }))
            }
            ui={ui}
            t={t}
            availableModels={availableModels}
            schemaRootDoc={schemaRootDoc}
            onJumpToSchema={handleJumpToSchema}
          />
        </section>
      </div>
    </div>
  );
}
