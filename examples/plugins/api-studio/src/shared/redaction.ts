/**
 * @file 提供 API Studio 统一敏感信息脱敏（Redaction）、安全 cURL 导出、Shell 参数转义与 Ask AI 诊断上下文构造。
 * @implementation 统一将 Authorization / Cookie / Set-Cookie / X-API-Key 等敏感请求响应头及所有 Secret 环境变量值替换为 ***REDACTED***，覆盖历史记录、复制 cURL、Ask AI 注入、断言/契约结果及 MCP 返回值。
 * @updated 2026-12-19T06:42:00-08:00
 */
import {
  REDACTED_VALUE,
  type ActualRequestCookie,
  type ActualRequestSnapshot,
  type ApiEndpoint,
  type AssertionResult,
  type CollectionRunSummary,
  type HttpResponseRecord,
  type KeyValueRow,
  type SchemaViolation,
} from './types.js';
import { buildRedactedGraphqlPayload, redactGraphqlBodyConfig } from './graphql.js';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-apifox-token',
]);

const SENSITIVE_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'token',
  'access_token',
  'secret',
  'password',
  'passwd',
  'auth',
  'key',
]);

export function shellQuote(value: string): string {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}

export function isSensitiveHeaderName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(lower)) return true;
  return lower.includes('token') || lower.includes('secret') || lower.includes('api-key');
}

export function isSensitiveQueryKey(name: string): boolean {
  return SENSITIVE_QUERY_KEYS.has(name.trim().toLowerCase());
}

const SENSITIVE_ENV_KEY_RE =
  /(?:^|[_-])(token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|credential|auth|bearer|cookie|jwt|signing[_-]?key)(?:$|[_-])/i;

export function isSensitiveEnvKey(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return isSensitiveQueryKey(trimmed) || SENSITIVE_ENV_KEY_RE.test(normalized);
}

export function redactSecretsInString(text: string, secretValues: readonly string[]): string {
  let clean = text;
  const sorted = [...secretValues]
    .map((v) => v.trim())
    .filter((v) => v.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    clean = clean.split(secret).join(REDACTED_VALUE);
  }
  return clean;
}

function redactKeyValuePairs(segment: string, useBodyKeyRules = false): string {
  const checkSensitive = useBodyKeyRules ? isSensitiveBodyKey : isSensitiveQueryKey;
  return segment
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      if (eq <= 0) return part;
      const k = part.slice(0, eq);
      const v = part.slice(eq + 1);
      if (/^\{\{[^{}]+\}\}$/.test(v.trim())) return part;
      let decodedKey = k;
      try {
        decodedKey = decodeURIComponent(k);
      } catch {
        /* keep raw key */
      }
      if (checkSensitive(decodedKey) || checkSensitive(k)) {
        return `${k}=${REDACTED_VALUE}`;
      }
      return part;
    })
    .join('&');
}

