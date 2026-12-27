/**
 * @file 实现带 Pinned DNS Lookup 与 SSRF 防护的 HTTP 代理执行引擎。
 * @implementation 支持环境变量与加密 Secret 模板替换、端点凭据库注入、默认开启的 SSRF 云元数据拦截、3xx 重定向逐跳校验、响应体安全截断、JSONPath 后置提取、断言评估与 OpenAPI 响应契约校验。
 * @updated 2026-12-26T19:45:00-08:00
 */
import { createSafeTransport, isSsrfBlockedError, type DnsLookupFn } from './safe-http.js';
import {
  applySetCookiesToJar,
  buildMergedCookieHeader,
  matchCookiesForUrl,
  parseSetCookiesForUrl,
} from '../shared/cookie-jar.js';
import { buildGraphqlRequestPayload } from '../shared/graphql.js';
import { mergeEffectiveKeyValueRows, resolveEffectiveAuth } from '../shared/inheritance.js';
import { isOAuth2TokenExpired } from '../shared/oauth2.js';
import { fetchOAuth2Token } from './oauth2-service.js';
import { runAssertions, runExtractions } from '../shared/jsonpath.js';
import {
  buildRedactedActualRequest,
  buildRedactedCurl,
  isSensitiveEnvKey,
  isSensitiveQueryKey,
  isSensitiveBodyKey,
  REDACTED_VALUE,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import { validateResponseAgainstSchema } from '../shared/schema-engine.js';
import { validateRequestUrlSafety } from '../shared/ssrf.js';
import { applyPathParamsToUrl, resolveTemplateString, syncPathParams } from '../shared/template.js';
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  MAX_BINARY_RESPONSE_BYTES,
  MAX_RESPONSE_BYTES,
  MAX_RPC_HTTP_TIMEOUT_MS,
  MAX_UPLOAD_FILE_BYTES,
  type CookieJarEntry,
  type HttpResponseRecord,
  type PreProcessorResult,
} from '../shared/types.js';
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
  REDIRECT_STATUSES,
  buildHistoryEntry,
  buildRedactedResponseForMcp,
  extractRawSetCookies,
  getManualCookieHeaderKey,
  isBinaryContentType,
  parseContentDispositionFileName,
  readBodyCapped,
  resolveTargetResponseSchema,
  stripSensitiveHeadersForCrossOrigin,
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
  const preExtractedNonSecrets: Array<{ key: string; value: string }> = [];
  const preExtractedSecrets: string[] = [];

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
  let authApiKeyHeaderLower: string | null = null;
  if (
    effectiveAuth.type !== 'none' &&
    effectiveAuth.type !== 'inherit' &&
    effectiveAuth.hasStoredSecret
  ) {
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
      authApiKeyHeaderLower = k.trim().toLowerCase();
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
          const safeVal = isSensitiveBodyKey(fieldKey)
            ? REDACTED_VALUE
            : redactSecretsInString(val, secretValues);
          summaryLines.push(`${fieldKey}: ${safeVal}`);
        }
      }
      bodyPayload = fd;
      outboundBodySummary =
        summaryLines.length > 0
          ? `[multipart/form-data]\n${summaryLines.join('\n')}`
          : '[multipart/form-data (empty)]';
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

    {
      let hops = 0;
      while (true) {
        lastOutboundMethod = currentMethod;
        lastOutboundUrl = currentUrl;
        lastOutboundHeaders = { ...currentHeaders };
        lastOutboundBody =
          typeof currentBody === 'string'
            ? currentBody
            : currentBody
              ? outboundBodySummary
              : undefined;
        res = await safeTransport(currentUrl, {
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
        await res.body?.cancel().catch(() => undefined);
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
          const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), {
            blockCloudMetadata: true,
          });
          if (!hopCheck.allowed || !hopCheck.parsed) {
            return makeBlockedResult(
              hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
              nextUrlObj.toString(),
            );
          }
        }
        const isSameOrigin = nextUrlObj.origin === currentOrigin;
        if (!isSameOrigin) {
          isInitialOrigin = false;
          currentHeaders = stripSensitiveHeadersForCrossOrigin(
            currentHeaders,
            authApiKeyHeaderLower,
          );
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
        if (
          res.status === 303 ||
          ((res.status === 301 || res.status === 302) && currentMethod === 'POST')
        ) {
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
    const {
      text: rawText,
      bytes: rawBytes,
      sizeBytes,
      truncated,
    } = await readBodyCapped(res, bodyCap, isBinary);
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
            ...validateResponseAgainstSchema(
              parsedJson,
              validationTarget.schema,
              options.schemaRootDoc,
              {
                strictAdditionalProperties: Boolean(endpoint.settings?.strictAdditionalProperties),
              },
            ),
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
