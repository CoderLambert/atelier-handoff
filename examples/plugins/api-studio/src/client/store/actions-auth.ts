/**
 * @file examples/plugins/api-studio/src/client/store/actions-auth.ts
 * @implementation API Studio 作用域默认配置、OAuth 2.0 授权、环境切换与 Cookie Jar 管理动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import {
  type ApiCollection,
  type SharedRequestDefaults,
  type WorkspaceSnapshot,
} from '../../shared/types.js';
import { extractAuthSecret } from './storage-helpers.js';
import type { ApiStudioStoreController, StoreHydration, StoreRuntime } from './types.js';

export type AuthActionKeys =
  | 'saveScopeDefaults'
  | 'fetchOAuth2Token'
  | 'startOAuth2Pkce'
  | 'pollOAuth2Pkce'
  | 'exchangeOAuth2Code'
  | 'clearOAuth2Token'
  | 'setActiveEnv'
  | 'upsertCookie'
  | 'deleteCookie'
  | 'clearCookies';

export function createAuthActions(
  runtime: StoreRuntime,
  hydration: StoreHydration,
): Pick<ApiStudioStoreController['actions'], AuthActionKeys> {
  return {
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
