/**
 * @file examples/plugins/api-studio/src/client/store/actions-endpoints-and-auth.ts
 * @implementation API Studio UI 视图/弹窗切换、作用域默认配置、OAuth 2.0 授权、标签页/端点/用例编辑与 Cookie 管理动作。
 * @updated 2026-12-26
 */

import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
  type CollectionSummary,
  type CookieJarEntry,
  type EndpointIndexItem,
  type SharedRequestDefaults,
  type WorkspaceSnapshot,
} from '../../shared/types.js';
import {
  createCaseFromEndpoint,
  deleteEndpointCase as removeCaseFromList,
  materializeEndpointForCase,
  upsertEndpointCase,
} from '../../shared/cases.js';
import { createScratchTab, extractAuthSecret, indexItemToStubEndpoint } from './storage-helpers.js';
import type {
  ApiStudioStoreController,
  RequestTabState,
  StoreHydration,
  StoreRuntime,
} from './types.js';

export type EndpointsAndAuthActionKeys =
  | 'setLocale'
  | 'toggleSidebar'
  | 'setSidebarMode'
  | 'setViewMode'
  | 'setTabSubView'
  | 'toggleTryItDrawer'
  | 'toggleSplitDirection'
  | 'setSplitRatio'
  | 'setActiveModal'
  | 'openExportCollectionModal'
  | 'openScopeDefaultsModal'
  | 'openDatasetRunModal'
  | 'saveScopeDefaults'
  | 'fetchOAuth2Token'
  | 'startOAuth2Pkce'
  | 'pollOAuth2Pkce'
  | 'exchangeOAuth2Code'
  | 'clearOAuth2Token'
  | 'setActiveEnv'
  | 'openEndpointTab'
  | 'openEndpointCaseTab'
  | 'openScratchTab'
  | 'selectTab'
  | 'closeTab'
  | 'updateActiveEndpoint'
  | 'saveActiveEndpoint'
  | 'saveActiveAsCase'
  | 'deleteEndpointCase'
  | 'exitActiveCase'
  | 'upsertCookie'
  | 'deleteCookie'
  | 'clearCookies';

