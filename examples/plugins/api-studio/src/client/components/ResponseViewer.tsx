/**
 * @file 渲染响应展示、OpenAPI 契约高亮、流式批量回归汇总与 AI 诊断联动区。
 * @implementation 复用宿主 CodeViewer 展示 Body/Headers/Schema；当请求报错、状态码>=400、断言失败或契约不符时浮出紧凑红色诊断条并将「Ask AI 排查」提升为主按钮，一键脱敏注入聊天输入框；同时保留「复制 cURL」与流式 Collection Runner 实时进度视图。
 * @updated 2026-12-19T07:36:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  AlertTriangle,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  FileCode2,
  Loader2,
  RotateCcw,
  Rows2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildResponseDownloadFilename,
  buildRunReportDownloadFilename,
  exportCollectionRunAsJson,
  exportCollectionRunAsMarkdown,
  parseSetCookieHeaders,
} from '../../shared/exporters.js';
import {
  buildAskAiDiagnosticPrompt,
  buildCollectionFailurePrompt,
  buildRedactedCurl,
} from '../../shared/redaction.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { computeLineDiff, formatBodyForDiff } from '../../shared/response-diff.js';
import { inferJsonSchemaFromValue } from '../../shared/schema-engine.js';
import { JsonTreeViewer } from './JsonTreeViewer.js';
import type { HostUiKit } from './ui-types.js';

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

function formatBodyForDisplay(body: string, contentType: string): { code: string; language: string } {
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
  const { Button, Badge, Switch, CodeViewer, SchemaViewer } = ui;
  const [subTab, setSubTab] = useState<ResponseSubTab>('body');
  const [diffHistoryId, setDiffHistoryId] = useState<string>('');
  const diffCandidates = useMemo(() => {
    if (!activeTab) return [];
    const history = Array.isArray(store.history) ? store.history : [];
    const epHistory = history.filter(
      (h) => h.endpointId === activeTab.endpoint.id || (activeTab.response?.resolvedUrl && h.url === activeTab.response.resolvedUrl),
    );
    return epHistory.length > 0 ? epHistory : history.slice(0, 20);
  }, [store.history, activeTab?.endpoint.id, activeTab?.response?.resolvedUrl]);

  const selectedDiffHistory = useMemo(
    () =>
      diffCandidates.find((h) => h.id === diffHistoryId) ??
      diffCandidates[1] ??
      diffCandidates[0] ??
      null,
    [diffCandidates, diffHistoryId],
  );

  const computedDiff = useMemo(() => {
    if (subTab !== 'diff' || !selectedDiffHistory || !activeTab?.response) return null;
    const rawBefore = selectedDiffHistory.responseSummary.bodyPreview || '';
    const rawAfter = activeTab.response.body || '';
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
    const isPreviewTruncated = rawBefore.length >= 1536 && (rawAfter.length > 1536 || beforeInvalidJson);
    const leftText = isPreviewTruncated ? rawBefore.slice(0, 1536) : formatBodyForDiff(rawBefore);
    const rightText = isPreviewTruncated ? rawAfter.slice(0, 1536) : formatBodyForDiff(rawAfter);
    const result = computeLineDiff(leftText, rightText);
    return { ...result, truncated: result.truncated || isPreviewTruncated };
  }, [subTab, selectedDiffHistory, activeTab?.response]);
  const [runnerFilter, setRunnerFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    setRunnerFilter('all');
  }, [store.batchRun?.runId]);

  /* ── Collection Runner Streaming Summary View ── */
  if (store.batchRun) {
    const run = store.batchRun;
    const passed = run.items.filter((i) => i.passed).length;
    const failed = run.items.length - passed;
    const failedEndpointIds = run.items.filter((i) => !i.passed).map((i) => i.endpointId);
    const filteredItems =
      runnerFilter === 'all'
        ? run.items
        : runnerFilter === 'passed'
          ? run.items.filter((i) => i.passed)
          : run.items.filter((i) => !i.passed);

    const buildCurrentSummary = () =>
      run.summary ?? {
        runId: run.runId,
        collectionId: run.collectionId,
        collectionName: run.collectionName,
        folderName: run.folderName,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: run.items.reduce((s, i) => s + i.durationMs, 0),
        total: run.total || run.items.length,
        passed,
        failed,
        items: run.items,
      };

    const handleSendFailuresToAi = async () => {
      const prompt = buildCollectionFailurePrompt(buildCurrentSummary());
      const res = await sdk.workbench.chat.insertToComposer({
        text: prompt,
        mode: 'replace',
        focus: true,
      });
      if (res.ok) {
        sdk.ui.toast({ message: 'Inserted failure report into chat composer', tone: 'success' });
      } else {
        sdk.ui.toast({ message: res.message || `Failed: ${res.reason}`, tone: 'error' });
      }
    };

    const handleDownloadRunReport = (format: 'markdown' | 'json') => {
      if (typeof document === 'undefined' || typeof URL === 'undefined') return;
      const summary = buildCurrentSummary();
      const content =
        format === 'markdown'
          ? exportCollectionRunAsMarkdown(summary)
          : exportCollectionRunAsJson(summary);
      const filename = buildRunReportDownloadFilename(run.collectionName, format);
      const mime =
        format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const filterOptions: ReadonlyArray<{
      id: 'all' | 'passed' | 'failed';
      label: string;
      count: number;
    }> = [
      { id: 'all', label: t('runnerFilterAll'), count: run.items.length },
      { id: 'passed', label: t('runnerFilterPassed'), count: passed },
      { id: 'failed', label: t('runnerFilterFailed'), count: failed },
    ];

    const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterOptions.length;
      else if (e.key === 'ArrowLeft')
        nextIdx = (idx - 1 + filterOptions.length) % filterOptions.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = filterOptions.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const opt = filterOptions[nextIdx];
        if (opt) {
          setRunnerFilter(opt.id);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };

    return (
      <section className="as-pane" aria-label="Collection Runner Output">
        <div className="as-resp-meta">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {run.running && <Loader2 size={13} className="as-spin" aria-hidden="true" />}
            <strong>
              {run.collectionName}
              {run.folderName ? ` / ${run.folderName}` : ''}
            </strong>
            <Badge variant="secondary" className="as-tabular">
              {run.items.length}/{run.total || run.items.length}
            </Badge>
            <Badge variant={failed > 0 ? 'destructive' : 'default'} className="as-tabular">
              {passed} Pass / {failed} Fail
            </Badge>
            {run.datasetName && (
              <Badge variant="outline" className="as-tabular">
                {run.datasetName} ({run.iterationCount ?? 1})
              </Badge>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            {run.running ? (
              <Button type="button" variant="destructive" size="xs" onClick={actions.cancelCollectionRun}>
                <Square size={11} aria-hidden="true" />
                <span>{t('stopRun')}</span>
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void actions.runCollectionStream(run.collectionId, run.folderId)}
                >
                  <RotateCcw size={11} aria-hidden="true" />
                  <span>{t('runnerRerunAll')}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    actions.openDatasetRunModal({
                      collectionId: run.collectionId,
                      folderId: run.folderId,
                      collectionName: run.collectionName,
                      folderName: run.folderName,
                    })
                  }
                >
                  <span>{t('runnerDatasetBtn')}</span>
                </Button>
                {failedEndpointIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      void actions.runCollectionStream(
                        run.collectionId,
                        run.folderId,
                        failedEndpointIds,
                      )
                    }
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    <span>{t('runnerRerunFailed')}</span>
                  </Button>
                )}
                {run.items.length > 0 && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => handleDownloadRunReport('markdown')}
                    >
                      <Download size={11} aria-hidden="true" />
                      <span>{t('runnerExportMd')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => handleDownloadRunReport('json')}
                    >
                      <Download size={11} aria-hidden="true" />
                      <span>{t('runnerExportJson')}</span>
                    </Button>
                  </>
                )}
                {failed > 0 && (
                  <Button type="button" variant="default" size="xs" onClick={() => void handleSendFailuresToAi()}>
                    <Sparkles size={11} aria-hidden="true" />
                    <span>{t('sendFailedToAi')}</span>
                  </Button>
                )}
              </>
            )}
            <button type="button" className="as-icon-btn" onClick={actions.clearBatchRun} aria-label="Close Batch Run">
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="as-runner-toolbar">
          <div className="as-export-tabs" role="tablist" aria-label="Filter run results">
            {filterOptions.map((opt, idx) => {
              const selected = runnerFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`as-runner-filter-${opt.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="as-runner-results-panel"
                  tabIndex={selected ? 0 : -1}
                  className="as-export-fmt-btn as-tabular"
                  data-active={selected}
                  onKeyDown={(e) => handleFilterKeyDown(e, idx)}
                  onClick={() => setRunnerFilter(opt.id)}
                >
                  {opt.label} ({opt.count})
                </button>
              );
            })}
          </div>
        </div>

        {run.error && <div className="as-diag-banner">{run.error}</div>}

        <div
          id="as-runner-results-panel"
          role="tabpanel"
          aria-labelledby={`as-runner-filter-${runnerFilter}`}
          className="as-pane-scroll"
        >
          {filteredItems.length === 0 && run.items.length > 0 ? (
            <div className="as-empty">
              <p>{t('runnerEmptyFilter')}</p>
              <Button type="button" variant="outline" size="xs" onClick={() => setRunnerFilter('all')}>
                {t('runnerFilterAll')}
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {filteredItems.map((item) => (
                <button
                  key={`${item.endpointId}-${item.index}`}
                  type="button"
                  className="as-runner-row"
                  data-passed={item.passed}
                  title={t('runnerOpenEndpoint')}
                  onClick={() => {
                    const col = store.collections.find((c) => c.id === run.collectionId);
                    const ep = col?.endpoints.find((e) => e.id === item.endpointId);
                    if (col && ep) actions.openEndpointTab(col.id, ep);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {item.passed ? (
                      <CheckCircle2 size={13} className="as-runner-icon-pass" aria-hidden="true" />
                    ) : (
                      <XCircle size={13} className="as-runner-icon-fail" aria-hidden="true" />
                    )}
                    <span className="as-method" data-method={item.method}>
                      {item.method}
                    </span>
                    {item.rowLabel && (
                      <Badge variant="secondary" className="as-tabular">
                        {item.rowLabel}
                      </Badge>
                    )}
                    <span className="as-tree-label" style={{ fontWeight: 500 }}>
                      {item.endpointName}
                    </span>
                    <span className="as-tree-label" style={{ color: 'var(--ui-muted-foreground)' }}>
                      {item.url}
                    </span>
                  </div>
                  <div className="as-runner-metrics">
                    <span>{item.status !== null ? `HTTP ${item.status}` : 'ERR'}</span>
                    <span>{item.durationMs}ms</span>
                    {item.assertionsTotal > 0 && (
                      <Badge variant={item.assertionsPassed === item.assertionsTotal ? 'secondary' : 'destructive'}>
                        {item.assertionsPassed}/{item.assertionsTotal}
                      </Badge>
                    )}
                    {item.schemaValid === false && (
                      <Badge variant="destructive">Schema ({item.schemaViolations?.length ?? 0})</Badge>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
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
    const curl =
      resp?.redactedCurl || buildRedactedCurl(ep, resp?.resolvedUrl || ep.url);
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
      resp.fileName ||
      buildResponseDownloadFilename(
        ep.name || 'response',
        resp.contentType || '',
      );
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
    <div className="as-resp-header-bar">
      <div className="as-resp-header-left">
        <span className="as-resp-header-title">{t('respHeaderTitle')}</span>
        <label className="as-resp-validate-toggle">
          <Switch
            checked={validationEnabled}
            onCheckedChange={(checked) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                validationEnabled: checked,
              }))
            }
            aria-label={t('respValidateToggle')}
          />
          <span>{t('respValidateToggle')}</span>
        </label>
        {(statusOptions.length > 0 || ep.responseSchema) && (
          <select
            className="as-resp-status-select"
            aria-label={t('respExpectedStatusLabel')}
            disabled={!validationEnabled}
            value={expectedStatus}
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                expectedResponseStatus: e.target.value,
              }))
            }
          >
            <option value="auto">{t('respStatusAuto')}</option>
            {statusOptions.map((item) => (
              <option key={item.statusCode} value={item.statusCode}>
                {item.description ? `${item.description} (${item.statusCode})` : `HTTP ${item.statusCode}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="as-resp-header-right">
        <button
          type="button"
          className="as-icon-btn"
          style={{ height: 22, padding: '0 6px' }}
          onClick={actions.toggleSplitDirection}
          title={
            store.splitDirection === 'vertical'
              ? t('splitHorizontal')
              : t('splitVertical')
          }
          aria-label="Toggle Split Layout"
        >
          {store.splitDirection === 'vertical' ? (
            <Columns2 size={12} aria-hidden="true" />
          ) : (
            <Rows2 size={12} aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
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

  const formattedBody = formatBodyForDisplay(resp.body, resp.contentType);

  let parsedRespJson: { ok: true; value: unknown } | { ok: false } = { ok: false };
  if (resp.body.trim().startsWith('{') || resp.body.trim().startsWith('[') || resp.contentType.includes('json')) {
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
    ? (Object.entries(actualReq.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '')
    : '';
  const formattedActualBody =
    actualReq?.body !== undefined
      ? formatBodyForDisplay(actualReq.body, actualReqContentType)
      : null;

  return (
    <section className="as-pane" aria-label="Response Viewer">
      {renderResponseHeaderBar()}

      {/* Compact Red Diagnostic Banner when Anomaly Detected */}
      {isAnomaly && (
        <div className="as-diag-banner" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            <span className="as-tree-label">
              {resp.error
                ? resp.error
                : resp.status !== null && resp.status >= 400
                  ? `HTTP ${resp.status} ${resp.statusText}`
                  : failedAssertions.length > 0
                    ? `${failedAssertions.length} assertion(s) failed`
                    : `${resp.schemaValidation?.violations.length ?? 0} schema violation(s)`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <Button type="button" variant="default" size="xs" onClick={() => void handleAskAi()}>
              <Sparkles size={11} />
              <span>{t('askAi')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleDownloadBody}
              title={t('respDownload')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('respDownload')}</span>
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={() => void handleCopyCurl()}>
              <Copy size={11} aria-hidden="true" />
              <span>{t('copyCurl')}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Status Meta Bar */}
      <div className="as-resp-meta">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Badge variant={resp.ok ? 'default' : 'destructive'}>
            {resp.status !== null ? `${resp.status} ${resp.statusText}` : resp.statusText || 'Error'}
          </Badge>
          <span style={{ fontSize: 11, color: 'var(--ui-muted-foreground)' }}>
            {resp.durationMs}ms · {formatBytes(resp.sizeBytes)}
            {resp.truncated ? ' (truncated 512KB)' : ''}
          </span>
          {resp.assertions.length > 0 && (
            <Badge variant={failedAssertions.length === 0 ? 'secondary' : 'destructive'}>
              {resp.assertions.length - failedAssertions.length}/{resp.assertions.length} Assertions
            </Badge>
          )}
          {resp.schemaValidation?.checked && (
            <Badge variant={resp.schemaValidation.valid ? 'secondary' : 'destructive'}>
              {resp.schemaValidation.valid ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <ShieldCheck size={11} /> {t('schemaOk')}
                  {resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : ''}
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <ShieldAlert size={11} /> {t('schemaFail')} ({resp.schemaValidation.violations.length})
                </span>
              )}
            </Badge>
          )}
        </div>

        {!isAnomaly && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleDownloadBody}
              title={t('respDownload')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('respDownload')}</span>
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={() => void handleCopyCurl()}>
              <Copy size={11} aria-hidden="true" />
              <span>{t('copyCurl')}</span>
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => void handleAskAi()}>
              <Sparkles size={11} aria-hidden="true" />
              <span>{t('askAi')}</span>
            </Button>
          </div>
        )}
      </div>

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
              const next = order[(idx + 1) % order.length]!;
              setSubTab(next);
              subTabRefs.current[next]?.focus();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prev = order[(idx - 1 + order.length) % order.length]!;
              setSubTab(prev);
              subTabRefs.current[prev]?.focus();
            } else if (e.key === 'Home') {
              e.preventDefault();
              const first = order[0]!;
              setSubTab(first);
              subTabRefs.current[first]?.focus();
            } else if (e.key === 'End') {
              e.preventDefault();
              const last = order[order.length - 1]!;
              setSubTab(last);
              subTabRefs.current[last]?.focus();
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
          (() => {
            const mime = (resp.contentType || 'application/octet-stream').split(';')[0]?.trim().toLowerCase() || 'application/octet-stream';
            const dataUrl = `data:${mime};base64,${resp.bodyBase64}`;
            const isImg = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'].includes(mime);
            const isPdf = mime === 'application/pdf';
            const isAudio = mime.startsWith('audio/');
            return (
              <div className="as-binary-preview">
                <div className="as-binary-preview-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{resp.fileName || t('binaryPreviewTitle')}</strong>
                    <span className="as-doc-meta-chip">{mime}</span>
                    <span className="as-muted-text as-tabular" style={{ fontSize: 11 }}>
                      {formatBytes(resp.sizeBytes)}
                    </span>
                  </div>
                  <Button type="button" variant="outline" size="xs" onClick={handleDownloadBody}>
                    <Download size={11} aria-hidden="true" />
                    <span>{t('binaryDownloadFile')}</span>
                  </Button>
                </div>
                {resp.truncated && (
                  <div className="as-muted-text" style={{ fontSize: 11.5 }}>
                    {t('binaryTruncatedNotice')}
                  </div>
                )}
                {isImg ? (
                  <div className="as-binary-img-stage">
                    <img src={dataUrl} alt={resp.fileName || 'Response preview'} className="as-binary-img" />
                  </div>
                ) : isPdf ? (
                  <iframe
                    src={dataUrl}
                    sandbox=""
                    title={resp.fileName || 'PDF Preview'}
                    className="as-binary-pdf-frame"
                  />
                ) : isAudio ? (
                  <div className="as-binary-audio-stage">
                    <audio controls src={dataUrl} />
                  </div>
                ) : (
                  <div className="as-binary-file-card">
                    <div style={{ fontWeight: 600 }}>{resp.fileName || 'download.bin'}</div>
                    <div className="as-muted-text as-tabular" style={{ fontSize: 12 }}>
                      {mime} · {formatBytes(resp.sizeBytes)}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : subTab === 'body' && (
          <JsonTreeViewer
            body={resp.body || (resp.error ? `Error: ${resp.error}` : '(empty body)')}
            contentType={resp.contentType}
            t={t}
            extraToolbar={
              parsedRespJson.ok ? (
                <button
                  type="button"
                  className="as-jtv-extract-btn"
                  onClick={handleExtractToSpec}
                  title={t('extractToSpecTitle')}
                >
                  <FileCode2 size={11} aria-hidden="true" />
                  <span>{t('extractToSpec')}</span>
                </button>
              ) : null
            }
          />
        )}

        {subTab === 'cookies' && (
          parsedCookies.length === 0 ? (
            <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 12 }}>
              {t('respNoCookies')}
            </div>
          ) : (
            <div className="as-cookie-table-wrap">
              <table className="as-cookie-table">
                <thead>
                  <tr>
                    <th>{t('cookieName')}</th>
                    <th>{t('cookieValue')}</th>
                    <th>{t('cookiePath')}</th>
                    <th>{t('cookieFlags')}</th>
                  </tr>
                </thead>
                <tbody>
                  {parsedCookies.map((c, idx) => (
                    <tr key={`${c.name}-${idx}`}>
                      <td><code>{c.name}</code></td>
                      <td className="as-cookie-val"><code>{c.value}</code></td>
                      <td>{[c.domain, c.path].filter(Boolean).join('') || '/'}</td>
                      <td>
                        <div className="as-cookie-flags">
                          {c.httpOnly && <span className="as-doc-meta-chip">HttpOnly</span>}
                          {c.secure && <span className="as-doc-meta-chip">Secure</span>}
                          {c.sameSite && <span className="as-doc-meta-chip">SameSite={c.sameSite}</span>}
                          {c.maxAge && <span className="as-doc-meta-chip">Max-Age={c.maxAge}</span>}
                          {c.expires && <span className="as-doc-meta-chip">Expires={c.expires}</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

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
          !actualReq ? (
            <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 12 }}>
              {t('actualReqEmpty')}
            </div>
          ) : (
            <div className="as-actual-req">
              {resp.preProcessorResults && resp.preProcessorResults.length > 0 && (
                <div className="as-actual-section">
                  <div className="as-actual-section-title">
                    {t('preReqResultsTitle')} ({resp.preProcessorResults.length})
                  </div>
                  <div className="as-prereq-log-list">
                    {resp.preProcessorResults.map((pr, idx) => (
                      <div key={`${pr.stepId}-${idx}`} className="as-prereq-log-row" data-ok={pr.ok}>
                        <span className="as-prereq-log-status">{pr.ok ? '✓' : '✕'}</span>
                        <span className="as-prereq-log-summary">{pr.summary}</span>
                        <span className="as-prereq-log-ms as-tabular">{pr.durationMs}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="as-actual-section">
                <div className="as-actual-section-title">{t('actualReqUrl')}</div>
                <div className="as-actual-url-line">
                  <span className="as-method-text" data-method={actualReq.method}>
                    {actualReq.method}
                  </span>
                  <code className="as-actual-url-code">{actualReq.url}</code>
                </div>
              </div>

              <div className="as-actual-section">
                <div className="as-actual-section-title">
                  {t('actualReqHeaders')} ({Object.keys(actualReq.headers).length})
                </div>
                <CodeViewer
                  code={actualReqHeadersText || '(no outbound headers)'}
                  language="http-headers"
                  showLineNumbers={false}
                  wrapLines
                  maxHeightClassName="max-h-60"
                />
              </div>

              {actualReq.cookies.length > 0 && (
                <div className="as-actual-section">
                  <div className="as-actual-section-title">
                    {t('actualReqCookies')} ({actualReq.cookies.length})
                  </div>
                  <div className="as-cookie-table-wrap">
                    <table className="as-cookie-table">
                      <thead>
                        <tr>
                          <th>{t('cookieName')}</th>
                          <th>{t('cookieValue')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {actualReq.cookies.map((c, idx) => (
                          <tr key={`${c.name}-${idx}`}>
                            <td><code>{c.name}</code></td>
                            <td className="as-cookie-val"><code>{c.value}</code></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {formattedActualBody && (
                <div className="as-actual-section">
                  <div className="as-actual-section-title">
                    {t('actualReqBody')}
                    {actualReq.bodyTruncated && (
                      <span className="as-actual-truncated-badge"> · {t('actualReqTruncated')}</span>
                    )}
                  </div>
                  <CodeViewer
                    code={formattedActualBody.code || '(empty body)'}
                    language={formattedActualBody.language}
                    showLineNumbers
                    wrapLines
                    maxHeightClassName="max-h-72"
                  />
                </div>
              )}
            </div>
          )
        )}


        {subTab === 'diff' && (
          !selectedDiffHistory || !computedDiff ? (
            <div className="as-empty"><p>{t('respDiffEmpty')}</p></div>
          ) : (
            <div className="as-diff-panel">
              <div className="as-resp-diff-toolbar">
                <label className="as-mock-inline-field" style={{ flex: 1, minWidth: 200 }}>
                  <span>{t('respDiffSelectHistory')}</span>
                  <select
                    className="as-env-select"
                    aria-label={t('respDiffSelectHistory')}
                    value={selectedDiffHistory.id}
                    onChange={(e) => setDiffHistoryId(e.target.value)}
                  >
                    {diffCandidates.map((h) => (
                      <option key={h.id} value={h.id}>
                        {new Date(h.timestamp).toLocaleTimeString()} · {h.method} · HTTP {h.status ?? 'ERR'} ({h.durationMs}ms)
                      </option>
                    ))}
                  </select>
                </label>
                <div className="as-diff-stats">
                  <span className="as-diff-stat">
                    HTTP {selectedDiffHistory.status ?? 'ERR'} → {resp.status ?? 'ERR'}
                  </span>
                  <span
                    className={`as-diff-stat ${
                      resp.durationMs - selectedDiffHistory.durationMs < 0
                        ? 'as-diff-stat--fast'
                        : resp.durationMs - selectedDiffHistory.durationMs > 0
                          ? 'as-diff-stat--slow'
                          : ''
                    }`}
                  >
                    {resp.durationMs - selectedDiffHistory.durationMs >= 0
                      ? `+${resp.durationMs - selectedDiffHistory.durationMs}ms`
                      : `${resp.durationMs - selectedDiffHistory.durationMs}ms`}
                  </span>
                  <span className="as-diff-stat as-diff-stat--add">+{computedDiff.addedCount}</span>
                  <span className="as-diff-stat as-diff-stat--remove">-{computedDiff.removedCount}</span>
                </div>
              </div>
              {computedDiff.truncated && <div className="as-diag-banner">{t('respDiffTruncated')}</div>}
              {computedDiff.addedCount === 0 && computedDiff.removedCount === 0 ? (
                <div className="as-empty"><p>{t('respDiffIdentical')}</p></div>
              ) : (
                <div className="as-diff-lines font-mono">
                  {computedDiff.lines.map((line, i) => (
                    <div key={i} className="as-diff-line" data-type={line.type}>
                      <span className="as-diff-ln">{line.leftLine ?? ''}</span>
                      <span className="as-diff-ln">{line.rightLine ?? ''}</span>
                      <span className="as-diff-sig">
                        {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                      </span>
                      <span className="as-diff-text">{line.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        )}

        {subTab === 'assertions' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {resp.assertions.length === 0 ? (
              <div style={{ color: 'var(--ui-muted-foreground)' }}>No assertions configured.</div>
            ) : (
              resp.assertions.map((a) => (
                <div
                  key={a.ruleId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '5px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--ui-border, #e4e5e9)',
                  }}
                >
                  {a.passed ? (
                    <CheckCircle2 size={13} style={{ color: '#16a34a' }} />
                  ) : (
                    <XCircle size={13} style={{ color: '#dc2626' }} />
                  )}
                  <span>{a.message}</span>
                </div>
              ))
            )}

            {resp.extractions.length > 0 && (
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Post-Response Extractions</div>
                {resp.extractions.map((ex) => (
                  <div key={ex.ruleId} style={{ fontSize: 11.5, padding: '2px 0' }}>
                    {ex.ok ? '✓' : '✗'} <code>{`{{${ex.targetVar}}}`}</code> ={' '}
                    <code>{ex.ok ? ex.valuePreview : ex.error}</code>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'schema' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {resp.schemaValidation?.violations.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {resp.schemaValidation.violations.map((v, idx) => (
                  <div
                    key={`${v.path}-${idx}`}
                    style={{
                      padding: '5px 8px',
                      borderRadius: 6,
                      background: 'color-mix(in srgb, #dc2626 10%, transparent)',
                      color: '#b91c1c',
                      fontSize: 11.5,
                    }}
                  >
                    <code>{v.path}</code> ({v.kind}): {v.message}
                  </div>
                ))}
              </div>
            ) : resp.schemaValidation?.checked ? (
              <div style={{ color: '#15803d', fontWeight: 500 }}>
                ✓ Response matches OpenAPI response schema
                {resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : ''}.
              </div>
            ) : !activeSchema ? (
              <div style={{ color: 'var(--ui-muted-foreground)' }}>
                No OpenAPI response schema attached to this endpoint.
              </div>
            ) : null}

            {activeSchema && (
              <SchemaViewer
                schema={activeSchema}
                contentType={resp.contentType?.split(';')[0]?.trim() || 'application/json'}
                defaultExpandDepth={2}
                maxHeightClassName="max-h-80"
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
