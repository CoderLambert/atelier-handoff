/**
 * @file 提供 WebSocket 会话脱敏保存与对话记录 Markdown / JSON 导出纯函数。
 * @implementation 保留 URL 模板占位符同时打码字面量凭据与载荷中的敏感键值。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../redaction.js';
import {
  REDACTED_VALUE,
  type WsFrameRecord,
  type WsSavedSession,
  type WsSessionState,
} from '../types.js';
import {
  isTemplatePlaceholder,
  pushSecretIfLiteral,
  redactJsonValue,
  redactQueryLikePairs,
  safeJsonStringify,
  slugifyDownloadName,
} from './redaction.js';

function extractLiteralUrlSecrets(rawUrl: string): string[] {
  const out: string[] = [];
  const trimmed = rawUrl.trim();
  if (!trimmed) return out;
  const userinfoMatch = trimmed.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+:([^@\/\s]+)@/u);
  if (userinfoMatch?.[1]) {
    let pw = userinfoMatch[1];
    try {
      pw = decodeURIComponent(pw);
    } catch {
      /* keep raw */
    }
    pushSecretIfLiteral(out, pw);
  }
  const collectPairs = (segment: string) => {
    for (const pair of segment.split('&')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) continue;
      let k = pair.slice(0, eqIdx);
      let v = pair.slice(eqIdx + 1);
      try {
        k = decodeURIComponent(k);
      } catch {
        /* keep raw */
      }
      try {
        v = decodeURIComponent(v);
      } catch {
        /* keep raw */
      }
      if (isSensitiveQueryKey(k) || isSensitiveHeaderName(k)) {
        pushSecretIfLiteral(out, v);
      }
    }
  };
  const hashIdx = trimmed.indexOf('#');
  const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  if (hashIdx >= 0) collectPairs(trimmed.slice(hashIdx + 1));
  const qIdx = beforeHash.indexOf('?');
  if (qIdx >= 0) collectPairs(beforeHash.slice(qIdx + 1));
  return out;
}

function redactWsUrlPreserveTemplates(
  rawUrl: string,
  extraSecrets: readonly string[] = [],
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let clean = redactUrl(trimmed, extraSecrets).replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  clean = clean.replace(
    /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u,
    `$1:${REDACTED_VALUE}@`,
  );
  const hashIdx = clean.indexOf('#');
  let hashPart = '';
  if (hashIdx >= 0) {
    hashPart = `#${redactQueryLikePairs(clean.slice(hashIdx + 1))}`;
    clean = clean.slice(0, hashIdx);
  }
  const qIdx = clean.indexOf('?');
  if (qIdx >= 0) {
    const base = clean.slice(0, qIdx);
    const query = clean.slice(qIdx + 1);
    clean = `${base}?${redactQueryLikePairs(query)}`;
  }
  return `${clean}${hashPart}`;
}

