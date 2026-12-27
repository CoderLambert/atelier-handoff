/**
 * @file 渲染文档模式右侧可折叠「在线运行」（Try-It-Out）调试抽屉。
 * @implementation 对齐 Apifox 文档页右侧在线运行体验，提供精简鉴权输入（支持密文显隐与切换接口自动复位）、Query/Header/Body 快捷编辑、实时发送与复用宿主 CodeViewer/SchemaViewer 的紧凑响应区。
 * @updated 2026-12-19T07:38:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Eye, EyeOff, Loader2, Plus, Send, Trash2, X } from 'lucide-react';
import {
  buildResponseDownloadFilename,
  parseRequestCookieHeader,
  parseSetCookieHeaders,
  serializeRequestCookieHeader,
} from '../../shared/exporters.js';
import { buildAskAiDiagnosticPrompt } from '../../shared/redaction.js';
import type { AuthConfig, KeyValueRow } from '../../shared/types.js';
import { syncPathParams } from '../../shared/template.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { TryItResponsePane } from './try-it-drawer/TryItResponsePane.js';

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
  const { Button, CodeViewer, Input, SchemaViewer } = ui;
  const ep = activeTab.endpoint;
  const resp = activeTab.response;

  interface CookieDraftRow {
    id: string;
    key: string;
    value: string;
    enabled: boolean;
  }

  const currentCookieHeaderValue = useMemo(
    () => ep.headers.find((h) => h.enabled && h.key.trim().toLowerCase() === 'cookie')?.value ?? '',
    [ep.headers],
  );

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
  const [cookieRows, setCookieRows] = useState<CookieDraftRow[]>(() =>
    parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-init-${idx}`,
      ...item,
    })),
  );
  const cookieRowsRef = useRef<CookieDraftRow[]>(cookieRows);
  cookieRowsRef.current = cookieRows;
  const lastSyncedCookieRef = useRef<string>(currentCookieHeaderValue);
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
    const parsed = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-${ep.id}-${idx}`,
      ...item,
    }));
    cookieRowsRef.current = parsed;
    setCookieRows(parsed);
    lastSyncedCookieRef.current = currentCookieHeaderValue;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ep.id]);

  useEffect(() => {
    if (currentCookieHeaderValue === lastSyncedCookieRef.current) return;
    lastSyncedCookieRef.current = currentCookieHeaderValue;
    const preservedDrafts = cookieRowsRef.current.filter((r) => !r.enabled || !r.key.trim());
    const existingActive = cookieRowsRef.current.filter((r) => r.enabled && r.key.trim());
    const parsedActive = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: existingActive[idx]?.id ?? makeRowId('ck'),
      ...item,
    }));
    const merged = [...parsedActive, ...preservedDrafts];
    cookieRowsRef.current = merged;
    setCookieRows(merged);
  }, [currentCookieHeaderValue]);

  const updateCookieRows = (updater: (rows: CookieDraftRow[]) => CookieDraftRow[]) => {
    const next = updater(cookieRowsRef.current);
    cookieRowsRef.current = next;
    setCookieRows(next);
    const serialized = serializeRequestCookieHeader(next);
    lastSyncedCookieRef.current = serialized;
    actions.updateActiveEndpoint((cur) => {
      const firstCookieIdx = cur.headers.findIndex((h) => h.key.trim().toLowerCase() === 'cookie');
      if (!serialized) {
        if (firstCookieIdx < 0) return cur;
        return {
          ...cur,
          headers: cur.headers.filter((_, i) => i !== firstCookieIdx),
        };
      }
      if (firstCookieIdx >= 0) {
        return {
          ...cur,
          headers: cur.headers.map((h, i) =>
            i === firstCookieIdx
              ? { ...h, key: h.key.trim() || 'Cookie', value: serialized, enabled: true }
              : h,
          ),
        };
      }
      return {
        ...cur,
        headers: [
          ...cur.headers,
          { id: makeRowId('h'), key: 'Cookie', value: serialized, enabled: true },
        ],
      };
    });
  };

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
      {/* Drawer Header */}
      <div className="as-tryit-header">
        <span className="as-tryit-title">{t('tryItOut')}</span>
        <button
          type="button"
          className="as-icon-btn"
          style={{ height: 22, padding: '0 5px' }}
          onClick={() => actions.toggleTryItDrawer(false)}
          title={t('close')}
          aria-label={t('close')}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>

      {/* Compact Method + URL + Send Bar */}
      <div className="as-tryit-sendbar">
        <span className="as-method" data-method={ep.method}>
          {ep.method}
        </span>
        <Input
          value={ep.url}
          spellCheck={false}
          aria-label={t('tryItUrlLabel')}
          placeholder="https://api.example.com/..."
          className="h-7 flex-1 font-mono text-xs"
          onChange={(e) => actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !activeTab.sending && ep.url.trim()) {
              e.preventDefault();
              void actions.sendActiveRequest();
            }
          }}
        />
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={activeTab.sending || !ep.url.trim()}
          onClick={() => void actions.sendActiveRequest()}
        >
          {activeTab.sending ? (
            <Loader2 size={12} className="as-spin" aria-hidden="true" />
          ) : (
            <Send size={12} aria-hidden="true" />
          )}
          <span style={{ marginLeft: 4 }}>{activeTab.sending ? t('sending') : t('send')}</span>
        </Button>
      </div>

      {/* Scrollable Request Inputs */}
      <div className="as-tryit-inputs">
        {/* Auth Block */}
        <div className="as-tryit-section">
          <div className="as-tryit-sec-head">
            <span>{t('docAuthorization')}</span>
            <StudioSelect
              size="xs"
              ariaLabel={t('docAuthorization')}
              value={ep.auth.type}
              options={[
                { value: 'none', label: t('tryItAuthNone') },
                { value: 'bearer', label: 'Bearer' },
                { value: 'apikey', label: 'API Key' },
                { value: 'basic', label: 'Basic' },
              ]}
              onChange={(val) => setAuthType(val as AuthConfig['type'])}
            />
          </div>

          {ep.auth.type === 'bearer' && (
            <div className="as-tryit-auth-row">
              <Input
                type={showSecret ? 'text' : 'password'}
                value={ep.auth.token}
                placeholder={ep.auth.hasStoredSecret ? t('tryItStoredSecretPlaceholder') : 'Token'}
                className="h-7 flex-1 font-mono text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    auth: { type: 'bearer', token: e.target.value, hasStoredSecret: false },
                  }))
                }
              />
              <button
                type="button"
                className="as-icon-btn"
                style={{ height: 26, padding: '0 6px' }}
                onClick={() => setShowSecret((v) => !v)}
                title={t('tryItToggleSecret')}
                aria-label={t('tryItToggleSecret')}
                aria-pressed={showSecret}
              >
                {showSecret ? (
                  <EyeOff size={12} aria-hidden="true" />
                ) : (
                  <Eye size={12} aria-hidden="true" />
                )}
              </button>
            </div>
          )}

          {ep.auth.type === 'apikey' && (
            <div className="as-tryit-auth-stack">
              <div className="as-tryit-auth-row">
                <Input
                  value={ep.auth.key}
                  placeholder={t('tryItKeyPlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) =>
                      cur.auth.type === 'apikey'
                        ? { ...cur, auth: { ...cur.auth, key: e.target.value } }
                        : cur,
                    )
                  }
                />
                <StudioSelect
                  size="xs"
                  ariaLabel={t('tryItApiKeyLocation')}
                  value={ep.auth.in}
                  options={[
                    { value: 'header', label: 'Header' },
                    { value: 'query', label: 'Query' },
                  ]}
                  onChange={(val) =>
                    actions.updateActiveEndpoint((cur) =>
                      cur.auth.type === 'apikey'
                        ? { ...cur, auth: { ...cur.auth, in: val as 'header' | 'query' } }
                        : cur,
                    )
                  }
                />
              </div>
              <div className="as-tryit-auth-row">
                <Input
                  type={showSecret ? 'text' : 'password'}
                  value={ep.auth.value}
                  placeholder={
                    ep.auth.hasStoredSecret
                      ? t('tryItStoredSecretPlaceholder')
                      : t('tryItValuePlaceholder')
                  }
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) =>
                      cur.auth.type === 'apikey'
                        ? {
                            ...cur,
                            auth: {
                              ...cur.auth,
                              value: e.target.value,
                              hasStoredSecret: false,
                            },
                          }
                        : cur,
                    )
                  }
                />
                <button
                  type="button"
                  className="as-icon-btn"
                  style={{ height: 26, padding: '0 6px' }}
                  onClick={() => setShowSecret((v) => !v)}
                  title={t('tryItToggleSecret')}
                  aria-label={t('tryItToggleSecret')}
                  aria-pressed={showSecret}
                >
                  {showSecret ? (
                    <EyeOff size={12} aria-hidden="true" />
                  ) : (
                    <Eye size={12} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {ep.auth.type === 'basic' && (
            <div className="as-tryit-auth-row">
              <Input
                value={ep.auth.username}
                placeholder={t('tryItUsernamePlaceholder')}
                className="h-7 flex-1 text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) =>
                    cur.auth.type === 'basic'
                      ? { ...cur, auth: { ...cur.auth, username: e.target.value } }
                      : cur,
                  )
                }
              />
              <Input
                type={showSecret ? 'text' : 'password'}
                value={ep.auth.password}
                placeholder={
                  ep.auth.hasStoredSecret
                    ? t('tryItStoredSecretPlaceholder')
                    : t('tryItPasswordPlaceholder')
                }
                className="h-7 flex-1 text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) =>
                    cur.auth.type === 'basic'
                      ? {
                          ...cur,
                          auth: {
                            ...cur.auth,
                            password: e.target.value,
                            hasStoredSecret: false,
                          },
                        }
                      : cur,
                  )
                }
              />
              <button
                type="button"
                className="as-icon-btn"
                style={{ height: 26, padding: '0 6px' }}
                onClick={() => setShowSecret((v) => !v)}
                title={t('tryItToggleSecret')}
                aria-label={t('tryItToggleSecret')}
                aria-pressed={showSecret}
              >
                {showSecret ? (
                  <EyeOff size={12} aria-hidden="true" />
                ) : (
                  <Eye size={12} aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>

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
          <div className="as-tryit-section">
            <div className="as-tryit-sec-head">
              <span>{t('docQueryParams')}</span>
              <button
                type="button"
                className="as-tryit-link-btn"
                onClick={() =>
                  updateRows('params', (list) => [
                    ...list,
                    { id: makeRowId('p'), key: '', value: '', enabled: true },
                  ])
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('tryItAddParam')}</span>
              </button>
            </div>
            {ep.params.map((row) => (
              <div key={row.id} className="as-tryit-kv-row">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  aria-label={`${t('tryItEnableRow')} ${row.key || ''}`.trim()}
                  onChange={(e) =>
                    updateRows('params', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)),
                    )
                  }
                />
                <Input
                  value={row.key}
                  placeholder={t('tryItKeyPlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateRows('params', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  value={row.value}
                  placeholder={t('tryItValuePlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateRows('params', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="as-tryit-del-btn"
                  aria-label={t('tryItRemoveRow')}
                  onClick={() => {
                    if (ep.params.length <= 1) {
                      setExpandedSections((s) => ({ ...s, query: false }));
                    }
                    updateRows('params', (list) => list.filter((r) => r.id !== row.id));
                  }}
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Headers */}
        {showHeadersSection && (
          <div className="as-tryit-section">
            <div className="as-tryit-sec-head">
              <span>{t('tabHeaders')}</span>
              <button
                type="button"
                className="as-tryit-link-btn"
                onClick={() =>
                  updateRows('headers', (list) => [
                    ...list,
                    { id: makeRowId('h'), key: '', value: '', enabled: true },
                  ])
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('tryItAddHeader')}</span>
              </button>
            </div>
            {ep.headers.map((row) => (
              <div key={row.id} className="as-tryit-kv-row">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  aria-label={`${t('tryItEnableRow')} ${row.key || ''}`.trim()}
                  onChange={(e) =>
                    updateRows('headers', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)),
                    )
                  }
                />
                <Input
                  value={row.key}
                  placeholder={t('tryItHeaderPlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateRows('headers', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  value={row.value}
                  placeholder={t('tryItValuePlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateRows('headers', (list) =>
                      list.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="as-tryit-del-btn"
                  aria-label={t('tryItRemoveRow')}
                  onClick={() => {
                    if (ep.headers.length <= 1) {
                      setExpandedSections((s) => ({ ...s, headers: false }));
                    }
                    updateRows('headers', (list) => list.filter((r) => r.id !== row.id));
                  }}
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Request Cookies (syncs with Cookie header) */}
        {showCookiesSection && (
          <div className="as-tryit-section">
            <div className="as-tryit-sec-head">
              <span>{t('tryItCookies')}</span>
              <button
                type="button"
                className="as-tryit-link-btn"
                onClick={() =>
                  updateCookieRows((list) => [
                    ...list,
                    { id: makeRowId('ck'), key: '', value: '', enabled: true },
                  ])
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('tryItAddCookie')}</span>
              </button>
            </div>
            {cookieRows.map((row) => (
              <div key={row.id} className="as-tryit-kv-row">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  aria-label={`${t('tryItEnableRow')} ${row.key || ''}`.trim()}
                  onChange={(e) =>
                    updateCookieRows((list) =>
                      list.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)),
                    )
                  }
                />
                <Input
                  value={row.key}
                  placeholder={t('tryItCookiePlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateCookieRows((list) =>
                      list.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  value={row.value}
                  placeholder={t('tryItValuePlaceholder')}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    updateCookieRows((list) =>
                      list.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="as-tryit-del-btn"
                  aria-label={t('tryItRemoveRow')}
                  onClick={() => {
                    if (cookieRows.length <= 1) {
                      setExpandedSections((s) => ({ ...s, cookies: false }));
                    }
                    updateCookieRows((list) => list.filter((r) => r.id !== row.id));
                  }}
                >
                  <Trash2 size={11} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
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
