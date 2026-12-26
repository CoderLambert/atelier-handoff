/**
 * @file Notify Hub — Tier 2 Extension Host Worker 主入口。
 * @implementation 复用 @atelier/plugin-sdk/worker 宿主通信与 SSRF 校验底座，将 Webhook URL 与签名令牌隔离于宿主 AES-256-GCM 凭据库，支持 Slack/Discord/飞书/钉钉/自定义 Webhook 投递及 onRunCompleted Hook。
 * @updated 2026-12-26T03:48:00-06:00
 */
import { createHmac, randomUUID } from 'node:crypto';
import {
  createWorkerHostBridge,
  validateRequestUrlSafety,
  type HostCallResultMessage,
} from '@atelier/plugin-sdk/worker';

const PLUGIN_ID = 'community.notify-hub';
const MAX_HISTORY = 100;
const DELIVERY_TIMEOUT_MS = 4000;
const VALID_PROVIDERS = new Set(['slack', 'discord', 'feishu', 'dingtalk', 'custom']);
const FAILED_STATUSES = new Set(['failed', 'error', 'errored', 'timeout', 'timed_out', 'aborted']);

type NotifyProvider = 'slack' | 'discord' | 'feishu' | 'dingtalk' | 'custom';

interface ChannelConfig {
  id: string;
  provider: NotifyProvider;
  label: string;
  enabled: boolean;
  maskedUrl: string;
  hasToken: boolean;
}

interface SafeChannelSnapshot extends ChannelConfig {
  configured: boolean;
}

interface DeliveryRecord {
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

interface NotifyEvent {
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

const bridge = createWorkerHostBridge({ idPrefix: 'nh-hc', timeoutMs: 15_000 });

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

const configState: {
  enabled: boolean;
  onlyOnError: boolean;
  channels: ChannelConfig[];
} = {
  enabled: true,
  onlyOnError: false,
  channels: [],
};

let deliveryHistory: DeliveryRecord[] = [];

function urlCredentialKey(channelId: string): string {
  return `channel:${channelId}:url`;
}

function tokenCredentialKey(channelId: string): string {
  return `channel:${channelId}:token`;
}

function normalizeProvider(raw: unknown): NotifyProvider {
  const value = String(raw || '')
    .trim()
    .toLowerCase();
  return VALID_PROVIDERS.has(value) ? (value as NotifyProvider) : 'custom';
}

function normalizeChannelId(raw: unknown): string {
  const value = String(raw || '').trim();
  if (/^[a-zA-Z0-9._-]{2,64}$/u.test(value)) return value;
  return `ch-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

function validateWebhookUrl(rawUrl: unknown): string {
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

function maskWebhookUrl(rawUrl: unknown): string {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const segments = parsed.pathname.split('/').filter(Boolean);
    const prefix = segments.length > 0 ? `/${segments[0]}/` : '/';
    return `${parsed.protocol}//${parsed.host}${prefix}•••`;
  } catch {
    return 'https://•••';
  }
}

function redactSecretsFromText(text: unknown, secrets: readonly string[]): string {
  let clean = String(text || '');
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      clean = clean.split(secret).join('•••');
    }
  }
  return clean.slice(0, 300);
}

