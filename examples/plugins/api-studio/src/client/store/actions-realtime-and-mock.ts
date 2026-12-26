/**
 * @file examples/plugins/api-studio/src/client/store/actions-realtime-and-mock.ts
 * @implementation API Studio 本地 Mock Server、WebSocket/SSE 实时调试、GraphQL Schema 内省与历史清理动作。
 * @updated 2026-12-26
 */

import {
  type ApiCollection,
  type CollectionSummary,
  type KeyValueRow,
  type MockServerState,
  type SseSessionState,
  type WsFrameRecord,
  type WsSessionState,
} from '../../shared/types.js';
import { sanitizeWsSessionForSave } from '../../shared/exporters.js';
import { parseGraphqlIntrospection, type GraphqlSchemaModel } from '../../shared/graphql.js';
import type { ApiStudioStoreController, StoreHydration, StoreRuntime } from './types.js';

export type RealtimeAndMockActionKeys =
  | 'startMockServer'
  | 'stopMockServer'
  | 'applyMockBaseUrlToActiveEnv'
  | 'wsConnect'
  | 'wsSend'
  | 'wsDisconnect'
  | 'wsClear'
  | 'saveWsSession'
  | 'deleteWsSession'
  | 'openSseFromEndpoint'
  | 'sseConnect'
  | 'sseStop'
  | 'sseClear'
  | 'introspectActiveGraphql'
  | 'loadGraphqlSchemaFromText'
  | 'clearActiveGraphqlSchema'
  | 'clearHistory'
  | 'hydrateProject';

