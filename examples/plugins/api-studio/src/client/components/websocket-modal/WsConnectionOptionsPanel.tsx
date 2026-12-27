/**
 * @file 渲染 WebSocket 调试弹窗的可折叠连接选项面板与实时遥测条。
 * @implementation 包含 Subprotocols、心跳 Ping/Payload 配置、指数退避自动重连配置与自定义握手请求头编辑器。
 * @updated 2026-12-26T20:05:00-08:00
 */
import React from 'react';
import { Activity, ChevronDown, ChevronRight, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type {
  KeyValueRow,
  WsHeartbeatConfig,
  WsHeartbeatMode,
  WsReconnectConfig,
  WsSessionState,
} from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { makeHeaderRow, parsePositiveInt } from './ws-format.js';

export interface WsConnectionOptionsPanelProps {
  ws: WsSessionState;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  isActiveSocket: boolean;
  optionsOpen: boolean;
  setOptionsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  activeOptionsCount: number;
  protocolsInput: string;
  setProtocolsInput: React.Dispatch<React.SetStateAction<string>>;
  heartbeat: WsHeartbeatConfig;
  setHeartbeat: React.Dispatch<React.SetStateAction<WsHeartbeatConfig>>;
  reconnect: WsReconnectConfig;
  setReconnect: React.Dispatch<React.SetStateAction<WsReconnectConfig>>;
  headers: KeyValueRow[];
  setHeaders: React.Dispatch<React.SetStateAction<KeyValueRow[]>>;
}

export function WsConnectionOptionsPanel({
  ws,
  ui,
  t,
  isActiveSocket,
  optionsOpen,
  setOptionsOpen,
  activeOptionsCount,
  protocolsInput,
  setProtocolsInput,
  heartbeat,
  setHeartbeat,
  reconnect,
  setReconnect,
  headers,
  setHeaders,
}: WsConnectionOptionsPanelProps): React.ReactElement {
  const { Input } = ui;
  return (
    <>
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
          {activeOptionsCount > 0 && <span className="as-ws-count-chip">{activeOptionsCount}</span>}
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
                  onChange={(e) => setHeartbeat((prev) => ({ ...prev, enabled: e.target.checked }))}
                />
                <span>{t('wsHeartbeatEnable')}</span>
              </label>

              {heartbeat.enabled && (
                <div className="as-ws-policy-controls">
                  <StudioSelect
                    size="xs"
                    ariaLabel={t('wsHeartbeatModeLabel')}
                    value={heartbeat.mode}
                    disabled={isActiveSocket}
                    options={[
                      { value: 'ping', label: t('wsHeartbeatModePing') },
                      { value: 'payload', label: t('wsHeartbeatModePayload') },
                    ]}
                    onChange={(val) =>
                      setHeartbeat((prev) => ({
                        ...prev,
                        mode: (val === 'payload' ? 'payload' : 'ping') as WsHeartbeatMode,
                      }))
                    }
                  />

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
                onChange={(e) => setHeartbeat((prev) => ({ ...prev, payload: e.target.value }))}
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
                  onChange={(e) => setReconnect((prev) => ({ ...prev, enabled: e.target.checked }))}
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
    </>
  );
}
