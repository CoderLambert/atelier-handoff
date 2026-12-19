/**
 * @file 渲染 Apifox 风格的交互式接口文档视图（Doc Mode）。
 * @implementation 展示目录面包屑、接口标题与弃用标识、Method+路径栏、鉴权说明卡片、按 Path/Query/Header/Cookie 分组的参数表、复用宿主 SchemaViewer/CodeViewer 的请求体与多状态码返回响应结构。
 * @updated 2026-12-18T23:28:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { isSensitiveHeaderName, isSensitiveQueryKey } from '../../shared/redaction.js';
import {
  buildEndpointAiPrompt,
  buildEndpointCurl,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
} from '../../shared/exporters.js';
import type {
  ApiEndpoint,
  EndpointParameterDoc,
  EndpointParameterLocation,
  EndpointResponseDoc,
  EndpointSecurityDoc,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface DocViewProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

const PARAM_LOCATION_ORDER: EndpointParameterLocation[] = ['path', 'query', 'header', 'cookie'];

function statusTone(code: string): '2xx' | '3xx' | '4xx' | '5xx' | 'other' {
  if (/^2\d\d$/u.test(code)) return '2xx';
  if (/^3\d\d$/u.test(code)) return '3xx';
  if (/^4\d\d$/u.test(code)) return '4xx';
  if (/^5\d\d$/u.test(code)) return '5xx';
  return 'other';
}

function buildFallbackParams(ep: ApiEndpoint): EndpointParameterDoc[] {
  const out: EndpointParameterDoc[] = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'query',
      required: Boolean(row.required),
      type: 'string',
      description: row.description,
      example: isSensitiveQueryKey(row.key) ? undefined : row.value || undefined,
    });
  }
  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'header',
      required: Boolean(row.required),
      type: 'string',
      description: row.description,
      example: isSensitiveHeaderName(row.key) ? undefined : row.value || undefined,
    });
  }
  return out;
}

function buildFallbackSecurity(ep: ApiEndpoint): EndpointSecurityDoc[] {
  if (ep.auth.type === 'bearer') {
    return [{ name: 'BearerAuth', type: 'http', scheme: 'bearer', in: 'header', paramName: 'Authorization' }];
  }
  if (ep.auth.type === 'basic') {
    return [{ name: 'BasicAuth', type: 'http', scheme: 'basic', in: 'header', paramName: 'Authorization' }];
  }
  if (ep.auth.type === 'apikey') {
    return [{
      name: 'ApiKeyAuth',
      type: 'apiKey',
      in: ep.auth.in,
      paramName: ep.auth.key || 'X-API-Key',
    }];
  }
  return [];
}

function formatExampleJson(example: unknown): string {
  if (typeof example === 'string') return example;
  try {
    return JSON.stringify(example, null, 2);
  } catch {
    return String(example);
  }
}

export function DocView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: DocViewProps): React.ReactElement {
  const { CodeViewer, SchemaViewer } = ui;
  const ep = activeTab.endpoint;
  const docMeta = ep.docMeta;

  const [authExpanded, setAuthExpanded] = useState(true);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [copiedPage, setCopiedPage] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyMenuRef = useRef<HTMLDivElement | null>(null);
  const copyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const respTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (pageCopyTimerRef.current) clearTimeout(pageCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!copyMenuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (copyMenuRef.current && !copyMenuRef.current.contains(e.target as Node)) {
        setCopyMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCopyMenuOpen(false);
        copyTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [copyMenuOpen]);

  const breadcrumb = useMemo(() => {
    const col = activeTab.collectionId
      ? store.collections.find((c) => c.id === activeTab.collectionId)
      : null;
    const folder =
      col && ep.folderId ? col.folders.find((f) => f.id === ep.folderId) : null;
    const parts: string[] = [];
    if (col?.name) parts.push(col.name);
    if (folder?.name) parts.push(folder.name);
    else if (docMeta?.tags?.[0]) parts.push(docMeta.tags[0]);
    return parts;
  }, [store.collections, activeTab.collectionId, ep.folderId, docMeta?.tags]);

  const allParams = useMemo(() => {
    if (docMeta?.parameters && docMeta.parameters.length > 0) {
      return docMeta.parameters;
    }
    return buildFallbackParams(ep);
  }, [docMeta?.parameters, ep]);

  const groupedParams = useMemo(() => {
    const groups: Array<{ location: EndpointParameterLocation; items: EndpointParameterDoc[] }> = [];
    for (const loc of PARAM_LOCATION_ORDER) {
      const items = allParams.filter((p) => p.in === loc);
      if (items.length > 0) {
        groups.push({ location: loc, items });
      }
    }
    return groups;
  }, [allParams]);

  const securityDocs = useMemo(() => {
    if (docMeta?.security && docMeta.security.length > 0) {
      return docMeta.security;
    }
    return buildFallbackSecurity(ep);
  }, [docMeta?.security, ep]);

  const responseDocs = useMemo<EndpointResponseDoc[]>(() => {
    if (docMeta?.responses && docMeta.responses.length > 0) {
      return docMeta.responses;
    }
    if (ep.responseSchema) {
      return [
        {
          statusCode: '200',
          description: 'OK',
          contentType: 'application/json',
          schema: ep.responseSchema,
        },
      ];
    }
    return [];
  }, [docMeta?.responses, ep.responseSchema]);

  const [selectedStatus, setSelectedStatus] = useState<string>(
    responseDocs[0]?.statusCode ?? '200',
  );

  useEffect(() => {
    setSelectedStatus(responseDocs[0]?.statusCode ?? '200');
  }, [ep.id, responseDocs]);

  const activeResponse =
    responseDocs.find((r) => r.statusCode === selectedStatus) ?? responseDocs[0] ?? null;

  const hasBodyDoc = Boolean(
    ep.requestSchema || (ep.body.mode !== 'none' && ep.body.content.trim()),
  );
  const hasAnyRequestParam =
    securityDocs.length > 0 || groupedParams.length > 0 || hasBodyDoc;

  const handleCopyUrl = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      return;
    }
    void navigator.clipboard.writeText(ep.url).then(() => {
      setCopiedUrl(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedUrl(false), 1600);
    }).catch(() => {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
    });
  };

  const handleCopyExport = async (kind: 'markdown' | 'openapi' | 'curl' | 'ts') => {
    setCopyMenuOpen(false);
    const content =
      kind === 'markdown'
        ? exportEndpointAsMarkdown(ep, store.locale)
        : kind === 'openapi'
          ? exportEndpointAsOpenApiSnippet(ep)
          : kind === 'curl'
            ? buildEndpointCurl(ep)
            : exportEndpointAsTypeScript(ep);
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPage(true);
      if (pageCopyTimerRef.current) clearTimeout(pageCopyTimerRef.current);
      pageCopyTimerRef.current = setTimeout(() => setCopiedPage(false), 1600);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
    }
  };

  const handleSendToAi = async () => {
    const prompt = buildEndpointAiPrompt(ep, store.locale);
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: 'replace',
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: t('docSentToAiToast'), tone: 'success', durationMs: 2200 });
    } else {
      sdk.ui.toast({ message: res.message || `${t('docInsertFailed')}: ${res.reason}`, tone: 'error' });
    }
  };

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
            <code>{sec.in === 'query' ? `?${paramName}=************` : `${paramName}: ************`}</code>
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
    <article className="as-doc-pane" aria-label={t('docAriaLabel')}>
      <div className="as-doc-inner">
        {/* Top Meta Row: Breadcrumb + MCP/AI & Copy Page Dropdown */}
        <div className="as-doc-toprow">
          <div className="as-doc-breadcrumb">
            {breadcrumb.map((part, idx) => (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && <span className="as-doc-crumb-sep">/</span>}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </div>

          <div className="as-doc-top-actions">
            <button
              type="button"
              className="as-icon-btn"
              onClick={() => void handleSendToAi()}
              title={t('docSendToAi')}
            >
              <Sparkles size={11} aria-hidden="true" />
              <span>{t('docSendToAi')}</span>
            </button>

            <div className="as-dropdown-wrap" ref={copyMenuRef}>
              <button
                ref={copyTriggerRef}
                type="button"
                className="as-icon-btn"
                onClick={() => setCopyMenuOpen((v) => !v)}
                aria-expanded={copyMenuOpen}
                aria-haspopup="menu"
              >
                {copiedPage ? (
                  <Check size={11} aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                <span>{copiedPage ? t('copied') : t('docCopyPage')}</span>
                <ChevronDown size={11} aria-hidden="true" />
              </button>

              {copyMenuOpen && (
                <div className="as-dropdown-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="as-dropdown-item"
                    onClick={() => void handleCopyExport('markdown')}
                  >
                    <FileText size={13} aria-hidden="true" />
                    <span>{t('docCopyMarkdown')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="as-dropdown-item"
                    onClick={() => void handleCopyExport('openapi')}
                  >
                    <FileCode2 size={13} aria-hidden="true" />
                    <span>{t('docCopyOpenApi')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="as-dropdown-item"
                    onClick={() => void handleCopyExport('curl')}
                  >
                    <Terminal size={13} aria-hidden="true" />
                    <span>{t('docCopyCurl')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="as-dropdown-item"
                    onClick={() => void handleCopyExport('ts')}
                  >
                    <Code2 size={13} aria-hidden="true" />
                    <span>{t('docCopyTs')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Title Row */}
        <div className="as-doc-header">
          <h1 className="as-doc-title">
            <span>{ep.name || t('unsavedRequest')}</span>
            {docMeta?.deprecated && (
              <span className="as-doc-deprecated">{t('deprecatedBadge')}</span>
            )}
          </h1>
        </div>

        {/* Method + URL Bar */}
        <div className="as-doc-pathbar">
          <span className="as-method" data-method={ep.method}>
            {ep.method}
          </span>
          <code className="as-doc-url" title={ep.url}>
            {ep.url || '/'}
          </code>
          <button
            type="button"
            className="as-doc-copy-btn"
            onClick={handleCopyUrl}
            title={t('copyUrl')}
            aria-label={t('copyUrl')}
          >
            {copiedUrl ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          </button>
        </div>

        {/* Quick Actions Strip */}
        <div className="as-doc-actions">
          <button
            type="button"
            className="as-icon-btn"
            data-active={store.tryItDrawerOpen}
            onClick={() => actions.toggleTryItDrawer(true)}
          >
            <Play size={11} aria-hidden="true" />
            <span>{t('tryItOut')}</span>
          </button>
          <button
            type="button"
            className="as-icon-btn"
            onClick={() => actions.setViewMode('debug')}
          >
            <Terminal size={11} aria-hidden="true" />
            <span>{t('openInDebugger')}</span>
          </button>
        </div>

        {/* Description */}
        {ep.description && <p className="as-doc-desc">{ep.description}</p>}

        {/* ── Request Parameters Section ── */}
        <section className="as-doc-section" aria-label={t('docRequestParams')}>
          <h2 className="as-doc-h2">{t('docRequestParams')}</h2>

          {!hasAnyRequestParam && (
            <p className="as-doc-empty-hint">{t('docNoParams')}</p>
          )}

          {/* Authorization Card */}
          {securityDocs.length > 0 && (
            <div className="as-doc-card">
              <button
                type="button"
                className="as-doc-card-head"
                onClick={() => setAuthExpanded((v) => !v)}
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
                <span className="as-doc-chip-muted">
                  {securityDocs.map((s) => s.name).join(' · ')}
                </span>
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
                      <p className="as-doc-param-desc">{param.description}</p>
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
                <p className="as-doc-body-desc">{docMeta.requestBodyDescription}</p>
              )}
              <div className="as-doc-schema-wrap">
                {ep.requestSchema ? (
                  <SchemaViewer
                    schema={ep.requestSchema}
                    contentType={docMeta?.requestBodyContentType || 'application/json'}
                    defaultExpandDepth={2}
                  />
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

        {/* ── Responses Section ── */}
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
                      setSelectedStatus(next.statusCode);
                      respTabRefs.current[next.statusCode]?.focus();
                    }
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    const prev =
                      responseDocs[(curIdx - 1 + responseDocs.length) % responseDocs.length];
                    if (prev) {
                      setSelectedStatus(prev.statusCode);
                      respTabRefs.current[prev.statusCode]?.focus();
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
                      ref={(el) => { respTabRefs.current[resp.statusCode] = el; }}
                      id={tabId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={panelId}
                      tabIndex={active ? 0 : -1}
                      className="as-doc-resp-pill"
                      data-active={active}
                      onClick={() => setSelectedStatus(resp.statusCode)}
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
                        {activeResponse.description ? ` · ${activeResponse.description}` : ` ${t('docResponseFallback')}`}
                      </span>
                    </span>
                    {activeResponse.contentType && (
                      <span className="as-doc-chip-muted">{activeResponse.contentType}</span>
                    )}
                  </div>

                  <div className="as-doc-schema-wrap">
                    {activeResponse.schema ? (
                      <SchemaViewer
                        schema={activeResponse.schema}
                        contentType={activeResponse.contentType || 'application/json'}
                        defaultExpandDepth={2}
                      />
                    ) : activeResponse.example !== undefined ? (
                      <CodeViewer
                        code={formatExampleJson(activeResponse.example)}
                        language={
                          activeResponse.contentType?.includes('json') ? 'json' : 'text'
                        }
                        maxHeightClassName="max-h-80"
                      />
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
      </div>
    </article>
  );
}