function normalizeChannelMetadata(entry: unknown): ChannelConfig | null {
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

async function listCredentialKeySet(): Promise<Set<string>> {
  try {
    const keys = await bridge.hostCall<unknown>('credentials', 'listKeys', {});
    return new Set(
      Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

async function buildSafeConfigSnapshot(): Promise<{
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

function isFailedStatus(status: unknown, errorText: unknown): boolean {
  if (typeof errorText === 'string' && errorText.trim().length > 0) return true;
  return FAILED_STATUSES.has(
    String(status || '')
      .trim()
      .toLowerCase(),
  );
}

function buildRunSummary(
  event: Pick<NotifyEvent, 'status' | 'runId' | 'error' | 'reason' | 'trigger'>,
): string {
  const status = String(event.status || 'completed');
  const runId = event.runId ? String(event.runId).slice(0, 16) : 'unknown';
  const detail = String(event.error || event.reason || '').trim();
  if (event.trigger === 'test') {
    return detail || 'Test notification from Atelier Notify Hub.';
  }
  const base = `Run ${runId} finished with status "${status}"`;
  return detail ? `${base}: ${detail.slice(0, 180)}` : base;
}

function formatProviderRequest(
  provider: NotifyProvider,
  rawUrl: string,
  token: string,
  event: NotifyEvent,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const isError = isFailedStatus(event.status, event.error);
  const title =
    event.trigger === 'test'
      ? 'Atelier Notify Hub — Test Notification'
      : isError
        ? `Atelier Run Failed (${event.status || 'error'})`
        : `Atelier Run Completed (${event.status || 'completed'})`;
  const summary = event.summary || buildRunSummary(event);
  const metaLines = [
    event.runId ? `Run ID: ${String(event.runId)}` : null,
    event.status ? `Status: ${event.status}` : null,
    event.reason ? `Reason: ${event.reason}` : null,
    event.error ? `Error: ${event.error}` : null,
    `Time: ${event.timestamp}`,
  ].filter((line): line is string => Boolean(line));

  let targetUrl = rawUrl;
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'user-agent': 'Atelier-Notify-Hub/1.0',
  };

  if (provider === 'slack') {
    if (token) headers.authorization = `Bearer ${token}`;
    return {
      url: targetUrl,
      headers,
      body: {
        text: `${title} — ${summary}`,
        blocks: [
          {
            type: 'header',
            text: { type: 'plain_text', text: title.slice(0, 150) },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*${summary}*\n${metaLines.map((l) => `• ${l}`).join('\n')}`,
            },
          },
        ],
      },
    };
  }

  if (provider === 'discord') {
    if (token) headers.authorization = `Bearer ${token}`;
    return {
      url: targetUrl,
      headers,
      body: {
        content: `**${title}**`,
        embeds: [
          {
            title: title.slice(0, 256),
            description: summary.slice(0, 2048),
            color: event.trigger === 'test' ? 0x2f6f4e : isError ? 0xdc2626 : 0x16a34a,
            fields: [
              ...(event.runId
                ? [
                    {
                      name: 'Run ID',
                      value: `\`${String(event.runId).slice(0, 64)}\``,
                      inline: true,
                    },
                  ]
                : []),
              { name: 'Status', value: String(event.status || 'completed'), inline: true },
              ...(event.error
                ? [{ name: 'Error', value: String(event.error).slice(0, 512), inline: false }]
                : event.reason
                  ? [{ name: 'Reason', value: String(event.reason).slice(0, 512), inline: false }]
                  : []),
            ],
            timestamp: event.timestamp,
          },
        ],
      },
    };
  }

  if (provider === 'feishu') {
    const body: Record<string, unknown> = {
      msg_type: 'interactive',
      card: {
        header: {
          title: { tag: 'plain_text', content: title.slice(0, 120) },
          template: event.trigger === 'test' ? 'blue' : isError ? 'red' : 'green',
        },
        elements: [
          {
            tag: 'markdown',
            content: `**${summary}**\n\n${metaLines.map((l) => `- ${l}`).join('\n')}`,
          },
        ],
      },
    };
    if (token) {
      const ts = String(Math.floor(Date.now() / 1000));
      const sign = createHmac('sha256', `${ts}\n${token}`).digest('base64');
      body.timestamp = ts;
      body.sign = sign;
    }
    return { url: targetUrl, headers, body };
  }

  if (provider === 'dingtalk') {
    if (token) {
      if (token.startsWith('SEC')) {
        const ts = String(Date.now());
        const sign = encodeURIComponent(
          createHmac('sha256', token).update(`${ts}\n${token}`).digest('base64'),
        );
        const parsed = new URL(targetUrl);
        parsed.searchParams.set('timestamp', ts);
        parsed.searchParams.set('sign', sign);
        targetUrl = parsed.toString();
      } else {
        headers.authorization = `Bearer ${token}`;
      }
    }
    return {
      url: targetUrl,
      headers,
      body: {
        msgtype: 'markdown',
        markdown: {
          title: title.slice(0, 120),
          text: `### ${title}\n\n${summary}\n\n${metaLines.map((l) => `- ${l}`).join('\n')}`,
        },
      },
    };
  }

  if (token) {
    headers.authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  }
  return {
    url: targetUrl,
    headers,
    body: {
      source: PLUGIN_ID,
      trigger: event.trigger,
      title,
      summary,
      status: event.status ?? null,
      runId: event.runId ?? null,
      sessionId: event.sessionId ?? null,
      projectId: event.projectId ?? null,
      reason: event.reason ?? null,
      error: event.error ?? null,
      timestamp: event.timestamp,
    },
  };
}

