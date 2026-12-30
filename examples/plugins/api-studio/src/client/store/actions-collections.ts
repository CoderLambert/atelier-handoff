/**
 * @file examples/plugins/api-studio/src/client/store/actions-collections.ts
 * @implementation API Studio 集合、文件夹与端点增删及目录切换动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import { createEmptyEndpoint, type ApiCollection } from '../../shared/types.js';
import { createScratchTab } from './storage-helpers.js';
import type { ApiStudioStoreController, StoreHydration, StoreRuntime } from './types.js';

export type CollectionsActionKeys =
  | 'selectCollection'
  | 'createNewCollection'
  | 'deleteCollection'
  | 'createNewFolder'
  | 'createNewEndpointInCollection'
  | 'deleteEndpoint';

export function createCollectionsActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], CollectionsActionKeys> {
  return {
    selectCollection(collectionId) {
      if (collectionId === null) {
        runtime.setState({ activeCollectionId: null });
        if (runtime.refs.workerStorageMode === 'sqlite') {
          void runtime.sdk.worker
            .call(
              'collections.setActive',
              { collectionId: null },
              { projectId: runtime.getState().projectId },
            )
            .catch(() => undefined);
        }
        return;
      }
      if (runtime.getState().collections.some((c) => c.id === collectionId)) {
        runtime.setState({ activeCollectionId: collectionId });
        if (runtime.refs.workerStorageMode === 'sqlite') {
          void runtime.sdk.worker
            .call(
              'collections.setActive',
              { collectionId },
              { projectId: runtime.getState().projectId },
            )
            .catch(() => undefined);
          void hydration.ensureCollectionIndexLoaded(collectionId);
        }
      }
    },
    async createNewCollection(name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const col: ApiCollection = {
        id: `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        folders: [],
        endpoints: [],
        source: { kind: 'manual' },
        updatedAt: new Date().toISOString(),
      };
      const next = [...runtime.getState().collections, col];
      runtime.refs.collectionsVersion += 1;
      runtime.refs.loadedCollectionIndexIds.add(col.id);
      runtime.setState({
        collections: next,
        activeCollectionId: col.id,
        collectionEndpointCounts: { ...runtime.getState().collectionEndpointCounts, [col.id]: 0 },
      });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'collections.upsert',
          { collection: col },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(next);
      }
    },
    async deleteCollection(collectionId) {
      const target = runtime.getState().collections.find((c) => c.id === collectionId);
      if (!target) return;
      const next = runtime.getState().collections.filter((c) => c.id !== collectionId);
      const remainingTabs = runtime.getState().tabs.filter((t) => t.collectionId !== collectionId);
      const nextTabs = remainingTabs.length > 0 ? remainingTabs : [createScratchTab()];
      const activeStillExists = nextTabs.some((t) => t.tabId === runtime.getState().activeTabId);
      const nextActiveColId =
        runtime.getState().activeCollectionId === collectionId
          ? (next[0]?.id ?? null)
          : runtime.getState().activeCollectionId;
      runtime.refs.collectionsVersion += 1;
      runtime.refs.loadedCollectionIndexIds.delete(collectionId);
      runtime.refs.loadedSchemaMapIds.delete(collectionId);
      runtime.refs.inflightSchemaMaps.delete(collectionId);
      const nextCounts = { ...runtime.getState().collectionEndpointCounts };
      delete nextCounts[collectionId];
      const nextSchemasByCol = { ...runtime.getState().schemasByCollection };
      delete nextSchemasByCol[collectionId];
      const nextSchemaMapByCol = { ...runtime.getState().schemaMapByCollection };
      delete nextSchemaMapByCol[collectionId];
      const nextSchemaTabs = runtime
        .getState()
        .schemaTabs.filter((st) => st.collectionId !== collectionId);
      const activeSchemaStillExists = nextSchemaTabs.some(
        (st) => st.tabId === runtime.getState().activeSchemaTabId,
      );
      runtime.setState({
        collections: next,
        collectionEndpointCounts: nextCounts,
        activeCollectionId: nextActiveColId,
        tabs: nextTabs,
        activeTabId: activeStillExists
          ? runtime.getState().activeTabId
          : (nextTabs[0]?.tabId ?? null),
        schemaTabs: nextSchemaTabs,
        activeSchemaTabId: activeSchemaStillExists ? runtime.getState().activeSchemaTabId : null,
        schemasByCollection: nextSchemasByCol,
        schemaMapByCollection: nextSchemaMapByCol,
        exportCollectionId:
          runtime.getState().exportCollectionId === collectionId
            ? null
            : runtime.getState().exportCollectionId,
      });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'collections.delete',
          { collectionId },
          { projectId: runtime.getState().projectId },
        );
        if (nextActiveColId) void hydration.ensureCollectionIndexLoaded(nextActiveColId);
      } else {
        await hydration.syncToWorker(next);
      }
      runtime.sdk.ui.toast({
        message: `Deleted collection "${target.name}"`,
        tone: 'info',
        durationMs: 2200,
      });
    },
    async createNewFolder(collectionId, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      let updatedFolders: ApiCollection['folders'] | null = null;
      const next = runtime.getState().collections.map((c) => {
        if (c.id !== collectionId) return c;
        updatedFolders = [
          ...c.folders,
          { id: `fld-${Date.now().toString(36)}`, name: trimmed, parentId: null },
        ];
        return { ...c, folders: updatedFolders };
      });
      runtime.setState({ collections: next });
      if (runtime.refs.workerStorageMode === 'sqlite' && updatedFolders) {
        await runtime.sdk.worker.call(
          'folders.upsert',
          { collectionId, folders: updatedFolders },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(next);
      }
    },
    async createNewEndpointInCollection(collectionId, folderId = null, preset) {
      const ep = createEmptyEndpoint({
        name: preset?.name ?? 'New Request',
        folderId,
        method: preset?.method ?? 'GET',
        url: preset?.url ?? '{{baseUrl}}/',
        ...preset,
      });
      const next = runtime
        .getState()
        .collections.map((c) =>
          c.id === collectionId
            ? { ...c, endpoints: [...c.endpoints, ep], updatedAt: ep.updatedAt }
            : c,
        );
      const nextCounts = {
        ...runtime.getState().collectionEndpointCounts,
        [collectionId]: (runtime.getState().collectionEndpointCounts?.[collectionId] ?? 0) + 1,
      };
      runtime.refs.hydratedEndpointIds.add(ep.id);
      runtime.setState({ collections: next, collectionEndpointCounts: nextCounts });
      runtime.getActions().openEndpointTab(collectionId, ep);
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'endpoints.upsert',
          { collectionId, endpoint: ep },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(next);
      }
    },
    async deleteEndpoint(collectionId, endpointId) {
      const next = runtime
        .getState()
        .collections.map((c) =>
          c.id === collectionId
            ? { ...c, endpoints: c.endpoints.filter((e) => e.id !== endpointId) }
            : c,
        );
      const remainingTabs = runtime.getState().tabs.filter((t) => t.endpoint.id !== endpointId);
      const nextTabs = remainingTabs.length > 0 ? remainingTabs : [createScratchTab()];
      const activeStillExists = nextTabs.some((t) => t.tabId === runtime.getState().activeTabId);
      const nextCounts = {
        ...runtime.getState().collectionEndpointCounts,
        [collectionId]: Math.max(
          0,
          (runtime.getState().collectionEndpointCounts?.[collectionId] ?? 1) - 1,
        ),
      };
      runtime.refs.hydratedEndpointIds.delete(endpointId);
      runtime.refs.collectionsVersion += 1;
      runtime.setState({
        collections: next,
        collectionEndpointCounts: nextCounts,
        tabs: nextTabs,
        activeTabId: activeStillExists
          ? runtime.getState().activeTabId
          : (nextTabs[0]?.tabId ?? null),
      });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'endpoints.delete',
          { collectionId, endpointId },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(next);
      }
    },
  };
}
