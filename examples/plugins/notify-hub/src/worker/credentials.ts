/**
 * @file examples/plugins/notify-hub/src/worker/credentials.ts
 * @implementation Notify Hub 渠道元数据归一化、Webhook URL 校验与凭据快照构建。
 * @updated 2026-12-26
 */

import { randomUUID } from 'node:crypto';
import { validateRequestUrlSafety } from '@atelier/plugin-sdk/worker';
import {
  bridge,
  configState,
  PLUGIN_ID,
  VALID_PROVIDERS,
  type ChannelConfig,
  type NotifyProvider,
  type SafeChannelSnapshot,
} from './types';

export function urlCredentialKey(channelId: string): string {
  return `channel:${channelId}:url`;
}

export function tokenCredentialKey(channelId: string): string {
  return `channel:${channelId}:token`;
}

export function normalizeProvider(raw: unknown): NotifyProvider {
  const value = String(raw || '')
    .trim()
    .toLowerCase();
  return VALID_PROVIDERS.has(value) ? (value as NotifyProvider) : 'custom';
}

export function normalizeChannelId(raw: unknown): string {
  const value = String(raw || '').trim();
  if (/^[a-zA-Z0-9._-]{2,64}$/u.test(value)) return value;
  return `ch-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

export function validateWebhookUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Webhook URL is required.');
  }
  const safety = validateRequestUrlSafety(trimmed, {
    blockCloudMetadata: true,
    allowedProtocols: ['https:', 'http:'],
  });
  if (!safety.allowed || !safety.parsed) {
    throw new Error(safety.reason || 'Invalid webhook URL.');
  }
  return safety.parsed.toString();
}

export function maskWebhookUrl(rawUrl: unknown): string {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const segments = parsed.pathname.split('/').filter(Boolean);
    const prefix = segments.length > 0 ? `/${segments[0]}/` : '/';
    return `${parsed.protocol}//${parsed.host}${prefix}•••`;
  } catch {
    return 'https://•••';
  }
}

export function redactSecretsFromText(text: unknown, secrets: readonly string[]): string {
  let clean = String(text || '');
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      clean = clean.split(secret).join('•••');
    }
  }
  return clean.slice(0, 300);
}

export function normalizeChannelMetadata(entry: unknown): ChannelConfig | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const rec = entry as Record<string, unknown>;
  const id =
    typeof rec.id === 'string' && /^[a-zA-Z0-9._-]{2,64}$/u.test(rec.id.trim())
      ? rec.id.trim()
      : null;
  if (!id) return null;
  const provider = normalizeProvider(rec.provider);
  const label =
    String(rec.label || '')
      .trim()
      .slice(0, 64) || `${provider.toUpperCase()} channel`;
  const enabled = rec.enabled !== false;
  const maskedUrl =
    typeof rec.maskedUrl === 'string' && rec.maskedUrl.trim()
      ? rec.maskedUrl.trim().slice(0, 160)
      : '';
  const hasToken = Boolean(rec.hasToken);
  return { id, provider, label, enabled, maskedUrl, hasToken };
}

export async function listCredentialKeySet(): Promise<Set<string>> {
  try {
    const keys = await bridge.hostCall<unknown>('credentials', 'listKeys', {});
    return new Set(
      Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

export async function buildSafeConfigSnapshot(): Promise<{
  enabled: boolean;
  onlyOnError: boolean;
  channels: SafeChannelSnapshot[];
}> {
  const keySet = await listCredentialKeySet();
  const channels: SafeChannelSnapshot[] = [];

  for (const ch of configState.channels) {
    const urlKey = urlCredentialKey(ch.id);
    const tokKey = tokenCredentialKey(ch.id);
    const configured = keySet.has(urlKey);
    const hasToken = keySet.has(tokKey);
    let maskedUrl = ch.maskedUrl;

    if (configured && !maskedUrl) {
      try {
        const storedUrl = await bridge.hostCall<unknown>('credentials', 'get', { key: urlKey });
        if (typeof storedUrl === 'string' && storedUrl) {
          maskedUrl = maskWebhookUrl(storedUrl);
          ch.maskedUrl = maskedUrl;
        }
      } catch {
        /* Keep empty masked preview if vault lookup fails transiently. */
      }
    }

    channels.push({
      id: ch.id,
      provider: ch.provider,
      label: ch.label,
      enabled: ch.enabled,
      maskedUrl: configured ? maskedUrl || 'https://•••' : '',
      hasToken,
      configured,
    });
  }

  return {
    enabled: configState.enabled,
    onlyOnError: configState.onlyOnError,
    channels,
  };
}
