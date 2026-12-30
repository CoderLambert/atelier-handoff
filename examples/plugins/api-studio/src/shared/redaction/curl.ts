/**
 * @file 提供 API Studio 脱敏 cURL 命令导出纯函数。
 * @implementation 覆盖 Authorization/APIKey/OAuth2 头以及 JSON、GraphQL、form-urlencoded、form-data、binary 请求体脱敏与 Shell 安全转义。
 * @updated 2026-12-29T23:25:00-08:00
 */
import { REDACTED_VALUE, type ApiEndpoint } from '../types.js';
import { buildRedactedGraphqlPayload } from '../graphql.js';
import { redactBodyContent } from './actual-request.js';
import {
  isSensitiveBodyKey,
  isSensitiveHeaderName,
  redactSecretsInString,
  redactUrl,
  shellQuote,
} from './core.js';

export function buildRedactedCurl(
  endpoint: Pick<ApiEndpoint, 'method' | 'url' | 'headers' | 'params' | 'auth' | 'body'>,
  resolvedUrl: string,
  secretValues: readonly string[] = [],
): string {
  const safeUrl = redactUrl(resolvedUrl || endpoint.url, secretValues);
  const parts: string[] = ['curl', '-X', endpoint.method, shellQuote(safeUrl)];

  const headerMap = new Map<string, string>();
  for (const h of endpoint.headers) {
    if (!h.enabled || !h.key.trim()) continue;
    headerMap.set(
      h.key.trim(),
      isSensitiveHeaderName(h.key) ? REDACTED_VALUE : redactSecretsInString(h.value, secretValues),
    );
  }

  if (endpoint.auth.type === 'bearer' && (endpoint.auth.token || endpoint.auth.hasStoredSecret)) {
    headerMap.set('Authorization', REDACTED_VALUE);
  } else if (
    endpoint.auth.type === 'basic' &&
    (endpoint.auth.username || endpoint.auth.password || endpoint.auth.hasStoredSecret)
  ) {
    headerMap.set('Authorization', REDACTED_VALUE);
  } else if (
    endpoint.auth.type === 'apikey' &&
    endpoint.auth.in === 'header' &&
    endpoint.auth.key
  ) {
    headerMap.set(endpoint.auth.key, REDACTED_VALUE);
  } else if (
    endpoint.auth.type === 'oauth2' &&
    (endpoint.auth.hasAccessToken || endpoint.auth.clientId)
  ) {
    headerMap.set('Authorization', REDACTED_VALUE);
  }

  for (const [key, val] of headerMap.entries()) {
    parts.push('-H', shellQuote(`${key}: ${val}`));
  }

  if (endpoint.body.mode === 'graphql') {
    const safeGql = buildRedactedGraphqlPayload(
      endpoint.body.graphql,
      endpoint.body.content,
      secretValues,
    );
    if (![...headerMap.keys()].some((k) => k.toLowerCase() === 'content-type')) {
      parts.push('-H', shellQuote('Content-Type: application/json'));
    }
    parts.push('--data-raw', shellQuote(safeGql));
  } else if (
    endpoint.body.mode === 'json' ||
    endpoint.body.mode === 'text' ||
    endpoint.body.mode === 'raw'
  ) {
    if (endpoint.body.content) {
      if (
        endpoint.body.mode === 'json' &&
        ![...headerMap.keys()].some((k) => k.toLowerCase() === 'content-type')
      ) {
        parts.push('-H', shellQuote('Content-Type: application/json'));
      }
      const safeBody = redactBodyContent(
        endpoint.body.content,
        endpoint.body.mode === 'json' ? 'application/json' : endpoint.body.contentType,
        secretValues,
      );
      parts.push('--data-raw', shellQuote(safeBody));
    }
  } else if (endpoint.body.mode === 'form-urlencoded' && endpoint.body.formRows?.length) {
    const enabled = endpoint.body.formRows.filter((r) => r.enabled && r.key.trim());
    if (enabled.length > 0) {
      const encoded = enabled
        .map(
          (r) =>
            `${encodeURIComponent(r.key)}=${encodeURIComponent(
              isSensitiveBodyKey(r.key)
                ? REDACTED_VALUE
                : redactSecretsInString(r.value, secretValues),
            )}`,
        )
        .join('&');
      parts.push('-H', shellQuote('Content-Type: application/x-www-form-urlencoded'));
      parts.push('--data-raw', shellQuote(encoded));
    }
  } else if (endpoint.body.mode === 'form-data' && endpoint.body.formDataRows?.length) {
    const enabled = endpoint.body.formDataRows.filter((r) => r.enabled && r.key.trim());
    for (const r of enabled) {
      if (r.fieldType === 'file') {
        const fname = (r.fileName || 'file.bin').replace(/[\r\n"';]/gu, '_');
        parts.push('-F', shellQuote(`${r.key.trim()}=@${fname}`));
      } else {
        const val = isSensitiveBodyKey(r.key)
          ? REDACTED_VALUE
          : redactSecretsInString(r.value, secretValues);
        parts.push('-F', shellQuote(`${r.key.trim()}=${val}`));
      }
    }
  } else if (endpoint.body.mode === 'binary' && endpoint.body.binary?.fileName) {
    if (
      endpoint.body.binary.mimeType &&
      ![...headerMap.keys()].some((k) => k.toLowerCase() === 'content-type')
    ) {
      parts.push('-H', shellQuote(`Content-Type: ${endpoint.body.binary.mimeType}`));
    }
    const fname = endpoint.body.binary.fileName.replace(/[\r\n"';]/gu, '_');
    parts.push('--data-binary', shellQuote(`@${fname}`));
  }

  return parts.join(' ');
}