export function redactUrl(rawUrl: string, secretValues: readonly string[] = []): string {
  let result = redactSecretsInString(rawUrl, secretValues);
  try {
    const parsed = new URL(result);
    let mutated = false;
    for (const [k, v] of parsed.searchParams.entries()) {
      if (isSensitiveQueryKey(k) && !/^\{\{[^{}]+\}\}$/.test(v.trim())) {
        parsed.searchParams.set(k, REDACTED_VALUE);
        mutated = true;
      }
    }
    if (parsed.password) {
      parsed.password = REDACTED_VALUE;
      mutated = true;
    } else if (parsed.username && !/^\{\{[^{}]+\}\}$/.test(parsed.username)) {
      // Token-as-username Basic auth (e.g. https://sk-live-token@api.example.com)
      parsed.username = REDACTED_VALUE;
      mutated = true;
    }
    if (parsed.hash && parsed.hash.length > 1) {
      const rawHash = parsed.hash.slice(1);
      const safeHash = redactKeyValuePairs(rawHash);
      if (safeHash !== rawHash) {
        parsed.hash = `#${safeHash}`;
        mutated = true;
      }
    }
    if (mutated) {
      result = parsed.toString();
    }
  } catch {
    // Non-URL, relative URL, or template URL (e.g. {{baseUrl}}/v1?api_key=sk#token=abc)
    let fallback = result.replace(
      /(^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|^\/\/)([^\/?#@]+)@/,
      (_m, scheme: string, userinfo: string) => {
        const colonIdx = userinfo.indexOf(':');
        if (colonIdx >= 0) {
          const user = userinfo.slice(0, colonIdx);
          return `${scheme}${user}:${REDACTED_VALUE}@`;
        }
        if (/^\{\{[^{}]+\}\}$/.test(userinfo.trim())) {
          return `${scheme}${userinfo}@`;
        }
        return `${scheme}${REDACTED_VALUE}@`;
      },
    );
    const hashIdx = fallback.indexOf('#');
    let hashPart = '';
    if (hashIdx >= 0) {
      hashPart = '#' + redactKeyValuePairs(fallback.slice(hashIdx + 1));
      fallback = fallback.slice(0, hashIdx);
    }
    const queryIdx = fallback.indexOf('?');
    if (queryIdx >= 0) {
      const queryPart = redactKeyValuePairs(fallback.slice(queryIdx + 1));
      fallback = `${fallback.slice(0, queryIdx)}?${queryPart}`;
    }
    result = `${fallback}${hashPart}`;
  }
  return result;
}

export function redactHeadersRecord(
  headers: Readonly<Record<string, string>>,
  secretValues: readonly string[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (isSensitiveHeaderName(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactSecretsInString(val, secretValues);
    }
  }
  return out;
}

export function redactKeyValueRows(
  rows: readonly KeyValueRow[],
  mode: 'header' | 'query',
  secretValues: readonly string[] = [],
): KeyValueRow[] {
  return rows.map((row) => {
    const sensitive =
      mode === 'header' ? isSensitiveHeaderName(row.key) : isSensitiveQueryKey(row.key);
    return {
      ...row,
      value: sensitive ? REDACTED_VALUE : redactSecretsInString(row.value, secretValues),
    };
  });
}

export function redactAssertions(
  assertions: readonly AssertionResult[],
  secretValues: readonly string[] = [],
): AssertionResult[] {
  return assertions.map((a) => ({
    ...a,
    expected: redactSecretsInString(a.expected, secretValues),
    actual: redactSecretsInString(a.actual, secretValues),
    message: redactSecretsInString(a.message, secretValues),
  }));
}

export function redactSchemaViolations(
  violations: readonly SchemaViolation[],
  secretValues: readonly string[] = [],
): SchemaViolation[] {
  return violations.map((v) => ({
    ...v,
    expected: redactSecretsInString(v.expected, secretValues),
    actual: redactSecretsInString(v.actual, secretValues),
    message: redactSecretsInString(v.message, secretValues),
  }));
}

export function redactExecutionResponse(
  response: HttpResponseRecord,
  secretValues: readonly string[] = [],
): HttpResponseRecord {
  return {
    ...response,
    resolvedUrl: redactUrl(response.resolvedUrl, secretValues),
    redactedCurl: response.redactedCurl
      ? redactSecretsInString(response.redactedCurl, secretValues)
      : undefined,
    headers: redactHeadersRecord(response.headers, secretValues),
    body: redactSecretsInString(response.body, secretValues),
    error: response.error ? redactSecretsInString(response.error, secretValues) : undefined,
    assertions: redactAssertions(response.assertions, secretValues),
    schemaValidation: response.schemaValidation
      ? {
          ...response.schemaValidation,
          violations: redactSchemaViolations(response.schemaValidation.violations, secretValues),
        }
      : undefined,
    actualRequest: response.actualRequest
      ? redactActualRequestSnapshot(response.actualRequest, secretValues)
      : undefined,
  };
}

export function redactEndpointForExternal(
  endpoint: ApiEndpoint,
  secretValues: readonly string[] = [],
): ApiEndpoint {
  const auth =
    endpoint.auth.type === 'bearer'
      ? {
          type: 'bearer' as const,
          token: endpoint.auth.token || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
        }
      : endpoint.auth.type === 'basic'
        ? {
            type: 'basic' as const,
            username: endpoint.auth.username,
            password: endpoint.auth.password || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
          }
        : endpoint.auth.type === 'apikey'
          ? {
              ...endpoint.auth,
              value: endpoint.auth.value || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
            }
          : endpoint.auth.type === 'oauth2'
            ? {
                ...endpoint.auth,
                clientSecret:
                  endpoint.auth.clientSecret || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
              }
            : endpoint.auth.type === 'inherit'
              ? { type: 'inherit' as const }
              : { type: 'none' as const };

  return {
    ...endpoint,
    url: redactUrl(endpoint.url, secretValues),
    ...(endpoint.pathParams
      ? { pathParams: redactKeyValueRows(endpoint.pathParams, 'query', secretValues) }
      : {}),
    params: redactKeyValueRows(endpoint.params, 'query', secretValues),
    headers: redactKeyValueRows(endpoint.headers, 'header', secretValues),
    auth,
    body: {
      ...endpoint.body,
      content: redactBodyContent(
        endpoint.body.content,
        endpoint.body.mode === 'form-urlencoded'
          ? 'application/x-www-form-urlencoded'
          : endpoint.body.contentType,
        secretValues,
      ),
      formRows: endpoint.body.formRows
        ? redactKeyValueRows(endpoint.body.formRows, 'query', secretValues)
        : undefined,
      formDataRows: endpoint.body.formDataRows
        ? endpoint.body.formDataRows.map((row) => ({
            ...row,
            value:
              row.fieldType === 'text'
                ? isSensitiveBodyKey(row.key)
                  ? REDACTED_VALUE
                  : redactSecretsInString(row.value, secretValues)
                : '',
            base64Data: undefined,
          }))
        : undefined,
      binary: endpoint.body.binary
        ? {
            fileName: endpoint.body.binary.fileName,
            mimeType: endpoint.body.binary.mimeType,
            sizeBytes: endpoint.body.binary.sizeBytes,
          }
        : undefined,
      graphql: endpoint.body.graphql
        ? redactGraphqlBodyConfig(endpoint.body.graphql, secretValues)
        : undefined,
    },
  };
}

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

export function buildAskAiDiagnosticPrompt(input: {
  endpoint: ApiEndpoint;
  response: HttpResponseRecord;
  secretValues?: readonly string[];
  locale?: 'zh' | 'en';
}): string {
  const isEn = input.locale === 'en';
  const secrets = input.secretValues ?? [];
  const safeResp = redactExecutionResponse(input.response, secrets);
  const safeUrl = redactUrl(safeResp.resolvedUrl || input.endpoint.url, secrets);
  const safeHeaders = safeResp.headers;
  const safeBody = safeResp.body.slice(0, 4000);
  const safeReqBody = (
    input.endpoint.body.mode === 'graphql'
      ? buildRedactedGraphqlPayload(
          input.endpoint.body.graphql,
          input.endpoint.body.content,
          secrets,
        )
      : input.endpoint.body.mode === 'form-data'
        ? (input.endpoint.body.formDataRows ?? [])
            .filter((r) => r.enabled && r.key.trim())
            .map((r) =>
              r.fieldType === 'file'
                ? `${r.key}=@${r.fileName || 'file.bin'} (${r.mimeType || 'application/octet-stream'}, ${r.sizeBytes ?? 0}B)`
                : `${r.key}=${isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secrets)}`,
            )
            .join('\n')
        : input.endpoint.body.mode === 'binary'
          ? `[binary: ${input.endpoint.body.binary?.fileName || 'file.bin'}, ${input.endpoint.body.binary?.mimeType || 'application/octet-stream'}, ${input.endpoint.body.binary?.sizeBytes ?? 0}B]`
          : redactBodyContent(
              input.endpoint.body.content || '',
              input.endpoint.body.mode === 'form-urlencoded'
                ? 'application/x-www-form-urlencoded'
                : input.endpoint.body.contentType,
              secrets,
            )
  ).slice(0, 2000);

  const lines: string[] = [
    isEn
      ? `Please help diagnose the following API request issue (sensitive credentials redacted as ${REDACTED_VALUE}):`
      : `请帮我排查以下 API 请求异常（敏感凭据已自动脱敏为 ${REDACTED_VALUE}）：`,
    '',
    `- **${isEn ? 'Endpoint' : '接口'}**: \`${input.endpoint.method} ${safeUrl}\`${input.endpoint.name ? ` (${input.endpoint.name})` : ''}`,
    `- **${isEn ? 'Status' : '状态'}**: ${safeResp.status !== null ? `HTTP ${safeResp.status} ${safeResp.statusText}` : 'Network / Execution Error'} · ${safeResp.durationMs}ms`,
  ];

  if (safeResp.error) {
    lines.push(`- **${isEn ? 'Error' : '错误'}**: ${safeResp.error}`);
  }

  const failedAssertions = safeResp.assertions.filter((a) => !a.passed);
  if (failedAssertions.length > 0) {
    lines.push('', isEn ? '### Failed Assertions' : '### 失败断言');
    for (const a of failedAssertions) {
      lines.push(
        `- [${a.type}] ${a.message} (expected: \`${a.expected}\`, actual: \`${a.actual}\`)`,
      );
    }
  }

  if (safeResp.schemaValidation && !safeResp.schemaValidation.valid) {
    lines.push('', isEn ? '### OpenAPI Schema Violations' : '### OpenAPI 响应契约不符');
    for (const v of safeResp.schemaValidation.violations.slice(0, 20)) {
      lines.push(`- \`${v.path}\` (${v.kind}): ${v.message}`);
    }
  }

  if (safeReqBody) {
    lines.push(
      '',
      isEn ? '### Request Body (Redacted)' : '### 请求体（脱敏）',
      '```json',
      safeReqBody,
      '```',
    );
  }

  const headerLines = Object.entries(safeHeaders)
    .slice(0, 15)
    .map(([k, v]) => `${k}: ${v}`);
  if (headerLines.length > 0) {
    lines.push(
      '',
      isEn ? '### Response Headers (Redacted)' : '### 响应头（脱敏）',
      '```',
      headerLines.join('\n'),
      '```',
    );
  }

  if (safeBody) {
    lines.push(
      '',
      isEn ? '### Response Body (Redacted Excerpt)' : '### 响应体（脱敏截取）',
      '```',
      safeBody,
      '```',
    );
  }

  lines.push(
    '',
    isEn
      ? 'Please locate the root cause in this project codebase and suggest a fix.'
      : '请结合当前项目代码定位根因并给出修复建议。',
  );
  return lines.join('\n');
}

export function buildCollectionFailurePrompt(
  summary: CollectionRunSummary,
  locale: 'zh' | 'en' = 'zh',
): string {
  const isEn = locale === 'en';
  const failedItems = summary.items.filter((i) => !i.passed);
  const lines: string[] = [
    isEn
      ? `Please help diagnose the failed API Studio collection run (Collection: ${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ''}, ${summary.passed}/${summary.total} passed):`
      : `请帮我排查 API Studio 批量运行失败的接口（集合：${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ''}，共 ${summary.passed}/${summary.total} 通过）：`,
    '',
  ];
  for (const item of failedItems.slice(0, 20)) {
    lines.push(
      `- **${item.method} ${item.url}** (${item.endpointName}) → ${item.status !== null ? `HTTP ${item.status}` : 'Error'} · ${item.durationMs}ms${item.error ? ` · ${item.error}` : ''}`,
    );
    for (const a of item.failedAssertions.slice(0, 5)) {
      lines.push(`  - ${isEn ? 'Assertion failed' : '断言失败'}: ${a.message}`);
    }
    if (item.schemaViolations?.length) {
      for (const v of item.schemaViolations.slice(0, 5)) {
        lines.push(`  - ${isEn ? 'Schema mismatch' : '契约不符'}: \`${v.path}\` ${v.message}`);
      }
    }
  }
  lines.push(
    '',
    isEn
      ? 'Please analyze the likely root causes in the backend routes or schemas.'
      : '请分析可能原因并定位到项目后端路由或数据模型代码。',
  );
  return lines.join('\n');
}

const MAX_ACTUAL_REQUEST_BODY_CHARS = 64 * 1024;

export function parseOutboundCookieHeader(cookieHeader: string | undefined): ActualRequestCookie[] {
  if (!cookieHeader || !cookieHeader.trim()) return [];
  const cookies: ActualRequestCookie[] = [];
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    const name = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim();
    if (!name) continue;
    cookies.push({
      name,
      value: REDACTED_VALUE,
    });
  }
  return cookies;
}

export function isSensitiveBodyKey(key: string): boolean {
  return isSensitiveHeaderName(key) || isSensitiveQueryKey(key) || isSensitiveEnvKey(key);
}

function redactOutboundJsonValue(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[Truncated]';
  if (Array.isArray(value)) {
    return value.map((item) => redactOutboundJsonValue(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveBodyKey(k)) {
      out[k] = REDACTED_VALUE;
    } else {
      out[k] = redactOutboundJsonValue(v, depth + 1);
    }
  }
  return out;
}

export function redactBodyContent(
  body: string | undefined,
  contentType: string | undefined,
  secretValues: readonly string[] = [],
): string {
  if (!body) return '';
  return redactActualRequestBody(body, contentType, secretValues).body ?? '';
}

function redactActualRequestBody(
  body: string | undefined,
  contentType: string | undefined,
  secretValues: readonly string[],
): { body?: string; bodyTruncated?: boolean } {
  if (body === undefined) return {};
  let safe = redactSecretsInString(body, secretValues);
  if (contentType && contentType.toLowerCase().includes('application/x-www-form-urlencoded')) {
    safe = redactKeyValuePairs(safe, true);
  } else {
    const trimmed = safe.trim();
    let parsedOk = false;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(safe) as unknown;
        safe = JSON.stringify(redactOutboundJsonValue(parsed), null, 2);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
    }
    if (!parsedOk) {
      // Scrub key=value pairs even when Content-Type is omitted or custom
      safe = safe.replace(
        /(^|[&\s])([a-zA-Z0-9_.-]+)=([^&\s]+)/gu,
        (full, prefix: string, key: string) =>
          isSensitiveBodyKey(key) ? `${prefix}${key}=${REDACTED_VALUE}` : full,
      );
      // Scrub quoted JSON string values in malformed/partial JSON
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
        (full, key: string, sep: string) =>
          isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}"` : full,
      );
      // Scrub unclosed trailing JSON string values in truncated/malformed JSON
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"([^"\r\n]*)$/gu,
        (full, key: string, sep: string) =>
          isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}` : full,
      );
    }
  }
  if (safe.length > MAX_ACTUAL_REQUEST_BODY_CHARS) {
    return {
      body: safe.slice(0, MAX_ACTUAL_REQUEST_BODY_CHARS),
      bodyTruncated: true,
    };
  }
  return { body: safe };
}

export function buildRedactedActualRequest(input: {
  method: ApiEndpoint['method'];
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: string;
  secretValues?: readonly string[];
}): ActualRequestSnapshot {
  const secrets = input.secretValues ?? [];
  let cookieHeader: string | undefined;
  let contentType: string | undefined;
  for (const [k, v] of Object.entries(input.headers)) {
    const lower = k.toLowerCase();
    if (lower === 'cookie') cookieHeader = v;
    if (lower === 'content-type') contentType = v;
  }
  const redactedBody = redactActualRequestBody(input.body, contentType, secrets);
  return {
    method: input.method,
    url: redactUrl(input.url, secrets),
    headers: redactHeadersRecord(input.headers, secrets),
    cookies: parseOutboundCookieHeader(cookieHeader),
    ...(redactedBody.body !== undefined ? { body: redactedBody.body } : {}),
    ...(redactedBody.bodyTruncated ? { bodyTruncated: true } : {}),
  };
}

export function redactActualRequestSnapshot(
  snapshot: ActualRequestSnapshot,
  secretValues: readonly string[] = [],
): ActualRequestSnapshot {
  const contentType = Object.entries(snapshot.headers).find(
    ([k]) => k.toLowerCase() === 'content-type',
  )?.[1];
  const redactedBody = redactActualRequestBody(snapshot.body, contentType, secretValues);
  return {
    method: snapshot.method,
    url: redactUrl(snapshot.url, secretValues),
    headers: redactHeadersRecord(snapshot.headers, secretValues),
    cookies: snapshot.cookies.map((c) => ({
      name: c.name,
      value: REDACTED_VALUE,
    })),
    ...(redactedBody.body !== undefined ? { body: redactedBody.body } : {}),
    ...(snapshot.bodyTruncated || redactedBody.bodyTruncated ? { bodyTruncated: true } : {}),
  };
}

export { REDACTED_VALUE };
