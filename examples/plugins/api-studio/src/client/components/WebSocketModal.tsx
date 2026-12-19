/**
 * @file 提供 API Studio WebSocket 实时调试工作台弹窗组件。
 * @implementation 支持 ws/wss 连接管理、自定义握手 Header 与子协议、Text/JSON 报文发送与格式化、实时双向消息时间线（方向过滤、tabular-nums 时间戳与字节数、单条复制与脱敏日志导出）以及完整键盘无障碍交互。
 * @updated 2026-12-19T02:58:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Info,
  Plug,
  PlugZap,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { KeyValueRow, WsFrameRecord } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface WebSocketModalProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type DirectionFilter = 'all' | 'sent' | 'received' | 'system';
type PayloadMode = 'text' | 'json';

const DIRECTION_FILTERS: readonly DirectionFilter[] = ['all', 'sent', 'received', 'system'];
const PAYLOAD_MODES: readonly PayloadMode[] = ['text', 'json'];

function makeHeaderRow(): KeyValueRow {
  return {
    id: `wsh-${Math.random().toString(36).slice(2, 8)}`,
    key: '',
    value: '',
    enabled: true,
  };
}

function formatTimeMs(iso: string): string {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function tryPrettyJson(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export function WebSocketModalContent({
  store,
  actions,
  sdk,
  ui,
  t,
}: WebSocketModalProps): React.ReactElement {
  const { Button, Input } = ui;
  const ws = store.ws;
  const isConnected = ws.status === 'connected';
  const isConnecting = ws.status === 'connecting';

  const [urlInput, setUrlInput] = useState(ws.redactedUrl || 'ws://127.0.0.1:8080');
  const [protocolsInput, setProtocolsInput] = useState('');
  const [headersOpen, setHeadersOpen] = useState(false);
  const [headers, setHeaders] = useState<KeyValueRow[]>([]);
  const [payloadMode, setPayloadMode] = useState<PayloadMode>('json');
  const [messageInput, setMessageInput] = useState('{\n  "type": "ping"\n}');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [filter, setFilter] = useState<DirectionFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [ws.messages.length]);

  const filteredMessages = useMemo(() => {
    if (filter === 'all') return ws.messages;
    return ws.messages.filter((m) => m.direction === filter);
  }, [ws.messages, filter]);

  const counts = useMemo(() => {
    let sent = 0;
    let received = 0;
    let system = 0;
    for (const m of ws.messages) {
      if (m.direction === 'sent') sent += 1;
      else if (m.direction === 'received') received += 1;
      else system += 1;
    }
    return { all: ws.messages.length, sent, received, system };
  }, [ws.messages]);

  const handleConnect = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const protocols = protocolsInput
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const next = await actions.wsConnect({
        url: trimmed,
        headers: headers.filter((h) => h.enabled && h.key.trim()),
        protocols,
      });
      if (next.status === 'error' && next.lastError) {
        sdk.ui.toast({ message: next.lastError, tone: 'error', durationMs: 3500 });
      }
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.wsDisconnect();
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async () => {
    if (!isConnected || !messageInput.trim()) return;
    if (payloadMode === 'json') {
      try {
        JSON.parse(messageInput);
        setJsonError(null);
      } catch (err) {
        setJsonError(err instanceof Error ? err.message : 'Invalid JSON');
        return;
      }
    }
    const res = await actions.wsSend(messageInput);
    if (!res.ok && res.error) {
      sdk.ui.toast({ message: res.error, tone: 'error' });
    }
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(messageInput) as unknown;
      setMessageInput(JSON.stringify(parsed, null, 2));
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const copyText = async (text: string, marker: string | 'all') => {
    try {
      await navigator.clipboard.writeText(text);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (marker === 'all') {
        setCopiedId(null);
        setCopiedAll(true);
        copyTimerRef.current = setTimeout(() => setCopiedAll(false), 1600);
      } else {
        setCopiedAll(false);
        setCopiedId(marker);
        copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
      }
    } catch {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
    }
  };

  const handleCopyTranscript = () => {
    const lines = filteredMessages.map(
      (m) => `[${m.timestamp}] [${m.direction.toUpperCase()}] (${m.sizeBytes}B) ${m.payload}`,
    );
    void copyText(lines.join('\n'), 'all');
  };

  const focusSiblingTab = (e: React.KeyboardEvent<HTMLButtonElement>, nextIdx: number) => {
    const tabs = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIdx]?.focus();
  };

  const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % DIRECTION_FILTERS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + DIRECTION_FILTERS.length) % DIRECTION_FILTERS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = DIRECTION_FILTERS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setFilter(DIRECTION_FILTERS[nextIdx]!);
      focusSiblingTab(e, nextIdx);
    }
  };

  const handlePayloadModeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      nextIdx = (idx + 1) % PAYLOAD_MODES.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = PAYLOAD_MODES.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setPayloadMode(PAYLOAD_MODES[nextIdx]!);
      setJsonError(null);
      focusSiblingTab(e, nextIdx);
    }
  };

  const statusTone =
    ws.status === 'connected' ? 'ok' : ws.status === 'error' ? 'err' : ws.status === 'connecting' ? 'warn' : 'idle';

  const statusLabel =
    ws.status === 'connected'
      ? t('wsStatusConnected')
      : ws.status === 'connecting'
        ? t('wsStatusConnecting')
        : ws.status === 'error'
          ? t('wsStatusError')
          : t('wsStatusDisconnected');

  const filterLabel = (dir: DirectionFilter): string => {
    if (dir === 'sent') return t('wsFilterSent');
    if (dir === 'received') return t('wsFilterReceived');
    if (dir === 'system') return t('wsFilterSystem');
    return t('wsFilterAll');
  };

  return (
    <div className="as-ws-shell">
      {/* Connection Bar */}
      <div className="as-ws-connect-row">
        <span className="as-ws-status-pill" data-tone={statusTone}>
          <span className="as-ws-status-dot" aria-hidden="true" />
          <span>{statusLabel}</span>
        </span>
        <Input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isConnected && !isConnecting && urlInput.trim()) {
              e.preventDefault();
              void handleConnect();
            }
          }}
          placeholder={t('wsUrlPlaceholder')}
          aria-label={t('wsUrlLabel')}
          spellCheck={false}
          disabled={isConnected || isConnecting}
          className="h-8 flex-1 font-mono text-xs"
        />
        {isConnected || isConnecting ? (
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={busy}
            onClick={() => void handleDisconnect()}
          >
            <Plug size={12} aria-hidden="true" />
            <span>{t('wsDisconnect')}</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={busy || !urlInput.trim()}
            onClick={() => void handleConnect()}
          >
            <PlugZap size={12} aria-hidden="true" />
            <span>{t('wsConnect')}</span>
          </Button>
        )}
      </div>

      {/* Collapsible Handshake Options (Subprotocols & Headers) */}
      <div className="as-ws-options-bar">
        <button
          type="button"
          className="as-ws-toggle-btn"
          aria-expanded={headersOpen}
          onClick={() => setHeadersOpen((v) => !v)}
        >
          {headersOpen ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <span>{t('wsHandshakeOptions')}</span>
          {headers.filter((h) => h.enabled && h.key.trim()).length > 0 && (
            <span className="as-ws-count-chip">
              {headers.filter((h) => h.enabled && h.key.trim()).length}
            </span>
          )}
        </button>
        {ws.protocol && (
          <span className="as-ws-proto-badge">
            {t('wsSubprotocolLabel')}: {ws.protocol}
          </span>
        )}
      </div>

      {headersOpen && (
        <div className="as-ws-options-panel">
          <div className="as-ws-proto-row">
            <span className="as-ws-field-label">
              {t('wsSubprotocols')}
            </span>
            <Input
              aria-label={t('wsSubprotocols')}
              value={protocolsInput}
              onChange={(e) => setProtocolsInput(e.target.value)}
              placeholder="graphql-transport-ws, json"
              spellCheck={false}
              disabled={isConnected || isConnecting}
              className="h-7 flex-1 font-mono text-xs"
            />
          </div>
          <div className="as-kv-grid">
            {headers.map((row) => (
              <div key={row.id} className="as-kv-row">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  disabled={isConnected || isConnecting}
                  aria-label={t('tryItEnableRow')}
                  onChange={(e) =>
                    setHeaders((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)),
                    )
                  }
                />
                <Input
                  value={row.key}
                  placeholder="Authorization"
                  spellCheck={false}
                  disabled={isConnected || isConnecting}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    setHeaders((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  value={row.value}
                  placeholder="Bearer {{token}}"
                  spellCheck={false}
                  disabled={isConnected || isConnecting}
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    setHeaders((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="as-tryit-del-btn"
                  disabled={isConnected || isConnecting}
                  aria-label={t('tryItRemoveRow')}
                  onClick={() => setHeaders((prev) => prev.filter((r) => r.id !== row.id))}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                className="as-icon-btn"
                disabled={isConnected || isConnecting}
                onClick={() => setHeaders((prev) => [...prev, makeHeaderRow()])}
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('tryItAddHeader')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {ws.lastError && (
        <div className="as-ws-error-banner" role="alert">
          <Info size={13} aria-hidden="true" />
          <span>{ws.lastError}</span>
        </div>
      )}

      {/* Message Composer */}
      <div className="as-ws-composer">
        <div className="as-ws-composer-head">
          <div className="as-ws-mode-tabs" role="tablist" aria-label={t('wsPayloadFormat')}>
            {PAYLOAD_MODES.map((mode, idx) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={payloadMode === mode}
                tabIndex={payloadMode === mode ? 0 : -1}
                className="as-doc-mini-seg-btn"
                data-active={payloadMode === mode}
                onKeyDown={(e) => handlePayloadModeKeyDown(e, idx)}
                onClick={() => {
                  setPayloadMode(mode);
                  setJsonError(null);
                }}
              >
                {mode.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="as-ws-composer-actions">
            {payloadMode === 'json' && (
              <button
                type="button"
                className="as-icon-btn"
                onClick={handleFormatJson}
                title={t('wsFormatJson')}
              >
                <Sparkles size={11} aria-hidden="true" />
                <span>{t('wsFormatJson')}</span>
              </button>
            )}
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={!isConnected || !messageInput.trim()}
              onClick={() => void handleSend()}
            >
              <Send size={11} aria-hidden="true" />
              <span>{t('wsSend')}</span>
            </Button>
          </div>
        </div>

        <textarea
          className="as-textarea as-ws-textarea"
          spellCheck={false}
          aria-label={t('wsMessageInputLabel')}
          placeholder={
            payloadMode === 'json' ? '{\n  "type": "ping"\n}' : t('wsMessagePlaceholder')
          }
          value={messageInput}
          onChange={(e) => {
            setMessageInput(e.target.value);
            if (jsonError) setJsonError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && isConnected && messageInput.trim()) {
              e.preventDefault();
              void handleSend();
            }
          }}
        />
        {jsonError && (
          <div className="as-ws-inline-error" role="alert">
            {jsonError}
          </div>
        )}
      </div>

      {/* Live Timeline */}
      <div className="as-ws-timeline-wrap">
        <div className="as-ws-timeline-head">
          <div
            className="as-ws-filter-tabs"
            role="tablist"
            aria-label={t('wsTimelineFilterLabel')}
          >
            {DIRECTION_FILTERS.map((dir, idx) => (
              <button
                key={dir}
                id={`as-ws-filter-tab-${dir}`}
                type="button"
                role="tab"
                aria-selected={filter === dir}
                aria-controls="as-ws-timeline-panel"
                tabIndex={filter === dir ? 0 : -1}
                className="as-doc-mini-seg-btn"
                data-active={filter === dir}
                onKeyDown={(e) => handleFilterKeyDown(e, idx)}
                onClick={() => setFilter(dir)}
              >
                <span>{filterLabel(dir)}</span>
                <span className="as-ws-tab-count">{counts[dir]}</span>
              </button>
            ))}
          </div>

          <div className="as-ws-timeline-actions">
            <button
              type="button"
              className="as-icon-btn"
              disabled={filteredMessages.length === 0}
              onClick={handleCopyTranscript}
              title={t('wsCopyTranscript')}
            >
              {copiedAll ? (
                <Check size={11} aria-hidden="true" />
              ) : (
                <Copy size={11} aria-hidden="true" />
              )}
              <span>{t('wsCopyTranscript')}</span>
            </button>
            <button
              type="button"
              className="as-icon-btn"
              disabled={ws.messages.length === 0}
              onClick={() => void actions.wsClear()}
              title={t('wsClearLog')}
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>{t('wsClearLog')}</span>
            </button>
          </div>
        </div>

        <div
          id="as-ws-timeline-panel"
          role="tabpanel"
          aria-labelledby={`as-ws-filter-tab-${filter}`}
          className="as-ws-timeline-list"
        >
          {ws.messages.length === 0 ? (
            <div className="as-ws-empty">{t('wsEmptyMessages')}</div>
          ) : filteredMessages.length === 0 ? (
            <div className="as-ws-empty">
              <span>{t('wsEmptyFiltered')}</span>
              <button
                type="button"
                className="as-icon-btn"
                onClick={() => setFilter('all')}
              >
                {t('clearSearch')}
              </button>
            </div>
          ) : (
            filteredMessages.map((frame: WsFrameRecord) => (
              <div
                key={frame.id}
                className="as-ws-frame-row"
                data-direction={frame.direction}
              >
                <div className="as-ws-frame-meta">
                  <span className="as-ws-dir-badge" data-direction={frame.direction}>
                    {frame.direction === 'sent' ? (
                      <ArrowUpRight size={11} aria-hidden="true" />
                    ) : frame.direction === 'received' ? (
                      <ArrowDownLeft size={11} aria-hidden="true" />
                    ) : (
                      <Info size={11} aria-hidden="true" />
                    )}
                    <span>{filterLabel(frame.direction)}</span>
                  </span>
                  <span className="as-ws-meta-num">{formatTimeMs(frame.timestamp)}</span>
                  <span className="as-ws-meta-num">{formatBytes(frame.sizeBytes)}</span>
                  <button
                    type="button"
                    className="as-ws-frame-copy"
                    aria-label={t('wsCopyFrame')}
                    onClick={() => void copyText(frame.payload, frame.id)}
                  >
                    {copiedId === frame.id ? (
                      <Check size={11} aria-hidden="true" />
                    ) : (
                      <Copy size={11} aria-hidden="true" />
                    )}
                  </button>
                </div>
                <pre className="as-ws-frame-body">{tryPrettyJson(frame.payload)}</pre>
              </div>
            ))
          )}
          <div ref={listEndRef} />
        </div>
      </div>
    </div>
  );
}
