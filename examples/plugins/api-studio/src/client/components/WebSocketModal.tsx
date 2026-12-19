/**
 * @file 提供 API Studio WebSocket 实时调试工作台弹窗组件。
 * @implementation 支持 ws/wss 连接管理、自定义握手 Header 与子协议、定时心跳（Ping/Pong RTT 与自定义报文）、指数退避自动重连、调试会话脱敏保存到集合、Text/JSON 报文发送与格式化、实时双向消息时间线（方向与关键词复合筛选、tabular-nums 时间戳/RTT/字节数、单条复制与脱敏 Markdown/JSON 导出）以及完整键盘无障碍交互。
 * @updated 2026-12-19T04:50:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Info,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildWsTranscriptFilename,
  exportWsTranscriptAsJson,
  exportWsTranscriptAsMarkdown,
} from '../../shared/exporters.js';
import type {
  KeyValueRow,
  WsFrameRecord,
  WsHeartbeatConfig,
  WsHeartbeatMode,
  WsReconnectConfig,
  WsSavedSession,
} from '../../shared/types.js';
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

const DEFAULT_HEARTBEAT: WsHeartbeatConfig = {
  enabled: false,
  intervalMs: 30_000,
  mode: 'ping',
  payload: '{"type": "ping"}',
};

const DEFAULT_RECONNECT: WsReconnectConfig = {
  enabled: false,
  maxAttempts: 5,
  initialDelayMs: 1_000,
  maxDelayMs: 30_000,
};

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

function parsePositiveInt(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface SavedSessionOption {
  compositeKey: string;
  collectionId: string;
  collectionName: string;
  session: WsSavedSession;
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
  const isReconnecting = ws.status === 'reconnecting';
  const isActiveSocket = isConnected || isConnecting || isReconnecting;

  const [urlInput, setUrlInput] = useState(ws.redactedUrl || 'ws://127.0.0.1:8080');
  const [protocolsInput, setProtocolsInput] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [headers, setHeaders] = useState<KeyValueRow[]>([]);
  const [heartbeat, setHeartbeat] = useState<WsHeartbeatConfig>(
    ws.heartbeat ? { ...DEFAULT_HEARTBEAT, ...ws.heartbeat } : DEFAULT_HEARTBEAT,
  );
  const [reconnect, setReconnect] = useState<WsReconnectConfig>(
    ws.reconnect ? { ...DEFAULT_RECONNECT, ...ws.reconnect } : DEFAULT_RECONNECT,
  );
  const [payloadMode, setPayloadMode] = useState<PayloadMode>('json');
  const [messageInput, setMessageInput] = useState('{\n  "type": "ping"\n}');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [filter, setFilter] = useState<DirectionFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [busy, setBusy] = useState(false);

  // Saved sessions UI state
  const [selectedSessionKey, setSelectedSessionKey] = useState('');
  const [savePanelOpen, setSavePanelOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCollectionId, setSaveCollectionId] = useState<string>(store.collections[0]?.id ?? '');
  const [savingSession, setSavingSession] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      listEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [ws.messages.length, searchQuery]);

  useEffect(() => {
    if (store.collections.length === 0) {
      if (saveCollectionId) setSaveCollectionId('');
      return;
    }
    if (!saveCollectionId || !store.collections.some((c) => c.id === saveCollectionId)) {
      setSaveCollectionId(store.collections[0]!.id);
    }
  }, [store.collections, saveCollectionId]);

  const savedSessionOptions = useMemo<SavedSessionOption[]>(() => {
    const out: SavedSessionOption[] = [];
    for (const col of store.collections) {
      for (const s of col.wsSessions ?? []) {
        out.push({
          compositeKey: `${col.id}::${s.id}`,
          collectionId: col.id,
          collectionName: col.name,
          session: s,
        });
      }
    }
    return out;
  }, [store.collections]);

  const selectedSavedOption = useMemo(
    () => savedSessionOptions.find((o) => o.compositeKey === selectedSessionKey) ?? null,
    [savedSessionOptions, selectedSessionKey],
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredMessages = useMemo(() => {
    return ws.messages.filter((m) => {
      if (filter !== 'all' && m.direction !== filter) return false;
      if (normalizedSearch && !m.payload.toLowerCase().includes(normalizedSearch)) return false;
      return true;
    });
  }, [ws.messages, filter, normalizedSearch]);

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

  const activeOptionsCount = useMemo(() => {
    let count = headers.filter((h) => h.enabled && h.key.trim()).length;
    if (protocolsInput.trim()) count += 1;
    if (heartbeat.enabled) count += 1;
    if (reconnect.enabled) count += 1;
    return count;
  }, [headers, protocolsInput, heartbeat.enabled, reconnect.enabled]);

  const handleLoadSession = (compositeKey: string) => {
    setSelectedSessionKey(compositeKey);
    const found = savedSessionOptions.find((o) => o.compositeKey === compositeKey);
    if (!found) return;
    const s = found.session;
    setUrlInput(s.url);
    setProtocolsInput((s.protocols ?? []).join(', '));
    setHeaders((s.headers ?? []).map((h) => ({ ...h })));
    setHeartbeat(s.heartbeat ? { ...DEFAULT_HEARTBEAT, ...s.heartbeat } : DEFAULT_HEARTBEAT);
    setReconnect(s.reconnect ? { ...DEFAULT_RECONNECT, ...s.reconnect } : DEFAULT_RECONNECT);
    if (typeof s.samplePayload === 'string' && s.samplePayload.trim()) {
      setMessageInput(s.samplePayload);
      setJsonError(null);
    }
    setSaveName(s.name);
    setSaveCollectionId(found.collectionId);
  };

  const handleSaveSession = async () => {
    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl || savingSession) return;
    setSavingSession(true);
    try {
      const protocols = protocolsInput
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const targetColId = saveCollectionId || store.collections[0]?.id || null;
      const existingId =
        selectedSavedOption && selectedSavedOption.collectionId === targetColId &&
        selectedSavedOption.session.name.trim() === saveName.trim()
          ? selectedSavedOption.session.id
          : undefined;

      const { collectionId: resolvedColId, session: saved } = await actions.saveWsSession(targetColId, {
        ...(existingId ? { id: existingId } : {}),
        name: saveName.trim() || trimmedUrl.replace(/^wss?:\/\//iu, '').slice(0, 40) || 'WebSocket Session',
        url: trimmedUrl,
        protocols,
        headers: headers.filter((h) => h.key.trim()),
        heartbeat: { ...heartbeat },
        reconnect: { ...reconnect },
        samplePayload: messageInput,
      });
      setSaveCollectionId(resolvedColId);
      setSelectedSessionKey(`${resolvedColId}::${saved.id}`);
      setSaveName(saved.name);
      setSavePanelOpen(false);
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setSavingSession(false);
    }
  };

  const handleDeleteSelectedSession = async () => {
    if (!selectedSavedOption || savingSession) return;
    setSavingSession(true);
    try {
      await actions.deleteWsSession(selectedSavedOption.collectionId, selectedSavedOption.session.id);
      setSelectedSessionKey('');
    } finally {
      setSavingSession(false);
    }
  };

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
        heartbeat,
        reconnect,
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

  const handleExportTranscript = (format: 'markdown' | 'json') => {
    if (filteredMessages.length === 0) return;
    const content =
      format === 'markdown'
        ? exportWsTranscriptAsMarkdown(ws, filteredMessages)
        : exportWsTranscriptAsJson(ws, filteredMessages);
    const filename = buildWsTranscriptFilename(ws.redactedUrl || urlInput || 'websocket', format);
    const mime = format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    triggerFileDownload(content, filename, mime);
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
    ws.status === 'connected'
      ? 'ok'
      : ws.status === 'error'
        ? 'err'
        : ws.status === 'connecting' || ws.status === 'reconnecting'
          ? 'warn'
          : 'idle';

  const statusLabel =
    ws.status === 'connected'
      ? t('wsStatusConnected')
      : ws.status === 'connecting'
        ? t('wsStatusConnecting')
        : ws.status === 'reconnecting'
          ? `${t('wsStatusReconnecting')} (${ws.reconnectAttempt ?? 1}/${ws.reconnect?.maxAttempts ?? 5})`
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
      {/* Saved WS Sessions Bar */}
      <div className="as-ws-saved-bar">
        <select
          className="as-ws-select"
          aria-label={t('wsSavedSessionsLabel')}
          value={selectedSessionKey}
          disabled={isActiveSocket}
          onChange={(e) => handleLoadSession(e.target.value)}
        >
          <option value="">{t('wsSavedSessionsNone')}</option>
          {savedSessionOptions.map((opt) => (
            <option key={opt.compositeKey} value={opt.compositeKey}>
              {opt.collectionName} / {opt.session.name}
            </option>
          ))}
        </select>

        {selectedSavedOption && (
          <button
            type="button"
            className="as-icon-btn"
            disabled={isActiveSocket || savingSession}
            onClick={() => void handleDeleteSelectedSession()}
            aria-label={t('wsDeleteSession')}
            title={t('wsDeleteSession')}
          >
            <Trash2 size={11} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="as-icon-btn"
          aria-expanded={savePanelOpen}
          onClick={() => {
            setSavePanelOpen((v) => !v);
            if (!saveName.trim()) {
              setSaveName(
                selectedSavedOption?.session.name ||
                  urlInput.trim().replace(/^wss?:\/\//iu, '').slice(0, 32) ||
                  '',
              );
            }
          }}
        >
          <BookmarkPlus size={11} aria-hidden="true" />
          <span>{t('wsSaveSessionBtn')}</span>
        </button>
      </div>

      {savePanelOpen && (
        <div className="as-ws-save-panel">
          <Input
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder={t('wsSessionNamePlaceholder')}
            aria-label={t('wsSessionNamePlaceholder')}
            className="h-7 flex-1 text-xs"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && urlInput.trim()) {
                e.preventDefault();
                void handleSaveSession();
              }
            }}
          />
          {store.collections.length > 0 && (
            <select
              className="as-ws-select as-ws-select--compact"
              aria-label={t('wsTargetCollectionLabel')}
              value={saveCollectionId}
              onChange={(e) => setSaveCollectionId(e.target.value)}
            >
              {store.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={savingSession || !urlInput.trim()}
            onClick={() => void handleSaveSession()}
          >
            <Check size={11} aria-hidden="true" />
            <span>{t('wsConfirmSaveSession')}</span>
          </Button>
          <button
            type="button"
            className="as-tryit-del-btn"
            aria-label={t('close')}
            onClick={() => setSavePanelOpen(false)}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Connection Bar */}
      <div className="as-ws-connect-row">
        <span className="as-ws-status-pill" data-tone={statusTone} role="status" aria-live="polite">
          <span className="as-ws-status-dot" aria-hidden="true" />
          <span className="as-tabular">{statusLabel}</span>
        </span>
        <Input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isActiveSocket && urlInput.trim()) {
              e.preventDefault();
              void handleConnect();
            }
          }}
          placeholder={t('wsUrlPlaceholder')}
          aria-label={t('wsUrlLabel')}
          spellCheck={false}
          disabled={isActiveSocket}
          className="h-8 flex-1 font-mono text-xs"
        />
        {isActiveSocket ? (
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={busy}
            onClick={() => void handleDisconnect()}
          >
            <Plug size={12} aria-hidden="true" />
            <span>{isReconnecting ? t('wsCancelReconnect') : t('wsDisconnect')}</span>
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

      {/* Collapsible Connection Options (Subprotocols, Headers, Heartbeat, Auto-Reconnect) + Live Telemetry */}
      <div className="as-ws-options-bar">
        <button
          type="button"
          className="as-ws-toggle-btn"
          aria-expanded={optionsOpen}
          onClick={() => setOptionsOpen((v) => !v)}
        >
          {optionsOpen ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <span>{t('wsOptionsTitle')}</span>
          {activeOptionsCount > 0 && (
            <span className="as-ws-count-chip">{activeOptionsCount}</span>
          )}
        </button>

        <div className="as-ws-telemetry">
          {ws.protocol && (
            <span className="as-ws-proto-badge">
              {t('wsSubprotocolLabel')}: {ws.protocol}
            </span>
          )}
          {ws.heartbeat?.enabled && (
            <span className="as-ws-metric-chip">
              <Activity size={10} aria-hidden="true" />
              <span>
                {ws.heartbeat.mode === 'ping'
                  ? `Ping ${ws.pingsSent ?? 0}/${ws.pongsReceived ?? 0}`
                  : `HB ${ws.pingsSent ?? 0}`}
              </span>
              {typeof ws.lastRttMs === 'number' && (
                <span className="as-ws-rtt-badge">{ws.lastRttMs} ms</span>
              )}
            </span>
          )}
          {ws.reconnect?.enabled && (
            <span className="as-ws-metric-chip">
              <RefreshCw size={10} aria-hidden="true" />
              <span>
                {ws.reconnectAttempt ?? 0}/{ws.reconnect.maxAttempts}
              </span>
            </span>
          )}
        </div>
      </div>

      {optionsOpen && (
        <div className="as-ws-options-panel">
          {/* Subprotocols */}
          <div className="as-ws-proto-row">
            <span className="as-ws-field-label">{t('wsSubprotocols')}</span>
            <Input
              aria-label={t('wsSubprotocols')}
              value={protocolsInput}
              onChange={(e) => setProtocolsInput(e.target.value)}
              placeholder="graphql-transport-ws, json"
              spellCheck={false}
              disabled={isActiveSocket}
              className="h-7 flex-1 font-mono text-xs"
            />
          </div>

          {/* Heartbeat Config */}
          <div className="as-ws-policy-section">
            <div className="as-ws-policy-row">
              <label className="as-ws-checkbox-label">
                <input
                  type="checkbox"
                  checked={heartbeat.enabled}
                  disabled={isActiveSocket}
                  onChange={(e) =>
                    setHeartbeat((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                />
                <span>{t('wsHeartbeatEnable')}</span>
              </label>

              {heartbeat.enabled && (
                <div className="as-ws-policy-controls">
                  <select
                    className="as-ws-select as-ws-select--compact"
                    aria-label={t('wsHeartbeatModeLabel')}
                    value={heartbeat.mode}
                    disabled={isActiveSocket}
                    onChange={(e) =>
                      setHeartbeat((prev) => ({
                        ...prev,
                        mode: (e.target.value === 'payload' ? 'payload' : 'ping') as WsHeartbeatMode,
                      }))
                    }
                  >
                    <option value="ping">{t('wsHeartbeatModePing')}</option>
                    <option value="payload">{t('wsHeartbeatModePayload')}</option>
                  </select>

                  <label className="as-ws-num-field">
                    <span>{t('wsHeartbeatIntervalMs')}</span>
                    <input
                      type="number"
                      min={100}
                      max={300000}
                      step={1000}
                      disabled={isActiveSocket}
                      value={heartbeat.intervalMs}
                      onChange={(e) =>
                        setHeartbeat((prev) => ({
                          ...prev,
                          intervalMs: parsePositiveInt(e.target.value, prev.intervalMs),
                        }))
                      }
                      className="as-ws-num-input"
                    />
                  </label>
                </div>
              )}
            </div>

            {heartbeat.enabled && heartbeat.mode === 'payload' && (
              <Input
                value={heartbeat.payload ?? ''}
                onChange={(e) =>
                  setHeartbeat((prev) => ({ ...prev, payload: e.target.value }))
                }
                placeholder={t('wsHeartbeatPayloadPlaceholder')}
                aria-label={t('wsHeartbeatModePayload')}
                spellCheck={false}
                disabled={isActiveSocket}
                className="h-7 font-mono text-xs"
              />
            )}
          </div>

          {/* Auto-Reconnect Config */}
          <div className="as-ws-policy-section">
            <div className="as-ws-policy-row">
              <label className="as-ws-checkbox-label">
                <input
                  type="checkbox"
                  checked={reconnect.enabled}
                  disabled={isActiveSocket}
                  onChange={(e) =>
                    setReconnect((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                />
                <span>{t('wsReconnectEnable')}</span>
              </label>

              {reconnect.enabled && (
                <div className="as-ws-policy-controls">
                  <label className="as-ws-num-field">
                    <span>{t('wsReconnectMaxAttempts')}</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      disabled={isActiveSocket}
                      value={reconnect.maxAttempts}
                      onChange={(e) =>
                        setReconnect((prev) => ({
                          ...prev,
                          maxAttempts: parsePositiveInt(e.target.value, prev.maxAttempts),
                        }))
                      }
                      className="as-ws-num-input as-ws-num-input--sm"
                    />
                  </label>
                  <label className="as-ws-num-field">
                    <span>{t('wsReconnectInitialDelayMs')}</span>
                    <input
                      type="number"
                      min={50}
                      max={60000}
                      step={500}
                      disabled={isActiveSocket}
                      value={reconnect.initialDelayMs}
                      onChange={(e) =>
                        setReconnect((prev) => ({
                          ...prev,
                          initialDelayMs: parsePositiveInt(e.target.value, prev.initialDelayMs),
                        }))
                      }
                      className="as-ws-num-input"
                    />
                  </label>
                  <label className="as-ws-num-field">
                    <span>{t('wsReconnectMaxDelayMs')}</span>
                    <input
                      type="number"
                      min={50}
                      max={60000}
                      step={1000}
                      disabled={isActiveSocket}
                      value={reconnect.maxDelayMs}
                      onChange={(e) =>
                        setReconnect((prev) => ({
                          ...prev,
                          maxDelayMs: parsePositiveInt(e.target.value, prev.maxDelayMs),
                        }))
                      }
                      className="as-ws-num-input"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Handshake Headers */}
          <div className="as-kv-grid">
            {headers.map((row) => (
              <div key={row.id} className="as-kv-row">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  disabled={isActiveSocket}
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
                  disabled={isActiveSocket}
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
                  disabled={isActiveSocket}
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
                  disabled={isActiveSocket}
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
                disabled={isActiveSocket}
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
              disabled={filteredMessages.length === 0}
              onClick={() => handleExportTranscript('markdown')}
              title={t('wsExportMd')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('wsExportMd')}</span>
            </button>
            <button
              type="button"
              className="as-icon-btn"
              disabled={filteredMessages.length === 0}
              onClick={() => handleExportTranscript('json')}
              title={t('wsExportJson')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('wsExportJson')}</span>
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

        {/* Keyword Search Bar */}
        <div className="as-ws-search-row">
          <Search size={12} className="as-ws-search-icon" aria-hidden="true" />
          <input
            type="text"
            className="as-ws-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('wsSearchPlaceholder')}
            aria-label={t('wsSearchPlaceholder')}
            spellCheck={false}
          />
          {searchQuery && (
            <button
              type="button"
              className="as-ws-search-clear"
              aria-label={t('clearSearch')}
              onClick={() => setSearchQuery('')}
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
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
                onClick={() => {
                  setFilter('all');
                  setSearchQuery('');
                }}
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