export function createEndpointsAndAuthActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], EndpointsAndAuthActionKeys> {
  return {
    setLocale(locale) {
      runtime.setState({ locale });
    },
    toggleSidebar() {
      runtime.setState({ sidebarCollapsed: !runtime.getState().sidebarCollapsed });
    },
    setSidebarMode(mode) {
      runtime.setState({ sidebarMode: mode });
    },
    setViewMode(mode) {
      const nextTabs = runtime.getState().activeTabId
        ? runtime
            .getState()
            .tabs.map((tab) =>
              tab.tabId === runtime.getState().activeTabId ? { ...tab, subView: mode } : tab,
            )
        : runtime.getState().tabs;
      runtime.setState({ viewMode: mode, tabs: nextTabs });
    },
    setTabSubView(tabId, subView) {
      const nextTabs = runtime
        .getState()
        .tabs.map((tab) => (tab.tabId === tabId ? { ...tab, subView } : tab));
      const nextViewMode =
        tabId === runtime.getState().activeTabId && (subView === 'doc' || subView === 'debug')
          ? subView
          : runtime.getState().viewMode;
      runtime.setState({ tabs: nextTabs, viewMode: nextViewMode });
    },
    toggleTryItDrawer(open) {
      runtime.setState({
        tryItDrawerOpen: typeof open === 'boolean' ? open : !runtime.getState().tryItDrawerOpen,
      });
    },
    toggleSplitDirection() {
      runtime.setState({
        splitDirection:
          runtime.getState().splitDirection === 'vertical' ? 'horizontal' : 'vertical',
      });
    },
    setSplitRatio(ratio) {
      const clamped = Math.max(0.2, Math.min(0.8, Number.isFinite(ratio) ? ratio : 0.5));
      runtime.setState({ splitRatio: clamped });
    },
    setActiveModal(modal) {
      runtime.setState({
        activeModal: modal,
        exportCollectionId:
          modal === 'export-collection' ? runtime.getState().exportCollectionId : null,
      });
    },
    openExportCollectionModal(collectionId) {
      runtime.setState({ activeModal: 'export-collection', exportCollectionId: collectionId });
    },
    openScopeDefaultsModal(target) {
      runtime.setState({ activeModal: 'scope-defaults', scopeDefaultsTarget: target });
    },
    openDatasetRunModal(target) {
      runtime.setState({ activeModal: 'run-dataset', datasetRunTarget: target });
    },
    async saveScopeDefaults(target, defaults) {
      const scopeId = target.kind === 'folder' ? target.folderId || '' : target.collectionId;
      if (!scopeId) return;
      const extractedScope = extractAuthSecret(defaults.auth);
      let safeAuth = extractedScope.safeAuth;
      if (extractedScope.secretValue) {
        try {
          await runtime.sdk.worker.call(
            'secrets.setScopedAuth',
            { scopeKind: target.kind, scopeId, value: extractedScope.secretValue },
            { projectId: runtime.getState().projectId },
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          runtime.sdk.ui.toast({
            message: `API Studio secret save failed: ${msg}`,
            tone: 'error',
          });
          if (safeAuth && safeAuth.type !== 'none' && safeAuth.type !== 'inherit') {
            safeAuth = { ...safeAuth, hasStoredSecret: false };
          }
        }
      }
      const safeDefaults: SharedRequestDefaults = {
        ...(safeAuth ? { auth: safeAuth } : {}),
        ...(defaults.headers ? { headers: defaults.headers } : {}),
        ...(defaults.params ? { params: defaults.params } : {}),
        ...(defaults.cookies ? { cookies: defaults.cookies } : {}),
      };
      const now = new Date().toISOString();
      if (target.kind === 'collection') {
        const nextCollections = runtime
          .getState()
          .collections.map((c) =>
            c.id === target.collectionId ? { ...c, defaults: safeDefaults, updatedAt: now } : c,
          );
        if (runtime.refs.workerStorageMode === 'sqlite') {
          await runtime.sdk.worker.call(
            'collections.updateMeta',
            { collectionId: target.collectionId, defaults: safeDefaults },
            { projectId: runtime.getState().projectId },
          );
        } else {
          await hydration.syncToWorker(nextCollections);
        }
        runtime.setState({
          collections: nextCollections,
          activeModal: null,
          scopeDefaultsTarget: null,
        });
      } else {
        let updatedFolders: ApiCollection['folders'] | null = null;
        const nextCollections = runtime.getState().collections.map((c) => {
          if (c.id !== target.collectionId) return c;
          updatedFolders = c.folders.map((f) =>
            f.id === target.folderId ? { ...f, defaults: safeDefaults } : f,
          );
          return { ...c, folders: updatedFolders, updatedAt: now };
        });
        if (runtime.refs.workerStorageMode === 'sqlite' && updatedFolders) {
          await runtime.sdk.worker.call(
            'folders.upsert',
            { collectionId: target.collectionId, folders: updatedFolders },
            { projectId: runtime.getState().projectId },
          );
        } else {
          await hydration.syncToWorker(nextCollections);
        }
        runtime.setState({
          collections: nextCollections,
          activeModal: null,
          scopeDefaultsTarget: null,
        });
      }
      runtime.sdk.ui.toast({
        message:
          runtime.getState().locale === 'zh' ? '已保存默认继承配置' : 'Saved inherited defaults',
        tone: 'success',
        durationMs: 2000,
      });
    },
    async fetchOAuth2Token(scopeKind, scopeId, config, grantType = 'client_credentials') {
      const res = await runtime.sdk.worker.call<{
        ok: boolean;
        hasAccessToken: boolean;
        hasRefreshToken: boolean;
        hasStoredSecret: boolean;
        expiresAt?: string;
      }>(
        'oauth2.fetchToken',
        { scopeKind, scopeId, config, grantType, envId: runtime.getState().activeEnvId },
        { projectId: runtime.getState().projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = runtime.getState().tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    clientSecret: '',
                    hasStoredSecret: res.hasStoredSecret,
                    hasAccessToken: res.hasAccessToken,
                    hasRefreshToken: res.hasRefreshToken,
                    expiresAt: res.expiresAt,
                  },
                },
              }
            : t,
        );
        runtime.setState({ tabs: nextTabs });
      }
      return res;
    },
    async startOAuth2Pkce(config) {
      return await runtime.sdk.worker.call<{
        sessionId: string;
        authorizeUrl: string;
        redirectUri: string;
        state: string;
        listeningLocalhost: boolean;
      }>(
        'oauth2.startPkce',
        { config, envId: runtime.getState().activeEnvId },
        { projectId: runtime.getState().projectId },
      );
    },
    async pollOAuth2Pkce(sessionId) {
      return await runtime.sdk.worker.call<{
        found: boolean;
        completed: boolean;
        receivedCode?: boolean;
        error?: string;
      }>('oauth2.pollPkce', { sessionId }, { projectId: runtime.getState().projectId });
    },
    async exchangeOAuth2Code(scopeKind, scopeId, sessionId, config, codeOrUrl) {
      const res = await runtime.sdk.worker.call<{
        ok: boolean;
        hasAccessToken: boolean;
        hasRefreshToken: boolean;
        hasStoredSecret: boolean;
        expiresAt?: string;
      }>(
        'oauth2.exchangeCode',
        { scopeKind, scopeId, sessionId, config, codeOrUrl, envId: runtime.getState().activeEnvId },
        { projectId: runtime.getState().projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = runtime.getState().tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    clientSecret: '',
                    hasStoredSecret: res.hasStoredSecret,
                    hasAccessToken: res.hasAccessToken,
                    hasRefreshToken: res.hasRefreshToken,
                    expiresAt: res.expiresAt,
                  },
                },
              }
            : t,
        );
        runtime.setState({ tabs: nextTabs });
      }
      return res;
    },
    async clearOAuth2Token(scopeKind, scopeId) {
      await runtime.sdk.worker.call(
        'oauth2.clearToken',
        { scopeKind, scopeId },
        { projectId: runtime.getState().projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = runtime.getState().tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    hasAccessToken: false,
                    hasRefreshToken: false,
                    expiresAt: undefined,
                  },
                },
              }
            : t,
        );
        runtime.setState({ tabs: nextTabs });
      }
    },
    async setActiveEnv(envId) {
      runtime.setState({ activeEnvId: envId });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'environments.save',
          { activeEnvironmentId: envId },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(
          runtime.getState().collections,
          runtime.getState().environments,
          envId,
        );
      }
    },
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
          ? (nextTabs[Math.min(idx, nextTabs.length - 1)]?.tabId ?? nextTabs[0]!.tabId)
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
        if (nextCollections.length === 0) {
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
          targetColId = nextCollections[0]!.id;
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
        if (nextCollections.length === 0) {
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
          targetColId = nextCollections[0]!.id;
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
    async upsertCookie(entry) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>('cookies.upsert', entry, {
        projectId: runtime.getState().projectId,
      });
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
    async deleteCookie(id) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>(
        'cookies.delete',
        { id },
        { projectId: runtime.getState().projectId },
      );
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
    async clearCookies(domain) {
      const snapshot = await runtime.sdk.worker.call<WorkspaceSnapshot>(
        'cookies.clear',
        domain ? { domain } : {},
        { projectId: runtime.getState().projectId },
      );
      hydration.applySnapshot(snapshot);
      await hydration.persistState(snapshot);
    },
  };
}
