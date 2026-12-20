/**
 * @file 渲染 Apifox 风格的交互式接口文档视图（Doc Mode）。
 * @implementation 展示目录面包屑、接口标题与弃用标识、Method+路径栏、鉴权说明卡片、按 Path/Query/Header/Cookie 分组的参数表、复用宿主 SchemaViewer/CodeViewer 的请求体与多状态码返回响应结构。
 * @updated 2026-12-19T07:38:00-08:00
 */
import { InlineMarkdown, MarkdownText } from './MarkdownText.js';
import { StudioSelect } from './StudioSelect.js';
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
  buildEndpointCodeSample,
  buildEndpointCurl,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
  matchEndpointServerUrl,
  replaceEndpointServerUrl,
  type CodeSampleLanguage,
} from '../../shared/exporters.js';
import { buildSchemaRootDoc, extractRefSchemaName } from '../../shared/data-models.js';
import { generateExampleFromSchema, resolveSchemaRef } from '../../shared/schema-engine.js';
import type {
  ApiEndpoint,
  ApiServerSpec,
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
const EMPTY_SERVERS: ApiServerSpec[] = [];

const CODE_SAMPLE_LANGS: Array<{ id: CodeSampleLanguage; label: string; highlight: string }> = [
  { id: 'curl', label: 'cURL', highlight: 'bash' },
  { id: 'javascript', label: 'JavaScript', highlight: 'javascript' },
  { id: 'python', label: 'Python', highlight: 'python' },
  { id: 'go', label: 'Go', highlight: 'go' },
  { id: 'java', label: 'Java', highlight: 'java' },
  { id: 'rust', label: 'Rust', highlight: 'rust' },
  { id: 'php', label: 'PHP', highlight: 'php' },
];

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


interface FlatSchemaField {
  name: string;
  typeLabel: string;
  required: boolean;
  refName?: string;
  description?: string;
}

function extractTopLevelFields(
  schema: Record<string, unknown> | undefined,
  rootDoc?: Record<string, unknown>,
): FlatSchemaField[] {
  if (!schema || typeof schema !== 'object') return [];
  const resolvedRoot = resolveSchemaRef(schema, rootDoc) ?? schema;
  const rawTarget =
    resolvedRoot.type === 'array' && resolvedRoot.items && typeof resolvedRoot.items === 'object'
      ? (resolvedRoot.items as Record<string, unknown>)
      : resolvedRoot;
  const target = resolveSchemaRef(rawTarget, rootDoc) ?? rawTarget;
  const mergedProps: Record<string, unknown> = {};
  const reqSet = new Set<string>();
  const collectFrom = (rawNode: Record<string, unknown>, depth = 0) => {
    if (depth > 6) return;
    const node = resolveSchemaRef(rawNode, rootDoc) ?? rawNode;
    if (Array.isArray(node.required)) {
      for (const x of node.required) {
        if (typeof x === 'string') reqSet.add(x);
      }
    }
    if (node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
      for (const [k, v] of Object.entries(node.properties as Record<string, unknown>)) {
        Object.defineProperty(mergedProps, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    if (Array.isArray(node.allOf)) {
      for (const sub of node.allOf) {
        if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
          collectFrom(sub as Record<string, unknown>, depth + 1);
        }
      }
    }
  };
  collectFrom(target);
  const propEntries = Object.entries(mergedProps);
  if (propEntries.length === 0) return [];
  const out: FlatSchemaField[] = [];
  for (const [name, rawProp] of propEntries) {
    const rawObj = rawProp && typeof rawProp === 'object' ? (rawProp as Record<string, unknown>) : {};
    const refName =
      typeof rawObj.$ref === 'string'
        ? (extractRefSchemaName(rawObj.$ref) ?? undefined)
        : rawObj.type === 'array' && rawObj.items && typeof rawObj.items === 'object' && typeof (rawObj.items as Record<string, unknown>).$ref === 'string'
          ? (extractRefSchemaName((rawObj.items as Record<string, unknown>).$ref) ?? undefined)
          : undefined;
    const p = resolveSchemaRef(rawObj, rootDoc) ?? rawObj;
    const rawType = refName && typeof rawObj.$ref === 'string'
      ? refName
      : refName && rawObj.type === 'array'
        ? `array<${refName}>`
        : Array.isArray(p.type)
          ? p.type.filter((x) => x !== 'null').join(' | ') || 'any'
          : typeof p.type === 'string'
            ? p.type
            : p.properties
              ? 'object'
              : p.items
                ? 'array'
                : 'any';
    const fmt = typeof p.format === 'string' && p.format ? ` <${p.format}>` : '';
    const desc =
      typeof rawObj.description === 'string' && rawObj.description.trim()
        ? rawObj.description.trim()
        : typeof p.description === 'string' && p.description.trim()
          ? p.description.trim()
          : undefined;
    out.push({
      name,
      typeLabel: `${rawType}${fmt}`,
      required: reqSet.has(name),
      ...(refName ? { refName } : {}),
      description: desc,
    });
  }
  return out;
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
  const docColId = activeTab.collectionId ?? store.activeCollectionId ?? '';
  const activeSchemaMap = docColId ? store.schemaMapByCollection?.[docColId] : undefined;
  const schemaRootDoc = useMemo(
    () => (activeSchemaMap ? buildSchemaRootDoc(activeSchemaMap) : undefined),
    [activeSchemaMap],
  );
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
  const codeTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [respViewMode, setRespViewMode] = useState<'schema' | 'example'>('schema');
  const [codeLang, setCodeLang] = useState<CodeSampleLanguage>('curl');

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

  const activeCollection = useMemo(
    () =>
      activeTab.collectionId
        ? store.collections.find((c) => c.id === activeTab.collectionId) ?? null
        : null,
    [store.collections, activeTab.collectionId],
  );

  const breadcrumb = useMemo(() => {
    const folder =
      activeCollection && ep.folderId
        ? activeCollection.folders.find((f) => f.id === ep.folderId)
        : null;
    const parts: string[] = [];
    if (activeCollection?.name) parts.push(activeCollection.name);
    if (folder?.name) parts.push(folder.name);
    else if (docMeta?.tags?.[0]) parts.push(docMeta.tags[0]);
    return parts;
  }, [activeCollection, ep.folderId, docMeta?.tags]);

  const collectionServers = activeCollection?.servers ?? EMPTY_SERVERS;
  const activeServerUrl = useMemo(
    () => (collectionServers.length > 0 ? matchEndpointServerUrl(ep.url, collectionServers) : ''),
    [ep.url, collectionServers],
  );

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
    setRespViewMode('schema');
  }, [ep.id, responseDocs]);

  useEffect(() => {
    setRespViewMode('schema');
  }, [selectedStatus]);

  const activeResponse =
    responseDocs.find((r) => r.statusCode === selectedStatus) ?? responseDocs[0] ?? null;

  const autoGeneratedExample = useMemo(() => {
    if (!activeResponse || activeResponse.example !== undefined || !activeResponse.schema) {
      return undefined;
    }
    return generateExampleFromSchema(activeResponse.schema, schemaRootDoc);
  }, [activeResponse, schemaRootDoc]);

  const resolvedResponseExample =
    activeResponse?.example !== undefined ? activeResponse.example : autoGeneratedExample;
  const isAutoResponseExample =
    activeResponse?.example === undefined && autoGeneratedExample !== undefined;

  const codeSampleText = useMemo(
    () => buildEndpointCodeSample(ep, codeLang),
    [ep, codeLang],
  );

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

        {/* Collection Overview & Multi-Server Switcher */}
        {activeCollection &&
          (activeCollection.version ||
            activeCollection.description ||
            collectionServers.length > 1) && (
            <div className="as-doc-overview">
              <div className="as-doc-overview-main">
                <span className="as-doc-overview-name">{activeCollection.name}</span>
                {activeCollection.version && (
                  <span className="as-doc-version-badge">
                    {/^[vV]/u.test(activeCollection.version)
                      ? activeCollection.version
                      : `v${activeCollection.version}`}
                  </span>
                )}
                {activeCollection.description && (
                  <span className="as-doc-overview-desc" title={activeCollection.description}>
                    {activeCollection.description}
                  </span>
                )}
              </div>
              {collectionServers.length > 1 && (
                <label className="as-doc-server-picker">
                  <span className="as-muted">{t('docServerLabel')}</span>
                  <StudioSelect
                    size="xs"
                    align="right"
                    className="as-doc-server-select"
                    ariaLabel={t('docServerLabel')}
                    value={activeServerUrl}
                    options={collectionServers.map((srv) => ({
                      value: srv.url,
                      label: srv.description || srv.url,
                      description: srv.description ? srv.url : undefined,
                    }))}
                    onChange={(nextServer) => {
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        url: replaceEndpointServerUrl(cur.url, collectionServers, nextServer),
                      }));
                    }}
                  />
                </label>
              )}
            </div>
          )}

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
        {ep.description && <MarkdownText text={ep.description} className="as-doc-desc" />}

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
                {ep.requestSchema ? (() => {
                  const reqRefName =
                    typeof ep.requestSchema.$ref === 'string'
                      ? extractRefSchemaName(ep.requestSchema.$ref)
                      : ep.requestSchema.type === 'array' &&
                          ep.requestSchema.items &&
                          typeof ep.requestSchema.items === 'object' &&
                          typeof (ep.requestSchema.items as Record<string, unknown>).$ref === 'string'
                        ? extractRefSchemaName((ep.requestSchema.items as Record<string, unknown>).$ref as string)
                        : null;
                  const resolvedReq = resolveSchemaRef(ep.requestSchema, schemaRootDoc) ?? ep.requestSchema;
                  return (
                    <>
                      {reqRefName && docColId && (
                        <div style={{ marginBottom: 6 }}>
                          <button
                            type="button"
                            className="as-ref-chip"
                            onClick={() => void actions.jumpToSchemaByName(docColId, reqRefName)}
                            title={t('schemaJumpToModel')}
                          >
                            {ep.requestSchema.type === 'array' ? `array<${reqRefName}>` : reqRefName}
                          </button>
                        </div>
                      )}
                      <SchemaViewer
                        schema={resolvedReq}
                        contentType={docMeta?.requestBodyContentType || 'application/json'}
                        defaultExpandDepth={2}
                      />
                    </>
                  );
                })() : (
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
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    const first = responseDocs[0];
                    if (first) {
                      setSelectedStatus(first.statusCode);
                      respTabRefs.current[first.statusCode]?.focus();
                    }
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    const last = responseDocs[responseDocs.length - 1];
                    if (last) {
                      setSelectedStatus(last.statusCode);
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
                    <div className="as-doc-card-badges">
                      {activeResponse.contentType && (
                        <span className="as-doc-chip-muted">{activeResponse.contentType}</span>
                      )}
                      {activeResponse.schema && resolvedResponseExample !== undefined && (
                        <div className="as-doc-mini-seg" role="group" aria-label={t('respViewModeLabel')}>
                          <button
                            type="button"
                            className="as-doc-mini-seg-btn"
                            data-active={respViewMode === 'schema'}
                            aria-pressed={respViewMode === 'schema'}
                            onClick={() => setRespViewMode('schema')}
                          >
                            {t('docSchemaTab')}
                          </button>
                          <button
                            type="button"
                            className="as-doc-mini-seg-btn"
                            data-active={respViewMode === 'example'}
                            aria-pressed={respViewMode === 'example'}
                            onClick={() => setRespViewMode('example')}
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
                                  typeof (activeResponse.schema.items as Record<string, unknown>).$ref === 'string'
                                ? extractRefSchemaName((activeResponse.schema.items as Record<string, unknown>).$ref as string)
                                : null;
                          const flatFields = extractTopLevelFields(activeResponse.schema, schemaRootDoc);
                          return (
                            <>
                              {respRefName && docColId && (
                                <div style={{ marginBottom: 6 }}>
                                  <button
                                    type="button"
                                    className="as-ref-chip"
                                    onClick={() => void actions.jumpToSchemaByName(docColId, respRefName)}
                                    title={t('schemaJumpToModel')}
                                  >
                                    {activeResponse.schema.type === 'array' ? `array<${respRefName}>` : respRefName}
                                  </button>
                                </div>
                              )}
                              {flatFields.length > 0 && (
                                <div className="as-doc-flat-fields" role="list" aria-label="Response fields">
                                  {flatFields.map((f) => (
                                    <div key={f.name} className="as-doc-flat-row" role="listitem">
                                      <div className="as-doc-flat-main">
                                        <code className="as-doc-flat-name">{f.name}</code>
                                        {f.refName && docColId ? (
                                          <button
                                            type="button"
                                            className="as-ref-chip"
                                            onClick={() => void actions.jumpToSchemaByName(docColId, f.refName!)}
                                            title={t('schemaJumpToModel')}
                                          >
                                            {f.typeLabel}
                                          </button>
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
                          schema={resolveSchemaRef(activeResponse.schema, schemaRootDoc) ?? activeResponse.schema}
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
                            !activeResponse.contentType ||
                            activeResponse.contentType.includes('json')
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

        {/* ── Multi-Language Request Code Samples ── */}
        <section className="as-doc-section" aria-label={t('docCodeSamples')}>
          <div className="as-doc-sec-row">
            <h2 className="as-doc-h2">{t('docCodeSamples')}</h2>
            <div
              className="as-doc-code-tabs"
              role="tablist"
              aria-label={t('docCodeSamples')}
              onKeyDown={(e) => {
                const curIdx = CODE_SAMPLE_LANGS.findIndex((item) => item.id === codeLang);
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const next = CODE_SAMPLE_LANGS[(curIdx + 1) % CODE_SAMPLE_LANGS.length]!;
                  setCodeLang(next.id);
                  codeTabRefs.current[next.id]?.focus();
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const prev =
                    CODE_SAMPLE_LANGS[
                      (curIdx - 1 + CODE_SAMPLE_LANGS.length) % CODE_SAMPLE_LANGS.length
                    ]!;
                  setCodeLang(prev.id);
                  codeTabRefs.current[prev.id]?.focus();
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  const first = CODE_SAMPLE_LANGS[0]!;
                  setCodeLang(first.id);
                  codeTabRefs.current[first.id]?.focus();
                } else if (e.key === 'End') {
                  e.preventDefault();
                  const last = CODE_SAMPLE_LANGS[CODE_SAMPLE_LANGS.length - 1]!;
                  setCodeLang(last.id);
                  codeTabRefs.current[last.id]?.focus();
                }
              }}
            >
              {CODE_SAMPLE_LANGS.map((item) => {
                const active = codeLang === item.id;
                return (
                  <button
                    key={item.id}
                    ref={(el) => { codeTabRefs.current[item.id] = el; }}
                    id={`as-doc-code-tab-${ep.id}-${item.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls={`as-doc-code-panel-${ep.id}`}
                    tabIndex={active ? 0 : -1}
                    className="as-doc-code-tab"
                    data-active={active}
                    onClick={() => setCodeLang(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            id={`as-doc-code-panel-${ep.id}`}
            role="tabpanel"
            aria-labelledby={`as-doc-code-tab-${ep.id}-${codeLang}`}
            className="as-doc-card"
          >
            <div className="as-doc-schema-wrap">
              <CodeViewer
                code={codeSampleText}
                language={
                  CODE_SAMPLE_LANGS.find((item) => item.id === codeLang)?.highlight ?? 'bash'
                }
                maxHeightClassName="max-h-80"
              />
            </div>
          </div>
        </section>
      </div>
    </article>
  );
}
