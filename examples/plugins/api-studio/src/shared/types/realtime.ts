/**
 * @file 定义 API Studio WebSocket 与 SSE 实时流会话及事件类型。
 * @implementation 包含 WS 连接状态、心跳与重连配置、消息帧记录，以及 SSE 流统计增量与事件载荷结构。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { HttpMethod, KeyValueRow } from './base.js';

export type WsConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type WsHeartbeatMode = 'ping' | 'payload';

export interface WsHeartbeatConfig {
  enabled: boolean;
  intervalMs: number;
  mode: WsHeartbeatMode;
  payload?: string;
}

export interface WsReconnectConfig {
  enabled: boolean;
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
}

export interface WsSavedSession {
  id: string;
  name: string;
  url: string;
  protocols: string[];
  headers: KeyValueRow[];
  heartbeat?: WsHeartbeatConfig;
  reconnect?: WsReconnectConfig;
  samplePayload?: string;
  updatedAt: string;
}

export interface WsFrameRecord {
  id: string;
  direction: 'sent' | 'received' | 'system';
  payload: string;
  sizeBytes: number;
  truncated?: boolean;
  timestamp: string;
}

export interface WsSessionState {
  status: WsConnectionStatus;
  url: string;
  redactedUrl: string;
  protocol?: string;
  connectedAt?: string;
  lastError?: string;
  heartbeat?: WsHeartbeatConfig;
  reconnect?: WsReconnectConfig;
  reconnectAttempt?: number;
  nextReconnectAt?: string;
  pingsSent?: number;
  pongsReceived?: number;
  lastRttMs?: number;
  messages: WsFrameRecord[];
}

export type WsEventPayload =
  | { type: 'state'; state: WsSessionState }
  | { type: 'frame'; frame: WsFrameRecord };

export type SseConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'streaming'
  | 'completed'
  | 'stopped'
  | 'error';

export interface SseEventRecord {
  id: string;
  seq: number;
  event: string;
  eventId?: string;
  retryMs?: number;
  data: string;
  sizeBytes: number;
  truncated?: boolean;
  timestamp: string;
  elapsedMs: number;
  llmDelta?: string;
  llmReasoningDelta?: string;
}

export interface SseSessionState {
  status: SseConnectionStatus;
  method: HttpMethod;
  url: string;
  redactedUrl: string;
  httpStatus?: number;
  statusText?: string;
  responseHeaders?: Record<string, string>;
  startedAt?: string;
  completedAt?: string;
  ttftMs?: number;
  durationMs?: number;
  totalBytes: number;
  eventCount: number;
  droppedEvents: number;
  aggregatedText: string;
  aggregatedReasoning: string;
  aggregatedTruncated?: boolean;
  lastError?: string;
  events: SseEventRecord[];
}

export interface SseStreamStatsDelta {
  ttftMs?: number;
  durationMs: number;
  totalBytes: number;
  eventCount: number;
  droppedEvents: number;
  aggregatedTruncated?: boolean;
}

export type SseEventPayload =
  | { type: 'state'; state: SseSessionState }
  | { type: 'event'; event: SseEventRecord; stats: SseStreamStatsDelta };
