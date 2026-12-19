/**
 * @file 实现基于 Node 24 原生 fetch 的 HTTP 代理执行引擎。
 * @implementation 支持环境变量与加密 Secret 模板替换、端点凭据库注入、SSRF 云元数据拦截（含 3xx 重定向逐跳校验、跨源剥离凭据头与 DNS 解析 IP 校验）、对齐宿主 RPC 的安全超时、512 KB 响应体安全流式截断、JSONPath 后置提取、断言评估与 OpenAPI 响应契约校验。
 * @updated 2026-12-19T06:42:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import { buildGraphqlRequestPayload, redactGraphqlBodyConfig } from '../shared/graphql.js';
import { runAssertions, runExtractions } from '../shared/jsonpath.js';
import {
  buildRedactedActualRequest,
  buildRedactedCurl,
  isSensitiveQueryKey,
  isSensitiveHeaderName,
  redactExecutionResponse,
  redactHeadersRecord,
  redactKeyValueRows,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import { validateResponseAgainstSchema } from '../shared/schema-engine.js';
import {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
} from '../shared/ssrf.js';
import { applyPathParamsToUrl, resolveTemplateString, syncPathParams } from '../shared/template.js';
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  MAX_RPC_HTTP_TIMEOUT_MS,
  type ApiEndpoint,
  type ApiEnvironment,
  type HistoryEntry,
  type HttpResponseRecord,
} from '../shared/types.js';

const MAX_SSRF_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface SecretResolver {
  getEnvSecret(envId: string, varKey: string): Promise<string | null>;
  setEnvSecret(envId: string, varKey: string, value: string): Promise<void>;
  getEndpointAuthSecret?(endpointId: string): Promise<string | null>;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface ExecuteHttpRequestOptions {
  endpoint: ApiEndpoint;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  timeoutMs?: number;
  allowLongTimeout?: boolean;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  onNonSecretExtracted?: (envId: string, varKey: string, value: string) => void;
}

export interface ExecuteHttpRequestResult {
  response: HttpResponseRecord;
  historyEntry: HistoryEntry;
  extractedNonSecrets: Array<{ key: string; value: string }>;
  extractedSecrets: string[];
  secretValues: string[];
}

async function checkResolvedDnsSafety(
  parsed: URL,
  dnsLookup?: DnsLookupFn,
  failClosedOnDnsError = false,
): Promise<{ allowed: boolean; reason?: string }> {
  if (!dnsLookup) return { allowed: true };
  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname || hostname === 'localhost' || isIpLiteralHost(hostname)) {
    return { allowed: true };
  }
  try {
    const records = await dnsLookup(hostname, { all: true });
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          allowed: false,
          reason: `Blocked SSRF target "${parsed.hostname}" (resolved to restricted IP ${rec.address}).`,
        };
      }
    }
  } catch {
    if (failClosedOnDnsError) {
      return {
        allowed: false,
        reason: `Blocked SSRF check: DNS resolution failed for "${parsed.hostname}".`,
      };
    }
    /* Let fetch surface DNS resolution errors naturally. */
  }
  return { allowed: true };
}

async function readBodyCapped(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; sizeBytes: number; truncated: boolean }> {
  if (!response.body) {
    const text = await response.text();
    const buf = Buffer.from(text, 'utf8');
    if (buf.length <= maxBytes) {
      return { text, sizeBytes: buf.length, truncated: false };
    }
    return {
      text: buf.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/u, ''),
      sizeBytes: buf.length,
      truncated: true,
    };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let keptBytes = 0;
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (keptBytes < maxBytes) {
        const remaining = maxBytes - keptBytes;
        if (value.byteLength <= remaining) {
          chunks.push(value);
          keptBytes += value.byteLength;
        } else {
          chunks.push(value.subarray(0, remaining));
          keptBytes += remaining;
          truncated = true;
          await reader.cancel().catch(() => undefined);
          break;
        }
      } else {
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = Buffer.concat(chunks);
  const text = merged.toString('utf8').replace(/\uFFFD+$/u, '');
  return { text, sizeBytes: totalBytes, truncated };
}

function resolveTargetResponseSchema(
  endpoint: ApiEndpoint,
  actualStatus: number,
): { schema: Record<string, unknown>; statusCode?: string } | null {
  const responses = endpoint.docMeta?.responses ?? [];
  const expected = endpoint.expectedResponseStatus?.trim();
  if (expected && expected !== 'auto') {
    const exactExpected = responses.find((r) => r.statusCode === expected && r.schema);
    if (exactExpected?.schema) {
      return { schema: exactExpected.schema, statusCode: exactExpected.statusCode };
    }
  }
  const exactActual = responses.find((r) => r.statusCode === String(actualStatus) && r.schema);
  if (exactActual?.schema) {
    return { schema: exactActual.schema, statusCode: exactActual.statusCode };
  }
  const defaultResp = responses.find((r) => r.statusCode.toLowerCase() === 'default' && r.schema);
  if (defaultResp?.schema) {
    return { schema: defaultResp.schema, statusCode: defaultResp.statusCode };
  }
  if (endpoint.responseSchema) {
    return {
      schema: endpoint.responseSchema,
      ...(expected && expected !== 'auto' ? {} : { statusCode: String(actualStatus) }),
    };
  }
  return null;
}

function stripSensitiveHeadersForCrossOrigin(
  headers: Readonly<Record<string, string>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (!isSensitiveHeaderName(key)) {
      next[key] = val;
    }
  }
  return next;
}

