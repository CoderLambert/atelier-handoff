/**
 * @file 接口文档视图的返回响应区块组件：状态码选项卡、Schema/示例切换、顶层字段摘要与宿主 SchemaViewer/CodeViewer。
 * @implementation 从 DocView.tsx 拆分的单一职责子组件，保持原有键盘导航、ARIA tabpanel 语义与 $ref 模型跳转等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useRef } from 'react';
import { extractRefSchemaName } from '../../../shared/data-models.js';
import { resolveSchemaRef } from '../../../shared/schema-engine.js';
import type { ApiEndpoint, EndpointResponseDoc } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { extractTopLevelFields, formatExampleJson, statusTone } from './doc-model.js';
import { HostTooltip } from '../../host-tooltip.js';

interface DocResponsesSectionProps {
  ep: ApiEndpoint;
  docColId: string;
  schemaRootDoc: Record<string, unknown> | undefined;
  responseDocs: EndpointResponseDoc[];
  activeResponse: EndpointResponseDoc | null;
  resolvedResponseExample: unknown;
  isAutoResponseExample: boolean;
  respViewMode: 'schema' | 'example';
  onSelectStatus: (statusCode: string) => void;
  onChangeViewMode: (mode: 'schema' | 'example') => void;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function DocResponsesSection({
  ep,
  docColId,
  schemaRootDoc,
  responseDocs,
  activeResponse,
  resolvedResponseExample,
  isAutoResponseExample,
  respViewMode,
  onSelectStatus,
  onChangeViewMode,
  actions,
  ui,
  t,
}: DocResponsesSectionProps): React.ReactElement {
  const { CodeViewer, SchemaViewer } = ui;
  const respTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  return (
    <section className="as-doc-section" aria-label={t('docResponses')}>
      <h2 className="as-doc-h2">{t('docResponses')}</h2>

      {responseDocs.length === 0 ? (
        <p className="as-doc-empty-hint">{t('docNoResponses')}</p>
      ) : (
        <>
          {/* Status Code Selector Pills */}
          <div
            className="as-doc-resp-tabs"
            role="tablist"
            aria-label={t('docResponses')}
            onKeyDown={(e) => {
              if (responseDocs.length < 2) return;
              const curIdx = responseDocs.findIndex(
                (r) => r.statusCode === activeResponse?.statusCode,
              );
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                const next = responseDocs[(curIdx + 1) % responseDocs.length];
                if (next) {
                  onSelectStatus(next.statusCode);
                  respTabRefs.current[next.statusCode]?.focus();
                }
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                const prev = responseDocs[(curIdx - 1 + responseDocs.length) % responseDocs.length];
                if (prev) {
                  onSelectStatus(prev.statusCode);
                  respTabRefs.current[prev.statusCode]?.focus();
                }
              } else if (e.key === 'Home') {
                e.preventDefault();
                const first = responseDocs[0];
                if (first) {
                  onSelectStatus(first.statusCode);
                  respTabRefs.current[first.statusCode]?.focus();
                }
              } else if (e.key === 'End') {
                e.preventDefault();
                const last = responseDocs[responseDocs.length - 1];
                if (last) {
                  onSelectStatus(last.statusCode);
                  respTabRefs.current[last.statusCode]?.focus();
                }
              }
            }}
          >
            {responseDocs.map((resp) => {
              const active = activeResponse?.statusCode === resp.statusCode;
              const tabId = `as-doc-resp-tab-${ep.id}-${resp.statusCode}`;
              const panelId = `as-doc-resp-panel-${ep.id}-${resp.statusCode}`;
              return (
                <button
                  key={resp.statusCode}
                  ref={(el) => {
                    respTabRefs.current[resp.statusCode] = el;
                  }}
                  id={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={panelId}
                  tabIndex={active ? 0 : -1}
                  className="as-doc-resp-pill"
                  data-active={active}
                  onClick={() => onSelectStatus(resp.statusCode)}
                >
                  <span
                    className="as-doc-status-dot"
                    data-tone={statusTone(resp.statusCode)}
                    aria-hidden="true"
                  />
                  <span>{resp.statusCode}</span>
                  {resp.description && (
                    <span className="as-doc-resp-pill-desc">{resp.description}</span>
                  )}
                </button>
              );
            })}
          </div>

          {activeResponse && (
            <div
              className="as-doc-card"
              role="tabpanel"
              id={`as-doc-resp-panel-${ep.id}-${activeResponse.statusCode}`}
              aria-labelledby={`as-doc-resp-tab-${ep.id}-${activeResponse.statusCode}`}
            >
              <div className="as-doc-card-title">
                <span className="as-doc-card-head-left">
                  <span
                    className="as-doc-status-dot"
                    data-tone={statusTone(activeResponse.statusCode)}
                    aria-hidden="true"
                  />
                  <span>
                    {activeResponse.statusCode}
                    {activeResponse.description
                      ? ` · ${activeResponse.description}`
                      : ` ${t('docResponseFallback')}`}
                  </span>
                </span>
                <div className="as-doc-card-badges">
                  {activeResponse.contentType && (
                    <span className="as-doc-chip-muted">{activeResponse.contentType}</span>
                  )}
                  {activeResponse.schema && resolvedResponseExample !== undefined && (
                    <div
                      className="as-doc-mini-seg"
                      role="group"
                      aria-label={t('respViewModeLabel')}
                    >
                      <button
                        type="button"
                        className="as-doc-mini-seg-btn"
                        data-active={respViewMode === 'schema'}
                        aria-pressed={respViewMode === 'schema'}
                        onClick={() => onChangeViewMode('schema')}
                      >
                        {t('docSchemaTab')}
                      </button>
                      <button
                        type="button"
                        className="as-doc-mini-seg-btn"
                        data-active={respViewMode === 'example'}
                        aria-pressed={respViewMode === 'example'}
                        onClick={() => onChangeViewMode('example')}
                      >
                        {t('docExampleTab')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="as-doc-schema-wrap">
                {activeResponse.schema && respViewMode === 'schema' ? (
                  <>
                    {(() => {
                      const respRefName =
                        typeof activeResponse.schema.$ref === 'string'
                          ? extractRefSchemaName(activeResponse.schema.$ref)
                          : activeResponse.schema.type === 'array' &&
                              activeResponse.schema.items &&
                              typeof activeResponse.schema.items === 'object' &&
                              typeof (activeResponse.schema.items as Record<string, unknown>)
                                .$ref === 'string'
                            ? extractRefSchemaName(
                                (activeResponse.schema.items as Record<string, unknown>)
                                  .$ref as string,
                              )
                            : null;
                      const flatFields = extractTopLevelFields(
                        activeResponse.schema,
                        schemaRootDoc,
                      );
                      return (
                        <>
                          {respRefName && docColId && (
                            <div style={{ marginBottom: 6 }}>
                              <HostTooltip content={t('schemaJumpToModel')}>
                                <button
                                  type="button"
                                  className="as-ref-chip"
                                  onClick={() =>
                                    void actions.jumpToSchemaByName(docColId, respRefName)
                                  }
                                >
                                  {activeResponse.schema.type === 'array'
                                    ? `array<${respRefName}>`
                                    : respRefName}
                                </button>
                              </HostTooltip>
                            </div>
                          )}
                          {flatFields.length > 0 && (
                            <div
                              className="as-doc-flat-fields"
                              role="list"
                              aria-label="Response fields"
                            >
                              {flatFields.map((f) => (
                                <div key={f.name} className="as-doc-flat-row" role="listitem">
                                  <div className="as-doc-flat-main">
                                    <code className="as-doc-flat-name">{f.name}</code>
                                    {f.refName && docColId ? (
                                      <HostTooltip content={t('schemaJumpToModel')}>
                                        <button
                                          type="button"
                                          className="as-ref-chip"
                                          onClick={() => {
                                            if (f.refName)
                                              void actions.jumpToSchemaByName(docColId, f.refName);
                                          }}
                                        >
                                          {f.typeLabel}
                                        </button>
                                      </HostTooltip>
                                    ) : (
                                      <span className="as-doc-flat-type">{f.typeLabel}</span>
                                    )}
                                    {f.description && (
                                      <span className="as-doc-flat-desc">{f.description}</span>
                                    )}
                                  </div>
                                  {f.required && (
                                    <span className="as-doc-flat-req">{t('docFlatRequired')}</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    })()}
                    <SchemaViewer
                      schema={
                        resolveSchemaRef(activeResponse.schema, schemaRootDoc) ??
                        activeResponse.schema
                      }
                      contentType={activeResponse.contentType || 'application/json'}
                      defaultExpandDepth={2}
                    />
                  </>
                ) : resolvedResponseExample !== undefined ? (
                  <div className="as-doc-example-box">
                    {isAutoResponseExample && (
                      <div className="as-doc-auto-hint">
                        <span className="as-doc-chip-muted">{t('docAutoExample')}</span>
                      </div>
                    )}
                    <CodeViewer
                      code={formatExampleJson(resolvedResponseExample)}
                      language={
                        !activeResponse.contentType || activeResponse.contentType.includes('json')
                          ? 'json'
                          : 'text'
                      }
                      maxHeightClassName="max-h-80"
                    />
                  </div>
                ) : (
                  <p className="as-doc-empty-hint" style={{ padding: '10px 12px' }}>
                    {t('docNoResponseSchema')}
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
