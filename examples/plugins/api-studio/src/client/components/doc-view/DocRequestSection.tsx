/**
 * @file 接口文档视图的请求参数区块组件：鉴权说明卡片、分组参数表（Path/Query/Header/Cookie）与请求体 Schema/示例预览。
 * @implementation 从 DocView.tsx 拆分的单一职责子组件，保持原有类名、Markdown 渲染与 $ref 跳转行为 100% 等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { extractRefSchemaName } from '../../../shared/data-models.js';
import { resolveSchemaRef } from '../../../shared/schema-engine.js';
import type {
  ApiEndpoint,
  EndpointParameterDoc,
  EndpointParameterLocation,
  EndpointSecurityDoc,
} from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { InlineMarkdown, MarkdownText } from '../MarkdownText.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

interface DocRequestSectionProps {
  ep: ApiEndpoint;
  docColId: string;
  schemaRootDoc: Record<string, unknown> | undefined;
  securityDocs: EndpointSecurityDoc[];
  groupedParams: Array<{ location: EndpointParameterLocation; items: EndpointParameterDoc[] }>;
  hasBodyDoc: boolean;
  hasAnyRequestParam: boolean;
  authExpanded: boolean;
  onToggleAuthExpanded: () => void;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function DocRequestSection({
  ep,
  docColId,
  schemaRootDoc,
  securityDocs,
  groupedParams,
  hasBodyDoc,
  hasAnyRequestParam,
  authExpanded,
  onToggleAuthExpanded,
  actions,
  ui,
  t,
}: DocRequestSectionProps): React.ReactElement {
  const { CodeViewer, SchemaViewer } = ui;
  const docMeta = ep.docMeta;

  const locationLabel = (loc: EndpointParameterLocation): string => {
    if (loc === 'path') return t('docPathParams');
    if (loc === 'query') return t('docQueryParams');
    if (loc === 'header') return t('docHeaderParams');
    return t('docCookieParams');
  };

  const renderSecurityGuide = (sec: EndpointSecurityDoc) => {
    if (sec.type === 'http' && sec.scheme === 'bearer') {
      return (
        <>
          <p className="as-doc-sec-text">{sec.description || t('docBearerGuide')}</p>
          <div className="as-doc-sec-example">
            <span className="as-muted">{t('docExample')}:</span>
            <code>Authorization: Bearer ************</code>
          </div>
        </>
      );
    }
    if (sec.type === 'http' && sec.scheme === 'basic') {
      return (
        <>
          <p className="as-doc-sec-text">{sec.description || t('docBasicGuide')}</p>
          <div className="as-doc-sec-example">
            <span className="as-muted">{t('docExample')}:</span>
            <code>Authorization: Basic &lt;base64(user:pass)&gt;</code>
          </div>
        </>
      );
    }
    if (sec.type === 'apiKey') {
      const locText = sec.in === 'query' ? 'Query' : sec.in === 'cookie' ? 'Cookie' : 'Header';
      const paramName = sec.paramName || 'X-API-Key';
      const guide = t('docApiKeyGuide')
        .replace('{location}', locText)
        .replace('{param}', paramName);
      return (
        <>
          <p className="as-doc-sec-text">{sec.description || guide}</p>
          <div className="as-doc-sec-example">
            <span className="as-muted">{t('docExample')}:</span>
            <code>
              {sec.in === 'query' ? `?${paramName}=************` : `${paramName}: ************`}
            </code>
          </div>
        </>
      );
    }
    if (sec.type === 'oauth2' || sec.type === 'openIdConnect') {
      return (
        <>
          <p className="as-doc-sec-text">{sec.description || t('docOAuthGuide')}</p>
          {sec.scopes && sec.scopes.length > 0 && (
            <div className="as-doc-sec-example">
              <span className="as-muted">{t('docScopes')}:</span>
              {sec.scopes.map((scope, idx) => (
                <code key={`${scope}-${idx}`}>{scope}</code>
              ))}
            </div>
          )}
        </>
      );
    }
    return sec.description ? <p className="as-doc-sec-text">{sec.description}</p> : null;
  };

  return (
    <section className="as-doc-section" aria-label={t('docRequestParams')}>
      <h2 className="as-doc-h2">{t('docRequestParams')}</h2>

      {!hasAnyRequestParam && <p className="as-doc-empty-hint">{t('docNoParams')}</p>}

      {/* Authorization Card */}
      {securityDocs.length > 0 && (
        <div className="as-doc-card">
          <button
            type="button"
            className="as-doc-card-head"
            onClick={onToggleAuthExpanded}
            aria-expanded={authExpanded}
          >
            <span className="as-doc-card-head-left">
              {authExpanded ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} aria-hidden="true" />
              )}
              <ShieldCheck size={13} aria-hidden="true" />
              <span>{t('docAuthorization')}</span>
            </span>
            <span className="as-doc-chip-muted">{securityDocs.map((s) => s.name).join(' · ')}</span>
          </button>
          {authExpanded && (
            <div className="as-doc-card-body">
              {securityDocs.map((sec, idx) => (
                <div key={`${sec.name}-${idx}`} className="as-doc-sec-item">
                  {renderSecurityGuide(sec)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Grouped Parameters (Path / Query / Header / Cookie) */}
      {groupedParams.map((group) => (
        <div key={group.location} className="as-doc-card">
          <div className="as-doc-card-title">
            <span>{locationLabel(group.location)}</span>
            <span className="as-doc-chip-muted">{group.items.length}</span>
          </div>
          <div className="as-doc-param-list">
            {group.items.map((param, idx) => (
              <div key={`${group.location}-${param.name}-${idx}`} className="as-doc-param-row">
                <div className="as-doc-param-top">
                  <div className="as-doc-param-main">
                    <code className="as-doc-param-name">{param.name}</code>
                    <span className="as-doc-param-type">
                      {param.type}
                      {param.format ? ` <${param.format}>` : ''}
                    </span>
                    {param.deprecated && (
                      <span className="as-doc-deprecated">{t('deprecatedBadge')}</span>
                    )}
                  </div>
                  <span
                    className="as-doc-param-req"
                    data-required={param.required ? 'true' : 'false'}
                  >
                    {param.required ? t('docRequired') : t('docOptional')}
                  </span>
                </div>
                {param.description && (
                  <p className="as-doc-param-desc">
                    <InlineMarkdown text={param.description} />
                  </p>
                )}
                {(param.defaultValue !== undefined ||
                  param.example ||
                  (param.enum && param.enum.length > 0)) && (
                  <div className="as-doc-param-meta">
                    {param.defaultValue !== undefined && (
                      <span className="as-doc-meta-chip">
                        {t('docDefault')}: <code>{param.defaultValue}</code>
                      </span>
                    )}
                    {param.example && param.example !== param.defaultValue && (
                      <span className="as-doc-meta-chip">
                        {t('docExample')}: <code>{param.example}</code>
                      </span>
                    )}
                    {param.enum &&
                      param.enum.map((val, eIdx) => (
                        <span key={`${val}-${eIdx}`} className="as-doc-meta-chip">
                          <code>{val}</code>
                        </span>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Request Body Schema */}
      {hasBodyDoc && (
        <div className="as-doc-card">
          <div className="as-doc-card-title">
            <span>{t('docRequestBody')}</span>
            <div className="as-doc-card-badges">
              <span className="as-doc-chip-muted">
                {docMeta?.requestBodyContentType || 'application/json'}
              </span>
              {docMeta?.requestBodyRequired && (
                <span className="as-doc-param-req" data-required="true">
                  {t('docRequired')}
                </span>
              )}
            </div>
          </div>
          {docMeta?.requestBodyDescription && (
            <div className="as-doc-body-desc">
              <MarkdownText text={docMeta.requestBodyDescription} />
            </div>
          )}
          <div className="as-doc-schema-wrap">
            {ep.requestSchema ? (
              (() => {
                const reqRefName =
                  typeof ep.requestSchema.$ref === 'string'
                    ? extractRefSchemaName(ep.requestSchema.$ref)
                    : ep.requestSchema.type === 'array' &&
                        ep.requestSchema.items &&
                        typeof ep.requestSchema.items === 'object' &&
                        typeof (ep.requestSchema.items as Record<string, unknown>).$ref === 'string'
                      ? extractRefSchemaName(
                          (ep.requestSchema.items as Record<string, unknown>).$ref as string,
                        )
                      : null;
                const resolvedReq =
                  resolveSchemaRef(ep.requestSchema, schemaRootDoc) ?? ep.requestSchema;
                return (
                  <>
                    {reqRefName && docColId && (
                      <div style={{ marginBottom: 6 }}>
                        <HostTooltip content={t('schemaJumpToModel')}>
                          <button
                            type="button"
                            className="as-ref-chip"
                            onClick={() => void actions.jumpToSchemaByName(docColId, reqRefName)}
                          >
                            {ep.requestSchema.type === 'array'
                              ? `array<${reqRefName}>`
                              : reqRefName}
                          </button>
                        </HostTooltip>
                      </div>
                    )}
                    <SchemaViewer
                      schema={resolvedReq}
                      contentType={docMeta?.requestBodyContentType || 'application/json'}
                      defaultExpandDepth={2}
                    />
                  </>
                );
              })()
            ) : (
              <CodeViewer
                code={ep.body.content}
                language={ep.body.mode === 'json' ? 'json' : 'text'}
                maxHeightClassName="max-h-72"
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
