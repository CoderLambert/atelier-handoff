/**
 * @file examples/plugins/notify-hub/src/worker/types.ts
 * @implementation Notify Hub Worker 类型定义、状态容器与常量。
 * @updated 2026-12-26
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';

export const PLUGIN_ID = 'community.notify-hub';
export const MAX_HISTORY = 100;
export const DELIVERY_TIMEOUT_MS = 4000;
export const VALID_PROVIDERS = new Set(['slack', 'discord', 'feishu', 'dingtalk', 'custom']);
export const FAILED_STATUSES = new Set([
  'failed',
  'error',
  'errored',
  'timeout',
  'timed_out',
  'aborted',
]);

export type NotifyProvider = 'slack' | 'discord' | 'feishu' | 'dingtalk' | 'custom';

export interface ChannelConfig {
  id: string;
  provider: NotifyProvider;
  label: string;
  enabled: boolean;
  maskedUrl: string;
  hasToken: boolean;
}

export interface SafeChannelSnapshot extends ChannelConfig {
  configured: boolean;
}

export interface DeliveryRecord {
  id: string;
  timestamp: string;
  channelId: string;
  channelLabel: string;
  provider: NotifyProvider;
  trigger: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  summary: string;
  error: string | null;
}

export interface NotifyEvent {
  trigger: string;
  status: string;
  runId: unknown;
  sessionId: unknown;
  projectId: unknown;
  reason: string | null;
  error: string | null;
  summary: string;
  timestamp: string;
}

export const bridge = createWorkerHostBridge({ idPrefix: 'nh-hc', timeoutMs: 15_000 });

export const configState: {
  enabled: boolean;
  onlyOnError: boolean;
  channels: ChannelConfig[];
} = {
  enabled: true,
  onlyOnError: false,
  channels: [],
};

let deliveryHistory: DeliveryRecord[] = [];

export function getDeliveryHistory(): DeliveryRecord[] {
  return deliveryHistory;
}

export function setDeliveryHistory(next: DeliveryRecord[]): void {
  deliveryHistory = next;
}
