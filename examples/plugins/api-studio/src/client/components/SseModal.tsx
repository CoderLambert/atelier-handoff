/**
 * @file 提供 API Studio 的 SSE (Server-Sent Events) 实时流式调试工作台弹窗。
 * @implementation 支持 GET/POST 流式请求配置（可一键从当前接口带入 URL/Headers/Auth/Body）、首包耗时 TTFT 与实时吞吐指标、事件流过滤与 JSON 格式化、AI/LLM 增量文本与思考过程实时聚合预览、暂停自动滚动以及一键脱敏 Ask AI 诊断。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Activity, Pause, Play, Sparkles, Square, Trash2 } from 'lucide-react';
import { buildSseDiagnosticPrompt } from '../../shared/sse.js';
import type { AuthConfig, BodyConfig, HttpMethod, KeyValueRow } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { SseRequestConfigPanel, type SseConfigTab } from './sse/SseRequestConfigPanel.js';
import { SseEventsPanel } from './sse/SseEventsPanel.js';
import { SseAiPreviewPanel } from './sse/SseAiPreviewPanel.js';
import { SseHeadersTable } from './sse/SseHeadersTable.js';
import { HostTooltip } from '../host-tooltip.js';

interface SseModalProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type SseViewTab = 'events' | 'ai-preview' | 'headers';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatEventPayload(data: string, pretty: boolean): string {
  if (!pretty) return data;
  const trimmed = data.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return data;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return data;
  }
}

export function SseModalContent({ store, actions, sdk, ui, t }: SseModalProps): React.ReactElement {
  const { Button, Input } = ui;
  const sse = store.sse;
  const isStreaming = sse.status === 'streaming';
  const isConnecting = sse.status === 'connecting';
  const isActive = isStreaming || isConnecting;

  const [method, setMethod] = useState<HttpMethod>(store.sseDraft?.method ?? (sse.method || 'GET'));
  const [url, setUrl] = useState(
    store.sseDraft?.url ?? (sse.url || 'http://127.0.0.1:8080/v1/chat/completions'),
  );
  const [params, setParams] = useState<KeyValueRow[]>(store.sseDraft?.params ?? []);
  const [headers, setHeaders] = useState<KeyValueRow[]>(store.sseDraft?.headers ?? []);
  const [auth, setAuth] = useState<AuthConfig | undefined>(store.sseDraft?.auth);
  const [bodyContent, setBodyContent] = useState<string>(store.sseDraft?.body?.content ?? '');
  const [bodyMode, setBodyMode] = useState<BodyConfig['mode']>(
    store.sseDraft?.body?.mode ?? 'json',
  );
  const [showConfig, setShowConfig] = useState(
    Boolean(store.sseDraft && (store.sseDraft.headers.length > 0 || store.sseDraft.body?.content)),
  );
  const [configTab, setConfigTab] = useState<SseConfigTab>('headers');
  const [viewTab, setViewTab] = useState<SseViewTab>('events');
  const [searchQuery, setSearchQuery] = useState('');
  const [prettyJson, setPrettyJson] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [showReasoning, setShowReasoning] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastDraftNonceRef = useRef<number | null>(store.sseDraft?.nonce ?? null);

  // Sync from RequestEditor one-click "SSE" draft when triggered
  useEffect(() => {
    const draft = store.sseDraft;
    if (!draft || draft.nonce === lastDraftNonceRef.current) return;
    lastDraftNonceRef.current = draft.nonce;
    setMethod(draft.method);
    setUrl(draft.url);
    setParams(draft.params ?? []);
    setHeaders(draft.headers ?? []);
    setAuth(draft.auth);
    setBodyMode(draft.body?.mode ?? 'json');
    setBodyContent(draft.body?.content ?? '');
    if (draft.headers.length > 0 || (draft.body && draft.body.mode !== 'none')) {
      setShowConfig(true);
    }
  }, [store.sseDraft]);

  // Keep worker alive while an SSE stream is active
  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => {
      void sdk.worker.call('sse.keepalive', {}, { projectId: store.projectId }).catch(() => {});
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [isActive, sdk, store.projectId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sse.events;
    return sse.events.filter(
      (ev) =>
        ev.event.toLowerCase().includes(q) ||
        ev.data.toLowerCase().includes(q) ||
        (ev.eventId && ev.eventId.toLowerCase().includes(q)),
    );
  }, [sse.events, searchQuery]);

  useEffect(() => {
    if (autoScroll && viewTab === 'events') {
      listEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [filteredEvents.length, autoScroll, viewTab]);

  const markCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const copyText = (text: string, key: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => markCopied(key),
      () => {},
    );
  };

  const handleConnect = async () => {
    const trimmed = url.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const effectiveBody: BodyConfig | undefined =
        method !== 'GET' && method !== 'HEAD' && bodyContent.trim()
          ? { mode: bodyMode === 'none' ? 'json' : bodyMode, content: bodyContent }
          : undefined;
      await actions.sseConnect({
        method,
        url: trimmed,
        params,
        headers,
        auth,
        body: effectiveBody,
      });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.sseStop();
    } finally {
      setBusy(false);
    }
  };

  const handleAskAi = async () => {
    const prompt = buildSseDiagnosticPrompt(sse, store.locale);
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: 'replace',
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: t('sseInsertedToAi'), tone: 'success' });
      actions.setActiveModal(null);
    }
  };

  const focusSiblingTab = (e: React.KeyboardEvent, nextIdx: number) => {
    const tablist = e.currentTarget.closest('[role="tablist"]');
    const tabs = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIdx]?.focus();
  };

  const handleConfigTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const tabs: SseConfigTab[] = ['headers', 'body'];
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      const nextTab = tabs[nextIdx];
      if (!nextTab) return;
      e.preventDefault();
      setConfigTab(nextTab);
      focusSiblingTab(e, nextIdx);
    }
  };

  const handleViewTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const tabs: SseViewTab[] = ['events', 'ai-preview', 'headers'];
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      const nextTab = tabs[nextIdx];
      if (!nextTab) return;
      e.preventDefault();
      setViewTab(nextTab);
      focusSiblingTab(e, nextIdx);
    }
  };

  const statusLabel =
    sse.status === 'streaming'
      ? t('sseStatusStreaming')
      : sse.status === 'connecting'
        ? t('sseStatusConnecting')
        : sse.status === 'completed'
          ? t('sseStatusCompleted')
          : sse.status === 'stopped'
            ? t('sseStatusStopped')
            : sse.status === 'error'
              ? t('sseStatusError')
              : t('sseStatusIdle');

  const responseHeaderEntries = Object.entries(sse.responseHeaders ?? {});
  const hasAiText = Boolean(sse.aggregatedText || sse.aggregatedReasoning);

  return (
    <div className="as-sse-workbench">
      {/* Top Request Bar */}
      <div className="as-sse-bar">
        <span className="as-sse-status-pill" data-status={sse.status}>
          <span className="as-sse-status-dot" aria-hidden="true" />
          <span>{statusLabel}</span>
        </span>

        <StudioSelect
          size="sm"
          ariaLabel={t('sseMethodLabel')}
          dataMethod={method}
          disabled={isActive}
          value={method}
          options={(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => ({
            value: m,
            label: m,
            dataMethod: m,
          }))}
          onChange={(val) => setMethod(val as HttpMethod)}
        />

        <Input
          value={url}
          disabled={isActive}
          spellCheck={false}
          aria-label={t('sseUrlLabel')}
          placeholder={t('sseUrlPlaceholder')}
          className="h-8 flex-1 font-mono text-xs"
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isActive && url.trim()) {
              e.preventDefault();
              void handleConnect();
            }
          }}
        />

        {isActive ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={() => void handleStop()}
          >
            <Square size={12} aria-hidden="true" />
            <span>{t('sseStop')}</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={busy || !url.trim()}
            onClick={() => void handleConnect()}
          >
            <Activity size={13} aria-hidden="true" />
            <span>{t('sseConnect')}</span>
          </Button>
        )}
      </div>

      <SseRequestConfigPanel
        showConfig={showConfig}
        configTab={configTab}
        headers={headers}
        bodyContent={bodyContent}
        isActive={isActive}
        ui={ui}
        t={t}
        onToggleShowConfig={() => setShowConfig((v) => !v)}
        onSelectConfigTab={setConfigTab}
        onConfigTabKeyDown={handleConfigTabKeyDown}
        onChangeHeaders={setHeaders}
        onChangeBodyContent={setBodyContent}
      />

      {/* Live Metrics Strip */}
      <div className="as-sse-metrics" aria-label={t('sseMetricsLabel')}>
        {sse.httpStatus !== undefined && (
          <span
            className="as-sse-metric-pill"
            data-ok={sse.httpStatus >= 200 && sse.httpStatus < 300}
          >
            HTTP {sse.httpStatus}
          </span>
        )}
        <span className="as-sse-metric-item">
          <span className="as-sse-metric-label">TTFT</span>
          <strong>{sse.ttftMs !== undefined ? `${sse.ttftMs} ms` : '—'}</strong>
        </span>
        <span className="as-sse-metric-item">
          <span className="as-sse-metric-label">{t('sseElapsed')}</span>
          <strong>{sse.durationMs !== undefined ? `${sse.durationMs} ms` : '—'}</strong>
        </span>
        <span className="as-sse-metric-item">
          <span className="as-sse-metric-label">{t('sseEventsCount')}</span>
          <strong>
            {sse.eventCount}
            {sse.droppedEvents > 0 ? ` (+${sse.droppedEvents} trimmed)` : ''}
          </strong>
        </span>
        <span className="as-sse-metric-item">
          <span className="as-sse-metric-label">{t('sseSize')}</span>
          <strong>{formatBytes(sse.totalBytes)}</strong>
        </span>
      </div>

      {sse.lastError && (
        <div className="as-sse-error" role="alert">
          {sse.lastError}
        </div>
      )}

      {/* View Switcher + Actions */}
      <div className="as-sse-toolbar">
        <div className="as-sse-subtabs" role="tablist" aria-label={t('sseViewTabsLabel')}>
          {(
            [
              { id: 'events', label: `${t('sseTabEvents')} (${sse.events.length})` },
              {
                id: 'ai-preview',
                label: hasAiText ? `${t('sseTabAiPreview')} •` : t('sseTabAiPreview'),
              },
              {
                id: 'headers',
                label: `${t('sseTabHeaders')} (${responseHeaderEntries.length})`,
              },
            ] as const
          ).map((tab, idx) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={viewTab === tab.id}
              tabIndex={viewTab === tab.id ? 0 : -1}
              className="as-sse-subtab"
              data-active={viewTab === tab.id}
              onClick={() => setViewTab(tab.id)}
              onKeyDown={(e) => handleViewTabKeyDown(e, idx)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="as-sse-toolbar-actions">
          {viewTab === 'events' && (
            <>
              <button
                type="button"
                className="as-icon-btn"
                data-active={prettyJson}
                aria-pressed={prettyJson}
                onClick={() => setPrettyJson((v) => !v)}
              >
                <span>JSON</span>
              </button>
              <HostTooltip content={autoScroll ? t('ssePauseScroll') : t('sseResumeScroll')}>
                <button
                  type="button"
                  className="as-icon-btn"
                  data-active={!autoScroll}
                  aria-pressed={!autoScroll}
                  onClick={() => setAutoScroll((v) => !v)}
                >
                  {autoScroll ? (
                    <Pause size={11} aria-hidden="true" />
                  ) : (
                    <Play size={11} aria-hidden="true" />
                  )}
                  <span>{autoScroll ? t('ssePauseScroll') : t('sseResumeScroll')}</span>
                </button>
              </HostTooltip>
            </>
          )}
          <button
            type="button"
            className="as-icon-btn"
            disabled={sse.events.length === 0 && !sse.lastError}
            onClick={() => void handleAskAi()}
          >
            <Sparkles size={11} aria-hidden="true" />
            <span>{t('askAi')}</span>
          </button>
          <button
            type="button"
            className="as-icon-btn"
            disabled={sse.events.length === 0 && !sse.aggregatedText && !sse.lastError}
            onClick={() => void actions.sseClear()}
          >
            <Trash2 size={11} aria-hidden="true" />
            <span>{t('wsClearLog')}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {viewTab === 'events' && (
        <SseEventsPanel
          totalCount={sse.events.length}
          filteredEvents={filteredEvents}
          searchQuery={searchQuery}
          prettyJson={prettyJson}
          copiedKey={copiedKey}
          listEndRef={listEndRef}
          t={t}
          formatBytes={formatBytes}
          formatEventPayload={formatEventPayload}
          onChangeSearch={setSearchQuery}
          onCopyEvent={copyText}
        />
      )}

      {viewTab === 'ai-preview' && (
        <SseAiPreviewPanel
          sse={sse}
          hasAiText={hasAiText}
          showReasoning={showReasoning}
          copiedKey={copiedKey}
          t={t}
          onToggleReasoning={() => setShowReasoning((v) => !v)}
          onCopyText={copyText}
        />
      )}

      {viewTab === 'headers' && <SseHeadersTable entries={responseHeaderEntries} t={t} />}
    </div>
  );
}
