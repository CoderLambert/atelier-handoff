/**
 * @file 实现带 Pinned DNS Lookup 与 SSRF 防护的 HTTP 代理执行引擎。
 * @implementation 支持环境变量与加密 Secret 模板替换、端点凭据库注入、默认开启的 SSRF 云元数据拦截、3xx 重定向逐跳校验、响应体安全截断、JSONPath 后置提取、断言评估与 OpenAPI 响应契约校验。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { createSafeTransport, isSsrfBlockedError, type DnsLookupFn } from './safe-http.js';
import { buildMergedCookieHeader, matchCookiesForUrl } from '../shared/cookie-jar.js';
import { mergeEffectiveKeyValueRows, resolveEffectiveAuth } from '../shared/inheritance.js';
import { runAssertions } from '../shared/jsonpath.js';
import {
  buildRedactedActualRequest,
  buildRedactedCurl,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import { validateRequestUrlSafety } from '../shared/ssrf.js';
import { applyPathParamsToUrl, resolveTemplateString, syncPathParams } from '../shared/template.js';
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  MAX_RPC_HTTP_TIMEOUT_MS,
  type CookieJarEntry,
  type HttpResponseRecord,
} from '../shared/types.js';
import { resolveAndInjectAuth } from './http/auth-injector.js';
import { buildHttpRequestBody } from './http/body-builder.js';
import { runPreProcessors } from './http/preprocessors.js';
import { executeWithRedirects } from './http/redirect-loop.js';
import { evaluateHttpResponse } from './http/response-evaluator.js';
import {
  MAX_OFFICIAL_HUB_SPEC_BYTES,
  MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
  MAX_REMOTE_SPEC_BYTES,
  createOfficialHubSpecCache,
  fetchRemoteSpecSafely,
  type FetchRemoteSpecOptions,
  type FetchRemoteSpecResult,
  type OfficialHubSpecCache,
  type OfficialHubSpecCacheEntry,
} from './http/remote-spec-fetcher.js';
import {
  MAX_SSRF_REDIRECTS,
  buildHistoryEntry,
  buildRedactedResponseForMcp,
  getManualCookieHeaderKey,
  isBinaryContentType,
  parseContentDispositionFileName,
  type ExecuteHttpRequestOptions,
  type ExecuteHttpRequestResult,
  type SecretResolver,
} from './http/response-codec.js';

export {
  MAX_OFFICIAL_HUB_SPEC_BYTES,
  MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
  MAX_REMOTE_SPEC_BYTES,
  buildHistoryEntry,
  buildRedactedResponseForMcp,
  createOfficialHubSpecCache,
  fetchRemoteSpecSafely,
  isBinaryContentType,
  parseContentDispositionFileName,
};
export type {
  DnsLookupFn,
  ExecuteHttpRequestOptions,
  ExecuteHttpRequestResult,
  FetchRemoteSpecOptions,
  FetchRemoteSpecResult,
  OfficialHubSpecCache,
  OfficialHubSpecCacheEntry,
  SecretResolver,
};

export async function executeHttpRequest(
  options: ExecuteHttpRequestOptions,
): Promise<ExecuteHttpRequestResult> {
  const {
    endpoint,
    collection = null,
    environment,
    secrets,
    blockCloudMetadata = true,
    allowLongTimeout = false,
    fetchImpl = fetch,
    onNonSecretExtracted,
  } = options;

  const dnsLookup = options.dnsLookup;
  const safeTransport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup,
  });

  const settings = endpoint.settings ?? {};
  const maxAllowedTimeout = allowLongTimeout ? 30_000 : MAX_RPC_HTTP_TIMEOUT_MS;
  const requestedTimeout =
    typeof settings.timeoutMs === 'number' &&
    Number.isFinite(settings.timeoutMs) &&
    settings.timeoutMs > 0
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

  // 1. Build variable map (non-secret + decrypted vault secrets)
  const variables: Record<string, string> = {};
  const secretKeys = new Set<string>(
    Array.isArray(options.extraSecretKeys)
      ? options.extraSecretKeys
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim())
          .filter(Boolean)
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
  const preResult = await runPreProcessors({
    endpoint,
    collection,
    environment,
    secrets,
    variables,
    secretKeys,
    secretValues,
    workingJar,
    timeoutMs,
    allowLongTimeout,
    blockCloudMetadata,
    preProcessorDepth,
    fetchImpl,
    dnsLookup,
    resolveStr,
    resolveEndpointById: options.resolveEndpointById,
    onNonSecretExtracted,
    executeSubRequest: executeHttpRequest,
  });
  const { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets } = preResult;
  workingJar = preResult.workingJar;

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

  const authResult = await resolveAndInjectAuth({
    endpoint,
    effectiveAuth,
    authScopeKind,
    authScopeId,
    headers,
    targetUrl,
    secretValues,
    secrets,
    resolveStr,
    blockCloudMetadata,
    fetchImpl,
    dnsLookup,
  });
  if (!authResult.ok) {
    return makeBlockedResult(authResult.error, targetUrl.toString());
  }
  const { authApiKeyHeaderLower } = authResult;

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
  const bodyResult = buildHttpRequestBody({
    endpoint,
    headers,
    secretValues,
    resolveStr,
  });
  if (!bodyResult.ok) {
    return makeBlockedResult(bodyResult.error, targetUrl.toString());
  }
  const { bodyPayload, outboundBodySummary } = bodyResult;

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
    const redirectResult = await executeWithRedirects({
      endpoint,
      resolvedUrl,
      initialOrigin: targetUrl.origin,
      headers,
      bodyPayload,
      outboundBodySummary,
      manualCookieHeader: manualCookieHeader ?? '',
      authApiKeyHeaderLower,
      followRedirects,
      maxRedirects,
      useCookieJar,
      blockCloudMetadata,
      workingJar,
      secretValues,
      deadlineSignal,
      safeTransport,
      resolveStr,
    });
    lastOutboundMethod = redirectResult.meta.lastOutboundMethod;
    lastOutboundUrl = redirectResult.meta.lastOutboundUrl;
    lastOutboundHeaders = redirectResult.meta.lastOutboundHeaders;
    lastOutboundBody = redirectResult.meta.lastOutboundBody;
    workingJar = redirectResult.meta.workingJar;

    if (redirectResult.blocked) {
      return makeBlockedResult(redirectResult.reason, redirectResult.url);
    }

    const { responseRecord, extractedNonSecrets, extractedSecrets } = await evaluateHttpResponse({
      res: redirectResult.res,
      endpoint,
      environment,
      secrets,
      schemaRootDoc: options.schemaRootDoc,
      durationMs: Math.max(0, Date.now() - start),
      timestamp,
      safeResolvedUrl,
      redactedCurl,
      lastOutboundMethod,
      lastOutboundUrl,
      lastOutboundHeaders,
      lastOutboundBody,
      secretValues,
      preProcessorResults,
      onNonSecretExtracted,
    });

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
    if (isSsrfBlockedError(err)) {
      return makeBlockedResult(err.message, lastOutboundUrl);
    }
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
