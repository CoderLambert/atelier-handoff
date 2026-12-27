/**
 * @file examples/plugins/notify-hub/src/worker/providers.ts
 * @implementation Notify Hub 各通知渠道（Slack/Discord/飞书/钉钉/自定义）请求体格式化。
 * @updated 2026-12-26
 */

import { createHmac } from 'node:crypto';
import {
  FAILED_STATUSES,
  PLUGIN_ID,
  type ChannelConfig,
  type NotifyEvent,
  type NotifyProvider,
} from './types';

export function isFailedStatus(status: unknown, errorText: unknown): boolean {
  if (typeof errorText === 'string' && errorText.trim().length > 0) return true;
  return FAILED_STATUSES.has(
    String(status || '')
      .trim()
      .toLowerCase(),
  );
}

export function buildRunSummary(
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

export function formatProviderRequest(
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
