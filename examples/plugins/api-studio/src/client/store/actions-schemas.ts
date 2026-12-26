/**
 * @file examples/plugins/api-studio/src/client/store/actions-schemas.ts
 * @implementation API Studio 数据模型 Schema 标签页、CRUD、复制与引用分析动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  createEmptyDataModel,
  type ApiDataModel,
  type ApiEndpoint,
  type CollectionIndexPayload,
  type DataModelIndexItem,
  type SchemaUsageRef,
} from '../../shared/types.js';
import { inferSchemaRootType, rewriteSchemaRefs } from '../../shared/data-models.js';
import type {
  ApiStudioStoreController,
  SchemaTabState,
  StoreHydration,
  StoreRuntime,
} from './types.js';

export type SchemasActionKeys =
  | 'openSchemaTab'
  | 'jumpToSchemaByName'
  | 'createNewSchema'
  | 'updateActiveSchema'
  | 'saveActiveSchema'
  | 'deleteSchema'
  | 'duplicateSchema'
  | 'loadSchemaUsages'
  | 'selectSchemaTab'
  | 'closeSchemaTab';

export function createSchemasActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], SchemasActionKeys> {
  return {
    async openSchemaTab(collectionId, schemaId) {
      const tabId = `schema-tab-${schemaId}`;
      const existing = runtime.getState().schemaTabs.find((st) => st.tabId === tabId);
      if (existing) {
        runtime.setState({ activeSchemaTabId: existing.tabId, batchRun: null });
        void hydration.ensureSchemaMapLoaded(collectionId);
        return;
      }
      try {
        const res = await runtime.sdk.worker.call<{
          collectionId: string;
          collectionName: string;
          schema: ApiDataModel;
        }>('schemas.get', { schemaId }, { projectId: runtime.getState().projectId });
        if (!res?.schema) return;
        const tab: SchemaTabState = {
          tabId,
          collectionId: res.collectionId,
          model: structuredClone(res.schema),
          dirty: false,
        };
        runtime.setState({
          schemaTabs: [...runtime.getState().schemaTabs.filter((st) => st.tabId !== tabId), tab],
          activeSchemaTabId: tabId,
          batchRun: null,
        });
        void hydration.ensureSchemaMapLoaded(res.collectionId);
      } catch (err) {
        runtime.sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to open data model',
          tone: 'error',
        });
      }
    },
    async jumpToSchemaByName(collectionId, schemaName) {
      const targetColId =
        collectionId ||
        runtime.getState().activeCollectionId ||
        runtime.getState().collections[0]?.id;
      if (!targetColId || !schemaName.trim()) return;
      let list = runtime.getState().schemasByCollection[targetColId];
      if (!list) {
        try {
          const res = await runtime.sdk.worker.call<{ schemas?: DataModelIndexItem[] }>(
            'schemas.list',
            { collectionId: targetColId },
            { projectId: runtime.getState().projectId },
          );
          list = res?.schemas ?? [];
          runtime.setState({
            schemasByCollection: { ...runtime.getState().schemasByCollection, [targetColId]: list },
          });
        } catch {
          list = [];
        }
      }
      const match = list.find((s) => s.name === schemaName);
      if (match) {
        await runtime.getActions().openSchemaTab(targetColId, match.id);
      } else {
        runtime.sdk.ui.toast({ message: `Data model "${schemaName}" not found`, tone: 'warning' });
      }
    },
    async createNewSchema(collectionId, name, folderPath, initialSchema) {
      const cleanName = name.trim();
      if (!collectionId || !cleanName) return null;
      const model = createEmptyDataModel(collectionId, {
        name: cleanName,
        ...(folderPath?.trim() ? { folderPath: folderPath.trim() } : {}),
        ...(initialSchema ? { schema: initialSchema } : {}),
      });
      try {
        const res = await runtime.sdk.worker.call<{
          ok: boolean;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.upsert',
          { collectionId, schema: model },
          { projectId: runtime.getState().projectId },
        );
        const tabId = `schema-tab-${model.id}`;
        const tab: SchemaTabState = {
          tabId,
          collectionId,
          model: structuredClone(model),
          dirty: false,
        };
        runtime.setState({
          schemasByCollection: {
            ...runtime.getState().schemasByCollection,
            [collectionId]: res?.index?.schemas ?? [
              ...(runtime.getState().schemasByCollection[collectionId] ?? []),
              {
                id: model.id,
                collectionId,
                name: model.name,
                ...(model.folderPath ? { folderPath: model.folderPath } : {}),
                rootType: inferSchemaRootType(model.schema),
                updatedAt: model.updatedAt,
              },
            ],
          },
          schemaMapByCollection: res?.schemaMap
            ? { ...runtime.getState().schemaMapByCollection, [collectionId]: res.schemaMap }
            : runtime.getState().schemaMapByCollection,
          schemaTabs: [...runtime.getState().schemaTabs, tab],
          activeSchemaTabId: tabId,
          batchRun: null,
        });
        runtime.refs.loadedSchemaMapIds.add(collectionId);
        return model;
      } catch (err) {
        runtime.sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to create data model',
          tone: 'error',
        });
        return null;
      }
    },
    updateActiveSchema(updater) {
      if (!runtime.getState().activeSchemaTabId) return;
      const nextTabs = runtime
        .getState()
        .schemaTabs.map((tab) =>
          tab.tabId === runtime.getState().activeSchemaTabId
            ? { ...tab, model: updater(tab.model), dirty: true }
            : tab,
        );
      runtime.setState({ schemaTabs: nextTabs });
    },
    async saveActiveSchema() {
      const tab = runtime
        .getState()
        .schemaTabs.find((st) => st.tabId === runtime.getState().activeSchemaTabId);
      if (!tab) return;
      const updatedModel: ApiDataModel = {
        ...tab.model,
        name: tab.model.name.trim() || 'UntitledModel',
        updatedAt: new Date().toISOString(),
      };
      runtime.setState({
        schemaTabs: runtime
          .getState()
          .schemaTabs.map((st) => (st.tabId === tab.tabId ? { ...st, saving: true } : st)),
      });
      try {
        const res = await runtime.sdk.worker.call<{
          ok: boolean;
          renamedFrom?: string;
          rewrittenEndpoints?: number;
          rewrittenSchemas?: number;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.upsert',
          { collectionId: tab.collectionId, schema: updatedModel },
          { projectId: runtime.getState().projectId },
        );
        const renamedFrom = res?.renamedFrom;
        const rewriteEp = (ep: ApiEndpoint): ApiEndpoint => {
          if (!renamedFrom) return ep;
          const rReq = ep.requestSchema
            ? rewriteSchemaRefs(ep.requestSchema, renamedFrom, updatedModel.name)
            : null;
          const rRes = ep.responseSchema
            ? rewriteSchemaRefs(ep.responseSchema, renamedFrom, updatedModel.name)
            : null;
          const rDoc = ep.docMeta
            ? rewriteSchemaRefs(ep.docMeta, renamedFrom, updatedModel.name)
            : null;
          if (!rReq?.changed && !rRes?.changed && !rDoc?.changed) return ep;
          return {
            ...ep,
            ...(rReq?.changed ? { requestSchema: rReq.value } : {}),
            ...(rRes?.changed ? { responseSchema: rRes.value } : {}),
            ...(rDoc?.changed ? { docMeta: rDoc.value } : {}),
          };
        };
        const nextSchemaTabs = runtime.getState().schemaTabs.map((st) => {
          if (st.tabId === tab.tabId) {
            return { ...st, model: structuredClone(updatedModel), dirty: false, saving: false };
          }
          if (renamedFrom && st.collectionId === tab.collectionId) {
            const rw = rewriteSchemaRefs(st.model.schema, renamedFrom, updatedModel.name);
            if (rw.changed) {
              return { ...st, model: { ...st.model, schema: rw.value } };
            }
          }
          return st;
        });
        const nextTabs = renamedFrom
          ? runtime
              .getState()
              .tabs.map((t) =>
                t.collectionId === tab.collectionId ? { ...t, endpoint: rewriteEp(t.endpoint) } : t,
              )
          : runtime.getState().tabs;
        const nextCols = renamedFrom
          ? runtime
              .getState()
              .collections.map((c) =>
                c.id === tab.collectionId ? { ...c, endpoints: c.endpoints.map(rewriteEp) } : c,
              )
          : runtime.getState().collections;
        runtime.setState({
          schemaTabs: nextSchemaTabs,
          tabs: nextTabs,
          collections: nextCols,
          schemasByCollection: res?.index?.schemas
            ? { ...runtime.getState().schemasByCollection, [tab.collectionId]: res.index.schemas }
            : runtime.getState().schemasByCollection,
          schemaMapByCollection: res?.schemaMap
            ? { ...runtime.getState().schemaMapByCollection, [tab.collectionId]: res.schemaMap }
            : runtime.getState().schemaMapByCollection,
        });
        runtime.refs.loadedSchemaMapIds.add(tab.collectionId);
        if (
          res?.renamedFrom &&
          ((res.rewrittenEndpoints ?? 0) > 0 || (res.rewrittenSchemas ?? 0) > 0)
        ) {
          runtime.refs.hydratedEndpointIds.clear();
          runtime.sdk.ui.toast({
            message: `Saved "${updatedModel.name}" and updated ${(res.rewrittenEndpoints ?? 0) + (res.rewrittenSchemas ?? 0)} $ref(s)`,
            tone: 'success',
          });
        } else {
          runtime.sdk.ui.toast({
            message: `Saved "${updatedModel.name}"`,
            tone: 'success',
            durationMs: 2000,
          });
        }
      } catch (err) {
        runtime.setState({
          schemaTabs: runtime
            .getState()
            .schemaTabs.map((st) => (st.tabId === tab.tabId ? { ...st, saving: false } : st)),
        });
        runtime.sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to save data model',
          tone: 'error',
        });
      }
    },
    async deleteSchema(collectionId, schemaId) {
      try {
        const res = await runtime.sdk.worker.call<{
          ok: boolean;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.delete',
          { collectionId, schemaId },
          { projectId: runtime.getState().projectId },
        );
        const targetTabId = `schema-tab-${schemaId}`;
        const nextSchemaTabs = runtime
          .getState()
          .schemaTabs.filter((st) => st.tabId !== targetTabId);
        const nextActiveSchemaTabId =
          runtime.getState().activeSchemaTabId === targetTabId
            ? (nextSchemaTabs[nextSchemaTabs.length - 1]?.tabId ?? null)
            : runtime.getState().activeSchemaTabId;
        runtime.setState({
          schemaTabs: nextSchemaTabs,
          activeSchemaTabId: nextActiveSchemaTabId,
          schemasByCollection: res?.index?.schemas
            ? { ...runtime.getState().schemasByCollection, [collectionId]: res.index.schemas }
            : {
                ...runtime.getState().schemasByCollection,
                [collectionId]: (runtime.getState().schemasByCollection[collectionId] ?? []).filter(
                  (s) => s.id !== schemaId,
                ),
              },
          schemaMapByCollection: res?.schemaMap
            ? { ...runtime.getState().schemaMapByCollection, [collectionId]: res.schemaMap }
            : runtime.getState().schemaMapByCollection,
        });
        runtime.sdk.ui.toast({ message: 'Data model deleted', tone: 'info' });
      } catch (err) {
        runtime.sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to delete data model',
          tone: 'error',
        });
      }
    },
    async duplicateSchema(collectionId, schemaId) {
      try {
        const res = await runtime.sdk.worker.call<{
          collectionId: string;
          schema: ApiDataModel;
        }>('schemas.get', { schemaId }, { projectId: runtime.getState().projectId });
        if (!res?.schema) return;
        const existingNames = new Set(
          (runtime.getState().schemasByCollection[collectionId] ?? []).map((s) => s.name),
        );
        let candidate = `${res.schema.name}Copy`;
        let counter = 2;
        while (existingNames.has(candidate)) {
          candidate = `${res.schema.name}Copy${counter++}`;
        }
        await runtime
          .getActions()
          .createNewSchema(
            collectionId,
            candidate,
            res.schema.folderPath,
            structuredClone(res.schema.schema),
          );
      } catch (err) {
        runtime.sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to duplicate data model',
          tone: 'error',
        });
      }
    },
    async loadSchemaUsages(collectionId, schemaName) {
      try {
        const res = await runtime.sdk.worker.call<{ usages?: SchemaUsageRef[] }>(
          'schemas.usages',
          { collectionId, name: schemaName },
          { projectId: runtime.getState().projectId },
        );
        return res?.usages ?? [];
      } catch {
        return [];
      }
    },
    selectSchemaTab(tabId) {
      runtime.setState({ activeSchemaTabId: tabId, batchRun: null });
    },
    closeSchemaTab(tabId) {
      const nextSchemaTabs = runtime.getState().schemaTabs.filter((st) => st.tabId !== tabId);
      const nextActiveSchemaTabId =
        runtime.getState().activeSchemaTabId === tabId
          ? (nextSchemaTabs[nextSchemaTabs.length - 1]?.tabId ?? null)
          : runtime.getState().activeSchemaTabId;
      runtime.setState({ schemaTabs: nextSchemaTabs, activeSchemaTabId: nextActiveSchemaTabId });
    },
  };
}
