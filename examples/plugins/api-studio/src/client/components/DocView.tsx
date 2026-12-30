/**
 * @file 渲染 Apifox 风格的交互式接口文档视图（Doc Mode）。
 * @implementation 展示目录面包屑、接口标题与弃用标识、Method+路径栏、多服务切换，并编排 DocRequestSection、DocResponsesSection 与 DocCodeSamplesSection。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Play,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  buildEndpointAiPrompt,
  buildEndpointCurl,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
  matchEndpointServerUrl,
  replaceEndpointServerUrl,
  type CodeSampleLanguage,
} from '../../shared/exporters.js';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import type {
  ApiServerSpec,
  EndpointParameterDoc,
  EndpointParameterLocation,
  EndpointResponseDoc,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { MarkdownText } from './MarkdownText.js';
import { StudioSelect } from './StudioSelect.js';
import type { HostUiKit } from './ui-types.js';
import { buildFallbackParams, buildFallbackSecurity } from './doc-view/doc-model.js';
import { DocCodeSamplesSection } from './doc-view/DocCodeSamplesSection.js';
import { DocRequestSection } from './doc-view/DocRequestSection.js';
import { DocResponsesSection } from './doc-view/DocResponsesSection.js';
import { HostTooltip } from '../host-tooltip.js';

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

export function DocView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: DocViewProps): React.ReactElement {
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
        ? (store.collections.find((c) => c.id === activeTab.collectionId) ?? null)
        : null,
    [store.collections, activeTab.collectionId],
  );

  const docTags = docMeta?.tags;
  const breadcrumb = useMemo(() => {
    const folder =
      activeCollection && ep.folderId
        ? activeCollection.folders.find((f) => f.id === ep.folderId)
        : null;
    const parts: string[] = [];
    if (activeCollection?.name) parts.push(activeCollection.name);
    if (folder?.name) parts.push(folder.name);
    else if (docTags?.[0]) parts.push(docTags[0]);
    return parts;
  }, [activeCollection, ep.folderId, docTags]);

  const collectionServers = activeCollection?.servers ?? EMPTY_SERVERS;
  const activeServerUrl = useMemo(
    () => (collectionServers.length > 0 ? matchEndpointServerUrl(ep.url, collectionServers) : ''),
    [ep.url, collectionServers],
  );

  const docParameters = docMeta?.parameters;
  const allParams = useMemo(() => {
    if (docParameters && docParameters.length > 0) {
      return docParameters;
    }
    return buildFallbackParams(ep);
  }, [docParameters, ep]);

  const groupedParams = useMemo(() => {
    const groups: Array<{ location: EndpointParameterLocation; items: EndpointParameterDoc[] }> =
      [];
    for (const loc of PARAM_LOCATION_ORDER) {
      const items = allParams.filter((p) => p.in === loc);
      if (items.length > 0) {
        groups.push({ location: loc, items });
      }
    }
    return groups;
  }, [allParams]);

  const docSecurity = docMeta?.security;
  const securityDocs = useMemo(() => {
    if (docSecurity && docSecurity.length > 0) {
      return docSecurity;
    }
    return buildFallbackSecurity(ep);
  }, [docSecurity, ep]);

  const docResponses = docMeta?.responses;
  const responseDocs = useMemo<EndpointResponseDoc[]>(() => {
    if (docResponses && docResponses.length > 0) {
      return docResponses;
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
  }, [docResponses, ep.responseSchema]);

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

  const hasBodyDoc = Boolean(
    ep.requestSchema || (ep.body.mode !== 'none' && ep.body.content.trim()),
  );
  const hasAnyRequestParam = securityDocs.length > 0 || groupedParams.length > 0 || hasBodyDoc;

  const handleCopyUrl = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      return;
    }
    void navigator.clipboard
      .writeText(ep.url)
      .then(() => {
        setCopiedUrl(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedUrl(false), 1600);
      })
      .catch(() => {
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
      sdk.ui.toast({
        message: res.message || `${t('docInsertFailed')}: ${res.reason}`,
        tone: 'error',
      });
    }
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
            <HostTooltip content={t('docSendToAi')}>
              <button type="button" className="as-icon-btn" onClick={() => void handleSendToAi()}>
                <Sparkles size={11} aria-hidden="true" />
                <span>{t('docSendToAi')}</span>
              </button>
            </HostTooltip>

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
                  <HostTooltip content={activeCollection.description}>
                    <span className="as-doc-overview-desc">{activeCollection.description}</span>
                  </HostTooltip>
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
          <HostTooltip content={ep.url}>
            <code className="as-doc-url">{ep.url || '/'}</code>
          </HostTooltip>
          <HostTooltip content={t('copyUrl')}>
            <button
              type="button"
              className="as-doc-copy-btn"
              onClick={handleCopyUrl}
              aria-label={t('copyUrl')}
            >
              {copiedUrl ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
            </button>
          </HostTooltip>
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

        <DocRequestSection
          ep={ep}
          docColId={docColId}
          schemaRootDoc={schemaRootDoc}
          securityDocs={securityDocs}
          groupedParams={groupedParams}
          hasBodyDoc={hasBodyDoc}
          hasAnyRequestParam={hasAnyRequestParam}
          authExpanded={authExpanded}
          onToggleAuthExpanded={() => setAuthExpanded((v) => !v)}
          actions={actions}
          ui={ui}
          t={t}
        />

        <DocResponsesSection
          ep={ep}
          docColId={docColId}
          schemaRootDoc={schemaRootDoc}
          responseDocs={responseDocs}
          activeResponse={activeResponse}
          resolvedResponseExample={resolvedResponseExample}
          isAutoResponseExample={isAutoResponseExample}
          respViewMode={respViewMode}
          onSelectStatus={setSelectedStatus}
          onChangeViewMode={setRespViewMode}
          actions={actions}
          ui={ui}
          t={t}
        />

        <DocCodeSamplesSection
          ep={ep}
          codeLang={codeLang}
          onChangeCodeLang={setCodeLang}
          ui={ui}
          t={t}
        />
      </div>
    </article>
  );
}
