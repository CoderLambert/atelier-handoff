/**
 * @file 提供 API Studio 后端 Worker 的 SSE (Server-Sent Events) 实时流式调试会话管理器。
 * @implementation 基于 Node 原生 http/https 实现带 SSRF 云元数据与 DNS Rebinding（连接期 custom lookup）双重拦截、3xx 重定向逐跳校验与跨源敏感头剥离、环境变量与加密 Secret 解析、WHATWG 增量 SSE 解析、AI/LLM 增量文本聚合、首包耗时 TTFT 统计及全链路脱敏的流式会话引擎。
 * @updated 2026-12-19T03:14:00-08:00
 */
import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {
  buildGraphqlRequestPayload,
  extractGraphqlVariableSecrets,
} from '../shared/graphql.js';
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactHeadersRecord,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import {
  createSseParser,
  extractLlmStreamDelta,
  redactSseText,
} from '../shared/sse.js';
import {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
} from '../shared/ssrf.js';
import { resolveTemplateString } from '../shared/template.js';
import {
  MAX_SSE_AGGREGATED_CHARS,
  MAX_SSE_EVENT_CHARS,
  MAX_SSE_EVENTS,
  type ApiEnvironment,
  type AuthConfig,
  type BodyConfig,
  type HttpMethod,
  type KeyValueRow,
  type SseEventPayload,
  type SseEventRecord,
  type SseSessionState,
} from '../shared/types.js';
import type { DnsLookupFn, SecretResolver } from './http-executor.js';

const SSE_CONNECT_TIMEOUT_MS = 12_000;
const SSE_MAX_REDIRECTS = 5;
const SSE_MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MiB hard stream cap

export interface SseConnectOptions {
  method?: HttpMethod;
  url: string;
  params?: readonly KeyValueRow[];
  headers?: readonly KeyValueRow[];
  auth?: AuthConfig;
  body?: BodyConfig;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  blockCloudMetadata?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface SseClientManager {
  getState(): SseSessionState;
  connect(options: SseConnectOptions): Promise<SseSessionState>;
  stop(): SseSessionState;
  clear(): SseSessionState;
  dispose(): void;
}

function createInitialSseState(): SseSessionState {
  return {
    status: 'idle',
    method: 'GET',
    url: '',
    redactedUrl: '',
    totalBytes: 0,
    eventCount: 0,
    droppedEvents: 0,
    aggregatedText: '',
    aggregatedReasoning: '',
    events: [],
  };
}

function buildSafeLookup(
  blockCloudMetadata: boolean,
  customDnsLookup?: DnsLookupFn,
): typeof dns.lookup {
  return ((
    hostname: string,
    options: unknown,
    callback?: (...args: unknown[]) => void,
  ) => {
    const cb = typeof options === 'function' ? (options as (...args: unknown[]) => void) : callback;
    const opts =
      typeof options === 'object' && options !== null
        ? (options as dns.LookupOptions)
        : typeof options === 'number'
          ? { family: options }
          : {};
    if (!cb) return;

    const lookupImpl: DnsLookupFn =
      customDnsLookup ??
      (async (host, o) => {
        const raw = await dnsLookupDefault(host, o);
        return Array.isArray(raw) ? raw : [raw];
      });

    void lookupImpl(hostname, { all: true })
      .then((records) => {
        if (!records || records.length === 0) {
          const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
          err.code = 'ENOTFOUND';
          cb(err);
          return;
        }
        if (blockCloudMetadata) {
          for (const rec of records) {
            if (isBlockedIpAddress(rec.address)) {
              const err = new Error(
                `Blocked SSRF target "${hostname}" (resolved to restricted IP ${rec.address}).`,
              ) as NodeJS.ErrnoException;
              err.code = 'ERR_SSRF_BLOCKED';
              cb(err);
              return;
            }
          }
        }
        const filtered =
          opts.family === 4 || opts.family === 6
            ? records.filter((r) => r.family === opts.family)
            : records;
        if (filtered.length === 0) {
          if (opts.all) {
            cb(null, []);
          } else {
            const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
            err.code = 'ENOTFOUND';
            cb(err);
          }
          return;
        }
        if (opts.all) {
          cb(null, filtered);
        } else {
          cb(null, filtered[0]!.address, filtered[0]!.family);
        }
      })
      .catch((err) => {
        cb(err);
      });
  }) as typeof dns.lookup;
}

function collectUrlSecrets(rawUrl: string, out: string[]): void {
  try {
    const u = new URL(rawUrl);
    if (u.password && !/^\{\{[^}]+\}\}$/u.test(u.password.trim())) {
      out.push(u.password);
    }
    for (const [k, v] of u.searchParams.entries()) {
      const trimmed = v.trim();
      if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
        out.push(trimmed);
      }
    }
    if (u.hash && u.hash.length > 1) {
      const frag = u.hash.slice(1);
      if (frag.includes('=')) {
        const fp = new URLSearchParams(frag);
        for (const [k, v] of fp.entries()) {
          const trimmed = v.trim();
          if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
            out.push(trimmed);
          }
        }
      }
    }
  } catch {
    // Ignore malformed URL here; validateRequestUrlSafety will reject it cleanly
  }
}

