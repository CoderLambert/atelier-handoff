/**
 * @file examples/plugins/api-studio/src/worker/index.ts
 * @implementation API Studio Tier 2 ExtensionHost Worker 入口分发器：将 RPC 与流式协议路由至集合/Schema、凭据导入、HTTP/实时连接及命令/MCP 工具子模块，并管理进程 IPC 与优雅退出。
 * @updated 2026-12-26
 */

import { PLUGIN_ID } from '../shared/types.js';
import { buildBootstrapPayload, buildSafeSnapshot } from './credentials.js';
import { drainStream, handleStreamOpen } from './collection-runner.js';
import { handleAuthRpc } from './handlers/auth.js';
import { handleCollectionsRpc } from './handlers/collections.js';
import { handleCommandsRpc } from './handlers/commands.js';
import { handleHttpRpc } from './handlers/http.js';
import { handleImportRpc } from './handlers/import.js';
import { handleRealtimeRpc } from './handlers/realtime.js';
import { handleSchemasRpc } from './handlers/schemas.js';
import { handleToolsRpc } from './handlers/tools.js';
import {
  activeStreams,
  bridge,
  mockServer,
  shutdownWorkerResources,
  workerState,
} from './runtime-state.js';

async function handleRpc(method: string, rawParams: unknown): Promise<unknown> {
  const input =
    rawParams && typeof rawParams === 'object' ? (rawParams as Record<string, unknown>) : {};

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        collections: workerState.collections.length,
        environments: workerState.environments.length,
        mockRunning: mockServer.getState().running,
      };

    case 'state.get':
      return await buildSafeSnapshot();

    case 'workspace.bootstrap': {
      const requestedCollectionId =
        typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null;
      return await buildBootstrapPayload(requestedCollectionId);
    }

    case 'collections.getIndex':
    case 'collections.setActive':
    case 'collections.upsert':
    case 'collections.delete':
    case 'folders.upsert':
    case 'collections.updateMeta':
    case 'endpoints.get':
    case 'endpoints.upsert':
    case 'endpoints.delete':
    case 'environments.save':
    case 'history.append':
    case 'history.clear':
    case 'state.migrateFromKv':
    case 'state.syncChunk':
    case 'state.sync':
      return await handleCollectionsRpc(method, input);

    case 'schemas.list':
    case 'schemas.get':
    case 'schemas.getMap':
    case 'schemas.upsert':
    case 'schemas.delete':
    case 'schemas.usages':
      return await handleSchemasRpc(method, input);

    case 'secrets.setEndpointAuth':
    case 'secrets.setScopedAuth':
    case 'oauth2.fetchToken':
    case 'oauth2.startPkce':
    case 'oauth2.pollPkce':
    case 'oauth2.exchangeCode':
    case 'oauth2.clearToken':
    case 'env.setSecret':
    case 'env.deleteSecret':
    case 'cookies.upsert':
    case 'cookies.delete':
    case 'cookies.clear':
      return await handleAuthRpc(method, input);

    case 'apifox.setConfig':
    case 'apifox.sync':
    case 'import.previewParse':
    case 'import.previewUrl':
    case 'import.parse':
    case 'import.fetchUrl':
    case 'hub.importOfficialSpec':
    case 'workspace.scan':
      return await handleImportRpc(method, input);

    case 'http.send':
    case 'http.loadTest.cancel':
    case 'http.loadTest':
    case 'graphql.introspect':
      return await handleHttpRpc(method, input);

    case 'mock.start':
    case 'mock.stop':
    case 'mock.status':
    case 'mock.keepalive':
    case 'ws.getState':
    case 'ws.keepalive':
    case 'ws.connect':
    case 'ws.send':
    case 'ws.disconnect':
    case 'ws.clear':
    case 'sse.getState':
    case 'sse.keepalive':
    case 'sse.connect':
    case 'sse.stop':
    case 'sse.clear':
      return await handleRealtimeRpc(method, input);

    case 'commands.apiScan':
    case 'commands.apiRun':
      return await handleCommandsRpc(method, input);

    case 'tools.listEndpoints':
    case 'tools.getEndpoint':
    case 'tools.sendRequest':
    case 'tools.runCollection':
    case 'tools.listSchemas':
    case 'tools.getSchema':
    case 'tools.schemaUsages':
      return await handleToolsRpc(method, input);

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

/* ── IPC Message Loop ── */

process.on('message', (msg: unknown) => {
  void (async () => {
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;

    if (record.kind === 'host-result' && typeof record.id === 'string') {
      bridge.handleHostResult({
        id: record.id,
        ok: Boolean(record.ok),
        result: record.result,
        error: record.error as { code?: string; message?: string } | undefined,
      });
      return;
    }

    if (
      record.kind === 'stream.open' &&
      typeof record.streamId === 'string' &&
      typeof record.method === 'string'
    ) {
      void handleStreamOpen(record.streamId, record.method, record.params);
      return;
    }

    if (record.kind === 'stream.ack' && typeof record.streamId === 'string') {
      const state = activeStreams.get(record.streamId);
      if (state) {
        state.ackedBytes += Number(record.bytes) || 0;
        drainStream(state);
      }
      return;
    }

    if (record.kind === 'stream.cancel' && typeof record.streamId === 'string') {
      const state = activeStreams.get(record.streamId);
      if (state) {
        state.cancelled = true;
        state.queue = [];
        activeStreams.delete(record.streamId);
      }
      return;
    }

    if (typeof record.id === 'string' && typeof record.method === 'string') {
      try {
        const result = await handleRpc(record.method, record.params);
        process.send?.({ id: record.id, ok: true, result });
      } catch (error) {
        process.send?.({
          id: record.id,
          ok: false,
          error: {
            code: 'WORKER_ERROR',
            message: error instanceof Error ? error.message : String(error),
          },
        });
      }
    }
  })();
});

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

declare global {
  var __ATELIER_WORKER_HOST__:
    | { onShutdown?: (fn: () => Promise<void> | void) => void }
    | undefined;
}
globalThis.__ATELIER_WORKER_HOST__?.onShutdown?.(() => shutdownWorkerResources());

process.on('beforeExit', () => {
  void shutdownWorkerResources();
});
