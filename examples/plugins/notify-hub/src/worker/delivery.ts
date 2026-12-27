/**
 * @file examples/plugins/notify-hub/src/worker/delivery.ts
 * @implementation Notify Hub Webhook 投递执行与投递历史队列管理。
 * @updated 2026-12-26
 */

import {
  redactSecretsFromText,
  tokenCredentialKey,
  urlCredentialKey,
  validateWebhookUrl,
} from './credentials';
import { formatProviderRequest } from './providers';
import { randomUUID } from 'node:crypto';
import { safeWebhookPost } from './safe-webhook-fetch';
import {
  bridge,
  configState,
  DELIVERY_TIMEOUT_MS,
  getDeliveryHistory,
  setDeliveryHistory,
  MAX_HISTORY,
  type ChannelConfig,
  type DeliveryRecord,
  type NotifyEvent,
} from './types';

export function pushHistory(record: DeliveryRecord): void {
  getDeliveryHistory().unshift(record);
  if (getDeliveryHistory().length > MAX_HISTORY) {
    setDeliveryHistory(getDeliveryHistory().slice(0, MAX_HISTORY));
  }
}

export async function deliverToChannel(
  channel: ChannelConfig,
  event: NotifyEvent,
): Promise<DeliveryRecord> {
  const start = Date.now();
  const timestamp = event.timestamp || new Date().toISOString();
  const rawUrl = await bridge.hostCall<unknown>('credentials', 'get', {
    key: urlCredentialKey(channel.id),
  });
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    const record: DeliveryRecord = {
      id: `dlv-${randomUUID().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - start,
      summary: event.summary,
      error: 'Webhook credential not found in host vault.',
    };
    pushHistory(record);
    return record;
  }

  const rawToken = await bridge.hostCall<unknown>('credentials', 'get', {
    key: tokenCredentialKey(channel.id),
  });
  const token = typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : '';

  let req: { url: string; headers: Record<string, string>; body: Record<string, unknown> };
  try {
    const validUrl = validateWebhookUrl(rawUrl);
    req = formatProviderRequest(channel.provider, validUrl, token, { ...event, timestamp });
  } catch (err) {
    const record: DeliveryRecord = {
      id: `dlv-${randomUUID().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - start,
      summary: event.summary,
      error: redactSecretsFromText(err instanceof Error ? err.message : err, [rawUrl, token]),
    };
    pushHistory(record);
    return record;
  }

  try {
    const response = await safeWebhookPost({
      url: req.url,
      headers: req.headers,
      body: JSON.stringify(req.body),
      timeoutMs: DELIVERY_TIMEOUT_MS,
    });
    const latencyMs = Date.now() - start;
    let errorDetail: string | null = null;
    if (!response.ok) {
      const snippet = response.bodyText.trim().slice(0, 140);
      errorDetail = snippet
        ? `HTTP ${response.status}: ${redactSecretsFromText(snippet, [rawUrl, req.url, token])}`
        : `HTTP ${response.status} ${response.statusText || ''}`.trim();
    }

    const record: DeliveryRecord = {
      id: `dlv-${randomUUID().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: response.ok,
      statusCode: response.status,
      latencyMs,
      summary: event.summary,
      error: errorDetail,
    };
    pushHistory(record);
    return record;
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errName = err instanceof Error ? err.name : '';
    const isTimeout = errName === 'TimeoutError' || errName === 'AbortError';
    const message = isTimeout
      ? `Request timed out after ${DELIVERY_TIMEOUT_MS}ms`
      : redactSecretsFromText(err instanceof Error ? err.message : err, [rawUrl, req.url, token]);
    const record: DeliveryRecord = {
      id: `dlv-${randomUUID().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs,
      summary: event.summary,
      error: message,
    };
    pushHistory(record);
    return record;
  }
}

export async function deliverToChannels(
  channels: readonly ChannelConfig[],
  event: NotifyEvent,
): Promise<{ delivered: number; failed: number; results: DeliveryRecord[] }> {
  const settled = await Promise.allSettled(channels.map((ch) => deliverToChannel(ch, event)));
  const results: DeliveryRecord[] = [];
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      results.push(outcome.value);
    }
  }
  const delivered = results.filter((r) => r.ok).length;
  const failed = results.length - delivered;
  return { delivered, failed, results };
}
