/**
 * @file examples/plugins/api-studio/src/client/store/actions-requests-and-import.ts
 * @implementation API Studio HTTP 请求发送、压测、规范导入/预览、工作区扫描、环境/Apifox 管理与流式集合批量执行动作。
 * @updated 2026-12-26
 */

import {
  MAX_HISTORY_ENTRIES,
  type ApiEndpoint,
  type CollectionIndexPayload,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type CollectionSummary,
  type CookieJarEntry,
  type HistoryEntry,
  type HttpResponseRecord,
  type WorkspaceCliTool,
  type WorkspaceSnapshot,
} from '../../shared/types.js';
import type { LoadTestSummary } from '../../shared/load-test.js';
import { extractAuthSecret, stripSecretsFromEnvs } from './storage-helpers.js';
import type {
  ApiStudioStoreController,
  ImportPreviewResult,
  StoreHydration,
  StoreRuntime,
} from './types.js';

export type RequestsAndImportActionKeys =
  | 'runLoadTest'
  | 'cancelLoadTest'
  | 'sendActiveRequest'
  | 'previewImportRawText'
  | 'previewImportFromUrl'
  | 'importRawText'
  | 'importFromUrl'
  | 'importHubOfficialSpec'
  | 'scanWorkspace'
  | 'saveEnvironments'
  | 'setEnvSecret'
  | 'deleteEnvSecret'
  | 'saveApifoxConfig'
  | 'syncApifox'
  | 'runCollectionStream'
  | 'cancelCollectionRun'
  | 'clearBatchRun';

