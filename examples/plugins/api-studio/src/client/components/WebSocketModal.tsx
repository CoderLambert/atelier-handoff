/**
 * @file 提供 API Studio WebSocket 实时调试工作台弹窗组件。
 * @implementation 支持 ws/wss 连接管理、自定义握手 Header 与子协议、定时心跳（Ping/Pong RTT 与自定义报文）、指数退避自动重连、调试会话脱敏保存到集合、Text/JSON 报文发送与格式化、实时双向消息时间线（方向与关键词复合筛选、tabular-nums 时间戳/RTT/字节数、单条复制与脱敏 Markdown/JSON 导出）以及完整键盘无障碍交互。
 * @updated 2026-12-27T05:25:00-06:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Info } from 'lucide-react';
import {
  buildWsTranscriptFilename,
  exportWsTranscriptAsJson,
  exportWsTranscriptAsMarkdown,
} from '../../shared/exporters.js';
import type { KeyValueRow, WsHeartbeatConfig, WsReconnectConfig } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { triggerFileDownload, type SavedSessionOption } from './websocket-modal/ws-format.js';
import { WsConnectionOptionsPanel } from './websocket-modal/WsConnectionOptionsPanel.js';
import { WsSavedSessionsBar } from './websocket/WsSavedSessionsBar.js';
import { WsConnectBar } from './websocket/WsConnectBar.js';
import { WsComposer, type WsPayloadMode } from './websocket/WsComposer.js';
import { WsTimelinePanel, type WsDirectionFilter } from './websocket/WsTimelinePanel.js';

interface WebSocketModalProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

const DIRECTION_FILTERS: readonly WsDirectionFilter[] = ['all', 'sent', 'received', 'system'];
const PAYLOAD_MODES: readonly WsPayloadMode[] = ['text', 'json'];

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

export function WebSocketModalContent({
  store,
  actions,
  sdk,
  ui,
  t,
}: WebSocketModalProps): React.ReactElement {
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
  const [payloadMode, setPayloadMode] = useState<WsPayloadMode>('json');
  const [messageInput, setMessageInput] = useState('{\n  "type": "ping"\n}');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [filter, setFilter] = useState<WsDirectionFilter>('all');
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
    const firstCol = store.collections[0];
    if (!firstCol) {
      if (saveCollectionId) setSaveCollectionId('');
      return;
    }
    if (!saveCollectionId || !store.collections.some((c) => c.id === saveCollectionId)) {
      setSaveCollectionId(firstCol.id);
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
        selectedSavedOption &&
        selectedSavedOption.collectionId === targetColId &&
        selectedSavedOption.session.name.trim() === saveName.trim()
          ? selectedSavedOption.session.id
          : undefined;

      const { collectionId: resolvedColId, session: saved } = await actions.saveWsSession(
        targetColId,
        {
          ...(existingId ? { id: existingId } : {}),
          name:
            saveName.trim() ||
            trimmedUrl.replace(/^wss?:\/\//iu, '').slice(0, 40) ||
            'WebSocket Session',
          url: trimmedUrl,
          protocols,
          headers: headers.filter((h) => h.key.trim()),
          heartbeat: { ...heartbeat },
          reconnect: { ...reconnect },
          samplePayload: messageInput,
        },
      );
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
      await actions.deleteWsSession(
        selectedSavedOption.collectionId,
        selectedSavedOption.session.id,
      );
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
    const mime =
      format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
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
      const nextFilter = DIRECTION_FILTERS[nextIdx];
      if (!nextFilter) return;
      e.preventDefault();
      setFilter(nextFilter);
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
      const nextMode = PAYLOAD_MODES[nextIdx];
      if (!nextMode) return;
      e.preventDefault();
      setPayloadMode(nextMode);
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

  const filterLabel = (dir: WsDirectionFilter): string => {
    if (dir === 'sent') return t('wsFilterSent');
    if (dir === 'received') return t('wsFilterReceived');
    if (dir === 'system') return t('wsFilterSystem');
    return t('wsFilterAll');
  };

  return (
    <div className="as-ws-shell">
      <WsSavedSessionsBar
        collections={store.collections}
        savedSessionOptions={savedSessionOptions}
        selectedSessionKey={selectedSessionKey}
        selectedSavedOption={selectedSavedOption}
        isActiveSocket={isActiveSocket}
        savingSession={savingSession}
        savePanelOpen={savePanelOpen}
        saveName={saveName}
        saveCollectionId={saveCollectionId}
        urlInput={urlInput}
        ui={ui}
        t={t}
        onLoadSession={handleLoadSession}
        onDeleteSelectedSession={() => void handleDeleteSelectedSession()}
        onToggleSavePanel={() => {
          setSavePanelOpen((v) => !v);
          if (!saveName.trim()) {
            setSaveName(
              selectedSavedOption?.session.name ||
                urlInput
                  .trim()
                  .replace(/^wss?:\/\//iu, '')
                  .slice(0, 32) ||
                '',
            );
          }
        }}
        onCloseSavePanel={() => setSavePanelOpen(false)}
        onChangeSaveName={setSaveName}
        onChangeSaveCollectionId={setSaveCollectionId}
        onSaveSession={() => void handleSaveSession()}
      />

      <WsConnectBar
        statusTone={statusTone}
        statusLabel={statusLabel}
        urlInput={urlInput}
        isActiveSocket={isActiveSocket}
        isReconnecting={isReconnecting}
        busy={busy}
        ui={ui}
        t={t}
        onChangeUrl={setUrlInput}
        onConnect={() => void handleConnect()}
        onDisconnect={() => void handleDisconnect()}
      />

      <WsConnectionOptionsPanel
        ws={ws}
        ui={ui}
        t={t}
        isActiveSocket={isActiveSocket}
        optionsOpen={optionsOpen}
        setOptionsOpen={setOptionsOpen}
        activeOptionsCount={activeOptionsCount}
        protocolsInput={protocolsInput}
        setProtocolsInput={setProtocolsInput}
        heartbeat={heartbeat}
        setHeartbeat={setHeartbeat}
        reconnect={reconnect}
        setReconnect={setReconnect}
        headers={headers}
        setHeaders={setHeaders}
      />

      {ws.lastError && (
        <div className="as-ws-error-banner" role="alert">
          <Info size={13} aria-hidden="true" />
          <span>{ws.lastError}</span>
        </div>
      )}

      <WsComposer
        payloadMode={payloadMode}
        messageInput={messageInput}
        jsonError={jsonError}
        isConnected={isConnected}
        ui={ui}
        t={t}
        onChangePayloadMode={(mode) => {
          setPayloadMode(mode);
          setJsonError(null);
        }}
        onPayloadModeKeyDown={handlePayloadModeKeyDown}
        onFormatJson={handleFormatJson}
        onChangeMessageInput={(val) => {
          setMessageInput(val);
          if (jsonError) setJsonError(null);
        }}
        onSend={() => void handleSend()}
      />

      <WsTimelinePanel
        totalCount={ws.messages.length}
        filteredMessages={filteredMessages}
        counts={counts}
        filter={filter}
        searchQuery={searchQuery}
        copiedId={copiedId}
        copiedAll={copiedAll}
        listEndRef={listEndRef}
        t={t}
        filterLabel={filterLabel}
        onSelectFilter={setFilter}
        onFilterKeyDown={handleFilterKeyDown}
        onChangeSearch={setSearchQuery}
        onClearFilters={() => {
          setFilter('all');
          setSearchQuery('');
        }}
        onCopyTranscript={handleCopyTranscript}
        onExportTranscript={handleExportTranscript}
        onClearLog={() => void actions.wsClear()}
        onCopyFrame={(payload, id) => void copyText(payload, id)}
      />
    </div>
  );
}