export async function executeHttpRequest(
  options: ExecuteHttpRequestOptions,
): Promise<ExecuteHttpRequestResult> {
  const {
    endpoint,
    environment,
    secrets,
    blockCloudMetadata = false,
    allowLongTimeout = false,
    fetchImpl = fetch,
    onNonSecretExtracted,
  } = options;

  const dnsLookup =
    options.dnsLookup ?? (fetchImpl === fetch ? (dnsLookupDefault as DnsLookupFn) : undefined);

  const maxAllowedTimeout = allowLongTimeout ? 30_000 : MAX_RPC_HTTP_TIMEOUT_MS;
  const timeoutMs = Math.max(
    500,
    Math.min(maxAllowedTimeout, Number(options.timeoutMs) || DEFAULT_HTTP_TIMEOUT_MS),
  );

  // 1. Build variable map (non-secret + decrypted vault secrets)
  const variables: Record<string, string> = {};
  const secretKeys = new Set<string>();
  const secretValues: string[] = [];

  if (environment) {
    const hasExplicitBaseUrlRow = environment.variables.some((v) => v.key.trim() === 'baseUrl');
    if (environment.baseUrl && !hasExplicitBaseUrlRow) {
      variables.baseUrl = environment.baseUrl;
    }
    for (const v of environment.variables) {
      if (!v.enabled || !v.key.trim()) continue;
      const key = v.key.trim();
      if (v.secret) {
        secretKeys.add(key);
        const val = await secrets.getEnvSecret(environment.id, key);
        if (typeof val === 'string' && val.length > 0) {
          variables[key] = val;
          secretValues.push(val);
        }
      } else {
        variables[key] = v.value;
      }
    }
  }

  const tplCtx = { variables, secretKeys };
  const resolveStr = (s: string) => resolveTemplateString(s, tplCtx);

  const makeBlockedResult = (reason: string, rawUrl: string): ExecuteHttpRequestResult => {
    const timestamp = new Date().toISOString();
    const safeUrl = redactUrl(rawUrl || endpoint.url, secretValues);
    const response: HttpResponseRecord = {
      status: null,
      statusText: 'Blocked',
      ok: false,
      durationMs: 0,
      sizeBytes: 0,
      truncated: false,
      headers: {},
      body: '',
      contentType: '',
      error: redactSecretsInString(reason, secretValues),
      assertions: [],
      extractions: [],
      resolvedUrl: safeUrl,
      redactedCurl: buildRedactedCurl(endpoint, safeUrl, secretValues),
      timestamp,
    };
    const historyEntry = buildHistoryEntry(endpoint, response, secretValues);
    return {
      response,
      historyEntry,
      extractedNonSecrets: [],
      extractedSecrets: [],
      secretValues,
    };
  };

  // 2. Resolve URL, path parameters & query parameters
  const effectivePathParams = syncPathParams(
    endpoint.url,
    endpoint.pathParams,
    endpoint.docMeta?.parameters,
  );
  for (const row of effectivePathParams) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolvedVal = resolveStr(row.value);
    if (resolvedVal && isSensitiveQueryKey(row.key)) {
      secretValues.push(resolvedVal);
    }
  }
  let resolvedUrl = applyPathParamsToUrl(
    resolveStr(endpoint.url.trim()),
    effectivePathParams,
    resolveStr,
  );
  const urlCheck = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!urlCheck.allowed || !urlCheck.parsed) {
    return makeBlockedResult(urlCheck.reason || 'Invalid or blocked request URL.', resolvedUrl);
  }
  if (blockCloudMetadata) {
    const dnsCheck = await checkResolvedDnsSafety(urlCheck.parsed, dnsLookup);
    if (!dnsCheck.allowed) {
      return makeBlockedResult(dnsCheck.reason || 'Blocked SSRF DNS target.', resolvedUrl);
    }
  }

  const targetUrl = urlCheck.parsed;
  for (const row of endpoint.params) {
    if (!row.enabled || !row.key.trim()) continue;
    targetUrl.searchParams.append(resolveStr(row.key.trim()), resolveStr(row.value));
  }

  // 3. Resolve headers & auth (loading encrypted endpoint auth secret from credentials if needed)
  const headers: Record<string, string> = {};
  for (const row of endpoint.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    headers[row.key.trim()] = resolveStr(row.value);
  }

  let storedEndpointSecret: string | null = null;
  if (
    endpoint.auth.type !== 'none' &&
    endpoint.auth.hasStoredSecret &&
    secrets.getEndpointAuthSecret
  ) {
    storedEndpointSecret = await secrets.getEndpointAuthSecret(endpoint.id);
  }

  if (endpoint.auth.type === 'bearer') {
    const rawToken = endpoint.auth.token.trim() || storedEndpointSecret || '';
    const resolvedToken = rawToken ? resolveStr(rawToken) : '';
    if (resolvedToken) {
      secretValues.push(resolvedToken);
      headers.Authorization = resolvedToken.startsWith('Bearer ')
        ? resolvedToken
        : `Bearer ${resolvedToken}`;
    }
  } else if (endpoint.auth.type === 'basic') {
    const u = resolveStr(endpoint.auth.username);
    const rawPass = endpoint.auth.password || storedEndpointSecret || '';
    const p = resolveStr(rawPass);
    if (p) secretValues.push(p);
    const encoded = Buffer.from(`${u}:${p}`, 'utf8').toString('base64');
    secretValues.push(encoded);
    headers.Authorization = `Basic ${encoded}`;
  } else if (endpoint.auth.type === 'apikey' && endpoint.auth.key.trim()) {
    const k = resolveStr(endpoint.auth.key.trim());
    const rawVal = endpoint.auth.value || storedEndpointSecret || '';
    const v = resolveStr(rawVal);
    if (v) secretValues.push(v);
    if (endpoint.auth.in === 'query') {
      targetUrl.searchParams.set(k, v);
    } else {
      headers[k] = v;
    }
  }

  // 4. Resolve body
  let bodyPayload: string | undefined;
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
  if (endpoint.method !== 'GET' && endpoint.method !== 'HEAD') {
    if (endpoint.body.mode === 'graphql') {
      if (!hasContentType) headers['Content-Type'] = 'application/json';
      const built = buildGraphqlRequestPayload(
        endpoint.body.graphql,
        endpoint.body.content,
        resolveStr,
      );
      if (!built.ok) {
        return makeBlockedResult(built.error, targetUrl.toString());
      }
      bodyPayload = built.json;
    } else if (endpoint.body.mode === 'json') {
      if (!hasContentType) headers['Content-Type'] = 'application/json';
      bodyPayload = resolveStr(endpoint.body.content);
    } else if (endpoint.body.mode === 'text' || endpoint.body.mode === 'raw') {
      if (!hasContentType && endpoint.body.contentType) {
        headers['Content-Type'] = endpoint.body.contentType;
      }
      bodyPayload = resolveStr(endpoint.body.content);
    } else if (endpoint.body.mode === 'form-urlencoded') {
      if (!hasContentType) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const usp = new URLSearchParams();
      for (const row of endpoint.body.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        usp.append(resolveStr(row.key.trim()), resolveStr(row.value));
      }
      bodyPayload = usp.toString();
    }
  }

  resolvedUrl = targetUrl.toString();
  const safeResolvedUrl = redactUrl(resolvedUrl, secretValues);
  const redactedCurl = buildRedactedCurl(endpoint, resolvedUrl, secretValues);
  let lastOutboundMethod = endpoint.method;
  let lastOutboundUrl = resolvedUrl;
  let lastOutboundHeaders: Record<string, string> = { ...headers };
  let lastOutboundBody = bodyPayload;
  const timestamp = new Date().toISOString();
  const start = Date.now();
  const deadlineSignal = AbortSignal.timeout(timeoutMs);

  try {
    let currentUrl = resolvedUrl;
    let currentOrigin = targetUrl.origin;
    let currentMethod = endpoint.method;
    let currentHeaders = headers;
    let currentBody = bodyPayload;
    let res: Response;

    if (blockCloudMetadata) {
      let hops = 0;
      while (true) {
        lastOutboundMethod = currentMethod;
        lastOutboundUrl = currentUrl;
        lastOutboundHeaders = { ...currentHeaders };
        lastOutboundBody = currentBody;
        res = await fetchImpl(currentUrl, {
          method: currentMethod,
          headers: currentHeaders,
          body: currentBody,
          redirect: 'manual',
          signal: deadlineSignal,
        });
        if (!REDIRECT_STATUSES.has(res.status)) break;
        const location = res.headers.get('location');
        if (!location) break;
        hops += 1;
        if (hops > MAX_SSRF_REDIRECTS) {
          throw new Error(`Too many redirects (exceeded ${MAX_SSRF_REDIRECTS} hops).`);
        }
        const nextUrlObj = new URL(location, currentUrl);
        const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), { blockCloudMetadata: true });
        if (!hopCheck.allowed || !hopCheck.parsed) {
          return makeBlockedResult(
            hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
            nextUrlObj.toString(),
          );
        }
        const hopDnsCheck = await checkResolvedDnsSafety(hopCheck.parsed, dnsLookup);
        if (!hopDnsCheck.allowed) {
          return makeBlockedResult(
            hopDnsCheck.reason || `Blocked SSRF redirect DNS target "${nextUrlObj.hostname}".`,
            nextUrlObj.toString(),
          );
        }
        if (nextUrlObj.origin !== currentOrigin) {
          currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders);
          currentOrigin = nextUrlObj.origin;
        }
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        currentUrl = nextUrlObj.toString();
      }
    } else {
      res = await fetchImpl(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        signal: deadlineSignal,
      });
    }

    const durationMs = Math.max(0, Date.now() - start);
    const { text: rawBody, sizeBytes, truncated } = await readBodyCapped(res, MAX_RESPONSE_BYTES);

    const responseHeaders: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    const contentType = responseHeaders['content-type'] ?? '';

    let parsedJson: unknown = undefined;
    let hasJson = false;
    if (
      rawBody.trim().startsWith('{') ||
      rawBody.trim().startsWith('[') ||
      contentType.includes('json')
    ) {
      try {
        parsedJson = JSON.parse(rawBody);
        hasJson = true;
      } catch {
        hasJson = false;
      }
    }

    // 5. Post-response extractions (auto-write to active environment / credentials)
    const evaluatedExtractions = runExtractions(endpoint.extractions, {
      status: res.status,
      headers: responseHeaders,
      parsedJson,
      hasJson,
    });

    const extractedNonSecrets: Array<{ key: string; value: string }> = [];
    const extractedSecrets: string[] = [];

    if (environment) {
      for (const item of evaluatedExtractions) {
        if (!item.result.ok || item.rawValue === undefined) continue;
        if (item.result.secret) {
          await secrets.setEnvSecret(environment.id, item.result.targetVar, item.rawValue);
          extractedSecrets.push(item.result.targetVar);
          secretValues.push(item.rawValue);
        } else {
          onNonSecretExtracted?.(environment.id, item.result.targetVar, item.rawValue);
          extractedNonSecrets.push({ key: item.result.targetVar, value: item.rawValue });
        }
      }
    }

    // 6. Assertions & OpenAPI response contract validation
    const assertions = runAssertions(endpoint.assertions, {
      status: res.status,
      durationMs,
      parsedJson,
      hasJson,
    });

    const validationTarget =
      endpoint.validationEnabled === false
        ? null
        : resolveTargetResponseSchema(endpoint, res.status);
    const schemaValidation = validationTarget
      ? hasJson
        ? {
            ...validateResponseAgainstSchema(parsedJson, validationTarget.schema),
            ...(validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {}),
          }
        : {
            checked: true,
            valid: false,
            ...(validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {}),
            violations: [
              {
                path: '$',
                kind: 'type-mismatch' as const,
                expected: 'JSON',
                actual: contentType || 'text',
                message: 'Response body is not valid JSON matching the OpenAPI response schema.',
              },
            ],
            checkedAt: new Date().toISOString(),
          }
      : undefined;

    const actualRequest = buildRedactedActualRequest({
      method: lastOutboundMethod,
      url: lastOutboundUrl,
      headers: lastOutboundHeaders,
      body: lastOutboundBody,
      secretValues,
    });

    const responseRecord: HttpResponseRecord = {
      status: res.status,
      statusText: res.statusText || '',
      ok: res.ok,
      durationMs,
      sizeBytes,
      truncated,
      headers: responseHeaders,
      body: rawBody,
      contentType,
      assertions,
      extractions: evaluatedExtractions.map((e) => e.result),
      schemaValidation,
      resolvedUrl: safeResolvedUrl,
      redactedCurl,
      actualRequest,
      timestamp,
    };

    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets,
      extractedSecrets,
      secretValues,
    };
  } catch (err) {
    const durationMs = Math.max(0, Date.now() - start);
    const e = err as { name?: string; message?: string } | null;
    const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    const rawMsg = isTimeout
      ? `Request timed out after ${timeoutMs}ms`
      : String(e?.message || err || 'Network request failed');
    const safeError = redactSecretsInString(rawMsg, secretValues);

    const responseRecord: HttpResponseRecord = {
      status: null,
      statusText: isTimeout ? 'Timeout' : 'Network Error',
      ok: false,
      durationMs,
      sizeBytes: 0,
      truncated: false,
      headers: {},
      body: '',
      contentType: '',
      error: safeError,
      assertions: runAssertions(endpoint.assertions, {
        status: null,
        durationMs,
        parsedJson: undefined,
        hasJson: false,
      }),
      extractions: [],
      resolvedUrl: safeResolvedUrl,
      redactedCurl,
      actualRequest: buildRedactedActualRequest({
        method: lastOutboundMethod,
        url: lastOutboundUrl,
        headers: lastOutboundHeaders,
        body: lastOutboundBody,
        secretValues,
      }),
      timestamp,
    };

    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: [],
      extractedSecrets: [],
      secretValues,
    };
  }
}