export function createRequestsAndImportActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], RequestsAndImportActionKeys> {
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
    async previewImportRawText(content, origin = 'import') {
      return runtime.sdk.worker.call<ImportPreviewResult>(
        'import.previewParse',
        { content, origin },
        { projectId: runtime.getState().projectId },
      );
    },
    async previewImportFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error('Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.');
      }
      return runtime.sdk.worker.call<ImportPreviewResult>(
        'import.previewUrl',
        { url: trimmed },
        { projectId: runtime.getState().projectId },
      );
    },
    async importRawText(content, origin = 'import', selectedKeys) {
      const res = await runtime.sdk.worker.call<
        | { kind: 'curl'; endpoint: ApiEndpoint }
        | {
            kind: 'openapi' | 'postman';
            collectionId: string;
            collectionName: string;
            added: number;
            updated: number;
            snapshot: WorkspaceSnapshot;
          }
      >(
        'import.parse',
        {
          content,
          origin,
          ...(selectedKeys ? { selectedKeys } : {}),
        },
        { projectId: runtime.getState().projectId },
      );

      if (res.kind === 'curl') {
        runtime.getActions().openScratchTab(res.endpoint);
        return { message: `Imported cURL: ${res.endpoint.method} ${res.endpoint.name}` };
      }

      let firstEp: ApiEndpoint | undefined;
      const compactRes = res as typeof res & {
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
      };
      if (runtime.refs.workerStorageMode === 'sqlite' && Array.isArray(compactRes.collections)) {
        const projected = hydration.applyCompactCollectionUpdate(
          compactRes.collections,
          compactRes.collectionIndex,
          res.collectionId,
        );
        hydration.applySnapshot(res.snapshot, { preserveCollections: true });
        firstEp = projected.find((c) => c.id === res.collectionId)?.endpoints[0];
      } else {
        hydration.applySnapshot(res.snapshot);
        runtime.setState({ activeCollectionId: res.collectionId });
        await hydration.persistState(res.snapshot);
        firstEp = res.snapshot.collections?.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        runtime.getActions().openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          runtime.setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`,
      };
    },
    async importFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error('Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.');
      }
      const res = await runtime.sdk.worker.call<{
        kind: 'openapi' | 'postman';
        collectionId: string;
        collectionName: string;
        added: number;
        updated: number;
        finalUrl: string;
        snapshot: WorkspaceSnapshot;
      }>('import.fetchUrl', { url: trimmed }, { projectId: runtime.getState().projectId });

      let firstEp: ApiEndpoint | undefined;
      const compactRes = res as typeof res & {
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
      };
      if (runtime.refs.workerStorageMode === 'sqlite' && Array.isArray(compactRes.collections)) {
        const projected = hydration.applyCompactCollectionUpdate(
          compactRes.collections,
          compactRes.collectionIndex,
          res.collectionId,
        );
        hydration.applySnapshot(res.snapshot, { preserveCollections: true });
        firstEp = projected.find((c) => c.id === res.collectionId)?.endpoints[0];
      } else {
        hydration.applySnapshot(res.snapshot);
        runtime.setState({ activeCollectionId: res.collectionId });
        await hydration.persistState(res.snapshot);
        firstEp = res.snapshot.collections?.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        runtime.getActions().openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          runtime.setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`,
      };
    },
    async importHubOfficialSpec(templateId, options) {
      const id = templateId.trim();
      if (!id) {
        throw new Error('Hub template ID is required.');
      }
      const startProjectId = runtime.getState().projectId;
      const useCompact = runtime.refs.workerStorageMode === 'sqlite';
      const res = await runtime.sdk.worker.call<{
        kind: 'openapi' | 'postman';
        templateId: string;
        collectionId: string;
        collectionName: string;
        added: number;
        updated: number;
        endpointCount: number;
        folderCount: number;
        finalUrl: string;
        sizeBytes: number;
        cached: boolean;
        snapshot?: WorkspaceSnapshot;
        collectionIndex?: CollectionIndexPayload | null;
        collections?: CollectionSummary[];
      }>(
        'hub.importOfficialSpec',
        {
          templateId: id,
          ...(options?.forceRefresh ? { forceRefresh: true } : {}),
          ...(useCompact ? { compactResponse: true } : {}),
        },
        { projectId: startProjectId },
      );

      if (runtime.getState().projectId !== startProjectId) {
        return {
          message: `Imported ${res.collectionName}: ${res.endpointCount} endpoints (${res.folderCount} groups)`,
          cached: res.cached,
          endpointCount: res.endpointCount,
          folderCount: res.folderCount,
        };
      }

      let firstEp: ApiEndpoint | undefined;
      if (useCompact && res.collections) {
        hydration.applyCompactCollectionUpdate(
          res.collections,
          res.collectionIndex,
          res.collectionId,
        );
        firstEp = runtime.getState().collections.find((c) => c.id === res.collectionId)
          ?.endpoints[0];
      } else if (res.snapshot) {
        hydration.applySnapshot(res.snapshot);
        runtime.setState({ activeCollectionId: res.collectionId });
        await hydration.persistState(res.snapshot);
        firstEp = res.snapshot.collections.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        runtime.getActions().openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          runtime.setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: ${res.endpointCount} endpoints (${res.folderCount} groups)${res.cached ? ' [cached]' : ''}`,
        cached: res.cached,
        endpointCount: res.endpointCount,
        folderCount: res.folderCount,
      };
    },
    async scanWorkspace() {
      const res = await runtime.sdk.worker.call<{
        added: number;
        updated: number;
        discoveredFiles: string[];
        cliTools: WorkspaceCliTool[];
        collections?: CollectionSummary[];
        activeCollectionIndex?: CollectionIndexPayload | null;
        snapshot: WorkspaceSnapshot;
      }>('workspace.scan', {}, { projectId: runtime.getState().projectId });
      if (runtime.refs.workerStorageMode === 'sqlite' && Array.isArray(res.collections)) {
        hydration.applyCompactCollectionUpdate(res.collections, res.activeCollectionIndex);
        hydration.applySnapshot(res.snapshot, { preserveCollections: true });
      } else {
        hydration.applySnapshot(res.snapshot);
        await hydration.persistState(res.snapshot);
      }
      return {
        message: `Scanned ${res.discoveredFiles.length} specs (+${res.added} new, ${res.updated} updated, ${res.cliTools.length} CLI configs)`,
      };
    },
    async saveEnvironments(envs, activeId) {
      runtime.setState({ environments: envs, activeEnvId: activeId });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'environments.save',
          { environments: stripSecretsFromEnvs(envs), activeEnvironmentId: activeId },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(runtime.getState().collections, envs, activeId);
      }
    },
    async setEnvSecret(envId, key, value) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>(
        'env.setSecret',
        { envId, key, value },
        { projectId: runtime.getState().projectId },
      );
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
    async deleteEnvSecret(envId, key) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>(
        'env.deleteSecret',
        { envId, key },
        { projectId: runtime.getState().projectId },
      );
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
    async saveApifoxConfig(cfg) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>('apifox.setConfig', cfg, {
        projectId: runtime.getState().projectId,
      });
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
    async syncApifox() {
      const res = await runtime.sdk.worker.call<{
        collectionId?: string;
        collectionName: string;
        added: number;
        updated: number;
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
        snapshot: WorkspaceSnapshot;
      }>('apifox.sync', {}, { projectId: runtime.getState().projectId });
      if (runtime.refs.workerStorageMode === 'sqlite' && Array.isArray(res.collections)) {
        hydration.applyCompactCollectionUpdate(
          res.collections,
          res.collectionIndex,
          res.collectionId,
        );
        hydration.applySnapshot(res.snapshot, { preserveCollections: true });
      } else {
        hydration.applySnapshot(res.snapshot);
        await hydration.persistState(res.snapshot);
      }
      return {
        message: `Synced Apifox "${res.collectionName}": +${res.added} new, ${res.updated} updated`,
      };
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
