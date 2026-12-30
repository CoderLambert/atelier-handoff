/**
 * @file examples/plugins/api-studio/src/client/store/actions-endpoints.ts
 * @implementation API Studio 端点与用例标签页打开、编辑、保存与删除动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import { createEmptyEndpoint, type ApiCollection, type ApiEndpoint } from '../../shared/types.js';
import {
  createCaseFromEndpoint,
  deleteEndpointCase as removeCaseFromList,
  materializeEndpointForCase,
  upsertEndpointCase,
} from '../../shared/cases.js';
import { createScratchTab, extractAuthSecret } from './storage-helpers.js';
import type {
  ApiStudioStoreController,
  RequestTabState,
  StoreHydration,
  StoreRuntime,
} from './types.js';

export type EndpointsActionKeys =
  | 'openEndpointTab'
  | 'openEndpointCaseTab'
  | 'openScratchTab'
  | 'selectTab'
  | 'closeTab'
  | 'updateActiveEndpoint'
  | 'saveActiveEndpoint'
  | 'saveActiveAsCase'
  | 'deleteEndpointCase'
  | 'exitActiveCase';

export function createEndpointsActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], EndpointsActionKeys> {
  return {
    openEndpointTab(collectionId, endpoint) {
      const existing = runtime
        .getState()
        .tabs.find((t) => t.endpoint.id === endpoint.id && !t.activeCaseId);
      if (existing) {
        runtime.setState({ activeTabId: existing.tabId, activeSchemaTabId: null, batchRun: null });
        return;
      }
      const tab: RequestTabState = {
        tabId: `tab-${endpoint.id}`,
        collectionId,
        endpoint: structuredClone(endpoint),
        activeCaseId: null,
        activeCaseName: null,
        subView: runtime.getState().viewMode,
        dirty: false,
        sending: false,
        response: null,
      };
      runtime.setState({
        tabs: [...runtime.getState().tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
      void hydration.ensureEndpointHydrated(collectionId, endpoint.id);
    },
    openEndpointCaseTab(collectionId, endpoint, testCase) {
      const tabId = `tab-${endpoint.id}::case::${testCase.id}`;
      const existing = runtime.getState().tabs.find((t) => t.tabId === tabId);
      if (existing) {
        runtime.setState({ activeTabId: existing.tabId, activeSchemaTabId: null, batchRun: null });
        return;
      }
      const materialized = materializeEndpointForCase(structuredClone(endpoint), testCase);
      const tab: RequestTabState = {
        tabId,
        collectionId,
        endpoint: materialized,
        activeCaseId: testCase.id,
        activeCaseName: testCase.name,
        subView: 'debug',
        dirty: false,
        sending: false,
        response: null,
      };
      runtime.setState({
        tabs: [...runtime.getState().tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
      void hydration.ensureEndpointHydrated(collectionId, endpoint.id);
    },
    openScratchTab(prefill) {
      const ep = createEmptyEndpoint({
        name: prefill?.name ?? 'Scratch Request',
        method: prefill?.method ?? 'GET',
        url: prefill?.url ?? '{{baseUrl}}/',
        ...prefill,
      });
      const tab: RequestTabState = {
        tabId: `tab-${ep.id}`,
        collectionId: null,
        endpoint: ep,
        subView: 'debug',
        dirty: Boolean(prefill?.url),
        sending: false,
        response: null,
      };
      runtime.setState({
        tabs: [...runtime.getState().tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
    },
    selectTab(tabId) {
      runtime.setState({ activeTabId: tabId, activeSchemaTabId: null, batchRun: null });
    },
    closeTab(tabId) {
      const idx = runtime.getState().tabs.findIndex((t) => t.tabId === tabId);
      if (idx === -1) return;
      const nextSchemas = { ...runtime.getState().graphqlSchemas };
      delete nextSchemas[tabId];
      const nextErrors = { ...runtime.getState().graphqlSchemaErrors };
      delete nextErrors[tabId];
      const nextIntrospecting =
        runtime.getState().graphqlIntrospectingTabId === tabId
          ? null
          : runtime.getState().graphqlIntrospectingTabId;
      const nextTabs = runtime.getState().tabs.filter((t) => t.tabId !== tabId);
      if (nextTabs.length === 0) {
        const scratch = createScratchTab();
        runtime.setState({
          tabs: [scratch],
          activeTabId: scratch.tabId,
          graphqlSchemas: nextSchemas,
          graphqlSchemaErrors: nextErrors,
          graphqlIntrospectingTabId: nextIntrospecting,
        });
        return;
      }
      const nextActive =
        runtime.getState().activeTabId === tabId
          ? (nextTabs[Math.min(idx, nextTabs.length - 1)]?.tabId ?? nextTabs[0]?.tabId ?? null)
          : runtime.getState().activeTabId;
      runtime.setState({
        tabs: nextTabs,
        activeTabId: nextActive,
        graphqlSchemas: nextSchemas,
        graphqlSchemaErrors: nextErrors,
        graphqlIntrospectingTabId: nextIntrospecting,
      });
    },
    updateActiveEndpoint(updater) {
      if (!runtime.getState().activeTabId) return;
      const nextTabs = runtime
        .getState()
        .tabs.map((tab) =>
          tab.tabId === runtime.getState().activeTabId
            ? { ...tab, endpoint: updater(tab.endpoint), dirty: true }
            : tab,
        );
      runtime.setState({ tabs: nextTabs });
    },
    async saveActiveEndpoint() {
      const initialTab = runtime
        .getState()
        .tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!initialTab) return;
      if (
        runtime.refs.workerStorageMode === 'sqlite' &&
        initialTab.collectionId &&
        !runtime.refs.hydratedEndpointIds.has(initialTab.endpoint.id)
      ) {
        await hydration.ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
      }
      const tab = runtime.getState().tabs.find((t) => t.tabId === initialTab.tabId) ?? initialTab;

      // If editing an active saved case, update only that case without mutating the base endpoint spec
      if (tab.activeCaseId && tab.collectionId) {
        const nextCase = createCaseFromEndpoint(tab.endpoint, tab.activeCaseName || 'Case', {
          id: tab.activeCaseId,
        });
        const nowIso = nextCase.updatedAt;
        let updatedBaseEp: ApiEndpoint | null = null;
        const nextCollections = runtime.getState().collections.map((c) => {
          if (c.id !== tab.collectionId) return c;
          return {
            ...c,
            endpoints: c.endpoints.map((e) => {
              if (e.id !== tab.endpoint.id) return e;
              updatedBaseEp = {
                ...e,
                cases: upsertEndpointCase(e.cases, nextCase),
                updatedAt: nowIso,
              };
              return updatedBaseEp;
            }),
            updatedAt: nowIso,
          };
        });
        if (runtime.refs.workerStorageMode === 'sqlite' && updatedBaseEp) {
          await runtime.sdk.worker.call(
            'endpoints.upsert',
            { collectionId: tab.collectionId, endpoint: updatedBaseEp },
            { projectId: runtime.getState().projectId },
          );
        } else {
          await hydration.syncToWorker(nextCollections);
        }
        const nextTabs = runtime
          .getState()
          .tabs.map((t) => (t.tabId === tab.tabId ? { ...t, dirty: false } : t));
        runtime.setState({ tabs: nextTabs, collections: nextCollections });
        runtime.sdk.ui.toast({
          message: `${runtime.getState().locale === 'zh' ? '已更新用例' : 'Updated case'}: ${nextCase.name}`,
          tone: 'success',
          durationMs: 1800,
        });
        return;
      }

      const extractedEpAuth = extractAuthSecret(tab.endpoint.auth);
      let nextEpAuth = extractedEpAuth.safeAuth ?? tab.endpoint.auth;
      if (extractedEpAuth.secretValue) {
        try {
          await runtime.sdk.worker.call(
            'secrets.setEndpointAuth',
            { endpointId: tab.endpoint.id, value: extractedEpAuth.secretValue },
            { projectId: runtime.getState().projectId },
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          runtime.sdk.ui.toast({
            message: `API Studio secret save failed: ${msg}`,
            tone: 'error',
          });
          if (nextEpAuth.type !== 'none' && nextEpAuth.type !== 'inherit') {
            nextEpAuth = { ...nextEpAuth, hasStoredSecret: false };
          }
        }
      }
      const updatedEp: ApiEndpoint = {
        ...tab.endpoint,
        auth: nextEpAuth,
        updatedAt: new Date().toISOString(),
      };

      let nextCollections = [...runtime.getState().collections];
      let targetColId = tab.collectionId;
      let createdDefaultCol: ApiCollection | null = null;
      let isNewEndpoint = false;

      if (!targetColId) {
        const firstCol = nextCollections[0];
        if (!firstCol) {
          const defaultCol: ApiCollection = {
            id: `col-default`,
            name: 'My APIs',
            folders: [],
            endpoints: [updatedEp],
            source: { kind: 'manual' },
            updatedAt: updatedEp.updatedAt,
          };
          createdDefaultCol = defaultCol;
          nextCollections = [defaultCol];
          targetColId = defaultCol.id;
          isNewEndpoint = true;
        } else {
          targetColId = firstCol.id;
          isNewEndpoint = true;
          nextCollections = nextCollections.map((c) =>
            c.id === targetColId
              ? { ...c, endpoints: [...c.endpoints, updatedEp], updatedAt: updatedEp.updatedAt }
              : c,
          );
        }
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const exists = c.endpoints.some((e) => e.id === updatedEp.id);
          if (!exists) isNewEndpoint = true;
          return {
            ...c,
            endpoints: exists
              ? c.endpoints.map((e) => (e.id === updatedEp.id ? updatedEp : e))
              : [...c.endpoints, updatedEp],
            updatedAt: updatedEp.updatedAt,
          };
        });
      }

      if (runtime.refs.workerStorageMode === 'sqlite' && targetColId) {
        if (createdDefaultCol) {
          await runtime.sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: runtime.getState().projectId },
          );
          runtime.refs.loadedCollectionIndexIds.add(createdDefaultCol.id);
        } else {
          await runtime.sdk.worker.call(
            'endpoints.upsert',
            { collectionId: targetColId, endpoint: updatedEp },
            { projectId: runtime.getState().projectId },
          );
        }
        runtime.refs.hydratedEndpointIds.add(updatedEp.id);
      } else {
        await hydration.syncToWorker(nextCollections);
      }
      const nextTabs = runtime
        .getState()
        .tabs.map((t) =>
          t.tabId === tab.tabId
            ? { ...t, collectionId: targetColId, endpoint: updatedEp, dirty: false }
            : t,
        );
      const nextCounts = { ...runtime.getState().collectionEndpointCounts };
      if (targetColId && isNewEndpoint) {
        nextCounts[targetColId] = (nextCounts[targetColId] ?? 0) + 1;
      }
      runtime.setState({
        tabs: nextTabs,
        collections: nextCollections,
        collectionEndpointCounts: nextCounts,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      runtime.sdk.ui.toast({
        message: `Saved ${updatedEp.name}`,
        tone: 'success',
        durationMs: 2000,
      });
    },
    async saveActiveAsCase(caseName) {
      const initialTab = runtime
        .getState()
        .tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!initialTab) return;
      const cleanName = caseName.trim();
      if (!cleanName) return;

      if (
        runtime.refs.workerStorageMode === 'sqlite' &&
        initialTab.collectionId &&
        !runtime.refs.hydratedEndpointIds.has(initialTab.endpoint.id)
      ) {
        await hydration.ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
      }
      const tab = runtime.getState().tabs.find((t) => t.tabId === initialTab.tabId) ?? initialTab;

      // Ensure endpoint exists in a collection first
      let nextCollections = [...runtime.getState().collections];
      let targetColId = tab.collectionId;
      let createdDefaultCol: ApiCollection | null = null;
      let targetBaseEp: ApiEndpoint | null = null;
      let isNewEndpoint = false;
      const nowIso = new Date().toISOString();
      const newCase = createCaseFromEndpoint(tab.endpoint, cleanName, { nowIso });

      if (!targetColId) {
        const baseEp: ApiEndpoint = {
          ...tab.endpoint,
          cases: [newCase],
          updatedAt: nowIso,
        };
        targetBaseEp = baseEp;
        isNewEndpoint = true;
        const firstCol = nextCollections[0];
        if (!firstCol) {
          const defaultCol: ApiCollection = {
            id: 'col-default',
            name: 'My APIs',
            folders: [],
            endpoints: [baseEp],
            source: { kind: 'manual' },
            updatedAt: nowIso,
          };
          createdDefaultCol = defaultCol;
          nextCollections = [defaultCol];
          targetColId = defaultCol.id;
        } else {
          targetColId = firstCol.id;
          nextCollections = nextCollections.map((c) =>
            c.id === targetColId
              ? { ...c, endpoints: [...c.endpoints, baseEp], updatedAt: nowIso }
              : c,
          );
        }
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const exists = c.endpoints.some((e) => e.id === tab.endpoint.id);
          if (!exists) isNewEndpoint = true;
          return {
            ...c,
            endpoints: exists
              ? c.endpoints.map((e) => {
                  if (e.id !== tab.endpoint.id) return e;
                  targetBaseEp = {
                    ...e,
                    cases: upsertEndpointCase(e.cases, newCase),
                    updatedAt: nowIso,
                  };
                  return targetBaseEp;
                })
              : (() => {
                  targetBaseEp = { ...tab.endpoint, cases: [newCase], updatedAt: nowIso };
                  return [...c.endpoints, targetBaseEp];
                })(),
            updatedAt: nowIso,
          };
        });
      }

      const nextTabId = `tab-${tab.endpoint.id}::case::${newCase.id}`;
      const filteredTabs = runtime
        .getState()
        .tabs.filter((t) => t.tabId !== nextTabId || t.tabId === tab.tabId);
      const nextTabs = filteredTabs.map((t) =>
        t.tabId === tab.tabId
          ? {
              ...t,
              tabId: nextTabId,
              collectionId: targetColId,
              activeCaseId: newCase.id,
              activeCaseName: newCase.name,
              dirty: false,
            }
          : t,
      );
      const nextCounts = { ...runtime.getState().collectionEndpointCounts };
      if (targetColId && isNewEndpoint) {
        nextCounts[targetColId] = (nextCounts[targetColId] ?? 0) + 1;
      }
      runtime.refs.collectionsVersion += 1;
      runtime.setState({
        tabs: nextTabs,
        activeTabId: nextTabId,
        collections: nextCollections,
        collectionEndpointCounts: nextCounts,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      if (runtime.refs.workerStorageMode === 'sqlite' && targetColId) {
        if (createdDefaultCol) {
          runtime.refs.loadedCollectionIndexIds.add(createdDefaultCol.id);
          await runtime.sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: runtime.getState().projectId },
          );
        } else if (targetBaseEp) {
          runtime.refs.hydratedEndpointIds.add(targetBaseEp.id);
          await runtime.sdk.worker.call(
            'endpoints.upsert',
            { collectionId: targetColId, endpoint: targetBaseEp },
            { projectId: runtime.getState().projectId },
          );
        }
      } else {
        await hydration.syncToWorker(nextCollections);
      }
      runtime.sdk.ui.toast({
        message: `${runtime.getState().locale === 'zh' ? '已保存用例' : 'Saved test case'}: ${newCase.name}`,
        tone: 'success',
        durationMs: 2000,
      });
    },
    async deleteEndpointCase(collectionId, endpointId, caseId) {
      if (
        runtime.refs.workerStorageMode === 'sqlite' &&
        !runtime.refs.hydratedEndpointIds.has(endpointId)
      ) {
        await hydration.ensureEndpointHydrated(collectionId, endpointId);
      }
      const nowIso = new Date().toISOString();
      const nextCollections = runtime.getState().collections.map((c) => {
        if (c.id !== collectionId) return c;
        return {
          ...c,
          endpoints: c.endpoints.map((e) =>
            e.id === endpointId
              ? { ...e, cases: removeCaseFromList(e.cases, caseId), updatedAt: nowIso }
              : e,
          ),
          updatedAt: nowIso,
        };
      });
      const baseEp = nextCollections
        .find((c) => c.id === collectionId)
        ?.endpoints.find((e) => e.id === endpointId);
      const baseTabId = `tab-${endpointId}`;
      const hasExistingBaseTab = runtime
        .getState()
        .tabs.some((t) => t.tabId === baseTabId && !t.activeCaseId);
      let nextActiveTabId = runtime.getState().activeTabId;
      const nextTabs: RequestTabState[] = [];
      for (const t of runtime.getState().tabs) {
        if (t.endpoint.id === endpointId && t.activeCaseId === caseId) {
          if (hasExistingBaseTab) {
            if (nextActiveTabId === t.tabId) nextActiveTabId = baseTabId;
            continue;
          }
          if (nextActiveTabId === t.tabId) nextActiveTabId = baseTabId;
          nextTabs.push({
            ...t,
            tabId: baseTabId,
            endpoint: baseEp ? structuredClone(baseEp) : t.endpoint,
            activeCaseId: null,
            activeCaseName: null,
            dirty: false,
          });
        } else {
          nextTabs.push(t);
        }
      }
      runtime.refs.collectionsVersion += 1;
      runtime.setState({
        collections: nextCollections,
        tabs: nextTabs,
        activeTabId: nextActiveTabId,
      });
      if (runtime.refs.workerStorageMode === 'sqlite' && baseEp) {
        await runtime.sdk.worker.call(
          'endpoints.upsert',
          { collectionId, endpoint: baseEp },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(nextCollections);
      }
      runtime.sdk.ui.toast({
        message: runtime.getState().locale === 'zh' ? '已删除用例' : 'Deleted test case',
        tone: 'info',
        durationMs: 1800,
      });
    },
    exitActiveCase() {
      const tab = runtime.getState().tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!tab || !tab.activeCaseId) return;
      const baseEp = runtime
        .getState()
        .collections.find((c) => c.id === tab.collectionId)
        ?.endpoints.find((e) => e.id === tab.endpoint.id);
      const baseTabId = `tab-${tab.endpoint.id}`;
      const hasExistingBaseTab = runtime
        .getState()
        .tabs.some((t) => t.tabId === baseTabId && t.tabId !== tab.tabId && !t.activeCaseId);
      const nextTabs = hasExistingBaseTab
        ? runtime.getState().tabs.filter((t) => t.tabId !== tab.tabId)
        : runtime.getState().tabs.map((t) =>
            t.tabId === tab.tabId
              ? {
                  ...t,
                  tabId: baseTabId,
                  endpoint: baseEp ? structuredClone(baseEp) : t.endpoint,
                  activeCaseId: null,
                  activeCaseName: null,
                  dirty: false,
                }
              : t,
          );
      runtime.setState({ tabs: nextTabs, activeTabId: baseTabId });
    },
  };
}
