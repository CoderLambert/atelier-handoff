/**
 * @file examples/plugins/api-studio/src/client/store/actions-requests.ts
 * @implementation API Studio 单次 HTTP 请求、压测与流式集合批量执行动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type HistoryEntry,
  type HttpResponseRecord,
  type WorkspaceSnapshot,
} from '../../shared/types.js';
import type { LoadTestSummary } from '../../shared/load-test.js';
import type { ApiStudioStoreController, StoreHydration, StoreRuntime } from './types.js';

export type RequestsActionKeys =
  | 'runLoadTest'
  | 'cancelLoadTest'
  | 'sendActiveRequest'
  | 'runCollectionStream'
  | 'cancelCollectionRun'
  | 'clearBatchRun';

export function createRequestsActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], RequestsActionKeys> {
  return {
    async runLoadTest(config) {
      const tab = runtime.getState().tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!tab) throw new Error('No active endpoint tab.');
      return await runtime.sdk.worker.call<LoadTestSummary>('http.loadTest', {
        endpoint: tab.endpoint,
        collectionId: tab.collectionId,
        envId: runtime.getState().activeEnvId,
        totalRequests: config.totalRequests,
        concurrency: config.concurrency,
        timeoutMs: config.timeoutMs,
      });
    },
    async cancelLoadTest() {
      try {
        await runtime.sdk.worker.call('http.loadTest.cancel', {});
      } catch {
        // Ignore cancel errors if worker already finished
      }
    },
    async sendActiveRequest() {
      const initialTab = runtime
        .getState()
        .tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!initialTab || initialTab.sending) return;
      const tabId = initialTab.tabId;
      const startCollectionsVersion = runtime.refs.collectionsVersion;

      runtime.setState({
        error: null,
        batchRun: null,
        tabs: runtime.getState().tabs.map((t) => (t.tabId === tabId ? { ...t, sending: true } : t)),
      });

      try {
        if (
          runtime.refs.workerStorageMode === 'sqlite' &&
          initialTab.collectionId &&
          !runtime.refs.hydratedEndpointIds.has(initialTab.endpoint.id)
        ) {
          await hydration.ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
        }
        const tab = runtime.getState().tabs.find((t) => t.tabId === tabId) ?? initialTab;
        const res = await runtime.sdk.worker.call<{
          response: HttpResponseRecord;
          historyEntry: HistoryEntry;
          extractedNonSecrets: Array<{ key: string; value: string }>;
          extractedSecrets: string[];
          snapshot: WorkspaceSnapshot;
        }>(
          'http.send',
          {
            endpoint: tab.endpoint,
            envId: runtime.getState().activeEnvId,
          },
          { projectId: runtime.getState().projectId },
        );

        const collectionsChanged = runtime.refs.collectionsVersion !== startCollectionsVersion;
        hydration.applySnapshot(res.snapshot, { preserveCollections: collectionsChanged });
        runtime.setState({
          tabs: runtime
            .getState()
            .tabs.map((t) =>
              t.tabId === tabId ? { ...t, sending: false, response: res.response } : t,
            ),
        });
        await hydration.persistState(
          collectionsChanged
            ? { ...res.snapshot, collections: runtime.getState().collections }
            : res.snapshot,
          res.snapshot.history,
        );

        if (res.extractedNonSecrets.length > 0 || res.extractedSecrets.length > 0) {
          const names = [
            ...res.extractedNonSecrets.map((x) => x.key),
            ...res.extractedSecrets.map((k) => `${k} (secret)`),
          ];
          runtime.sdk.ui.toast({
            message: `Extracted: ${names.join(', ')}`,
            tone: 'info',
            durationMs: 2500,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        runtime.setState({
          tabs: runtime.getState().tabs.map((t) =>
            t.tabId === tabId
              ? {
                  ...t,
                  sending: false,
                  response: {
                    status: null,
                    statusText: 'Error',
                    ok: false,
                    durationMs: 0,
                    sizeBytes: 0,
                    truncated: false,
                    headers: {},
                    body: '',
                    contentType: '',
                    error: msg,
                    assertions: [],
                    extractions: [],
                    resolvedUrl: t.endpoint.url,
                    timestamp: new Date().toISOString(),
                  },
                }
              : t,
          ),
        });
      }
    },

    async runCollectionStream(collectionId, folderId = null, endpointIds, datasetOptions) {
      runtime.refs.activeStreamSub?.cancel();
      runtime.refs.activeStreamSub = null;

      const col = runtime.getState().collections.find((c) => c.id === collectionId);
      const folder = folderId ? col?.folders.find((f) => f.id === folderId) : null;

      runtime.setState({
        activeModal:
          runtime.getState().activeModal === 'run-dataset' ? null : runtime.getState().activeModal,
        batchRun: {
          running: true,
          runId: 'pending',
          collectionId,
          folderId: folderId ?? null,
          collectionName: col?.name ?? collectionId,
          folderName: folder?.name ?? null,
          ...(datasetOptions?.datasetName ? { datasetName: datasetOptions.datasetName } : {}),
          ...(datasetOptions?.datasetRows?.length
            ? { iterationCount: datasetOptions.datasetRows.length }
            : {}),
          total: 0,
          items: [],
          summary: null,
        },
      });

      try {
        runtime.refs.activeStreamSub = await runtime.sdk.worker.openStream<
          CollectionRunStreamChunk,
          CollectionRunSummary
        >(
          'stream.runCollection',
          {
            collectionId,
            folderId,
            ...(endpointIds && endpointIds.length > 0 ? { endpointIds } : {}),
            ...(datasetOptions?.datasetRows && datasetOptions.datasetRows.length > 0
              ? { datasetRows: datasetOptions.datasetRows, datasetName: datasetOptions.datasetName }
              : {}),
            envId: runtime.getState().activeEnvId,
          },
          {
            onChunk(chunk) {
              if (runtime.refs.disposed) return;
              const current = runtime.getState().batchRun;
              if (!current) return;
              if (chunk.kind === 'start') {
                runtime.setState({
                  batchRun: {
                    ...current,
                    runId: chunk.runId,
                    collectionName: chunk.collectionName,
                    folderName: chunk.folderName,
                    ...(chunk.datasetName ? { datasetName: chunk.datasetName } : {}),
                    ...(chunk.iterationCount ? { iterationCount: chunk.iterationCount } : {}),
                    total: chunk.total,
                  },
                });
              } else if (chunk.kind === 'item') {
                runtime.setState({
                  batchRun: {
                    ...current,
                    items: [...current.items, chunk.item],
                  },
                });
              } else if (chunk.kind === 'summary') {
                runtime.setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: chunk.summary,
                    items: chunk.summary.items,
                  },
                });
              }
            },
            onEnd(result) {
              runtime.refs.activeStreamSub = null;
              if (runtime.refs.disposed) return;
              const current = runtime.getState().batchRun;
              if (current) {
                runtime.setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: result ?? current.summary,
                  },
                });
              }
            },
            onError(error) {
              runtime.refs.activeStreamSub = null;
              if (runtime.refs.disposed) return;
              const current = runtime.getState().batchRun;
              if (current) {
                runtime.setState({
                  batchRun: {
                    ...current,
                    running: false,
                    error: error.message,
                  },
                });
              }
            },
          },
          { projectId: runtime.getState().projectId },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        runtime.setState({
          batchRun: {
            running: false,
            runId: 'error',
            collectionId,
            folderId: folderId ?? null,
            collectionName: col?.name ?? collectionId,
            folderName: folder?.name ?? null,
            total: 0,
            items: [],
            summary: null,
            error: msg,
          },
        });
      }
    },
    cancelCollectionRun() {
      runtime.refs.activeStreamSub?.cancel();
      runtime.refs.activeStreamSub = null;
      const currentBatch = runtime.getState().batchRun;
      if (currentBatch) {
        runtime.setState({ batchRun: { ...currentBatch, running: false } });
      }
    },
    clearBatchRun() {
      runtime.setState({ batchRun: null });
    },
  };
}