function buildHistoryEntry(
  endpoint: ApiEndpoint,
  response: HttpResponseRecord,
  secretValues: readonly string[],
): HistoryEntry {
  const assertionsPassed = response.assertions.filter((a) => a.passed).length;
  return {
    id: `hist-${randomUUID().slice(0, 12)}`,
    timestamp: response.timestamp,
    method: endpoint.method,
    url: redactUrl(response.resolvedUrl || endpoint.url, secretValues),
    endpointId: endpoint.id,
    endpointName: endpoint.name,
    status: response.status,
    durationMs: response.durationMs,
    sizeBytes: response.sizeBytes,
    ok: response.ok,
    error: response.error ? redactSecretsInString(response.error, secretValues) : undefined,
    requestSnapshot: {
      method: endpoint.method,
      url: redactUrl(endpoint.url, secretValues),
      headers: redactKeyValueRows(endpoint.headers, 'header', secretValues),
      ...(endpoint.pathParams ? { pathParams: redactKeyValueRows(endpoint.pathParams, 'query', secretValues) } : {}),
      params: redactKeyValueRows(endpoint.params, 'query', secretValues),
      body: {
        ...endpoint.body,
        content: redactSecretsInString(endpoint.body.content, secretValues).slice(0, 2048),
        formRows: endpoint.body.formRows
          ? redactKeyValueRows(endpoint.body.formRows, 'query', secretValues)
          : undefined,
        graphql: endpoint.body.graphql
          ? (() => {
              const safe = redactGraphqlBodyConfig(endpoint.body.graphql, secretValues);
              return {
                query: safe.query.slice(0, 2048),
                ...(safe.variables ? { variables: safe.variables.slice(0, 2048) } : {}),
                ...(safe.operationName ? { operationName: safe.operationName.slice(0, 256) } : {}),
              };
            })()
          : undefined,
      },
    },
    responseSummary: {
      status: response.status,
      statusText: response.statusText,
      headers: redactHeadersRecord(response.headers, secretValues),
      bodyPreview: redactSecretsInString(response.body, secretValues).slice(0, 1536),
      assertionsPassed,
      assertionsTotal: response.assertions.length,
      schemaValid: response.schemaValidation?.checked ? response.schemaValidation.valid : undefined,
    },
  };
}

