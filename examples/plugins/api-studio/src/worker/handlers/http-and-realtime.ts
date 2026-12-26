/**
 * @file examples/plugins/api-studio/src/worker/handlers/http-and-realtime.ts
 * @implementation 处理 HTTP 请求代理、压测（Load Test）、GraphQL Introspection、本地 Mock Server 以及 WebSocket/SSE 实时连接 RPC。
 * @updated 2026-12-26
 */

import { randomUUID } from 'node:crypto';
import {
  MAX_LOAD_TEST_DURATION_MS,
  clampLoadTestConfig,
  computeLatencyStats,
} from '../../shared/load-test.js';
import { applySetCookiesToJar } from '../../shared/cookie-jar.js';
import { GRAPHQL_INTROSPECTION_QUERY, parseGraphqlIntrospection } from '../../shared/graphql.js';
import { redactSecretsInString, redactUrl } from '../../shared/redaction.js';
import { resolveTemplateString } from '../../shared/template.js';
import {
  type ApiEndpoint,
  type HttpMethod,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
} from '../../shared/types.js';
import { buildRedactedResponseForMcp, executeHttpRequest } from '../http-executor.js';
import { buildSafeSnapshot, secretResolver, upsertNonSecretEnvVar } from '../credentials.js';
import { resolveSchemaRootDocForCollection } from '../collection-runner.js';
import {
  METHOD_SET,
  findEndpointById,
  mockServer,
  pushHistory,
  resolveActiveEnvironment,
  sseClient,
  workerState,
  wsClient,
} from '../runtime-state.js';

export async function handleHttpAndRealtimeRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'http.send': {
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object') {
        throw new Error('endpoint object is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const sendColId =
        (typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null) ??
        workerState.studioDb?.getEndpoint(endpoint.id)?.collectionId ??
        findEndpointById(endpoint.id)?.collection.id ??
        workerState.activeCollectionId;
      const sendCol = sendColId
        ? (workerState.collections.find((c) => c.id === sendColId) ?? null)
        : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: sendCol,
        environment: env,
        secrets: secretResolver,
        cookieJar: workerState.cookies,
        schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        blockCloudMetadata: input.blockCloudMetadata !== false,
        onNonSecretExtracted: upsertNonSecretEnvVar,
      });
      if (result.updatedCookieJar) {
        workerState.cookies = result.updatedCookieJar;
        workerState.studioDb?.setMeta('cookieJar', workerState.cookies);
      }
      pushHistory(result.historyEntry);
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      return {
        response: buildRedactedResponseForMcp(result.response, result.secretValues),
        historyEntry: result.historyEntry,
        extractedNonSecrets: result.extractedNonSecrets,
        extractedSecrets: result.extractedSecrets,
        snapshot,
      };
    }

    case 'http.loadTest.cancel': {
      if (!workerState.activeLoadTestController) return { ok: true, cancelled: false };
      workerState.activeLoadTestController.abort(new Error('Load test cancelled by user.'));
      return { ok: true, cancelled: true };
    }

    case 'http.loadTest': {
      if (workerState.activeLoadTestController) {
        throw new Error(
          'A load test is already in progress. Wait for it to finish before starting another.',
        );
      }
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object' || !String(endpoint.url ?? '').trim()) {
        throw new Error('endpoint object with a non-empty url is required.');
      }
      const loadController = new AbortController();
      workerState.activeLoadTestController = loadController;
      try {
        const cfg = clampLoadTestConfig({
          totalRequests: typeof input.totalRequests === 'number' ? input.totalRequests : undefined,
          concurrency: typeof input.concurrency === 'number' ? input.concurrency : undefined,
          timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        });
        const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
        const env = resolveActiveEnvironment(envId);
        const sendColId =
          (typeof input.collectionId === 'string' && input.collectionId.trim()
            ? input.collectionId.trim()
            : null) ??
          workerState.studioDb?.getEndpoint(endpoint.id)?.collectionId ??
          findEndpointById(endpoint.id)?.collection.id ??
          workerState.activeCollectionId;
        const sendCol = sendColId
          ? (workerState.collections.find((c) => c.id === sendColId) ?? null)
          : null;
        const readonlySecrets = {
          ...secretResolver,
          setEnvSecret: async () => {},
          setOAuth2Tokens: async () => {},
        };

        const latenciesMs: number[] = [];
        const statusCounts: Record<string, number> = {};
        const sampleErrors: string[] = [];
        let successCount = 0;
        let errorCount = 0;
        let nextIdx = 0;
        let cancelled = false;
        let redactedFinalUrl = redactUrl(endpoint.url);
        const startedAtMs = Date.now();

        const worker = async (): Promise<void> => {
          while (true) {
            if (
              loadController.signal.aborted ||
              Date.now() - startedAtMs >= MAX_LOAD_TEST_DURATION_MS
            ) {
              cancelled = true;
              return;
            }
            const idx = nextIdx;
            if (idx >= cfg.totalRequests) return;
            nextIdx += 1;

            const remaining = MAX_LOAD_TEST_DURATION_MS - (Date.now() - startedAtMs);
            if (remaining <= 0) {
              cancelled = true;
              return;
            }
            const reqTimeout = Math.min(cfg.timeoutMs, remaining);
            const budgetedEndpoint: ApiEndpoint =
              endpoint.settings?.timeoutMs && endpoint.settings.timeoutMs > reqTimeout
                ? { ...endpoint, settings: { ...endpoint.settings, timeoutMs: reqTimeout } }
                : endpoint;
            const execRes = await executeHttpRequest({
              endpoint: budgetedEndpoint,
              collection: sendCol,
              environment: env,
              secrets: readonlySecrets,
              cookieJar: workerState.cookies,
              schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
              resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
              timeoutMs: reqTimeout,
              allowLongTimeout: true,
              blockCloudMetadata: true,
              signal: loadController.signal,
              onNonSecretExtracted: undefined,
            });
            if (loadController.signal.aborted) {
              cancelled = true;
              return;
            }
            redactedFinalUrl = redactUrl(
              execRes.response.resolvedUrl || endpoint.url,
              execRes.secretValues,
            );
            latenciesMs.push(execRes.response.durationMs);
            if (execRes.response.status !== null) {
              const key = String(execRes.response.status);
              statusCounts[key] = (statusCounts[key] ?? 0) + 1;
            } else {
              statusCounts['ERR'] = (statusCounts['ERR'] ?? 0) + 1;
            }
            if (!execRes.response.error && execRes.response.ok) {
              successCount += 1;
            } else {
              errorCount += 1;
              if (sampleErrors.length < 5) {
                const rawErr =
                  execRes.response.error ||
                  (execRes.response.status !== null
                    ? `HTTP ${execRes.response.status}`
                    : 'Request failed');
                const cleanErr = redactSecretsInString(rawErr, execRes.secretValues);
                if (!sampleErrors.includes(cleanErr)) sampleErrors.push(cleanErr);
              }
            }
          }
        };

        const pool = Array.from({ length: cfg.concurrency }, () => worker());
        await Promise.all(pool);

        return computeLatencyStats({
          url: redactedFinalUrl,
          method: endpoint.method,
          totalPlanned: cfg.totalRequests,
          concurrency: cfg.concurrency,
          latenciesMs,
          totalDurationMs: Date.now() - startedAtMs,
          successCount,
          errorCount,
          cancelled,
          statusCounts,
          sampleErrors,
        });
      } finally {
        if (workerState.activeLoadTestController === loadController) {
          workerState.activeLoadTestController = null;
        }
      }
    }

    case 'graphql.introspect': {
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object' || !String(endpoint.url ?? '').trim()) {
        throw new Error('endpoint object with a non-empty url is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : workerState.activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const introspectEndpoint: ApiEndpoint = {
        ...endpoint,
        method: 'POST',
        body: {
          mode: 'graphql',
          content: '',
          graphql: {
            query: GRAPHQL_INTROSPECTION_QUERY,
            operationName: 'IntrospectionQuery',
            variables: '',
          },
        },
        assertions: [],
        extractions: [],
      };
      const gqlColId =
        (typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null) ??
        findEndpointById(endpoint.id)?.collection.id ??
        workerState.activeCollectionId;
      const gqlCol = gqlColId
        ? (workerState.collections.find((c) => c.id === gqlColId) ?? null)
        : null;
      const result = await executeHttpRequest({
        endpoint: introspectEndpoint,
        collection: gqlCol,
        environment: env,
        secrets: secretResolver,
        timeoutMs:
          typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
            ? Math.min(Math.max(Math.round(input.timeoutMs), 1_000), 60_000)
            : 15_000,
        blockCloudMetadata: true,
      });
      const sourceUrl = redactUrl(result.response.resolvedUrl || endpoint.url, result.secretValues);
      if (result.response.error) {
        return {
          ok: false,
          error: redactSecretsInString(result.response.error, result.secretValues),
          status: result.response.status,
          sourceUrl,
        };
      }
      const parsed = parseGraphqlIntrospection(result.response.body);
      if (!parsed.ok) {
        const statusPrefix =
          (result.response.status ?? 0) >= 400
            ? `HTTP ${result.response.status} ${result.response.statusText}: `
            : '';
        return {
          ok: false,
          error: redactSecretsInString(`${statusPrefix}${parsed.error}`, result.secretValues),
          status: result.response.status,
          sourceUrl,
        };
      }
      return {
        ok: true,
        schema: parsed.schema,
        durationMs: result.response.durationMs,
        status: result.response.status,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
      };
    }

    case 'mock.start': {
      const port = typeof input.port === 'number' ? input.port : 0;
      return await mockServer.start(
        workerState.studioDb
          ? workerState.studioDb.loadAllFullCollections()
          : workerState.collections,
        port,
      );
    }

    case 'mock.stop': {
      return await mockServer.stop();
    }

    case 'mock.status':
    case 'mock.keepalive': {
      return mockServer.getState();
    }

    /* ── WebSocket Real-Time Debugger ── */

    case 'ws.getState':
    case 'ws.keepalive': {
      return wsClient.getState();
    }

    case 'ws.connect': {
      const url = typeof input.url === 'string' ? input.url : '';
      const headers = Array.isArray(input.headers)
        ? (input.headers as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const protocols = Array.isArray(input.protocols)
        ? input.protocols.filter((p): p is string => typeof p === 'string')
        : [];
      const heartbeat =
        input.heartbeat && typeof input.heartbeat === 'object'
          ? (input.heartbeat as Partial<WsHeartbeatConfig>)
          : undefined;
      const reconnect =
        input.reconnect && typeof input.reconnect === 'object'
          ? (input.reconnect as Partial<WsReconnectConfig>)
          : undefined;
      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
      return await wsClient.connect({
        url,
        headers,
        protocols,
        heartbeat,
        reconnect,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: true,
      });
    }

    case 'ws.send': {
      const payload = typeof input.payload === 'string' ? input.payload : '';
      return wsClient.send(payload);
    }

    case 'ws.disconnect': {
      const code = typeof input.code === 'number' ? input.code : undefined;
      const reason = typeof input.reason === 'string' ? input.reason : undefined;
      return wsClient.disconnect(code, reason);
    }

    case 'ws.clear': {
      return wsClient.clear();
    }

    /* ── SSE Real-Time Stream Debugger ── */

    case 'sse.getState':
    case 'sse.keepalive': {
      return sseClient.getState();
    }

    case 'sse.connect': {
      const rawMethod = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
      const method = (METHOD_SET.has(rawMethod) ? rawMethod : 'GET') as HttpMethod;
      const url = typeof input.url === 'string' ? input.url : '';
      const params = Array.isArray(input.params)
        ? (input.params as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const headers = Array.isArray(input.headers)
        ? (input.headers as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const auth =
        input.auth && typeof input.auth === 'object'
          ? (input.auth as ApiEndpoint['auth'])
          : undefined;
      const body =
        input.body && typeof input.body === 'object'
          ? (input.body as ApiEndpoint['body'])
          : undefined;
      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
      return await sseClient.connect({
        method,
        url,
        params,
        headers,
        auth,
        body,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
    }

    case 'sse.stop': {
      return sseClient.stop();
    }

    case 'sse.clear': {
      return sseClient.clear();
    }

    /* ── Slash Commands ── */

    default:
      throw new Error(`Unhandled http/realtime RPC: ${method}`);
  }
}