export function createRealtimeAndMockActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], RealtimeAndMockActionKeys> {
  return {
    async startMockServer(port) {
      const mock = await runtime.sdk.worker.call<MockServerState>(
        'mock.start',
        typeof port === 'number' ? { port } : {},
        { projectId: runtime.getState().projectId },
      );
      runtime.setState({ mock });
      runtime.sdk.ui.toast({
        message: `Mock server running at ${mock.baseUrl}`,
        tone: 'success',
        durationMs: 3000,
      });
    },
    async stopMockServer() {
      const mock = await runtime.sdk.worker.call<MockServerState>(
        'mock.stop',
        {},
        { projectId: runtime.getState().projectId },
      );
      runtime.setState({ mock });
      runtime.sdk.ui.toast({ message: 'Mock server stopped', tone: 'info', durationMs: 2000 });
    },
    async applyMockBaseUrlToActiveEnv() {
      if (!runtime.getState().mock.baseUrl) return;
      const activeId = runtime.getState().activeEnvId ?? runtime.getState().environments[0]?.id;
      if (!activeId) return;
      const nextEnvs = runtime.getState().environments.map((env) => {
        if (env.id !== activeId) return env;
        const hasBase = env.variables.some((v) => v.key === 'baseUrl');
        const variables = hasBase
          ? env.variables.map((v) =>
              v.key === 'baseUrl'
                ? { ...v, value: runtime.getState().mock.baseUrl!, enabled: true, secret: false }
                : v,
            )
          : [
              ...env.variables,
              {
                id: `var-mock-base`,
                key: 'baseUrl',
                value: runtime.getState().mock.baseUrl!,
                secret: false,
                enabled: true,
              },
            ];
        return {
          ...env,
          baseUrl: runtime.getState().mock.baseUrl!,
          variables,
          updatedAt: new Date().toISOString(),
        };
      });
      await runtime.getActions().saveEnvironments(nextEnvs, activeId);
      runtime.sdk.ui.toast({
        message: `baseUrl set to ${runtime.getState().mock.baseUrl}`,
        tone: 'success',
        durationMs: 2500,
      });
    },
    async wsConnect(opts) {
      const next = await runtime.sdk.worker.call<WsSessionState>(
        'ws.connect',
        {
          url: opts.url,
          headers: opts.headers ?? [],
          protocols: opts.protocols ?? [],
          ...(opts.heartbeat ? { heartbeat: opts.heartbeat } : {}),
          ...(opts.reconnect ? { reconnect: opts.reconnect } : {}),
          envId: runtime.getState().activeEnvId,
        },
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ ws: next });
      }
      return next;
    },
    async wsSend(payload) {
      return await runtime.sdk.worker.call<{ ok: boolean; frame?: WsFrameRecord; error?: string }>(
        'ws.send',
        { payload },
        { projectId: runtime.getState().projectId },
      );
    },
    async wsDisconnect() {
      const next = await runtime.sdk.worker.call<WsSessionState>(
        'ws.disconnect',
        {},
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ ws: next });
      }
      return next;
    },
    async wsClear() {
      const next = await runtime.sdk.worker.call<WsSessionState>(
        'ws.clear',
        {},
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ ws: next });
      }
      return next;
    },
    async saveWsSession(collectionId, rawSession) {
      const now = new Date().toISOString();
      const safeSession = sanitizeWsSessionForSave({
        ...rawSession,
        id:
          rawSession.id ||
          `wss-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        updatedAt: now,
      });

      let nextCollections = [...runtime.getState().collections];
      let targetColId =
        collectionId && nextCollections.some((c) => c.id === collectionId)
          ? collectionId
          : (nextCollections[0]?.id ?? null);

      let createdDefaultCol: ApiCollection | null = null;
      let nextWsSessions: ApiCollection['wsSessions'] | null = null;
      if (!targetColId) {
        const defaultCol: ApiCollection = {
          id: 'col-default',
          name: 'My APIs',
          folders: [],
          endpoints: [],
          wsSessions: [safeSession],
          source: { kind: 'manual' },
          updatedAt: now,
        };
        createdDefaultCol = defaultCol;
        nextCollections = [defaultCol];
        targetColId = defaultCol.id;
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const prevList = c.wsSessions ?? [];
          const exists = prevList.some((s) => s.id === safeSession.id);
          nextWsSessions = exists
            ? prevList.map((s) => (s.id === safeSession.id ? safeSession : s))
            : [...prevList, safeSession];
          return {
            ...c,
            wsSessions: nextWsSessions,
            updatedAt: now,
          };
        });
      }

      runtime.setState({
        collections: nextCollections,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        if (createdDefaultCol) {
          runtime.refs.loadedCollectionIndexIds.add(createdDefaultCol.id);
          await runtime.sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: runtime.getState().projectId },
          );
        } else if (nextWsSessions) {
          await runtime.sdk.worker.call(
            'collections.updateMeta',
            { collectionId: targetColId, wsSessions: nextWsSessions },
            { projectId: runtime.getState().projectId },
          );
        }
      } else {
        await hydration.syncToWorker(nextCollections);
      }
      runtime.sdk.ui.toast({
        message: `Saved WS session "${safeSession.name}"`,
        tone: 'success',
        durationMs: 2200,
      });
      return { collectionId: targetColId, session: safeSession };
    },
    async deleteWsSession(collectionId, sessionId) {
      const now = new Date().toISOString();
      let nextWsSessions: ApiCollection['wsSessions'] | null = null;
      const nextCollections = runtime.getState().collections.map((c) => {
        if (c.id !== collectionId) return c;
        nextWsSessions = (c.wsSessions ?? []).filter((s) => s.id !== sessionId);
        return {
          ...c,
          wsSessions: nextWsSessions,
          updatedAt: now,
        };
      });
      runtime.setState({ collections: nextCollections });
      if (runtime.refs.workerStorageMode === 'sqlite' && nextWsSessions) {
        await runtime.sdk.worker.call(
          'collections.updateMeta',
          { collectionId, wsSessions: nextWsSessions },
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(nextCollections);
      }
      runtime.sdk.ui.toast({ message: 'Deleted WS session', tone: 'info', durationMs: 2000 });
    },
    openSseFromEndpoint(ep) {
      runtime.setState({
        activeModal: 'sse',
        sseDraft: {
          method: ep.method,
          url: ep.url,
          ...(ep.pathParams ? { pathParams: ep.pathParams.map((p) => ({ ...p })) } : {}),
          params: ep.params.map((p) => ({ ...p })),
          headers: ep.headers.map((h) => ({ ...h })),
          auth: ep.auth ? { ...ep.auth } : { type: 'none' },
          body: ep.body
            ? { ...ep.body, ...(ep.body.graphql ? { graphql: { ...ep.body.graphql } } : {}) }
            : { mode: 'none', content: '' },
          nonce: Date.now(),
        },
      });
    },
    async sseConnect(opts) {
      const next = await runtime.sdk.worker.call<SseSessionState>(
        'sse.connect',
        {
          method: opts.method ?? 'GET',
          url: opts.url,
          params: opts.params ?? [],
          headers: opts.headers ?? [],
          auth: opts.auth,
          body: opts.body,
          envId: runtime.getState().activeEnvId,
        },
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ sse: next });
      }
      return next;
    },
    async sseStop() {
      const next = await runtime.sdk.worker.call<SseSessionState>(
        'sse.stop',
        {},
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ sse: next });
      }
      return next;
    },
    async sseClear() {
      const next = await runtime.sdk.worker.call<SseSessionState>(
        'sse.clear',
        {},
        { projectId: runtime.getState().projectId },
      );
      if (next && typeof next.status === 'string') {
        runtime.setState({ sse: next });
      }
      return next;
    },
    async introspectActiveGraphql() {
      const tab = runtime.getState().tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!tab) return { ok: false, error: 'No active request tab.' };
      const targetTabId = tab.tabId;
      if (!tab.endpoint.url.trim()) {
        const error = 'Please enter a GraphQL endpoint URL first.';
        runtime.setState({
          graphqlSchemaErrors: { ...runtime.getState().graphqlSchemaErrors, [targetTabId]: error },
        });
        return { ok: false, error };
      }
      const startHydrateSeq = runtime.refs.hydrateSeq;
      const clearedErrors = { ...runtime.getState().graphqlSchemaErrors };
      delete clearedErrors[targetTabId];
      runtime.setState({
        graphqlIntrospectingTabId: targetTabId,
        graphqlSchemaErrors: clearedErrors,
      });
      try {
        const res = await runtime.sdk.worker.call<
          | {
              ok: true;
              schema: GraphqlSchemaModel;
              durationMs?: number;
              status?: number;
              sourceUrl: string;
              fetchedAt: string;
            }
          | {
              ok: false;
              error: string;
              status?: number;
              sourceUrl?: string;
            }
        >(
          'graphql.introspect',
          {
            endpoint: tab.endpoint,
            envId: runtime.getState().activeEnvId,
          },
          { projectId: runtime.getState().projectId },
        );
        if (
          runtime.refs.disposed ||
          startHydrateSeq !== runtime.refs.hydrateSeq ||
          !runtime.getState().tabs.some((t) => t.tabId === targetTabId)
        ) {
          return { ok: false, error: 'Tab closed or project switched during introspection.' };
        }
        if (!res || !res.ok) {
          const errMsg = res?.error || 'Failed to fetch GraphQL schema.';
          runtime.setState({
            graphqlIntrospectingTabId:
              runtime.getState().graphqlIntrospectingTabId === targetTabId
                ? null
                : runtime.getState().graphqlIntrospectingTabId,
            graphqlSchemaErrors: {
              ...runtime.getState().graphqlSchemaErrors,
              [targetTabId]: errMsg,
            },
          });
          return { ok: false, error: errMsg };
        }
        const nextErrors = { ...runtime.getState().graphqlSchemaErrors };
        delete nextErrors[targetTabId];
        runtime.setState({
          graphqlIntrospectingTabId:
            runtime.getState().graphqlIntrospectingTabId === targetTabId
              ? null
              : runtime.getState().graphqlIntrospectingTabId,
          graphqlSchemaErrors: nextErrors,
          graphqlSchemas: {
            ...runtime.getState().graphqlSchemas,
            [targetTabId]: {
              schema: res.schema,
              fetchedAt: res.fetchedAt,
              sourceUrl: res.sourceUrl,
              durationMs: res.durationMs,
            },
          },
        });
        return { ok: true };
      } catch (err) {
        if (
          runtime.refs.disposed ||
          startHydrateSeq !== runtime.refs.hydrateSeq ||
          !runtime.getState().tabs.some((t) => t.tabId === targetTabId)
        ) {
          return { ok: false, error: 'Tab closed or project switched during introspection.' };
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        runtime.setState({
          graphqlIntrospectingTabId:
            runtime.getState().graphqlIntrospectingTabId === targetTabId
              ? null
              : runtime.getState().graphqlIntrospectingTabId,
          graphqlSchemaErrors: { ...runtime.getState().graphqlSchemaErrors, [targetTabId]: errMsg },
        });
        return { ok: false, error: errMsg };
      }
    },
    loadGraphqlSchemaFromText(raw, sourceLabel = 'manual') {
      const tab = runtime.getState().tabs.find((t) => t.tabId === runtime.getState().activeTabId);
      if (!tab) return { ok: false, error: 'No active request tab.' };
      const parsed = parseGraphqlIntrospection(raw);
      if (!parsed.ok) {
        runtime.setState({
          graphqlSchemaErrors: {
            ...runtime.getState().graphqlSchemaErrors,
            [tab.tabId]: parsed.error,
          },
        });
        return { ok: false, error: parsed.error };
      }
      const nextErrors = { ...runtime.getState().graphqlSchemaErrors };
      delete nextErrors[tab.tabId];
      runtime.setState({
        graphqlSchemaErrors: nextErrors,
        graphqlSchemas: {
          ...runtime.getState().graphqlSchemas,
          [tab.tabId]: {
            schema: parsed.schema,
            fetchedAt: new Date().toISOString(),
            sourceUrl: sourceLabel,
          },
        },
      });
      return { ok: true };
    },
    clearActiveGraphqlSchema() {
      const tabId = runtime.getState().activeTabId;
      if (!tabId) return;
      const next = { ...runtime.getState().graphqlSchemas };
      delete next[tabId];
      const nextErrors = { ...runtime.getState().graphqlSchemaErrors };
      delete nextErrors[tabId];
      runtime.setState({ graphqlSchemas: next, graphqlSchemaErrors: nextErrors });
    },
    async clearHistory() {
      runtime.setState({ history: [] });
      if (runtime.refs.workerStorageMode === 'sqlite') {
        await runtime.sdk.worker.call(
          'history.clear',
          {},
          { projectId: runtime.getState().projectId },
        );
      } else {
        await hydration.syncToWorker(
          runtime.getState().collections,
          runtime.getState().environments,
          runtime.getState().activeEnvId,
          [],
        );
      }
    },
    async hydrateProject(projectId) {
      await hydration.hydrateForProject(projectId);
    },
  };
}
