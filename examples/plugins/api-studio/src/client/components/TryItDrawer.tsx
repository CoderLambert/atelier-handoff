/**
 * @file 渲染文档模式右侧可折叠「在线运行」（Try-It-Out）调试抽屉。
 * @implementation 对齐 Apifox 文档页右侧在线运行体验，提供精简鉴权输入（支持密文显隐与切换接口自动复位）、Query/Header/Body 快捷编辑、实时发送与复用宿主 CodeViewer/SchemaViewer 的紧凑响应区。
 * @updated 2026-12-27T05:25:00-06:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { buildResponseDownloadFilename, parseSetCookieHeaders } from '../../shared/exporters.js';
import { buildAskAiDiagnosticPrompt } from '../../shared/redaction.js';
import type { AuthConfig, KeyValueRow } from '../../shared/types.js';
import { syncPathParams } from '../../shared/template.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { TryItResponsePane } from './try-it-drawer/TryItResponsePane.js';
import { TryItAuthSection } from './try-it/TryItAuthSection.js';
import { TryItKvSection } from './try-it/TryItKvSection.js';
import { TryItSendBar } from './try-it/TryItSendBar.js';
import { useTryItCookies } from './try-it/useTryItCookies.js';

interface TryItDrawerProps {
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type DrawerRespTab = 'body' | 'cookies' | 'headers' | 'schema';

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function detectLanguage(contentType: string, body: string): string {
  const lower = contentType.toLowerCase();
  if (lower.includes('json')) return 'json';
  if (lower.includes('html')) return 'html';
  if (lower.includes('xml')) return 'xml';
  const trimmed = body.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  return 'text';
}

function formatBodyForDisplay(body: string, lang: string): string {
  if (lang !== 'json' || !body.trim()) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function TryItDrawer({
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: TryItDrawerProps): React.ReactElement {
  const { Input } = ui;
  const ep = activeTab.endpoint;
  const resp = activeTab.response;

  const { cookieRows, updateCookieRows } = useTryItCookies(ep, actions);

  const [showSecret, setShowSecret] = useState(false);
  const [respTab, setRespTab] = useState<DrawerRespTab>('body');
  const [bodyView, setBodyView] = useState<'pretty' | 'raw'>('pretty');
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [expandedSections, setExpandedSections] = useState<{
    query: boolean;
    headers: boolean;
    cookies: boolean;
    body: boolean;
  }>({ query: false, headers: false, cookies: false, body: false });
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setRespTab('body');
    setBodyView('pretty');
    setShowSecret(false);
    setExpandedSections({ query: false, headers: false, cookies: false, body: false });
  }, [ep.id]);

  const showQuerySection = ep.params.length > 0 || expandedSections.query;
  const showHeadersSection = ep.headers.length > 0 || expandedSections.headers;
  const showCookiesSection = cookieRows.length > 0 || expandedSections.cookies;
  const showBodyEditor =
    expandedSections.body ||
    ep.body.mode !== 'none' ||
    ep.method === 'POST' ||
    ep.method === 'PUT' ||
    ep.method === 'PATCH';

  const respLang = useMemo(
    () => (resp ? detectLanguage(resp.contentType, resp.body) : 'text'),
    [resp],
  );
  const respFormatted = useMemo(
    () => (resp ? formatBodyForDisplay(resp.body, respLang) : ''),
    [resp, respLang],
  );
  const headerEntries = useMemo(() => (resp ? Object.entries(resp.headers) : []), [resp]);
  const parsedCookies = useMemo(() => (resp ? parseSetCookieHeaders(resp.headers) : []), [resp]);

  const availableRespTabs = useMemo<DrawerRespTab[]>(
    () =>
      ep.responseSchema ? ['body', 'cookies', 'headers', 'schema'] : ['body', 'cookies', 'headers'],
    [ep.responseSchema],
  );

  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);

  const updatePathParamValue = (key: string, value: string) => {
    actions.updateActiveEndpoint((cur) => {
      const synced = syncPathParams(cur.url, cur.pathParams, cur.docMeta?.parameters);
      return {
        ...cur,
        pathParams: synced.map((row) => (row.key === key ? { ...row, value, enabled: true } : row)),
      };
    });
  };

  const updateRows = (
    field: 'params' | 'headers',
    updater: (rows: KeyValueRow[]) => KeyValueRow[],
  ) => {
    actions.updateActiveEndpoint((cur) => ({ ...cur, [field]: updater(cur[field]) }));
  };

  const setAuthType = (nextType: AuthConfig['type']) => {
    setShowSecret(false);
    actions.updateActiveEndpoint((cur) => {
      if (nextType === 'none') return { ...cur, auth: { type: 'none' } };
      if (nextType === 'bearer') return { ...cur, auth: { type: 'bearer', token: '' } };
      if (nextType === 'basic')
        return { ...cur, auth: { type: 'basic', username: '', password: '' } };
      return { ...cur, auth: { type: 'apikey', key: 'X-API-Key', value: '', in: 'header' } };
    });
  };

  const handleCopyCurl = () => {
    if (!resp?.redactedCurl || typeof navigator === 'undefined' || !navigator.clipboard) {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      return;
    }
    void navigator.clipboard
      .writeText(resp.redactedCurl)
      .then(() => {
        setCopiedCurl(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedCurl(false), 1600);
        sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1600 });
      })
      .catch(() => {
        sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
      });
  };

  const handleAskAi = () => {
    if (!resp) return;
    const prompt = buildAskAiDiagnosticPrompt({ endpoint: ep, response: resp });
    void sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: 'replace',
      focus: true,
    });
  };

  const handleDownloadBody = () => {
    if (!resp || typeof document === 'undefined' || typeof URL === 'undefined') return;
    const filename = buildResponseDownloadFilename(ep.name || 'response', resp.contentType || '');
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

  const statusTone =
    !resp || resp.status === null
      ? 'err'
      : resp.status >= 200 && resp.status < 300
        ? 'ok'
        : resp.status >= 400
          ? 'err'
          : 'warn';

  return (
    <aside className="as-tryit-drawer" aria-label={t('tryItOut')}>
      <TryItSendBar ep={ep} sending={activeTab.sending} actions={actions} ui={ui} t={t} />

      {/* Scrollable Request Inputs */}
      <div className="as-tryit-inputs">
        <TryItAuthSection
          ep={ep}
          actions={actions}
          ui={ui}
          t={t}
          showSecret={showSecret}
          onToggleSecret={() => setShowSecret((v) => !v)}
          onSetAuthType={setAuthType}
        />

        {/* Path Params */}
        {effectivePathParams.length > 0 && (
          <div className="as-tryit-section">
            <div className="as-tryit-sec-head">
              <span>{t('docPathParams')}</span>
            </div>
            {effectivePathParams.map((row) => (
              <div key={row.key} className="as-tryit-kv-row">
                <div
                  className="as-path-param-key as-path-param-key-compact"
                  title={row.description ? `${row.key}: ${row.description}` : row.key}
                >
                  <span className="font-mono">{`{${row.key}}`}</span>
                  {row.required !== false && (
                    <span className="as-path-param-req" aria-hidden="true">
                      *
                    </span>
                  )}
                </div>
                <Input
                  value={row.value}
                  placeholder={row.description || t('tryItValuePlaceholder')}
                  aria-label={`Path param ${row.key}`}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) => updatePathParamValue(row.key, e.target.value)}
                />
              </div>
            ))}
          </div>
        )}

        {/* Compact Optional Section Chips */}
        {(!showQuerySection || !showHeadersSection || !showCookiesSection || !showBodyEditor) && (
          <div className="as-tryit-chip-bar" role="group" aria-label="Add request sections">
            {!showQuerySection && (
              <button
                type="button"
                className="as-tryit-chip"
                onClick={() => {
                  setExpandedSections((s) => ({ ...s, query: true }));
                  updateRows('params', (list) => [
                    ...list,
                    { id: makeRowId('p'), key: '', value: '', enabled: true },
                  ]);
                }}
              >
                {t('tryItChipQuery')}
              </button>
            )}
            {!showHeadersSection && (
              <button
                type="button"
                className="as-tryit-chip"
                onClick={() => {
                  setExpandedSections((s) => ({ ...s, headers: true }));
                  updateRows('headers', (list) => [
                    ...list,
                    { id: makeRowId('h'), key: '', value: '', enabled: true },
                  ]);
                }}
              >
                {t('tryItChipHeader')}
              </button>
            )}
            {!showCookiesSection && (
              <button
                type="button"
                className="as-tryit-chip"
                onClick={() => {
                  setExpandedSections((s) => ({ ...s, cookies: true }));
                  updateCookieRows((list) => [
                    ...list,
                    { id: makeRowId('ck'), key: '', value: '', enabled: true },
                  ]);
                }}
              >
                {t('tryItChipCookie')}
              </button>
            )}
            {!showBodyEditor && (
              <button
                type="button"
                className="as-tryit-chip"
                onClick={() => {
                  setExpandedSections((s) => ({ ...s, body: true }));
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: cur.body.mode === 'none' ? { ...cur.body, mode: 'json' } : cur.body,
                  }));
                }}
              >
                {t('tryItChipBody')}
              </button>
            )}
          </div>
        )}

        {/* Query Params */}
        {showQuerySection && (
          <TryItKvSection
            title={t('docQueryParams')}
            addLabel={t('tryItAddParam')}
            keyPlaceholder={t('tryItKeyPlaceholder')}
            rows={ep.params}
            ui={ui}
            t={t}
            onAdd={() =>
              updateRows('params', (list) => [
                ...list,
                { id: makeRowId('p'), key: '', value: '', enabled: true },
              ])
            }
            onToggleRow={(id, enabled) =>
              updateRows('params', (list) => list.map((r) => (r.id === id ? { ...r, enabled } : r)))
            }
            onChangeKey={(id, key) =>
              updateRows('params', (list) => list.map((r) => (r.id === id ? { ...r, key } : r)))
            }
            onChangeValue={(id, value) =>
              updateRows('params', (list) => list.map((r) => (r.id === id ? { ...r, value } : r)))
            }
            onRemoveRow={(id) => {
              if (ep.params.length <= 1) {
                setExpandedSections((s) => ({ ...s, query: false }));
              }
              updateRows('params', (list) => list.filter((r) => r.id !== id));
            }}
          />
        )}

        {/* Headers */}
        {showHeadersSection && (
          <TryItKvSection
            title={t('tabHeaders')}
            addLabel={t('tryItAddHeader')}
            keyPlaceholder={t('tryItHeaderPlaceholder')}
            rows={ep.headers}
            ui={ui}
            t={t}
            onAdd={() =>
              updateRows('headers', (list) => [
                ...list,
                { id: makeRowId('h'), key: '', value: '', enabled: true },
              ])
            }
            onToggleRow={(id, enabled) =>
              updateRows('headers', (list) =>
                list.map((r) => (r.id === id ? { ...r, enabled } : r)),
              )
            }
            onChangeKey={(id, key) =>
              updateRows('headers', (list) => list.map((r) => (r.id === id ? { ...r, key } : r)))
            }
            onChangeValue={(id, value) =>
              updateRows('headers', (list) => list.map((r) => (r.id === id ? { ...r, value } : r)))
            }
            onRemoveRow={(id) => {
              if (ep.headers.length <= 1) {
                setExpandedSections((s) => ({ ...s, headers: false }));
              }
              updateRows('headers', (list) => list.filter((r) => r.id !== id));
            }}
          />
        )}

        {/* Request Cookies (syncs with Cookie header) */}
        {showCookiesSection && (
          <TryItKvSection
            title={t('tryItCookies')}
            addLabel={t('tryItAddCookie')}
            keyPlaceholder={t('tryItCookiePlaceholder')}
            rows={cookieRows}
            ui={ui}
            t={t}
            onAdd={() =>
              updateCookieRows((list) => [
                ...list,
                { id: makeRowId('ck'), key: '', value: '', enabled: true },
              ])
            }
            onToggleRow={(id, enabled) =>
              updateCookieRows((list) => list.map((r) => (r.id === id ? { ...r, enabled } : r)))
            }
            onChangeKey={(id, key) =>
              updateCookieRows((list) => list.map((r) => (r.id === id ? { ...r, key } : r)))
            }
            onChangeValue={(id, value) =>
              updateCookieRows((list) => list.map((r) => (r.id === id ? { ...r, value } : r)))
            }
            onRemoveRow={(id) => {
              if (cookieRows.length <= 1) {
                setExpandedSections((s) => ({ ...s, cookies: false }));
              }
              updateCookieRows((list) => list.filter((r) => r.id !== id));
            }}
          />
        )}

        {/* Compact Body Editor */}
        {showBodyEditor && (
          <div className="as-tryit-section">
            <div className="as-tryit-sec-head">
              <span>{t('tabBody')}</span>
              <span className="as-doc-chip-muted">
                {ep.body.mode === 'none' ? 'json' : ep.body.mode}
              </span>
            </div>
            <textarea
              className="as-tryit-textarea"
              rows={4}
              spellCheck={false}
              value={ep.body.content}
              placeholder='{"key": "value"}'
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: {
                    ...cur.body,
                    mode: cur.body.mode === 'none' ? 'json' : cur.body.mode,
                    content: e.target.value,
                  },
                }))
              }
            />
          </div>
        )}
      </div>

      <TryItResponsePane
        ep={ep}
        resp={resp}
        sending={activeTab.sending}
        ui={ui}
        t={t}
        respTab={respTab}
        setRespTab={setRespTab}
        availableRespTabs={availableRespTabs}
        tabRefs={tabRefs}
        bodyView={bodyView}
        setBodyView={setBodyView}
        parsedCookies={parsedCookies}
        headerEntries={headerEntries}
        statusTone={statusTone}
        copiedCurl={copiedCurl}
        respFormatted={respFormatted}
        respLang={respLang}
        handleDownloadBody={handleDownloadBody}
        handleCopyCurl={handleCopyCurl}
        handleAskAi={handleAskAi}
        formatBytes={formatBytes}
      />
    </aside>
  );
}
