/**
 * @file 实现基于 Node 24 原生 fetch 的 HTTP 代理执行引擎。
 * @implementation 支持环境变量与加密 Secret 模板替换、端点凭据库注入、SSRF 云元数据拦截（含 3xx 重定向逐跳校验、跨源剥离凭据头与 DNS 解析 IP 校验）、对齐宿主 RPC 的安全超时、512 KB 响应体安全流式截断、JSONPath 后置提取、断言评估与 OpenAPI 响应契约校验。
 * @updated 2026-12-19T07:25:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import {
  applySetCookiesToJar,
  buildMergedCookieHeader,
  matchCookiesForUrl,
  parseSetCookiesForUrl,
  splitCombinedSetCookieHeader,
} from '../shared/cookie-jar.js';
import { buildGraphqlRequestPayload, redactGraphqlBodyConfig } from '../shared/graphql.js';
import { mergeEffectiveKeyValueRows, resolveEffectiveAuth } from '../shared/inheritance.js';
import { isOAuth2TokenExpired } from '../shared/oauth2.js';
import { fetchOAuth2Token } from './oauth2-service.js';
import { runAssertions, runExtractions } from '../shared/jsonpath.js';
import {
  buildRedactedActualRequest,
  buildRedactedCurl,
  isSensitiveEnvKey,
  isSensitiveQueryKey,
  isSensitiveHeaderName,
  REDACTED_VALUE,
  isSensitiveBodyKey,
  redactBodyContent,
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
  MAX_BINARY_RESPONSE_BYTES,
  MAX_RESPONSE_BYTES,
  MAX_RPC_HTTP_TIMEOUT_MS,
  MAX_UPLOAD_FILE_BYTES,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type CookieJarEntry,
  type HistoryEntry,
  type HttpResponseRecord,
  type PreProcessorResult,
} from '../shared/types.js';

const MAX_SSRF_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface SecretResolver {
  getEnvSecret(envId: string, varKey: string): Promise<string | null>;
  setEnvSecret(envId: string, varKey: string, value: string): Promise<void>;
  getEndpointAuthSecret?(endpointId: string): Promise<string | null>;
  getScopedAuthSecret?(scopeKind: 'endpoint' | 'folder' | 'collection', scopeId: string): Promise<string | null>;
  getOAuth2Token?(
    scopeKind: 'endpoint' | 'folder' | 'collection',
    scopeId: string,
    tokenKind: 'access' | 'refresh',
  ): Promise<string | null>;
  setOAuth2Tokens?(
    scopeKind: 'endpoint' | 'folder' | 'collection',
    scopeId: string,
    tokens: { accessToken: string; refreshToken?: string; expiresAt?: string },
  ): Promise<void>;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface ExecuteHttpRequestOptions {
  endpoint: ApiEndpoint;
  collection?: ApiCollection | null;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  cookieJar?: readonly CookieJarEntry[];
  schemaRootDoc?: Record<string, unknown>;
  resolveEndpointById?: (endpointId: string) => ApiEndpoint | null;
  preProcessorDepth?: number;
  timeoutMs?: number;
  allowLongTimeout?: boolean;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  dnsLookup?: DnsLookupFn;
  extraSecretValues?: readonly string[];
  extraSecretKeys?: readonly string[];
  onNonSecretExtracted?: (envId: string, varKey: string, value: string) => void;
}

export interface ExecuteHttpRequestResult {
  response: HttpResponseRecord;
  historyEntry: HistoryEntry;
  extractedNonSecrets: Array<{ key: string; value: string }>;
  extractedSecrets: string[];
  secretValues: string[];
  updatedCookieJar?: CookieJarEntry[];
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

export function isBinaryContentType(contentType: string, contentDisposition = ''): boolean {
  const ct = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  if (ct === 'image/svg+xml') return false;
  if (
    ct.startsWith('image/') ||
    ct.startsWith('audio/') ||
    ct.startsWith('video/') ||
    ct.startsWith('font/') ||
    ct === 'application/pdf' ||
    ct === 'application/octet-stream' ||
    ct === 'application/zip' ||
    ct === 'application/gzip' ||
    ct === 'application/x-tar' ||
    ct === 'application/wasm' ||
    ct.startsWith('application/vnd.')
  ) {
    return true;
  }
  const cd = contentDisposition.toLowerCase();
  if (
    cd.includes('attachment') &&
    !ct.startsWith('text/') &&
    !ct.includes('json') &&
    !ct.includes('xml')
  ) {
    return true;
  }
  return false;
}

export function parseContentDispositionFileName(header: string): string | undefined {
  if (!header) return undefined;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/iu.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim()).replace(/[\\/\r\n]+/gu, '_');
    } catch {
      return utf8Match[1].trim().replace(/[\\/\r\n]+/gu, '_');
    }
  }
  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/iu.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim().replace(/[\\/\r\n]+/gu, '_');
  }
  const plainMatch = /filename\s*=\s*([^;\s\r\n]+)/iu.exec(header);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim().replace(/[\\/\r\n]+/gu, '_');
  }
  return undefined;
}

async function readBodyCapped(
  response: Response,
  maxBytes: number,
  asBinary = false,
): Promise<{ text: string; bytes: Buffer; sizeBytes: number; truncated: boolean }> {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length <= maxBytes) {
      return {
        text: asBinary ? '' : buf.toString('utf8'),
        bytes: buf,
        sizeBytes: buf.length,
        truncated: false,
      };
    }
    const sliced = buf.subarray(0, maxBytes);
    return {
      text: asBinary ? '' : sliced.toString('utf8').replace(/\uFFFD+$/u, ''),
      bytes: sliced,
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
  const text = asBinary ? '' : merged.toString('utf8').replace(/\uFFFD+$/u, '');
  return { text, bytes: merged, sizeBytes: totalBytes, truncated };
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


function extractRawSetCookies(res: Response): string[] {
  const headersWithGetSetCookie = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headersWithGetSetCookie.getSetCookie === 'function') {
    const list = headersWithGetSetCookie.getSetCookie();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  const combined = res.headers.get('set-cookie');
  return combined ? splitCombinedSetCookieHeader(combined) : [];
}

function getManualCookieHeaderKey(headers: Record<string, string>): string | undefined {
  return Object.keys(headers).find((k) => k.toLowerCase() === 'cookie');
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
    collection = null,
    environment,
    secrets,
    blockCloudMetadata = false,
    allowLongTimeout = false,
    fetchImpl = fetch,
    onNonSecretExtracted,
  } = options;

  const dnsLookup =
    options.dnsLookup ?? (fetchImpl === fetch ? (dnsLookupDefault as DnsLookupFn) : undefined);

  const settings = endpoint.settings ?? {};
  const maxAllowedTimeout = allowLongTimeout ? 30_000 : MAX_RPC_HTTP_TIMEOUT_MS;
  const requestedTimeout =
    typeof settings.timeoutMs === 'number' && Number.isFinite(settings.timeoutMs) && settings.timeoutMs > 0
      ? settings.timeoutMs
      : Number(options.timeoutMs) || DEFAULT_HTTP_TIMEOUT_MS;
  const timeoutMs = Math.max(500, Math.min(maxAllowedTimeout, requestedTimeout));
  const followRedirects = settings.followRedirects !== false;
  const maxRedirects =
    typeof settings.maxRedirects === 'number' && Number.isFinite(settings.maxRedirects)
      ? Math.max(0, Math.min(10, Math.trunc(settings.maxRedirects)))
      : MAX_SSRF_REDIRECTS;
  const encodePath = settings.encodePath !== false;
  const useCookieJar = settings.useCookieJar !== false;
  const preProcessorDepth = options.preProcessorDepth ?? 0;

  let workingJar: CookieJarEntry[] = Array.isArray(options.cookieJar) ? [...options.cookieJar] : [];
  const preExtractedNonSecrets: Array<{ key: string; value: string }> = [];
  const preExtractedSecrets: string[] = [];

  // 1. Build variable map (non-secret + decrypted vault secrets)
  const variables: Record<string, string> = {};
  const secretKeys = new Set<string>(
    Array.isArray(options.extraSecretKeys)
      ? options.extraSecretKeys.filter((k): k is string => typeof k === 'string').map((k) => k.trim()).filter(Boolean)
      : [],
  );
  const secretValues: string[] = Array.isArray(options.extraSecretValues)
    ? options.extraSecretValues.filter((s): s is string => typeof s === 'string' && s.length >= 4)
    : [];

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

  // 1.5 Execute declarative pre-request operations (sandbox-safe, cycle-guarded, time-budgeted)
  const preProcessorResults: PreProcessorResult[] = [];
  const preBudgetMs = Math.min(timeoutMs, 8_000);
  const preStart = Date.now();
  const templateRefRe = /\{\{\s*([^}\s]+)\s*\}\}/gu;
  const valueReferencesSecret = (rawTemplate: string, resolved: string): boolean => {
    for (const match of rawTemplate.matchAll(templateRefRe)) {
      const refKey = match[1]?.trim();
      if (refKey && secretKeys.has(refKey)) return true;
    }
    if (resolved) {
      for (const sv of secretValues) {
        const trimmed = sv.trim();
        if (trimmed.length >= 4 && resolved.includes(trimmed)) return true;
      }
    }
    return false;
  };

  if (Array.isArray(endpoint.preProcessors) && endpoint.preProcessors.length > 0) {
    for (const step of endpoint.preProcessors) {
      if (!step.enabled) continue;
      const stepStart = Date.now();
      const remainingBudgetMs = preBudgetMs - (stepStart - preStart);
      if (step.type === 'setVar') {
        const varName = step.targetVar.trim();
        if (!varName) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'setVar',
            ok: false,
            durationMs: 0,
            summary: 'Skipped empty variable name',
            error: 'Target variable name is empty.',
          });
          continue;
        }
        const resolvedVal = resolveStr(step.value);
        variables[varName] = resolvedVal;
        const mustTreatAsSecret =
          Boolean(step.secret) ||
          secretKeys.has(varName) ||
          isSensitiveEnvKey(varName) ||
          valueReferencesSecret(step.value, resolvedVal);
        if (mustTreatAsSecret) {
          secretKeys.add(varName);
          if (resolvedVal && !secretValues.includes(resolvedVal)) {
            secretValues.push(resolvedVal);
          }
          if (environment) {
            await secrets.setEnvSecret(environment.id, varName, resolvedVal);
            preExtractedSecrets.push(varName);
          }
          preProcessorResults.push({
            stepId: step.id,
            type: 'setVar',
            ok: true,
            durationMs: Math.max(0, Date.now() - stepStart),
            summary: `Set secret {{${varName}}}`,
          });
        } else {
          if (environment) {
            onNonSecretExtracted?.(environment.id, varName, resolvedVal);
            preExtractedNonSecrets.push({ key: varName, value: resolvedVal });
          }
          const safePreview = redactSecretsInString(resolvedVal, secretValues);
          preProcessorResults.push({
            stepId: step.id,
            type: 'setVar',
            ok: true,
            durationMs: Math.max(0, Date.now() - stepStart),
            summary: `Set {{${varName}}} = ${safePreview.slice(0, 60)}`,
          });
        }
      } else if (step.type === 'wait') {
        if (remainingBudgetMs <= 0) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'wait',
            ok: false,
            durationMs: 0,
            summary: 'Skipped wait (pre-request time budget exhausted)',
            error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`,
          });
          continue;
        }
        const requestedMs = Math.max(0, Math.min(5_000, Math.trunc(Number(step.delayMs) || 0)));
        const clampedMs = Math.min(requestedMs, remainingBudgetMs);
        if (clampedMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, clampedMs));
        }
        preProcessorResults.push({
          stepId: step.id,
          type: 'wait',
          ok: true,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: `Waited ${clampedMs}ms`,
        });
      } else if (step.type === 'runEndpoint') {
        if (remainingBudgetMs <= 0) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'runEndpoint',
            ok: false,
            durationMs: 0,
            summary: 'Skipped prerequisite endpoint (pre-request time budget exhausted)',
            error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`,
          });
          continue;
        }
        if (preProcessorDepth >= 1) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'runEndpoint',
            ok: false,
            durationMs: 0,
            summary: 'Blocked nested pre-request endpoint (max depth 1)',
            error: 'Pre-request runEndpoint max recursion depth (1) reached.',
          });
          continue;
        }
        if (!step.endpointId || step.endpointId === endpoint.id) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'runEndpoint',
            ok: false,
            durationMs: 0,
            summary: 'Blocked self-referential pre-request endpoint',
            error: 'Cannot invoke the same endpoint as its own pre-processor.',
          });
          continue;
        }
        const prereqEp = options.resolveEndpointById?.(step.endpointId) ?? null;
        if (!prereqEp) {
          preProcessorResults.push({
            stepId: step.id,
            type: 'runEndpoint',
            ok: false,
            durationMs: 0,
            summary: `Endpoint not found (${step.endpointId})`,
            error: `Prerequisite endpoint "${step.endpointId}" could not be found.`,
          });
          continue;
        }
        const subResult = await executeHttpRequest({
          endpoint: prereqEp,
          collection,
          environment,
          secrets,
          cookieJar: workingJar,
          resolveEndpointById: options.resolveEndpointById,
          preProcessorDepth: preProcessorDepth + 1,
          timeoutMs: Math.max(500, Math.min(timeoutMs, remainingBudgetMs)),
          allowLongTimeout,
          blockCloudMetadata,
          fetchImpl,
          dnsLookup,
          onNonSecretExtracted,
        });
        for (const sv of subResult.secretValues) {
          if (sv && !secretValues.includes(sv)) secretValues.push(sv);
        }
        if (subResult.updatedCookieJar) {
          workingJar = subResult.updatedCookieJar;
        }
        for (const item of subResult.extractedNonSecrets) {
          variables[item.key] = item.value;
          preExtractedNonSecrets.push(item);
        }
        for (const key of subResult.extractedSecrets) {
          secretKeys.add(key);
          preExtractedSecrets.push(key);
          if (environment) {
            const val = await secrets.getEnvSecret(environment.id, key);
            if (typeof val === 'string' && val.length > 0) {
              variables[key] = val;
              if (!secretValues.includes(val)) secretValues.push(val);
            }
          }
        }
        const subOk = subResult.response.ok;
        preProcessorResults.push({
          stepId: step.id,
          type: 'runEndpoint',
          ok: subOk,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: redactSecretsInString(
            `${prereqEp.method} ${prereqEp.name} → ${subResult.response.status ?? subResult.response.statusText}`,
            secretValues,
          ),
          ...(subResult.response.error
            ? { error: redactSecretsInString(subResult.response.error, secretValues) }
            : {}),
        });
      }
    }
  }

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
      ...(preProcessorResults.length > 0 ? { preProcessorResults } : {}),
      resolvedUrl: safeUrl,
      redactedCurl: buildRedactedCurl(endpoint, safeUrl, secretValues),
      timestamp,
    };
    const historyEntry = buildHistoryEntry(endpoint, response, secretValues);
    return {
      response,
      historyEntry,
      extractedNonSecrets: preExtractedNonSecrets,
      extractedSecrets: preExtractedSecrets,
      secretValues,
      updatedCookieJar: workingJar,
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
    encodePath,
  );
  const urlCheck = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!urlCheck.allowed || !urlCheck.parsed) {
    return makeBlockedResult(urlCheck.reason || 'Invalid or blocked request URL.', resolvedUrl);
  }
  if (blockCloudMetadata) {
    const dnsCheck = await checkResolvedDnsSafety(urlCheck.parsed, dnsLookup, true);
    if (!dnsCheck.allowed) {
      return makeBlockedResult(dnsCheck.reason || 'Blocked SSRF DNS target.', resolvedUrl);
    }
  }

  const targetUrl = urlCheck.parsed;
  const effectiveParams = mergeEffectiveKeyValueRows(collection, endpoint, 'params');
  for (const row of effectiveParams) {
    if (!row.enabled || !row.key.trim()) continue;
    targetUrl.searchParams.append(resolveStr(row.key.trim()), resolveStr(row.value));
  }

  // 3. Resolve inherited + endpoint headers & effective auth (walking endpoint -> folder -> collection)
  const headers: Record<string, string> = {};
  const effectiveHeaders = mergeEffectiveKeyValueRows(collection, endpoint, 'headers');
  for (const row of effectiveHeaders) {
    if (!row.enabled || !row.key.trim()) continue;
    headers[row.key.trim()] = resolveStr(row.value);
  }

  const resolvedAuthInfo = resolveEffectiveAuth(collection, endpoint);
  const effectiveAuth = resolvedAuthInfo.auth;
  const authScopeKind =
    resolvedAuthInfo.source.kind === 'folder' || resolvedAuthInfo.source.kind === 'collection'
      ? resolvedAuthInfo.source.kind
      : 'endpoint';
  const authScopeId = resolvedAuthInfo.source.id || endpoint.id;

  let storedScopeSecret: string | null = null;
  if (effectiveAuth.type !== 'none' && effectiveAuth.type !== 'inherit' && effectiveAuth.hasStoredSecret) {
    if (secrets.getScopedAuthSecret) {
      storedScopeSecret = await secrets.getScopedAuthSecret(authScopeKind, authScopeId);
    } else if (authScopeKind === 'endpoint' && secrets.getEndpointAuthSecret) {
      storedScopeSecret = await secrets.getEndpointAuthSecret(endpoint.id);
    }
  }

  if (effectiveAuth.type === 'bearer') {
    const rawToken = effectiveAuth.token.trim() || storedScopeSecret || '';
    const resolvedToken = rawToken ? resolveStr(rawToken) : '';
    if (resolvedToken) {
      secretValues.push(resolvedToken);
      headers.Authorization = resolvedToken.startsWith('Bearer ')
        ? resolvedToken
        : `Bearer ${resolvedToken}`;
    }
  } else if (effectiveAuth.type === 'basic') {
    const u = resolveStr(effectiveAuth.username);
    const rawPass = effectiveAuth.password || storedScopeSecret || '';
    const p = resolveStr(rawPass);
    if (p) secretValues.push(p);
    const encoded = Buffer.from(`${u}:${p}`, 'utf8').toString('base64');
    secretValues.push(encoded);
    headers.Authorization = `Basic ${encoded}`;
  } else if (effectiveAuth.type === 'apikey' && effectiveAuth.key.trim()) {
    const k = resolveStr(effectiveAuth.key.trim());
    const rawVal = effectiveAuth.value || storedScopeSecret || '';
    const v = resolveStr(rawVal);
    if (v) secretValues.push(v);
    if (effectiveAuth.in === 'query') {
      targetUrl.searchParams.set(k, v);
    } else {
      headers[k] = v;
    }
  } else if (effectiveAuth.type === 'oauth2') {
    let accessToken = secrets.getOAuth2Token
      ? await secrets.getOAuth2Token(authScopeKind, authScopeId, 'access')
      : null;
    const expired = isOAuth2TokenExpired(effectiveAuth.expiresAt, 30);
    if ((!accessToken || expired) && effectiveAuth.tokenUrl.trim()) {
      const refreshToken = secrets.getOAuth2Token
        ? await secrets.getOAuth2Token(authScopeKind, authScopeId, 'refresh')
        : null;
      if (refreshToken) secretValues.push(refreshToken);
      const clientSecret = effectiveAuth.clientSecret.trim() || storedScopeSecret || '';
      if (clientSecret) secretValues.push(clientSecret);
      try {
        let fetched = null;
        if (refreshToken) {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: 'refresh_token',
            clientSecret,
            refreshToken,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup,
          });
        } else if (effectiveAuth.grantType === 'client_credentials') {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: 'client_credentials',
            clientSecret,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup,
          });
        }
        if (fetched?.accessToken) {
          accessToken = fetched.accessToken;
          if (secrets.setOAuth2Tokens) {
            await secrets.setOAuth2Tokens(authScopeKind, authScopeId, {
              accessToken: fetched.accessToken,
              refreshToken: fetched.refreshToken ?? refreshToken ?? undefined,
              expiresAt: fetched.expiresAt,
            });
          }
        }
      } catch (oauthErr) {
        return makeBlockedResult(
          oauthErr instanceof Error ? oauthErr.message : 'OAuth 2.0 token acquisition failed.',
          targetUrl.toString(),
        );
      }
    }
    if (accessToken) {
      secretValues.push(accessToken);
      const prefix = (effectiveAuth.tokenPrefix || 'Bearer').trim();
      headers.Authorization = prefix ? `${prefix} ${accessToken}` : accessToken;
    }
  }

  // 3.5 Attach Cookie Jar + inherited & per-endpoint cookies (all values registered as secrets)
  const effectiveCookies = mergeEffectiveKeyValueRows(collection, endpoint, 'cookies');
  const manualCookieKey = getManualCookieHeaderKey(headers);
  const manualCookieHeader = manualCookieKey ? headers[manualCookieKey] : '';
  const jarMatches = useCookieJar ? matchCookiesForUrl(workingJar, targetUrl.toString()) : [];
  const mergedCookies = buildMergedCookieHeader({
    jarCookies: jarMatches,
    endpointCookies: effectiveCookies,
    manualCookieHeader,
    resolveValue: resolveStr,
  });
  for (const ckSecret of mergedCookies.cookieSecretValues) {
    if (ckSecret && !secretValues.includes(ckSecret)) {
      secretValues.push(ckSecret);
    }
  }
  if (mergedCookies.cookieHeader) {
    if (manualCookieKey) delete headers[manualCookieKey];
    headers.Cookie = mergedCookies.cookieHeader;
  }

  // 4. Resolve body (supports JSON, GraphQL, text/raw, x-www-form-urlencoded, multipart/form-data, binary)
  let bodyPayload: BodyInit | undefined;
  let outboundBodySummary: string | undefined;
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
      outboundBodySummary = built.json;
    } else if (endpoint.body.mode === 'json') {
      if (!hasContentType) headers['Content-Type'] = 'application/json';
      bodyPayload = resolveStr(endpoint.body.content);
      outboundBodySummary = bodyPayload;
    } else if (endpoint.body.mode === 'text' || endpoint.body.mode === 'raw') {
      if (!hasContentType && endpoint.body.contentType) {
        headers['Content-Type'] = endpoint.body.contentType;
      }
      bodyPayload = resolveStr(endpoint.body.content);
      outboundBodySummary = bodyPayload;
    } else if (endpoint.body.mode === 'form-urlencoded') {
      if (!hasContentType) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const usp = new URLSearchParams();
      for (const row of endpoint.body.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        usp.append(resolveStr(row.key.trim()), resolveStr(row.value));
      }
      bodyPayload = usp.toString();
      outboundBodySummary = bodyPayload;
    } else if (endpoint.body.mode === 'form-data') {
      // Let fetch auto-generate the multipart boundary header
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'content-type') delete headers[k];
      }
      const fd = new FormData();
      const summaryLines: string[] = [];
      let totalUploadBytes = 0;
      for (const row of endpoint.body.formDataRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        const fieldKey = resolveStr(row.key.trim());
        if (row.fieldType === 'file') {
          if (!row.base64Data) continue;
          const bytes = Buffer.from(row.base64Data, 'base64');
          totalUploadBytes += bytes.byteLength;
          if (totalUploadBytes > MAX_UPLOAD_FILE_BYTES) {
            return makeBlockedResult(
              `Multipart upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`,
              targetUrl.toString(),
            );
          }
          const mime = row.mimeType || 'application/octet-stream';
          const fname = row.fileName || 'file.bin';
          fd.append(fieldKey, new Blob([bytes], { type: mime }), fname);
          summaryLines.push(`${fieldKey}: @${fname} (${mime}, ${bytes.byteLength} B)`);
        } else {
          const val = resolveStr(row.value);
          fd.append(fieldKey, val);
          const safeVal = isSensitiveBodyKey(fieldKey) ? REDACTED_VALUE : redactSecretsInString(val, secretValues);
          summaryLines.push(`${fieldKey}: ${safeVal}`);
        }
      }
      bodyPayload = fd;
      outboundBodySummary = summaryLines.length > 0 ? `[multipart/form-data]\n${summaryLines.join('\n')}` : '[multipart/form-data (empty)]';
    } else if (endpoint.body.mode === 'binary' && endpoint.body.binary?.base64Data) {
      const bytes = Buffer.from(endpoint.body.binary.base64Data, 'base64');
      if (bytes.byteLength > MAX_UPLOAD_FILE_BYTES) {
        return makeBlockedResult(
          `Binary upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`,
          targetUrl.toString(),
        );
      }
      const mime = endpoint.body.binary.mimeType || 'application/octet-stream';
      if (!hasContentType) headers['Content-Type'] = mime;
      bodyPayload = new Uint8Array(bytes);
      outboundBodySummary = `[binary: ${endpoint.body.binary.fileName || 'file.bin'}, ${mime}, ${bytes.byteLength} B]`;
    }
  }

  resolvedUrl = targetUrl.toString();
  const safeResolvedUrl = redactUrl(resolvedUrl, secretValues);
  const redactedCurl = buildRedactedCurl(
    { ...endpoint, headers: effectiveHeaders, params: effectiveParams, auth: effectiveAuth },
    resolvedUrl,
    secretValues,
  );
  let lastOutboundMethod = endpoint.method;
  let lastOutboundUrl = resolvedUrl;
  let lastOutboundHeaders: Record<string, string> = { ...headers };
  let lastOutboundBody: string | undefined = outboundBodySummary;
  const timestamp = new Date().toISOString();
  const start = Date.now();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const deadlineSignal = options.signal
    ? AbortSignal.any([timeoutSignal, options.signal])
    : timeoutSignal;

  try {
    let currentUrl = resolvedUrl;
    let currentOrigin = targetUrl.origin;
    let isInitialOrigin = true;
    let currentMethod = endpoint.method;
    let currentHeaders = headers;
    let currentBody = bodyPayload;
    let res: Response;

    if (blockCloudMetadata || !followRedirects || useCookieJar) {
      let hops = 0;
      while (true) {
        lastOutboundMethod = currentMethod;
        lastOutboundUrl = currentUrl;
        lastOutboundHeaders = { ...currentHeaders };
        lastOutboundBody = typeof currentBody === 'string' ? currentBody : currentBody ? outboundBodySummary : undefined;
        res = await fetchImpl(currentUrl, {
          method: currentMethod,
          headers: currentHeaders,
          body: currentBody,
          redirect: 'manual',
          signal: deadlineSignal,
        });
        if (useCookieJar) {
          const hopSetCookies = extractRawSetCookies(res);
          if (hopSetCookies.length > 0) {
            const parsedHopCookies = parseSetCookiesForUrl(hopSetCookies, currentUrl);
            if (parsedHopCookies.length > 0) {
              workingJar = applySetCookiesToJar(workingJar, parsedHopCookies);
            }
          }
        }
        if (!followRedirects || !REDIRECT_STATUSES.has(res.status)) break;
        const location = res.headers.get('location');
        if (!location) break;
        hops += 1;
        if (hops > maxRedirects) {
          throw new Error(`Too many redirects (exceeded ${maxRedirects} hops).`);
        }
        const nextUrlObj = new URL(location, currentUrl);
        if (nextUrlObj.protocol !== 'http:' && nextUrlObj.protocol !== 'https:') {
          return makeBlockedResult(
            `Blocked unsupported redirect protocol "${nextUrlObj.protocol}".`,
            nextUrlObj.toString(),
          );
        }
        if (blockCloudMetadata) {
          const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), { blockCloudMetadata: true });
          if (!hopCheck.allowed || !hopCheck.parsed) {
            return makeBlockedResult(
              hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
              nextUrlObj.toString(),
            );
          }
          const hopDnsCheck = await checkResolvedDnsSafety(hopCheck.parsed, dnsLookup, true);
          if (!hopDnsCheck.allowed) {
            return makeBlockedResult(
              hopDnsCheck.reason || `Blocked SSRF redirect DNS target "${nextUrlObj.hostname}".`,
              nextUrlObj.toString(),
            );
          }
        }
        const isSameOrigin = nextUrlObj.origin === currentOrigin;
        if (!isSameOrigin) {
          isInitialOrigin = false;
          currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders);
          currentOrigin = nextUrlObj.origin;
        }
        if (useCookieJar) {
          const nextJarMatches = matchCookiesForUrl(workingJar, nextUrlObj.toString());
          const ckKey = getManualCookieHeaderKey(currentHeaders);
          if (ckKey) delete currentHeaders[ckKey];
          const nextMerged = buildMergedCookieHeader(
            isInitialOrigin
              ? {
                  jarCookies: nextJarMatches,
                  endpointCookies: endpoint.cookies,
                  manualCookieHeader,
                  resolveValue: resolveStr,
                }
              : { jarCookies: nextJarMatches },
          );
          for (const sv of nextMerged.cookieSecretValues) {
            if (sv && !secretValues.includes(sv)) secretValues.push(sv);
          }
          if (nextMerged.cookieHeader) {
            currentHeaders = { ...currentHeaders, Cookie: nextMerged.cookieHeader };
          }
        }
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentBody = undefined;
          const cleanedHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(currentHeaders)) {
            const lower = k.toLowerCase();
            if (lower === 'content-type' || lower === 'content-length') continue;
            cleanedHeaders[k] = v;
          }
          currentHeaders = cleanedHeaders;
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
    const responseHeaders: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    const contentType = responseHeaders['content-type'] ?? '';
    const contentDisposition = responseHeaders['content-disposition'] ?? '';
    const isBinary = isBinaryContentType(contentType, contentDisposition);
    const fileName = parseContentDispositionFileName(contentDisposition);
    const bodyCap = isBinary ? MAX_BINARY_RESPONSE_BYTES : MAX_RESPONSE_BYTES;
    const { text: rawText, bytes: rawBytes, sizeBytes, truncated } = await readBodyCapped(
      res,
      bodyCap,
      isBinary,
    );
    const rawBody = isBinary
      ? `[Binary response: ${contentType || 'application/octet-stream'}, ${sizeBytes} B${truncated ? ', truncated' : ''}]`
      : rawText;
    const bodyBase64 = isBinary ? rawBytes.toString('base64') : undefined;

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
            ...validateResponseAgainstSchema(parsedJson, validationTarget.schema, options.schemaRootDoc, {
              strictAdditionalProperties: Boolean(endpoint.settings?.strictAdditionalProperties),
            }),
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
      ...(isBinary ? { isBinary: true, bodyBase64 } : {}),
      ...(fileName ? { fileName } : {}),
      assertions,
      extractions: evaluatedExtractions.map((e) => e.result),
      schemaValidation,
      resolvedUrl: safeResolvedUrl,
      redactedCurl,
      actualRequest,
      ...(preProcessorResults.length > 0 ? { preProcessorResults } : {}),
      timestamp,
    };

    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: [...preExtractedNonSecrets, ...extractedNonSecrets],
      extractedSecrets: [...preExtractedSecrets, ...extractedSecrets],
      secretValues,
      updatedCookieJar: workingJar,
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
      ...(preProcessorResults.length > 0 ? { preProcessorResults } : {}),
      timestamp,
    };

    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: preExtractedNonSecrets,
      extractedSecrets: preExtractedSecrets,
      secretValues,
      updatedCookieJar: workingJar,
    };
  }
}

export function buildHistoryEntry(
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
        content: redactBodyContent(
          endpoint.body.content,
          endpoint.body.mode === 'form-urlencoded'
            ? 'application/x-www-form-urlencoded'
            : endpoint.body.contentType,
          secretValues,
        ).slice(0, 2048),
        formRows: endpoint.body.formRows
          ? redactKeyValueRows(endpoint.body.formRows, 'query', secretValues)
          : undefined,
        formDataRows: endpoint.body.formDataRows
          ? endpoint.body.formDataRows.map((r) => ({
              ...r,
              value: r.fieldType === 'text' ? (isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secretValues)) : '',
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
export const MAX_OFFICIAL_HUB_SPEC_BYTES = 25 * 1024 * 1024;
export const MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS = 30_000;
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
  const maxBytes = Math.max(
    1024,
    Math.min(options.maxBytes ?? MAX_REMOTE_SPEC_BYTES, MAX_OFFICIAL_HUB_SPEC_BYTES),
  );
  const timeoutMs = Math.max(
    1000,
    Math.min(options.timeoutMs ?? DEFAULT_SPEC_FETCH_TIMEOUT_MS, MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS),
  );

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
        await response.body?.cancel().catch(() => undefined);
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
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Remote spec returned HTTP ${response.status} (${redactUrl(currentUrl)}).`);
    }

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${Math.round(maxBytes / (1024 * 1024))} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`,
      );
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

export interface OfficialHubSpecCacheEntry {
  text: string;
  finalUrl: string;
  sizeBytes: number;
  fetchedAt: number;
}

export interface OfficialHubSpecCache {
  get(templateId: string, now?: number): OfficialHubSpecCacheEntry | null;
  set(templateId: string, entry: Omit<OfficialHubSpecCacheEntry, 'fetchedAt'>, now?: number): void;
  clear(): void;
  size(): number;
}

export function createOfficialHubSpecCache(options?: {
  ttlMs?: number;
  maxEntries?: number;
  maxTotalBytes?: number;
}): OfficialHubSpecCache {
  const ttlMs = Math.max(1000, options?.ttlMs ?? 30 * 60 * 1000);
  const maxEntries = Math.max(1, options?.maxEntries ?? 4);
  const maxTotalBytes = Math.max(1024, options?.maxTotalBytes ?? 32 * 1024 * 1024);
  const entries = new Map<string, OfficialHubSpecCacheEntry>();
  let totalBytes = 0;

  const removeEntry = (key: string): void => {
    const existing = entries.get(key);
    if (!existing) return;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - Math.max(0, existing.sizeBytes));
  };

  return {
    get(templateId: string, now = Date.now()): OfficialHubSpecCacheEntry | null {
      const hit = entries.get(templateId);
      if (!hit) return null;
      if (now - hit.fetchedAt > ttlMs) {
        removeEntry(templateId);
        return null;
      }
      entries.delete(templateId);
      entries.set(templateId, hit);
      return hit;
    },
    set(templateId: string, entry: Omit<OfficialHubSpecCacheEntry, 'fetchedAt'>, now = Date.now()): void {
      for (const [key, existing] of Array.from(entries.entries())) {
        if (now - existing.fetchedAt > ttlMs) {
          removeEntry(key);
        }
      }
      if (entries.has(templateId)) {
        removeEntry(templateId);
      }
      const entryBytes = Math.max(0, entry.sizeBytes);
      if (entryBytes > maxTotalBytes) {
        return;
      }
      while (entries.size >= maxEntries || (entries.size > 0 && totalBytes + entryBytes > maxTotalBytes)) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        removeEntry(oldestKey);
      }
      entries.set(templateId, {
        ...entry,
        fetchedAt: now,
      });
      totalBytes += entryBytes;
    },
    clear(): void {
      entries.clear();
      totalBytes = 0;
    },
    size(): number {
      return entries.size;
    },
  };
}
