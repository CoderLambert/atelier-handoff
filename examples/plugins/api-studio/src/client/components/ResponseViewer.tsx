/**
 * @file 渲染响应展示、OpenAPI 契约高亮、流式批量回归汇总与 AI 诊断联动区。
 * @implementation 复用宿主 CodeViewer 展示 Body/Headers/Schema；当请求报错、状态码>=400、断言失败或契约不符时浮出紧凑红色诊断条并将「Ask AI 排查」提升为主按钮，一键脱敏注入聊天输入框；同时保留「复制 cURL」与流式 Collection Runner 实时进度视图。
 * @updated 2026-12-18T12:41:00-08:00
 */
import React, { useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildResponseDownloadFilename,
  parseSetCookieHeaders,
} from '../../shared/exporters.js';
import {
  buildAskAiDiagnosticPrompt,
  buildCollectionFailurePrompt,
  buildRedactedCurl,
} from '../../shared/redaction.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';

type ResponseSubTab = 'body' | 'cookies' | 'headers' | 'assertions' | 'schema';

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
  const { Button, Badge, CodeViewer, SchemaViewer } = ui;
  const [subTab, setSubTab] = useState<ResponseSubTab>('body');
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  /* ── Collection Runner Streaming Summary View ── */
  if (store.batchRun) {
    const run = store.batchRun;
    const passed = run.items.filter((i) => i.passed).length;
    const failed = run.items.length - passed;

    const handleSendFailuresToAi = async () => {
      const summary =
        run.summary ?? {
          runId: run.runId,
          collectionId: '',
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
      const prompt = buildCollectionFailurePrompt(summary);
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

    return (
      <section className="as-pane" aria-label="Collection Runner Output">
        <div className="as-resp-meta">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {run.running && <Loader2 size={13} className="as-spin" />}
            <strong>
              {run.collectionName}
              {run.folderName ? ` / ${run.folderName}` : ''}
            </strong>
            <Badge variant="secondary">
              {run.items.length}/{run.total || run.items.length}
            </Badge>
            <Badge variant={failed > 0 ? 'destructive' : 'default'}>
              {passed} Pass / {failed} Fail
            </Badge>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {run.running ? (
              <Button type="button" variant="destructive" size="xs" onClick={actions.cancelCollectionRun}>
                <Square size={11} />
                <span>{t('stopRun')}</span>
              </Button>
            ) : (
              failed > 0 && (
                <Button type="button" variant="default" size="xs" onClick={() => void handleSendFailuresToAi()}>
                  <Sparkles size={11} />
                  <span>{t('sendFailedToAi')}</span>
                </Button>
              )
            )}
            <button type="button" className="as-icon-btn" onClick={actions.clearBatchRun} aria-label="Close Batch Run">
              <X size={12} />
            </button>
          </div>
        </div>

        {run.error && <div className="as-diag-banner">{run.error}</div>}

        <div className="as-pane-scroll">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {run.items.map((item) => (
              <div
                key={`${item.endpointId}-${item.index}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: '1px solid var(--ui-border, #e4e5e9)',
                  background: item.passed
                    ? 'var(--ui-background, #f4f5f8)'
                    : 'color-mix(in srgb, #dc2626 7%, transparent)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  {item.passed ? (
                    <CheckCircle2 size={13} style={{ color: '#16a34a', flexShrink: 0 }} />
                  ) : (
                    <XCircle size={13} style={{ color: '#dc2626', flexShrink: 0 }} />
                  )}
                  <span className="as-method" data-method={item.method}>
                    {item.method}
                  </span>
                  <span className="as-tree-label" style={{ fontWeight: 500 }}>
                    {item.endpointName}
                  </span>
                  <span className="as-tree-label" style={{ color: 'var(--ui-muted-foreground)' }}>
                    {item.url}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, fontSize: 11 }}>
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
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  /* ── Single Request Response View ── */
  const resp = activeTab.response;

  const handleCopyCurl = async () => {
    const curl = resp?.redactedCurl || buildRedactedCurl(activeTab.endpoint, resp?.resolvedUrl || activeTab.endpoint.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: 'info', durationMs: 4000 });
    }
  };

  const handleDownloadBody = () => {
    if (!resp || typeof document === 'undefined' || typeof URL === 'undefined') return;
    const filename = buildResponseDownloadFilename(
      activeTab.endpoint.name || 'response',
      resp.contentType || '',
    );
    const blob = new Blob([resp.body], {
      type: resp.contentType || 'text/plain;charset=utf-8',
    });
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
      endpoint: activeTab.endpoint,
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

  if (!resp) {
    return (
      <section className="as-pane" aria-label="Response Viewer">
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
  const headersText = Object.entries(resp.headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const parsedCookies = parseSetCookieHeaders(resp.headers);

  return (
    <section className="as-pane" aria-label="Response Viewer">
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
            const order: ResponseSubTab[] = ['body', 'cookies', 'headers', 'assertions', 'schema'];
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
              ['cookies', `${t('respCookies')}${parsedCookies.length > 0 ? ` (${parsedCookies.length})` : ''}`],
              ['headers', `${t('respHeaders')} (${Object.keys(resp.headers).length})`],
              ['assertions', `${t('respAssertions')} (${resp.assertions.length})`],
              [
                'schema',
                `${t('respSchema')}${resp.schemaValidation?.violations.length ? ` (${resp.schemaValidation.violations.length})` : ''}`,
              ],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              ref={(el) => { subTabRefs.current[id] = el; }}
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
        {subTab === 'body' && (
          <CodeViewer
            code={formattedBody.code || (resp.error ? `Error: ${resp.error}` : '(empty body)')}
            language={formattedBody.language}
            showLineNumbers
            wrapLines
            maxHeightClassName="max-h-96"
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
                ✓ Response matches OpenAPI response schema.
              </div>
            ) : !activeTab.endpoint.responseSchema ? (
              <div style={{ color: 'var(--ui-muted-foreground)' }}>
                No OpenAPI response schema attached to this endpoint.
              </div>
            ) : null}

            {activeTab.endpoint.responseSchema && (
              <SchemaViewer
                schema={activeTab.endpoint.responseSchema}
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