export function redactWsPayloadText(raw: string, secrets: readonly string[] = []): string {
  let clean = redactSecretsInString(raw, secrets);
  clean = clean.replace(
    /\b(Bearer|Basic)\s+(?!\{\{[^{}]+\}\})[A-Za-z0-9._~+/=-]{3,}/giu,
    `$1 ${REDACTED_VALUE}`,
  );
  try {
    const parsed = JSON.parse(clean) as unknown;
    return JSON.stringify(redactJsonValue(parsed), null, 2);
  } catch {
    clean = clean.replace(
      /(^|[?&#\s])([a-zA-Z0-9_-]+)=([^&#\s]+)/gu,
      (full, prefix: string, key: string, val: string) => {
        if (
          (isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) &&
          !isTemplatePlaceholder(val)
        ) {
          return `${prefix}${key}=${REDACTED_VALUE}`;
        }
        return full;
      },
    );
    clean = clean.replace(
      /"([a-zA-Z0-9_-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
      (full, key: string, sep: string, val: string) => {
        if (
          (isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) &&
          !isTemplatePlaceholder(val)
        ) {
          return `"${key}"${sep}"${REDACTED_VALUE}"`;
        }
        return full;
      },
    );
    return clean;
  }
}

export function sanitizeWsSessionForSave(session: WsSavedSession): WsSavedSession {
  const literalSecrets: string[] = extractLiteralUrlSecrets(session.url || '');
  for (const row of session.headers ?? []) {
    if (isSensitiveHeaderName(row.key)) {
      pushSecretIfLiteral(literalSecrets, row.value);
    }
  }
  const safeHeaders = (session.headers ?? []).map((row) => {
    if (isSensitiveHeaderName(row.key)) {
      const trimmed = row.value.trim();
      if (!trimmed) return { ...row };
      // Preserve {{var}} or Bearer {{var}} templates; scrub literal secrets
      const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, '').trim();
      if (isTemplatePlaceholder(trimmed) || isTemplatePlaceholder(stripped)) {
        return { ...row };
      }
      return { ...row, value: REDACTED_VALUE };
    }
    return { ...row };
  });

  const safeUrl = redactWsUrlPreserveTemplates(session.url || '', literalSecrets);
  const safeHeartbeat = session.heartbeat
    ? {
        ...session.heartbeat,
        ...(typeof session.heartbeat.payload === 'string' && session.heartbeat.payload.trim()
          ? { payload: redactWsPayloadText(session.heartbeat.payload, literalSecrets) }
          : {}),
      }
    : undefined;
  const safeSamplePayload =
    typeof session.samplePayload === 'string' && session.samplePayload.trim()
      ? redactWsPayloadText(session.samplePayload, literalSecrets)
      : session.samplePayload;

  return {
    ...session,
    name: session.name.trim() || 'WebSocket Session',
    url: safeUrl,
    protocols: (session.protocols ?? []).map((p) => p.trim()).filter(Boolean),
    headers: safeHeaders,
    ...(safeHeartbeat ? { heartbeat: safeHeartbeat } : {}),
    ...(session.reconnect ? { reconnect: { ...session.reconnect } } : {}),
    ...(safeSamplePayload !== undefined ? { samplePayload: safeSamplePayload } : {}),
  };
}

function escapeMarkdownFence(text: string): string {
  return text.replace(/```/gu, '\\`\\`\\`');
}

export function exportWsTranscriptAsMarkdown(
  ws: WsSessionState,
  frames: readonly WsFrameRecord[] = ws.messages,
): string {
  const safeUrl = redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || '');
  const lines: string[] = [
    '# WebSocket Transcript',
    '',
    `- **URL**: \`${safeUrl || '—'}\``,
    `- **Status**: ${ws.status}`,
  ];
  if (ws.protocol) {
    lines.push(`- **Subprotocol**: \`${ws.protocol}\``);
  }
  if (ws.connectedAt) {
    lines.push(`- **Connected At**: ${ws.connectedAt}`);
  }
  if (ws.heartbeat?.enabled) {
    const rttPart = typeof ws.lastRttMs === 'number' ? `, Last RTT: ${ws.lastRttMs} ms` : '';
    lines.push(
      `- **Heartbeat**: ${ws.heartbeat.mode} every ${ws.heartbeat.intervalMs} ms (Sent: ${ws.pingsSent ?? 0}, Pong: ${ws.pongsReceived ?? 0}${rttPart})`,
    );
  }
  lines.push(`- **Exported Frames**: ${frames.length}`, '');

  if (frames.length === 0) {
    lines.push('_No frames captured._', '');
    return `${lines.join('\n').trimEnd()}\n`;
  }

  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i];
    if (!f) continue;
    const safePayload = redactWsPayloadText(f.payload);
    const trimmed = safePayload.trim();
    const lang = trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'text';
    lines.push(
      `### ${i + 1}. [${f.direction.toUpperCase()}] ${f.timestamp} (${f.sizeBytes} B)${f.truncated ? ' [truncated]' : ''}`,
      '',
      `\`\`\`${lang}`,
      escapeMarkdownFence(safePayload),
      '```',
      '',
    );
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function exportWsTranscriptAsJson(
  ws: WsSessionState,
  frames: readonly WsFrameRecord[] = ws.messages,
): string {
  const hbMeta = ws.heartbeat
    ? (() => {
        const { payload: _omit, ...rest } = ws.heartbeat;
        return rest;
      })()
    : undefined;
  const doc = {
    exportedAt: new Date().toISOString(),
    url: redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || ''),
    status: ws.status,
    ...(ws.protocol ? { protocol: ws.protocol } : {}),
    ...(ws.connectedAt ? { connectedAt: ws.connectedAt } : {}),
    ...(hbMeta ? { heartbeat: hbMeta } : {}),
    ...(typeof ws.pingsSent === 'number' ? { pingsSent: ws.pingsSent } : {}),
    ...(typeof ws.pongsReceived === 'number' ? { pongsReceived: ws.pongsReceived } : {}),
    ...(typeof ws.lastRttMs === 'number' ? { lastRttMs: ws.lastRttMs } : {}),
    frameCount: frames.length,
    frames: frames.map((f) => ({
      id: f.id,
      direction: f.direction,
      timestamp: f.timestamp,
      sizeBytes: f.sizeBytes,
      ...(f.truncated ? { truncated: true } : {}),
      payload: redactWsPayloadText(f.payload),
    })),
  };
  return `${safeJsonStringify(doc)}\n`;
}

export function buildWsTranscriptFilename(url: string, format: 'markdown' | 'json'): string {
  let label = 'websocket';
  try {
    const parsed = new URL(url);
    const hostPath = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    label = hostPath || 'websocket';
  } catch {
    label = url.replace(/^[a-zA-Z]+:\/\//u, '').split(/[?#]/u)[0] || 'websocket';
  }
  const slug = slugifyDownloadName(label, 'websocket');
  return format === 'markdown' ? `${slug}-ws-transcript.md` : `${slug}-ws-transcript.json`;
}
