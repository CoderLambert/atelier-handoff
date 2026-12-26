/**
 * @file examples/plugins/api-studio/src/worker/handlers/realtime.ts
 * @implementation 处理本地 Mock Server 与 WebSocket/SSE 实时连接 Worker RPC。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  type ApiEndpoint,
  type HttpMethod,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
} from '../../shared/types.js';
import { secretResolver } from '../credentials.js';
import {
  METHOD_SET,
  mockServer,
  resolveActiveEnvironment,
  sseClient,
  workerState,
  wsClient,
} from '../runtime-state.js';

export async function handleRealtimeRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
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

    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}
