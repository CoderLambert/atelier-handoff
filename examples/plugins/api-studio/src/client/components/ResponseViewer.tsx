/**
 * @file 渲染响应展示、OpenAPI 契约高亮、流式批量回归汇总与 AI 诊断联动区。
 * @implementation 复用宿主 CodeViewer 展示 Body/Headers/Schema；当请求报错、状态码>=400、断言失败或契约不符时浮出紧凑红色诊断条并将「Ask AI 排查」提升为主按钮，一键脱敏注入聊天输入框；同时保留「复制 cURL」与流式 Collection Runner 实时进度视图。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Copy, FileCode2 } from 'lucide-react';
import { buildResponseDownloadFilename, parseSetCookieHeaders } from '../../shared/exporters.js';
import { buildAskAiDiagnosticPrompt, buildRedactedCurl } from '../../shared/redaction.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { computeLineDiff, formatBodyForDiff } from '../../shared/response-diff.js';
import { inferJsonSchemaFromValue } from '../../shared/schema-engine.js';
import { JsonTreeViewer } from './JsonTreeViewer.js';
import type { HostUiKit } from './ui-types.js';
import { CollectionRunView } from './response-viewer/CollectionRunView.js';
import { ResponseHeaderBar } from './response-viewer/ResponseHeaderBar.js';
import { ResponseMetaBar } from './response-viewer/ResponseMetaBar.js';
import { ResponseBinaryPreview } from './response-viewer/ResponseBinaryPreview.js';
import { ResponseCookiesTable } from './response-viewer/ResponseCookiesTable.js';
import { ResponseActualRequestPanel } from './response-viewer/ResponseActualRequestPanel.js';
import { ResponseDiffPanel } from './response-viewer/ResponseDiffPanel.js';
import { ResponseAssertionsPanel } from './response-viewer/ResponseAssertionsPanel.js';
import { ResponseSchemaPanel } from './response-viewer/ResponseSchemaPanel.js';
import { HostTooltip } from '../host-tooltip.js';

type ResponseSubTab = 'body' | 'cookies' | 'headers' | 'actual' | 'diff' | 'assertions' | 'schema';

interface ResponseViewerProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatBodyForDisplay(
  body: string,
  contentType: string,
): { code: string; language: string } {
  if (contentType.includes('json') || body.trim().startsWith('{') || body.trim().startsWith('[')) {
    try {
      return { code: JSON.stringify(JSON.parse(body), null, 2), language: 'json' };
    } catch {
      return { code: body, language: 'json' };
    }
  }
  if (contentType.includes('html')) return { code: body, language: 'html' };
  if (contentType.includes('xml')) return { code: body, language: 'xml' };
  return { code: body, language: 'text' };
}

export function ResponseViewer({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: ResponseViewerProps): React.ReactElement {
  const { Button, CodeViewer } = ui;
  const [subTab, setSubTab] = useState<ResponseSubTab>('body');
  const [diffHistoryId, setDiffHistoryId] = useState<string>('');
  const hasActiveTab = Boolean(activeTab);
  const activeEndpointId = activeTab?.endpoint.id;
  const activeResolvedUrl = activeTab?.response?.resolvedUrl;
  const diffCandidates = useMemo(() => {
    if (!hasActiveTab) return [];
    const history = Array.isArray(store.history) ? store.history : [];
    const epHistory = history.filter(
      (h) =>
        h.endpointId === activeEndpointId || (activeResolvedUrl && h.url === activeResolvedUrl),
    );
    return epHistory.length > 0 ? epHistory : history.slice(0, 20);
  }, [store.history, hasActiveTab, activeEndpointId, activeResolvedUrl]);

  const selectedDiffHistory = useMemo(
    () =>
      diffCandidates.find((h) => h.id === diffHistoryId) ??
      diffCandidates[1] ??
      diffCandidates[0] ??
      null,
    [diffCandidates, diffHistoryId],
  );

  const activeResponse = activeTab?.response;
  const computedDiff = useMemo(() => {
    if (subTab !== 'diff' || !selectedDiffHistory || !activeResponse) return null;
    const rawBefore = selectedDiffHistory.responseSummary.bodyPreview || '';
    const rawAfter = activeResponse.body || '';
    let beforeInvalidJson = false;
    if (rawBefore.length >= 1536) {
      const trimmedBefore = rawBefore.trim();
      if (trimmedBefore.startsWith('{') || trimmedBefore.startsWith('[')) {
        try {
          JSON.parse(trimmedBefore);
        } catch {
          beforeInvalidJson = true;
        }
      }
    }
    const isPreviewTruncated =
      rawBefore.length >= 1536 && (rawAfter.length > 1536 || beforeInvalidJson);
    const leftText = isPreviewTruncated ? rawBefore.slice(0, 1536) : formatBodyForDiff(rawBefore);
    const rightText = isPreviewTruncated ? rawAfter.slice(0, 1536) : formatBodyForDiff(rawAfter);
    const result = computeLineDiff(leftText, rightText);
    return { ...result, truncated: result.truncated || isPreviewTruncated };
  }, [subTab, selectedDiffHistory, activeResponse]);
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  /* ── Collection Runner Streaming Summary View ── */
  if (store.batchRun) {
    return (
      <CollectionRunView
        store={store}
        run={store.batchRun}
        actions={actions}
        sdk={sdk}
        ui={ui}
        t={t}
      />
    );
  }
  /* ── Single Request Response View ── */
  const resp = activeTab.response;
  const ep = activeTab.endpoint;
  const validationEnabled = ep.validationEnabled !== false;
  const expectedStatus = ep.expectedResponseStatus ?? 'auto';
  const docResponses = ep.docMeta?.responses ?? [];
  const statusOptions = docResponses.filter((r) => Boolean(r.schema));
  const activeSchema =
    (expectedStatus !== 'auto'
      ? docResponses.find((r) => r.statusCode === expectedStatus)?.schema
      : resp?.schemaValidation?.statusCode
        ? docResponses.find((r) => r.statusCode === resp.schemaValidation?.statusCode)?.schema
        : undefined) ?? ep.responseSchema;

  const handleCopyCurl = async () => {
    const curl = resp?.redactedCurl || buildRedactedCurl(ep, resp?.resolvedUrl || ep.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: 'info', durationMs: 4000 });
    }
  };

  const handleDownloadBody = () => {
    if (!resp || typeof document === 'undefined' || typeof URL === 'undefined') return;
    const filename =
      resp.fileName || buildResponseDownloadFilename(ep.name || 'response', resp.contentType || '');
    let blob: Blob;
    if (resp.isBinary && resp.bodyBase64) {
      const binStr = atob(resp.bodyBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) {
        bytes[i] = binStr.charCodeAt(i);
      }
      blob = new Blob([bytes], {
        type: resp.contentType || 'application/octet-stream',
      });
    } else {
      blob = new Blob([resp.body], {
        type: resp.contentType || 'text/plain;charset=utf-8',
      });
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleAskAi = async () => {
    if (!resp) return;
    const prompt = buildAskAiDiagnosticPrompt({
      endpoint: ep,
      response: resp,
      locale: store.locale,
    });
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: 'replace',
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: 'Inserted redacted diagnostic into chat composer', tone: 'success' });
    } else {
      sdk.ui.toast({ message: res.message || `Cannot insert: ${res.reason}`, tone: 'error' });
    }
  };

  const renderResponseHeaderBar = () => (
    <ResponseHeaderBar
      ep={ep}
      validationEnabled={validationEnabled}
      expectedStatus={expectedStatus}
      statusOptions={statusOptions}
      splitDirection={store.splitDirection}
      actions={actions}
      ui={ui}
      t={t}
    />
  );

  if (!resp) {
    return (
      <section className="as-pane" aria-label="Response Viewer">
        {renderResponseHeaderBar()}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: 20,
            color: 'var(--ui-muted-foreground)',
            textAlign: 'center',
          }}
        >
          <div>{t('noResponseYet')}</div>
          <Button type="button" variant="outline" size="xs" onClick={() => void handleCopyCurl()}>
            <Copy size={11} />
            <span>{t('copyCurl')}</span>
          </Button>
        </div>
      </section>
    );
  }

  const failedAssertions = resp.assertions.filter((a) => !a.passed);
  const schemaFailed = Boolean(resp.schemaValidation?.checked && !resp.schemaValidation.valid);
  const isAnomaly =
    Boolean(resp.error) ||
    (resp.status !== null && resp.status >= 400) ||
    failedAssertions.length > 0 ||
    schemaFailed;

  let parsedRespJson: { ok: true; value: unknown } | { ok: false } = { ok: false };
  if (
    resp.body.trim().startsWith('{') ||
    resp.body.trim().startsWith('[') ||
    resp.contentType.includes('json')
  ) {
    try {
      parsedRespJson = { ok: true, value: JSON.parse(resp.body) };
    } catch {
      parsedRespJson = { ok: false };
    }
  }

  const handleExtractToSpec = () => {
    if (!parsedRespJson.ok) return;
    const statusKey = resp.status !== null ? String(resp.status) : '200';
    const inferredSchema = inferJsonSchemaFromValue(parsedRespJson.value);
    const contentType = resp.contentType.split(';')[0]?.trim() || 'application/json';
    actions.updateActiveEndpoint((cur) => {
      const existingResponses = cur.docMeta?.responses ?? [];
      const nextEntry = {
        statusCode: statusKey,
        description: resp.statusText || (statusKey.startsWith('2') ? 'OK' : `HTTP ${statusKey}`),
        contentType,
        schema: inferredSchema,
        example: parsedRespJson.value,
      };
      const hasStatus = existingResponses.some((r) => r.statusCode === statusKey);
      const nextResponses = hasStatus
        ? existingResponses.map((r) => (r.statusCode === statusKey ? { ...r, ...nextEntry } : r))
        : [...existingResponses, nextEntry];
      return {
        ...cur,
        ...(statusKey.startsWith('2') ? { responseSchema: inferredSchema } : {}),
        docMeta: {
          ...(cur.docMeta ?? {}),
          responses: nextResponses,
        },
      };
    });
    sdk.ui.toast({
      message: t('extractToSpecDone').replace('{status}', statusKey),
      tone: 'success',
      durationMs: 2400,
    });
  };
  const headersText = Object.entries(resp.headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const parsedCookies = parseSetCookieHeaders(resp.headers);

  const actualReq = resp.actualRequest;
  const actualReqHeadersText = actualReq
    ? Object.entries(actualReq.headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')
    : '';
  const actualReqContentType = actualReq
    ? (Object.entries(actualReq.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ??
      '')
    : '';
  const formattedActualBody =
    actualReq?.body !== undefined
      ? formatBodyForDisplay(actualReq.body, actualReqContentType)
      : null;

  return (
    <section className="as-pane" aria-label="Response Viewer">
      {renderResponseHeaderBar()}

      <ResponseMetaBar
        resp={resp}
        isAnomaly={isAnomaly}
        failedAssertions={failedAssertions}
        ui={ui}
        t={t}
        formatBytes={formatBytes}
        onAskAi={() => void handleAskAi()}
        onDownloadBody={handleDownloadBody}
        onCopyCurl={() => void handleCopyCurl()}
      />

      {/* Response Sub-Tabs */}
      <div className="as-subtabs">
        <div
          className="as-subtabs-left"
          role="tablist"
          onKeyDown={(e) => {
            const order: ResponseSubTab[] = [
              'body',
              'cookies',
              'headers',
              'actual',
              'diff',
              'assertions',
              'schema',
            ];
            const idx = order.indexOf(subTab);
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              const next = order[(idx + 1) % order.length];
              if (next) {
                setSubTab(next);
                subTabRefs.current[next]?.focus();
              }
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prev = order[(idx - 1 + order.length) % order.length];
              if (prev) {
                setSubTab(prev);
                subTabRefs.current[prev]?.focus();
              }
            } else if (e.key === 'Home') {
              e.preventDefault();
              const first = order[0];
              if (first) {
                setSubTab(first);
                subTabRefs.current[first]?.focus();
              }
            } else if (e.key === 'End') {
              e.preventDefault();
              const last = order[order.length - 1];
              if (last) {
                setSubTab(last);
                subTabRefs.current[last]?.focus();
              }
            }
          }}
        >
          {(
            [
              ['body', t('respBody')],
              [
                'cookies',
                `${t('respCookies')}${parsedCookies.length > 0 ? ` (${parsedCookies.length})` : ''}`,
              ],
              ['headers', `${t('respHeaders')} (${Object.keys(resp.headers).length})`],
              ['actual', t('respActualRequest')],
              ['diff', t('respDiff')],
              ['assertions', `${t('respAssertions')} (${resp.assertions.length})`],
              [
                'schema',
                `${t('respSchema')}${resp.schemaValidation?.violations.length ? ` (${resp.schemaValidation.violations.length})` : ''}`,
              ],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              ref={(el) => {
                subTabRefs.current[id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              tabIndex={subTab === id ? 0 : -1}
              className="as-subtab-btn"
              data-active={subTab === id}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Response Sub-Tab Content */}
      <div className="as-pane-scroll">
        {subTab === 'body' && resp.isBinary && resp.bodyBase64 ? (
          <ResponseBinaryPreview
            resp={resp}
            ui={ui}
            t={t}
            formatBytes={formatBytes}
            onDownloadBody={handleDownloadBody}
          />
        ) : (
          subTab === 'body' && (
            <JsonTreeViewer
              body={resp.body || (resp.error ? `Error: ${resp.error}` : '(empty body)')}
              contentType={resp.contentType}
              t={t}
              extraToolbar={
                parsedRespJson.ok ? (
                  <HostTooltip content={t('extractToSpecTitle')}>
                    <button
                      type="button"
                      className="as-jtv-extract-btn"
                      onClick={handleExtractToSpec}
                    >
                      <FileCode2 size={11} aria-hidden="true" />
                      <span>{t('extractToSpec')}</span>
                    </button>
                  </HostTooltip>
                ) : null
              }
            />
          )
        )}

        {subTab === 'cookies' && <ResponseCookiesTable cookies={parsedCookies} t={t} />}

        {subTab === 'headers' && (
          <CodeViewer
            code={headersText || '(no response headers)'}
            language="http-headers"
            showLineNumbers={false}
            wrapLines
            maxHeightClassName="max-h-96"
          />
        )}

        {subTab === 'actual' && (
          <ResponseActualRequestPanel
            resp={resp}
            ui={ui}
            t={t}
            actualReqHeadersText={actualReqHeadersText}
            formattedActualBody={formattedActualBody}
          />
        )}

        {subTab === 'diff' && (
          <ResponseDiffPanel
            resp={resp}
            diffCandidates={diffCandidates}
            selectedDiffHistory={selectedDiffHistory}
            computedDiff={computedDiff}
            onSelectDiffHistory={setDiffHistoryId}
            t={t}
          />
        )}

        {subTab === 'assertions' && <ResponseAssertionsPanel resp={resp} />}

        {subTab === 'schema' && (
          <ResponseSchemaPanel resp={resp} activeSchema={activeSchema} ui={ui} />
        )}
      </div>
    </section>
  );
}