export function buildRedactedResponseForMcp(
  response: HttpResponseRecord,
  secretValues: readonly string[],
): HttpResponseRecord {
  return redactExecutionResponse(response, secretValues);
}

export const MAX_REMOTE_SPEC_BYTES = 2 * 1024 * 1024;
const DEFAULT_SPEC_FETCH_TIMEOUT_MS = MAX_RPC_HTTP_TIMEOUT_MS;

export interface FetchRemoteSpecOptions {
  url: string;
  timeoutMs?: number;
  maxBytes?: number;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface FetchRemoteSpecResult {
  text: string;
  finalUrl: string;
  contentType: string;
  sizeBytes: number;
}

export async function fetchRemoteSpecSafely(
  options: FetchRemoteSpecOptions,
): Promise<FetchRemoteSpecResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const dnsLookup = options.dnsLookup ?? dnsLookupDefault;
  const blockCloudMetadata = options.blockCloudMetadata !== false;
  const maxBytes = Math.max(1024, Math.min(options.maxBytes ?? MAX_REMOTE_SPEC_BYTES, 5 * 1024 * 1024));
  const timeoutMs = Math.max(1000, Math.min(options.timeoutMs ?? DEFAULT_SPEC_FETCH_TIMEOUT_MS, MAX_RPC_HTTP_TIMEOUT_MS));

