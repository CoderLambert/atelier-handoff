/**
 * @file 提供 API Studio 后端 Worker 的 SSE (Server-Sent Events) 实时流式调试会话管理器。
 * @implementation 基于 Node 原生 http/https 实现带 SSRF 云元数据与 DNS Rebinding 双重拦截、3xx 重定向逐跳校验与跨源敏感头剥离、WHATWG 增量 SSE 解析、AI/LLM 增量文本聚合与全链路脱敏的流式会话引擎。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {
  isSensitiveHeaderName,
  redactHeadersRecord,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import { redactSseText } from '../shared/sse.js';
import { isBlockedIpAddress, isIpLiteralHost, validateRequestUrlSafety } from '../shared/ssrf.js';
import type { HttpMethod, SseEventPayload, SseSessionState } from '../shared/types.js';
import type { DnsLookupFn } from './http-executor.js';
import { buildSseRequestSpec } from './sse/request-builder.js';
import { attachSseStreamHandlers } from './sse/stream-parser.js';
import {
  SSE_CONNECT_TIMEOUT_MS,
  SSE_MAX_REDIRECTS,
  buildSafeLookup,
  collectUrlSecrets,
  createInitialSseState,
  flattenResponseHeaders,
  resolveSseEnvVars,
  type SseClientManager,
  type SseConnectOptions,
} from './sse/transport.js';

export type { SseClientManager, SseConnectOptions };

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

      const { vars, secretValues } = await resolveSseEnvVars(options.environment, options.secrets);
      if (mySeq !== connSeq || disposed) {
        return snapshot();
      }

      const startedMs = Date.now();
      const startedAt = new Date(startedMs).toISOString();

      const reqSpec = buildSseRequestSpec({
        options,
        method,
        rawUrl,
        blockCloudMetadata,
        vars,
        secretValues,
        startedAt,
      });
      if (!reqSpec.ok) {
        state = reqSpec.errorState;
        emitState();
        return snapshot();
      }

      const { parsedUrl, safeUrl, headersRecord, requestBodyBuf, authApiKeyHeaderLower } = reqSpec;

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

      const initialDnsError = await verifyTargetHost(parsedUrl);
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
                  statusCode === 303 ||
                  ((statusCode === 301 || statusCode === 302) && hopMethod === 'POST')
                    ? 'GET'
                    : hopMethod;
                const nextBody =
                  nextMethod === 'GET' || nextMethod === 'HEAD' ? undefined : hopBody;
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
                  const rawErrText = Buffer.concat(errChunks)
                    .toString('utf8')
                    .trim()
                    .slice(0, 1000);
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
                    lastError: redactSecretsInString(
                      err.message || 'SSE response error',
                      activeSecrets,
                    ),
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

              attachSseStreamHandlers({
                res,
                startedMs,
                isStale: () => mySeq !== connSeq || disposed,
                isDisposed: () => disposed,
                getState: () => state,
                setState: (next) => {
                  state = next;
                },
                getActiveSecrets: () => activeSecrets,
                destroyTransport,
                emitState,
                onEvent,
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
              lastError: redactSecretsInString(
                err.message || 'SSE connection failed.',
                activeSecrets,
              ),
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

      return openHop(parsedUrl, method, headersRecord, requestBodyBuf, 0);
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
          durationMs: Number.isFinite(startedMs)
            ? Math.max(0, Date.now() - startedMs)
            : state.durationMs,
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
