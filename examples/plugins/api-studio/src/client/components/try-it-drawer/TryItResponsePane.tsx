/**
 * @file 渲染 TryItDrawer 底部的紧凑实时响应预览区域。
 * @implementation 支持 Pretty/Raw 响应体切换、响应头与校验结果标签页及复制/下载操作。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { Check, Copy, Download, Sparkles } from 'lucide-react';
import type { ApiEndpoint, HttpResponseRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';
import type { ParsedCookie } from '../../../shared/exporters.js';
import { HostTooltip } from '../../host-tooltip.js';

export type TryItRespTab = 'body' | 'cookies' | 'headers' | 'schema';

export interface TryItResponsePaneProps {
  ep: ApiEndpoint;
  resp: HttpResponseRecord | null | undefined;
  sending: boolean;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  respTab: TryItRespTab;
  setRespTab: React.Dispatch<React.SetStateAction<TryItRespTab>>;
  availableRespTabs: readonly TryItRespTab[];
  bodyView: 'pretty' | 'raw';
  setBodyView: React.Dispatch<React.SetStateAction<'pretty' | 'raw'>>;
  parsedCookies: readonly ParsedCookie[];
  headerEntries: ReadonlyArray<readonly [string, string]>;
  statusTone: 'ok' | 'warn' | 'err';
  copiedCurl: boolean;
  respFormatted: string;
  respLang: string;
  handleDownloadBody: () => void;
  handleCopyCurl: () => void;
  handleAskAi: () => void;
  formatBytes: (bytes: number) => string;
}

export function TryItResponsePane({
  ep,
  resp,
  sending: _sending,
  ui,
  t,
  respTab,
  setRespTab,
  availableRespTabs,
  bodyView,
  setBodyView,
  parsedCookies,
  headerEntries,
  statusTone,
  copiedCurl,
  respFormatted,
  respLang,
  handleDownloadBody,
  handleCopyCurl,
  handleAskAi,
  formatBytes,
}: TryItResponsePaneProps): React.ReactElement {
  const { CodeViewer, SchemaViewer } = ui;
  const localTabRefs = React.useRef<Record<TryItRespTab, HTMLButtonElement | null>>({
    body: null,
    cookies: null,
    headers: null,
    schema: null,
  });
  return (
    <div className="as-tryit-resp">
      <div className="as-tryit-resp-bar">
        <div
          className="as-tryit-resp-tabs"
          role="tablist"
          aria-label={t('docResponses')}
          onKeyDown={(e) => {
            const curIdx = availableRespTabs.indexOf(respTab);
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              const next = availableRespTabs[(curIdx + 1) % availableRespTabs.length];
              if (next) {
                setRespTab(next);
                localTabRefs.current[next]?.focus();
              }
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prev =
                availableRespTabs[
                  (curIdx - 1 + availableRespTabs.length) % availableRespTabs.length
                ];
              if (prev) {
                setRespTab(prev);
                localTabRefs.current[prev]?.focus();
              }
            } else if (e.key === 'Home') {
              e.preventDefault();
              const first = availableRespTabs[0];
              if (first) {
                setRespTab(first);
                localTabRefs.current[first]?.focus();
              }
            } else if (e.key === 'End') {
              e.preventDefault();
              const last = availableRespTabs[availableRespTabs.length - 1];
              if (last) {
                setRespTab(last);
                localTabRefs.current[last]?.focus();
              }
            }
          }}
        >
          <button
            ref={(el) => {
              localTabRefs.current.body = el;
            }}
            id={`as-tryit-tab-body-${ep.id}`}
            type="button"
            role="tab"
            aria-selected={respTab === 'body'}
            aria-controls={`as-tryit-panel-${ep.id}`}
            tabIndex={respTab === 'body' ? 0 : -1}
            className="as-tryit-tab"
            data-active={respTab === 'body'}
            onClick={() => setRespTab('body')}
          >
            {t('respBody')}
          </button>
          <button
            ref={(el) => {
              localTabRefs.current.cookies = el;
            }}
            id={`as-tryit-tab-cookies-${ep.id}`}
            type="button"
            role="tab"
            aria-selected={respTab === 'cookies'}
            aria-controls={`as-tryit-panel-${ep.id}`}
            tabIndex={respTab === 'cookies' ? 0 : -1}
            className="as-tryit-tab"
            data-active={respTab === 'cookies'}
            onClick={() => setRespTab('cookies')}
          >
            {t('respCookies')}
            {parsedCookies.length > 0 ? ` (${parsedCookies.length})` : ''}
          </button>
          <button
            ref={(el) => {
              localTabRefs.current.headers = el;
            }}
            id={`as-tryit-tab-headers-${ep.id}`}
            type="button"
            role="tab"
            aria-selected={respTab === 'headers'}
            aria-controls={`as-tryit-panel-${ep.id}`}
            tabIndex={respTab === 'headers' ? 0 : -1}
            className="as-tryit-tab"
            data-active={respTab === 'headers'}
            onClick={() => setRespTab('headers')}
          >
            {t('respHeaders')}
            {headerEntries.length > 0 ? ` (${headerEntries.length})` : ''}
          </button>
          {ep.responseSchema && (
            <button
              ref={(el) => {
                localTabRefs.current.schema = el;
              }}
              id={`as-tryit-tab-schema-${ep.id}`}
              type="button"
              role="tab"
              aria-selected={respTab === 'schema'}
              aria-controls={`as-tryit-panel-${ep.id}`}
              tabIndex={respTab === 'schema' ? 0 : -1}
              className="as-tryit-tab"
              data-active={respTab === 'schema'}
              onClick={() => setRespTab('schema')}
            >
              {t('respSchema')}
            </button>
          )}
        </div>

        {resp && (
          <div className="as-tryit-resp-meta">
            <span className="as-status-badge" data-tone={statusTone}>
              {resp.status ?? 'ERR'}
            </span>
            <span className="as-muted">{resp.durationMs}ms</span>
            <span className="as-muted">{formatBytes(resp.sizeBytes)}</span>
            <HostTooltip content={t('respDownload')}>
              <button
                type="button"
                className="as-tryit-del-btn"
                onClick={handleDownloadBody}
                aria-label={t('respDownload')}
              >
                <Download size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
            {resp.redactedCurl && (
              <HostTooltip content={t('copyCurl')}>
                <button
                  type="button"
                  className="as-tryit-del-btn"
                  onClick={handleCopyCurl}
                  aria-label={t('copyCurl')}
                >
                  {copiedCurl ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                </button>
              </HostTooltip>
            )}
          </div>
        )}
      </div>

      <div
        id={`as-tryit-panel-${ep.id}`}
        role="tabpanel"
        aria-labelledby={`as-tryit-tab-${respTab}-${ep.id}`}
        className="as-tryit-resp-body"
      >
        {!resp ? (
          <div className="as-tryit-resp-empty">{t('tryItResponseEmpty')}</div>
        ) : (
          <>
            {(resp.error || !resp.ok) && (
              <div className="as-tryit-err-strip" role="alert">
                <span className="as-tryit-err-text">
                  {resp.error || `HTTP ${resp.status ?? ''} ${resp.statusText}`}
                </span>
                <button
                  type="button"
                  className="as-icon-btn"
                  style={{ height: 22, padding: '0 6px' }}
                  onClick={handleAskAi}
                >
                  <Sparkles size={11} aria-hidden="true" />
                  <span>{t('askAi')}</span>
                </button>
              </div>
            )}

            {respTab === 'body' && (
              <div className="as-tryit-body-wrap">
                <div className="as-tryit-body-toolbar">
                  <div className="as-doc-mini-seg" role="group" aria-label={t('respViewModeLabel')}>
                    <button
                      type="button"
                      className="as-doc-mini-seg-btn"
                      data-active={bodyView === 'pretty'}
                      aria-pressed={bodyView === 'pretty'}
                      onClick={() => setBodyView('pretty')}
                    >
                      {t('respPretty')}
                    </button>
                    <button
                      type="button"
                      className="as-doc-mini-seg-btn"
                      data-active={bodyView === 'raw'}
                      aria-pressed={bodyView === 'raw'}
                      onClick={() => setBodyView('raw')}
                    >
                      {t('respRaw')}
                    </button>
                  </div>
                </div>
                <CodeViewer
                  code={
                    bodyView === 'pretty'
                      ? respFormatted || t('tryItEmptyBody')
                      : resp.body || t('tryItEmptyBody')
                  }
                  language={bodyView === 'pretty' ? respLang : 'text'}
                  maxHeightClassName="max-h-64"
                />
              </div>
            )}

            {respTab === 'cookies' &&
              (parsedCookies.length === 0 ? (
                <div className="as-tryit-resp-empty">{t('respNoCookies')}</div>
              ) : (
                <div className="as-tryit-headers-list">
                  {parsedCookies.map((c, idx) => (
                    <div key={`${c.name}-${idx}`} className="as-tryit-header-row">
                      <code className="as-tryit-header-k">{c.name}</code>
                      <span className="as-tryit-header-v">
                        {c.value}
                        {c.domain || c.path
                          ? ` · ${[c.domain, c.path].filter(Boolean).join('')}`
                          : ''}
                        {c.httpOnly ? ' · HttpOnly' : ''}
                        {c.secure ? ' · Secure' : ''}
                        {c.sameSite ? ` · SameSite=${c.sameSite}` : ''}
                        {c.maxAge ? ` · Max-Age=${c.maxAge}` : ''}
                        {c.expires ? ` · Expires=${c.expires}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              ))}

            {respTab === 'headers' && (
              <div className="as-tryit-headers-list">
                {headerEntries.map(([k, v]) => (
                  <div key={k} className="as-tryit-header-row">
                    <code className="as-tryit-header-k">{k}</code>
                    <span className="as-tryit-header-v">{v}</span>
                  </div>
                ))}
              </div>
            )}

            {respTab === 'schema' && ep.responseSchema && (
              <SchemaViewer
                schema={ep.responseSchema}
                contentType={
                  (resp.contentType || 'application/json').split(';')[0]?.trim() ||
                  'application/json'
                }
                defaultExpandDepth={2}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