function flattenResponseHeaders(raw: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

function appendCapped(
  current: string,
  delta: string,
  maxChars: number,
): { value: string; truncated: boolean } {
  if (!delta) return { value: current, truncated: false };
  if (current.length >= maxChars) return { value: current, truncated: true };
  const remaining = maxChars - current.length;
  if (delta.length > remaining) {
    return { value: current + delta.slice(0, remaining), truncated: true };
  }
  return { value: current + delta, truncated: false };
}

export function createSseClientManager(
  onEvent: (payload: SseEventPayload) => void,
): SseClientManager {
  let activeReq: http.ClientRequest | null = null;
  let activeRes: http.IncomingMessage | null = null;
  let connSeq = 0;
  let activeSecrets: string[] = [];
  let disposed = false;
  let state: SseSessionState = createInitialSseState();

  const snapshot = (): SseSessionState => ({
    ...state,
    ...(state.responseHeaders ? { responseHeaders: { ...state.responseHeaders } } : {}),
    events: [...state.events],
  });

  const emitState = (): void => {
    if (disposed) return;
    onEvent({ type: 'state', state: snapshot() });
  };

  const destroyTransport = (): void => {
    const req = activeReq;
    const res = activeRes;
    activeReq = null;
    activeRes = null;
    if (res) {
      res.removeAllListeners();
      try {
        res.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (req) {
      req.removeAllListeners();
      try {
        req.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  async function resolveEnvVars(
    env: ApiEnvironment | null,
    secrets: SecretResolver,
  ): Promise<{ vars: Record<string, string>; secretValues: string[] }> {
    const vars: Record<string, string> = {};
    const secretValues: string[] = [];
    if (!env) return { vars, secretValues };

    const hasExplicitBaseUrlRow = env.variables.some(
      (v) => v.enabled && v.key.trim() === 'baseUrl',
    );
    if (env.baseUrl?.trim() && !hasExplicitBaseUrlRow) {
      vars.baseUrl = env.baseUrl.trim();
    }

    for (const v of env.variables) {
      if (!v.enabled) continue;
      const key = v.key.trim();
      if (!key) continue;
      if (v.secret) {
        const stored = await secrets.getEnvSecret(env.id, key);
        const val = stored ?? v.value;
        vars[key] = val;
        if (val) secretValues.push(val);
      } else {
        vars[key] = v.value;
      }
    }
    return { vars, secretValues };
  }

  return {
    getState(): SseSessionState {
      return snapshot();
    },

    async connect(options: SseConnectOptions): Promise<SseSessionState> {
      const mySeq = ++connSeq;
      destroyTransport();

      const method: HttpMethod = options.method ?? 'GET';
      const rawUrl = options.url.trim();
      const blockCloudMetadata = options.blockCloudMetadata !== false;

      const { vars, secretValues } = await resolveEnvVars(options.environment, options.secrets);
      if (mySeq !== connSeq || disposed) {
        return snapshot();
      }

      // Build resolved URL + query params
      let resolvedUrl = resolveTemplateString(rawUrl, { variables: vars }).trim();
      if (!resolvedUrl) {
        state = {
          ...createInitialSseState(),
          status: 'error',
          method,
          lastError: 'SSE URL is required.',
        };
        emitState();
        return snapshot();
      }

      // Append enabled query params (preserving #fragment order)
      const queryEntries: Array<[string, string]> = [];
      for (const p of options.params ?? []) {
        if (!p.enabled || !p.key.trim()) continue;
        const k = resolveTemplateString(p.key.trim(), { variables: vars });
        const v = resolveTemplateString(p.value, { variables: vars });
        queryEntries.push([k, v]);
        if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
          secretValues.push(v.trim());
        }
      }

      // Apply auth config
      const headersRecord: Record<string, string> = {};
      const deleteHeaderCI = (rec: Record<string, string>, target: string) => {
        const lower = target.toLowerCase();
        for (const k of Object.keys(rec)) {
          if (k.toLowerCase() === lower) delete rec[k];
        }
      };

      for (const h of options.headers ?? []) {
        if (!h.enabled || !h.key.trim()) continue;
        const key = resolveTemplateString(h.key.trim(), { variables: vars });
        const val = resolveTemplateString(h.value, { variables: vars });
        deleteHeaderCI(headersRecord, key);
        headersRecord[key] = val;
        if (isSensitiveHeaderName(key) && val.trim().length >= 4) {
          const trimmedVal = val.trim();
          secretValues.push(trimmedVal);
          const schemeMatch = /^(?:Bearer|Basic)\s+(.+)$/iu.exec(trimmedVal);
          if (schemeMatch && schemeMatch[1] && schemeMatch[1].trim().length >= 4) {
            secretValues.push(schemeMatch[1].trim());
          }
        }
      }

      const auth = options.auth;
      let authApiKeyHeaderLower: string | null = null;
      if (auth && auth.type === 'bearer' && auth.token) {
        const tok = resolveTemplateString(auth.token, { variables: vars });
        if (tok) {
          deleteHeaderCI(headersRecord, 'Authorization');
          headersRecord['Authorization'] = `Bearer ${tok}`;
          secretValues.push(tok);
        }
      } else if (auth && auth.type === 'basic' && (auth.username || auth.password)) {
        const u = resolveTemplateString(auth.username, { variables: vars });
        const p = resolveTemplateString(auth.password, { variables: vars });
        const encoded = Buffer.from(`${u}:${p}`, 'utf8').toString('base64');
        deleteHeaderCI(headersRecord, 'Authorization');
        headersRecord['Authorization'] = `Basic ${encoded}`;
        if (p) secretValues.push(p);
        secretValues.push(encoded);
      } else if (auth && auth.type === 'apikey' && auth.key && auth.value) {
        const k = resolveTemplateString(auth.key, { variables: vars });
        const v = resolveTemplateString(auth.value, { variables: vars });
        if (v) secretValues.push(v);
        if (auth.in === 'query') {
          queryEntries.push([k, v]);
        } else {
          deleteHeaderCI(headersRecord, k);
          headersRecord[k] = v;
          authApiKeyHeaderLower = k.toLowerCase();
        }
      }

      // Append query params to URL safely
      if (queryEntries.length > 0) {
        try {
          const parsedForQuery = new URL(resolvedUrl);
          for (const [k, v] of queryEntries) {
            parsedForQuery.searchParams.append(k, v);
          }
          resolvedUrl = parsedForQuery.toString();
        } catch {
          // Will be caught by validateRequestUrlSafety below
        }
      }

      collectUrlSecrets(resolvedUrl, secretValues);

      // Prepare request body if applicable
      let requestBodyBuf: Buffer | undefined;
      const bodyCfg = options.body;
      const hasBody = method !== 'GET' && method !== 'HEAD' && bodyCfg && bodyCfg.mode !== 'none';
      if (hasBody && bodyCfg) {
        if (bodyCfg.mode === 'graphql') {
          const gqlRes = buildGraphqlRequestPayload(bodyCfg.graphql, bodyCfg.content, (s) => resolveTemplateString(s, { variables: vars }));
          if (!gqlRes.ok) {
            state = {
              ...createInitialSseState(),
              status: 'error',
              method,
              url: redactUrl(rawUrl, secretValues),
              redactedUrl: redactUrl(resolvedUrl, secretValues),
              lastError: redactSecretsInString(gqlRes.error ?? 'Invalid GraphQL payload.', secretValues),
            };
            emitState();
            return snapshot();
          }
          for (const s of extractGraphqlVariableSecrets(bodyCfg.graphql?.variables ?? '')) {
            secretValues.push(s);
          }
          requestBodyBuf = Buffer.from(gqlRes.json ?? '', 'utf8');
          if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')) {
            headersRecord['Content-Type'] = 'application/json';
          }
        } else if (bodyCfg.mode === 'form-urlencoded') {
          const form = new URLSearchParams();
          for (const row of bodyCfg.formRows ?? []) {
            if (!row.enabled || !row.key.trim()) continue;
            const k = resolveTemplateString(row.key.trim(), { variables: vars });
            const v = resolveTemplateString(row.value, { variables: vars });
            form.append(k, v);
            if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
              secretValues.push(v.trim());
            }
          }
          requestBodyBuf = Buffer.from(form.toString(), 'utf8');
          if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')) {
            headersRecord['Content-Type'] = 'application/x-www-form-urlencoded';
          }
        } else {
          const resolvedBody = resolveTemplateString(bodyCfg.content ?? '', { variables: vars });
          if (resolvedBody) {
            requestBodyBuf = Buffer.from(resolvedBody, 'utf8');
            if (
              bodyCfg.mode === 'json' &&
              !Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')
            ) {
              headersRecord['Content-Type'] = 'application/json';
            }
          }
        }
      }

      // Ensure SSE Accept & Cache-Control headers exist
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'accept')) {
        headersRecord['Accept'] = 'text/event-stream';
      }
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'cache-control')) {
        headersRecord['Cache-Control'] = 'no-cache';
      }
      if (requestBodyBuf && !Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-length')) {
        headersRecord['Content-Length'] = String(requestBodyBuf.byteLength);
      }

      const safeUrl = redactUrl(resolvedUrl, secretValues);
      const startedMs = Date.now();
      const startedAt = new Date(startedMs).toISOString();

      const safety = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
      if (!safety.allowed || !safety.parsed) {
        state = {
          ...createInitialSseState(),
          status: 'error',
          method,
          url: redactUrl(rawUrl, secretValues),
          redactedUrl: safeUrl,
          startedAt,
          lastError: redactSecretsInString(safety.reason ?? 'Blocked SSE target URL.', secretValues),
        };
        emitState();
        return snapshot();
      }

      const lookupImpl: DnsLookupFn =
        options.dnsLookup ??
        (async (host, o) => {
          const raw = await dnsLookupDefault(host, o);
          return Array.isArray(raw) ? raw : [raw];
        });

      const verifyTargetHost = async (targetUrl: URL): Promise<string | null> => {
        if (!blockCloudMetadata) return null;
        if (isIpLiteralHost(targetUrl.hostname)) return null;
        try {
          const records = await lookupImpl(targetUrl.hostname, { all: true });
          for (const rec of records) {
            if (isBlockedIpAddress(rec.address)) {
              return `Blocked SSRF target "${targetUrl.hostname}" (resolved to restricted IP ${rec.address}).`;
            }
          }
          return null;
        } catch (err) {
          return `DNS lookup failed for "${targetUrl.hostname}": ${err instanceof Error ? err.message : String(err)}`;
        }
      };

      const initialDnsError = await verifyTargetHost(safety.parsed);
      if (mySeq !== connSeq || disposed) {
        return snapshot();
      }
      if (initialDnsError) {
        state = {
          ...createInitialSseState(),
          status: 'error',
          method,
          url: redactUrl(rawUrl, secretValues),
          redactedUrl: safeUrl,
          startedAt,
          lastError: redactSecretsInString(initialDnsError, secretValues),
        };
        emitState();
        return snapshot();
      }

      // Commit connecting state only after async pre-checks succeed for current mySeq
      activeSecrets = secretValues;
      state = {
        ...createInitialSseState(),
        status: 'connecting',
        method,
        url: redactUrl(rawUrl, activeSecrets),
        redactedUrl: safeUrl,
        startedAt,
      };
      emitState();

      const safeLookup = buildSafeLookup(blockCloudMetadata, options.dnsLookup);

      const openHop = async (
        targetUrl: URL,
        hopMethod: HttpMethod,
        hopHeaders: Record<string, string>,
        hopBody: Buffer | undefined,
        redirectCount: number,
      ): Promise<SseSessionState> => {
        if (mySeq !== connSeq || disposed) return snapshot();

        return new Promise<SseSessionState>((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve(snapshot());
            }
          };

          const transport = targetUrl.protocol === 'https:' ? https : http;
          const req = transport.request(
            targetUrl,
            {
              method: hopMethod,
              headers: hopHeaders,
              lookup: safeLookup,
              timeout: SSE_CONNECT_TIMEOUT_MS,
            },
            (res) => {
              if (mySeq !== connSeq || disposed) {
                res.destroy();
                finish();
                return;
              }
              activeRes = res;

              const statusCode = res.statusCode ?? 0;
              const statusMessage = res.statusMessage ?? '';
              const locationHeader = res.headers.location;

              // Handle 3xx redirects with per-hop SSRF + DNS re-validation
              if (
                statusCode >= 300 &&
                statusCode < 400 &&
                typeof locationHeader === 'string' &&
                locationHeader.trim()
              ) {
                res.resume();
                if (redirectCount >= SSE_MAX_REDIRECTS) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'error',
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: `Too many redirects (exceeded ${SSE_MAX_REDIRECTS} hops).`,
                  };
                  emitState();
                  finish();
                  return;
                }

                let nextUrl: URL;
                try {
                  nextUrl = new URL(locationHeader, targetUrl);
                } catch {
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'error',
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: `Invalid redirect URL: ${redactUrl(locationHeader, activeSecrets)}`,
                  };
                  emitState();
                  finish();
                  return;
                }

                collectUrlSecrets(nextUrl.toString(), activeSecrets);
                const hopSafety = validateRequestUrlSafety(nextUrl.toString(), {
                  blockCloudMetadata,
                });
                if (!hopSafety.allowed || !hopSafety.parsed) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'error',
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: redactSecretsInString(
                      hopSafety.reason ?? 'Blocked redirect target.',
                      activeSecrets,
                    ),
                  };
                  emitState();
                  finish();
                  return;
                }

                const nextHeaders: Record<string, string> = { ...hopHeaders };
                const crossOrigin = nextUrl.origin !== targetUrl.origin;
                if (crossOrigin) {
                  for (const k of Object.keys(nextHeaders)) {
                    const lower = k.toLowerCase();
                    if (
                      isSensitiveHeaderName(k) ||
                      (authApiKeyHeaderLower !== null && lower === authApiKeyHeaderLower)
                    ) {
                      delete nextHeaders[k];
                    }
                  }
                }
                const nextMethod: HttpMethod =
                  statusCode === 303 || ((statusCode === 301 || statusCode === 302) && hopMethod === 'POST')
                    ? 'GET'
                    : hopMethod;
                const nextBody = nextMethod === 'GET' || nextMethod === 'HEAD' ? undefined : hopBody;
                if (!nextBody) {
                  for (const k of Object.keys(nextHeaders)) {
                    if (k.toLowerCase() === 'content-length') delete nextHeaders[k];
                  }
                }

                destroyTransport();
                void verifyTargetHost(nextUrl).then((dnsErr) => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  if (dnsErr) {
                    destroyTransport();
                    state = {
                      ...state,
                      status: 'error',
                      httpStatus: statusCode,
                      statusText: statusMessage,
                      completedAt: new Date().toISOString(),
                      durationMs: Date.now() - startedMs,
                      lastError: redactSecretsInString(dnsErr, activeSecrets),
                    };
                    emitState();
                    finish();
                    return;
                  }
                  state = {
                    ...state,
                    redactedUrl: redactUrl(nextUrl.toString(), activeSecrets),
                  };
                  void openHop(nextUrl, nextMethod, nextHeaders, nextBody, redirectCount + 1).then(
                    () => finish(),
                  );
                });
                return;
              }

              // Connected — disable idle handshake timeout once headers arrive
              req.setTimeout(0);
              const safeHeaders = redactHeadersRecord(
                flattenResponseHeaders(res.headers),
                activeSecrets,
              );

              // Non-2xx HTTP responses: read short error body and surface cleanly as error
              if (statusCode < 200 || statusCode >= 300) {
                const errChunks: Buffer[] = [];
                let errBytes = 0;
                res.on('data', (chunk: Buffer) => {
                  if (errBytes < 16_384) {
                    errChunks.push(chunk);
                    errBytes += chunk.byteLength;
                  }
                });
                res.on('end', () => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  destroyTransport();
                  const rawErrText = Buffer.concat(errChunks).toString('utf8').trim().slice(0, 1000);
                  const safeErrBody = rawErrText ? redactSseText(rawErrText, activeSecrets) : '';
                  state = {
                    ...state,
                    status: 'error',
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    responseHeaders: safeHeaders,
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: safeErrBody
                      ? `HTTP ${statusCode} ${statusMessage}: ${safeErrBody}`
                      : `HTTP ${statusCode} ${statusMessage}`.trim(),
                  };
                  emitState();
                  finish();
                });
                res.on('error', (err) => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'error',
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    responseHeaders: safeHeaders,
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: redactSecretsInString(err.message || 'SSE response error', activeSecrets),
                  };
                  emitState();
                  finish();
                });
                return;
              }

              // 2xx streaming response!
              state = {
                ...state,
                status: 'streaming',
                httpStatus: statusCode,
                statusText: statusMessage,
                responseHeaders: safeHeaders,
              };
              emitState();
              finish();

              const parser = createSseParser(MAX_SSE_EVENT_CHARS);
              const decoder = new TextDecoder('utf-8');

              const emitParsedEvents = (events: ReturnType<typeof parser.feed>): void => {
                for (const parsed of events) {
                  if (mySeq !== connSeq || disposed) return;
                  const seq = state.eventCount + 1;
                  const nowMs = Date.now();
                  const elapsedMs = nowMs - startedMs;
                  if (state.ttftMs === undefined) {
                    state.ttftMs = elapsedMs;
                  }

                  const safeData = redactSseText(parsed.data, activeSecrets);
                  const safeEventName = redactSecretsInString(parsed.event, activeSecrets);
                  const safeEventId =
                    parsed.eventId !== undefined
                      ? redactSecretsInString(parsed.eventId, activeSecrets)
                      : undefined;

                  const llm = extractLlmStreamDelta(safeData, safeEventName);
                  let aggregatedText = state.aggregatedText;
                  let aggregatedReasoning = state.aggregatedReasoning;
                  let aggregatedTruncated = Boolean(state.aggregatedTruncated);

                  if (llm.text) {
                    const nextText = appendCapped(
                      aggregatedText,
                      llm.text,
                      MAX_SSE_AGGREGATED_CHARS,
                    );
                    aggregatedText = nextText.value;
                    if (nextText.truncated) aggregatedTruncated = true;
                  }
                  if (llm.reasoning) {
                    const nextReason = appendCapped(
                      aggregatedReasoning,
                      llm.reasoning,
                      MAX_SSE_AGGREGATED_CHARS,
                    );
                    aggregatedReasoning = nextReason.value;
                    if (nextReason.truncated) aggregatedTruncated = true;
                  }

                  const record: SseEventRecord = {
                    id: randomUUID(),
                    seq,
                    event: safeEventName,
                    ...(safeEventId !== undefined ? { eventId: safeEventId } : {}),
                    ...(parsed.retryMs !== undefined ? { retryMs: parsed.retryMs } : {}),
                    data: safeData,
                    sizeBytes: parsed.sizeBytes,
                    ...(parsed.truncated ? { truncated: true } : {}),
                    timestamp: new Date(nowMs).toISOString(),
                    elapsedMs,
                    ...(llm.text ? { llmDelta: llm.text } : {}),
                    ...(llm.reasoning ? { llmReasoningDelta: llm.reasoning } : {}),
                  };

                  let nextEvents = [...state.events, record];
                  let dropped = state.droppedEvents;
                  if (nextEvents.length > MAX_SSE_EVENTS) {
                    dropped += nextEvents.length - MAX_SSE_EVENTS;
                    nextEvents = nextEvents.slice(nextEvents.length - MAX_SSE_EVENTS);
                  }

                  state = {
                    ...state,
                    durationMs: elapsedMs,
                    eventCount: seq,
                    droppedEvents: dropped,
                    aggregatedText,
                    aggregatedReasoning,
                    ...(aggregatedTruncated ? { aggregatedTruncated: true } : {}),
                    events: nextEvents,
                  };

                  if (!disposed) {
                    onEvent({
                      type: 'event',
                      event: record,
                      stats: {
                        ttftMs: state.ttftMs,
                        durationMs: elapsedMs,
                        totalBytes: state.totalBytes,
                        eventCount: state.eventCount,
                        droppedEvents: state.droppedEvents,
                        ...(state.aggregatedTruncated ? { aggregatedTruncated: true } : {}),
                      },
                    });
                  }
                }
              };

              res.on('data', (chunk: Buffer) => {
                if (mySeq !== connSeq || disposed) return;
                const chunkBytes = chunk.byteLength;
                state.totalBytes += chunkBytes;
                if (state.ttftMs === undefined && chunkBytes > 0) {
                  state.ttftMs = Date.now() - startedMs;
                }

                if (state.totalBytes > SSE_MAX_TOTAL_BYTES) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'stopped',
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: `SSE stream reached safety cap (${Math.round(SSE_MAX_TOTAL_BYTES / (1024 * 1024))} MiB) and was stopped automatically.`,
                  };
                  emitState();
                  return;
                }

                const textChunk = decoder.decode(chunk, { stream: true });
                const events = parser.feed(textChunk);
                if (events.length > 0) {
                  emitParsedEvents(events);
                }
              });

              res.on('end', () => {
                if (mySeq !== connSeq || disposed) return;
                const trailing = decoder.decode();
                if (trailing) {
                  const evs = parser.feed(trailing);
                  if (evs.length > 0) emitParsedEvents(evs);
                }
                const flushed = parser.flush();
                if (flushed.length > 0) emitParsedEvents(flushed);

                destroyTransport();
                state = {
                  ...state,
                  status: 'completed',
                  completedAt: new Date().toISOString(),
                  durationMs: Date.now() - startedMs,
                };
                emitState();
              });

              res.on('error', (err) => {
                if (mySeq !== connSeq || disposed) return;
                destroyTransport();
                state = {
                  ...state,
                  status: 'error',
                  completedAt: new Date().toISOString(),
                  durationMs: Date.now() - startedMs,
                  lastError: redactSecretsInString(err.message || 'SSE stream interrupted.', activeSecrets),
                };
                emitState();
              });

              res.on('close', () => {
                if (mySeq !== connSeq || disposed) return;
                if (state.status === 'streaming' && !res.complete) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: 'error',
                    completedAt: new Date().toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: 'SSE connection closed prematurely before stream ended.',
                  };
                  emitState();
                }
              });
            },
          );

          activeReq = req;

          req.on('timeout', () => {
            if (mySeq !== connSeq || disposed) {
              finish();
              return;
            }
            destroyTransport();
            state = {
              ...state,
              status: 'error',
              completedAt: new Date().toISOString(),
              durationMs: Date.now() - startedMs,
              lastError: `SSE connection timed out after ${SSE_CONNECT_TIMEOUT_MS}ms.`,
            };
            emitState();
            finish();
          });

          req.on('error', (err) => {
            if (mySeq !== connSeq || disposed) {
              finish();
              return;
            }
            destroyTransport();
            state = {
              ...state,
              status: 'error',
              completedAt: new Date().toISOString(),
              durationMs: Date.now() - startedMs,
              lastError: redactSecretsInString(err.message || 'SSE connection failed.', activeSecrets),
            };
            emitState();
            finish();
          });

          if (hopBody && hopBody.byteLength > 0) {
            req.write(hopBody);
          }
          req.end();
        });
      };

      return openHop(safety.parsed, method, headersRecord, requestBodyBuf, 0);
    },

    stop(): SseSessionState {
      connSeq += 1;
      destroyTransport();
      activeSecrets = [];
      if (state.status === 'connecting' || state.status === 'streaming') {
        const startedMs = state.startedAt ? Date.parse(state.startedAt) : Date.now();
        state = {
          ...state,
          status: 'stopped',
          completedAt: new Date().toISOString(),
          durationMs: Number.isFinite(startedMs) ? Math.max(0, Date.now() - startedMs) : state.durationMs,
        };
        emitState();
      }
      return snapshot();
    },

    clear(): SseSessionState {
      state = {
        ...state,
        events: [],
        eventCount: 0,
        droppedEvents: 0,
        totalBytes: 0,
        aggregatedText: '',
        aggregatedReasoning: '',
        aggregatedTruncated: false,
        lastError: undefined,
      };
      emitState();
      return snapshot();
    },

    dispose(): void {
      disposed = true;
      connSeq += 1;
      destroyTransport();
      activeSecrets = [];
    },
  };
}