  let currentUrl = options.url.trim();
  const initialSafety = validateRequestUrlSafety(currentUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    const safeReason = initialSafety.reason
      ? initialSafety.reason.startsWith('Invalid URL format:')
        ? `Invalid URL format: ${redactUrl(currentUrl)}`
        : initialSafety.reason
      : 'Invalid remote spec URL.';
    throw new Error(safeReason);
  }
  if (blockCloudMetadata) {
    // Note: native fetch performs its own DNS resolution (standard pre-flight check without custom Agent IP pinning).
    const dnsCheck = await checkResolvedDnsSafety(initialSafety.parsed, dnsLookup, true);
    if (!dnsCheck.allowed) {
      throw new Error(dnsCheck.reason ?? 'Blocked SSRF DNS target.');
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_SSRF_REDIRECTS; hop += 1) {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json, application/yaml, text/yaml, text/plain, */*',
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        break;
      }

      const location = response.headers.get('location');
      if (!location) {
        break;
      }
      if (hop >= MAX_SSRF_REDIRECTS) {
        throw new Error(`Too many redirects (>${MAX_SSRF_REDIRECTS}) while fetching remote spec.`);
      }

      await response.body?.cancel().catch(() => undefined);
      const nextUrl = new URL(location, currentUrl).toString();
      const hopSafety = validateRequestUrlSafety(nextUrl, { blockCloudMetadata });
      if (!hopSafety.allowed || !hopSafety.parsed) {
        const safeHopReason = hopSafety.reason
          ? hopSafety.reason.startsWith('Invalid URL format:')
            ? `Invalid redirect URL format: ${redactUrl(nextUrl)}`
            : hopSafety.reason
          : 'Blocked SSRF redirect target.';
        throw new Error(safeHopReason);
      }
      if (blockCloudMetadata) {
        const hopDns = await checkResolvedDnsSafety(hopSafety.parsed, dnsLookup, true);
        if (!hopDns.allowed) {
          throw new Error(hopDns.reason ?? 'Blocked SSRF redirect DNS target.');
        }
      }
      currentUrl = nextUrl;
    }

    if (!response) {
      throw new Error('Failed to fetch remote spec: no response received.');
    }
    if (!response.ok) {
      throw new Error(`Remote spec returned HTTP ${response.status} (${redactUrl(currentUrl)}).`);
    }

    const body = await readBodyCapped(response, maxBytes);
    if (body.truncated) {
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${Math.round(maxBytes / (1024 * 1024))} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`,
      );
    }
    if (!body.text.trim()) {
      throw new Error(`Remote spec URL returned an empty body (${redactUrl(currentUrl)}).`);
    }

    return {
      text: body.text,
      finalUrl: redactUrl(currentUrl),
      contentType: response.headers.get('content-type') ?? '',
      sizeBytes: body.sizeBytes,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out after ${timeoutMs}ms fetching remote spec.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