function pushHistory(record: DeliveryRecord): void {
  deliveryHistory.unshift(record);
  if (deliveryHistory.length > MAX_HISTORY) {
    deliveryHistory = deliveryHistory.slice(0, MAX_HISTORY);
  }
}

async function deliverToChannel(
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
    const response = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - start;
    let errorDetail: string | null = null;
    if (!response.ok) {
      let snippet = '';
      try {
        snippet = (await response.text()).trim().slice(0, 140);
      } catch {
        /* Ignore unreadable error body. */
      }
      errorDetail = snippet
        ? `HTTP ${response.status}: ${redactSecretsFromText(snippet, [rawUrl, token])}`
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
      : redactSecretsFromText(err instanceof Error ? err.message : err, [rawUrl, token]);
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

async function deliverToChannels(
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

async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        enabled: configState.enabled,
        channelCount: configState.channels.length,
        historyCount: deliveryHistory.length,
      };

    case 'config.get':
      return await buildSafeConfigSnapshot();

    case 'config.save': {
      if (typeof input.enabled === 'boolean') {
        configState.enabled = input.enabled;
      }
      if (typeof input.onlyOnError === 'boolean') {
        configState.onlyOnError = input.onlyOnError;
      }
      if (Array.isArray(input.channels)) {
        const deduped: ChannelConfig[] = [];
        const seen = new Set<string>();
        for (const item of input.channels) {
          const normalized = normalizeChannelMetadata(item);
          if (!normalized || seen.has(normalized.id)) continue;
          seen.add(normalized.id);
          deduped.push(normalized);
        }
        configState.channels = deduped.slice(0, 32);
      }
      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent('notify.updated', {
        reason: 'config.save',
        enabled: snapshot.enabled,
        onlyOnError: snapshot.onlyOnError,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: deliveryHistory.length,
      });
      return snapshot;
    }

    case 'credentials.setChannel': {
      const id = normalizeChannelId(input.id);
      const provider = normalizeProvider(input.provider);
      const label =
        String(input.label || '')
          .trim()
          .slice(0, 64) || `${provider.toUpperCase()} Webhook`;
      const enabled = input.enabled !== false;
      const validUrl = validateWebhookUrl(input.webhookUrl);
      const maskedUrl = maskWebhookUrl(validUrl);

      await bridge.hostCall('credentials', 'set', {
        key: urlCredentialKey(id),
        value: validUrl,
      });

      const hasExplicitToken = typeof input.token === 'string';
      let hasToken = false;
      if (hasExplicitToken) {
        const trimmedToken = (input.token as string).trim();
        if (trimmedToken) {
          await bridge.hostCall('credentials', 'set', {
            key: tokenCredentialKey(id),
            value: trimmedToken,
          });
          hasToken = true;
        } else {
          await bridge.hostCall('credentials', 'delete', { key: tokenCredentialKey(id) });
          hasToken = false;
        }
      } else {
        const existingKeys = await listCredentialKeySet();
        hasToken = existingKeys.has(tokenCredentialKey(id));
      }

      const nextChannel: ChannelConfig = { id, provider, label, enabled, maskedUrl, hasToken };
      const existingIdx = configState.channels.findIndex((c) => c.id === id);
      if (existingIdx >= 0) {
        configState.channels[existingIdx] = nextChannel;
      } else {
        configState.channels.push(nextChannel);
      }

      const snapshot = await buildSafeConfigSnapshot();
      const savedChannel = snapshot.channels.find((c) => c.id === id) || {
        ...nextChannel,
        configured: true,
      };
      bridge.emitEvent('notify.updated', {
        reason: 'credentials.setChannel',
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: deliveryHistory.length,
      });
      return { channel: savedChannel, config: snapshot };
    }

    case 'credentials.removeChannel': {
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) {
        throw new Error('Channel id is required.');
      }
      await bridge.hostCall('credentials', 'delete', { key: urlCredentialKey(id) });
      await bridge
        .hostCall('credentials', 'delete', { key: tokenCredentialKey(id) })
        .catch(() => false);
      configState.channels = configState.channels.filter((c) => c.id !== id);

      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent('notify.updated', {
        reason: 'credentials.removeChannel',
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: deliveryHistory.length,
      });
      return { removed: true, id, config: snapshot };
    }

    case 'notify.sendTest': {
      const targetId = typeof input.channelId === 'string' ? input.channelId.trim() : '';
      const customMsg = typeof input.message === 'string' ? input.message.trim() : '';
      const targets = targetId
        ? configState.channels.filter((c) => c.id === targetId)
        : configState.channels.filter((c) => c.enabled);

      if (targets.length === 0) {
        throw new Error(
          targetId ? `Channel "${targetId}" not found.` : 'No enabled webhook channels configured.',
        );
      }

      const event: NotifyEvent = {
        trigger: 'test',
        status: 'ok',
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || 'Manual test notification from Notify Hub',
        error: null,
        summary: customMsg || 'Test notification from Atelier Notify Hub.',
        timestamp: new Date().toISOString(),
      };

      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent('notify.updated', {
        reason: 'test',
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: deliveryHistory.length,
      });
      return outcome;
    }

    case 'history.list': {
      const limit = Math.max(1, Math.min(MAX_HISTORY, Number(input.limit) || 50));
      return {
        items: deliveryHistory.slice(0, limit),
        total: deliveryHistory.length,
      };
    }

    case 'history.clear': {
      deliveryHistory = [];
      bridge.emitEvent('notify.updated', {
        reason: 'history.clear',
        historyCount: 0,
      });
      return { cleared: true };
    }

    case 'commands.testNotify': {
      const customMsg = typeof input.args === 'string' ? input.args.trim() : '';
      const snapshot = await buildSafeConfigSnapshot();
      const targets = snapshot.channels.filter((c) => c.enabled && c.configured);

      if (targets.length === 0) {
        return {
          message: 'Notify Hub: no configured channels',
          detail:
            'Open Notify Hub from the status bar or command palette to add an encrypted webhook channel first.',
        };
      }

      const event: NotifyEvent = {
        trigger: 'test',
        status: 'ok',
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || 'Slash command /notify-test',
        error: null,
        summary: customMsg || 'Test notification triggered via /notify-test.',
        timestamp: new Date().toISOString(),
      };

      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent('notify.updated', {
        reason: 'command.testNotify',
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: deliveryHistory.length,
      });

      const detailLines = outcome.results.map((r) => {
        const code = r.statusCode !== null ? `HTTP ${r.statusCode}` : 'ERR';
        const suffix = r.error ? ` — ${r.error}` : '';
        return `[${r.ok ? 'OK' : 'FAIL'}] ${r.channelLabel} (${r.provider}) · ${code} · ${r.latencyMs}ms${suffix}`;
      });

      return {
        message: `Notify Hub test · ${outcome.delivered}/${outcome.results.length} delivered`,
        detail: detailLines.join('\n'),
      };
    }

    case 'hooks.onRunCompleted': {
      if (!configState.enabled) {
        return { delivered: 0, failed: 0, skipped: 'disabled' };
      }

      const status = String(input.status || 'completed');
      const reason =
        typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : null;
      const error =
        typeof input.error === 'string' && input.error.trim() ? input.error.trim() : null;
      const failedRun = isFailedStatus(status, error);

      if (configState.onlyOnError && !failedRun) {
        return { delivered: 0, failed: 0, skipped: 'only-on-error' };
      }

      const activeChannels = configState.channels.filter((c) => c.enabled);
      if (activeChannels.length === 0) {
        return { delivered: 0, failed: 0, skipped: 'no-channels' };
      }

      const event: NotifyEvent = {
        trigger: 'run-completed',
        status,
        runId: input.runId ?? null,
        sessionId: input.sessionId ?? null,
        projectId: input.projectId ?? null,
        reason,
        error,
        summary: '',
        timestamp: new Date().toISOString(),
      };
      event.summary = buildRunSummary(event);

      const outcome = await deliverToChannels(activeChannels, event);
      bridge.emitEvent('notify.updated', {
        reason: 'run-completed',
        runId: event.runId,
        status: event.status,
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: deliveryHistory.length,
      });
      return outcome;
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

process.on('message', async (rawMsg: unknown) => {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as Record<string, unknown>;

  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    bridge.handleHostResult(msg as unknown as HostCallResultMessage);
    return;
  }

  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: {
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
});
