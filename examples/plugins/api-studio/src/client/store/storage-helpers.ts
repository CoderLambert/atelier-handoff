/**
 * @file examples/plugins/api-studio/src/client/store/storage-helpers.ts
 * @implementation API Studio 前端 Store 的纯辅助函数：项目存储作用域、密文剥离、默认环境/草稿标签创建与索引桩端点构造。
 * @updated 2026-12-26
 */

import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type AuthConfig,
  type CollectionIndexPayload,
  type CollectionSummary,
  type EndpointIndexItem,
} from '../../shared/types.js';
import { sanitizeWsSessionForSave } from '../../shared/exporters.js';
import type { EndpointSubView, RequestTabState } from './types.js';

export function scopeForProject(projectId: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

export function stripSecretsFromEnvs(envs: readonly ApiEnvironment[]): ApiEnvironment[] {
  return envs.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? '' : v.value,
    })),
  }));
}

export function isTemplateExpression(value: string): boolean {
  return /\{\{[^{}]+\}\}/u.test(value);
}

export function sanitizeCollectionsForStorage(collections: readonly ApiCollection[]): {
  safeCollections: ApiCollection[];
  extractedSecrets: Array<{ endpointId: string; value: string }>;
} {
  const extractedSecrets: Array<{ endpointId: string; value: string }> = [];
  const safeCollections = collections.map((col) => ({
    ...col,
    ...(Array.isArray(col.wsSessions)
      ? { wsSessions: col.wsSessions.map((wsItem) => sanitizeWsSessionForSave(wsItem)) }
      : {}),
    endpoints: col.endpoints.map((ep) => {
      if (ep.auth.type === 'bearer' && ep.auth.token && !isTemplateExpression(ep.auth.token)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.token });
        return { ...ep, auth: { type: 'bearer' as const, token: '', hasStoredSecret: true } };
      }
      if (ep.auth.type === 'basic' && ep.auth.password && !isTemplateExpression(ep.auth.password)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.password });
        return {
          ...ep,
          auth: {
            type: 'basic' as const,
            username: ep.auth.username,
            password: '',
            hasStoredSecret: true,
          },
        };
      }
      if (ep.auth.type === 'apikey' && ep.auth.value && !isTemplateExpression(ep.auth.value)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.value });
        return { ...ep, auth: { ...ep.auth, value: '', hasStoredSecret: true } };
      }
      if (
        ep.auth.type === 'oauth2' &&
        ep.auth.clientSecret &&
        !isTemplateExpression(ep.auth.clientSecret)
      ) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.clientSecret });
        return { ...ep, auth: { ...ep.auth, clientSecret: '', hasStoredSecret: true } };
      }
      return ep;
    }),
  }));
  return { safeCollections, extractedSecrets };
}

export function extractAuthSecret(auth?: AuthConfig): {
  safeAuth?: AuthConfig;
  secretValue?: string;
} {
  if (!auth) return { safeAuth: undefined };
  if (auth.type === 'bearer' && auth.token && !isTemplateExpression(auth.token)) {
    return {
      safeAuth: { type: 'bearer', token: '', hasStoredSecret: true },
      secretValue: auth.token,
    };
  }
  if (auth.type === 'basic' && auth.password && !isTemplateExpression(auth.password)) {
    return {
      safeAuth: { type: 'basic', username: auth.username, password: '', hasStoredSecret: true },
      secretValue: auth.password,
    };
  }
  if (auth.type === 'apikey' && auth.value && !isTemplateExpression(auth.value)) {
    return { safeAuth: { ...auth, value: '', hasStoredSecret: true }, secretValue: auth.value };
  }
  if (auth.type === 'oauth2' && auth.clientSecret && !isTemplateExpression(auth.clientSecret)) {
    return {
      safeAuth: { ...auth, clientSecret: '', hasStoredSecret: true },
      secretValue: auth.clientSecret,
    };
  }
  return { safeAuth: auth };
}

export function createDefaultEnvironment(): ApiEnvironment {
  return {
    id: 'env-local',
    name: 'Local',
    baseUrl: 'http://127.0.0.1:3000',
    variables: [
      {
        id: 'var-base-url',
        key: 'baseUrl',
        value: 'http://127.0.0.1:3000',
        secret: false,
        enabled: true,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function createScratchTab(
  name = 'Scratch Request',
  subView: EndpointSubView = 'debug',
): RequestTabState {
  const ep = createEmptyEndpoint({ name, method: 'GET', url: '{{baseUrl}}/api/health' });
  return {
    tabId: `tab-${ep.id}`,
    collectionId: null,
    endpoint: ep,
    subView,
    dirty: false,
    sending: false,
    response: null,
  };
}

export function indexItemToStubEndpoint(item: EndpointIndexItem): ApiEndpoint {
  return createEmptyEndpoint({
    id: item.id,
    folderId: item.folderId ?? null,
    name: item.name,
    method: item.method,
    url: item.url,
    description: item.description,
    ...(item.tags && item.tags.length > 0 ? { docMeta: { tags: item.tags } } : {}),
    ...(item.cases && item.cases.length > 0
      ? {
          cases: item.cases.map((c) => ({
            id: c.id,
            name: c.name,
            params: [],
            headers: [],
            body: { mode: 'none' as const, content: '' },
            assertions: [],
            updatedAt: item.updatedAt,
          })),
        }
      : {}),
    updatedAt: item.updatedAt,
  });
}

export function summaryToCollection(
  summary: CollectionSummary,
  indexPayload?: CollectionIndexPayload | null,
): ApiCollection {
  const endpoints =
    indexPayload && indexPayload.collection.id === summary.id
      ? indexPayload.endpoints.map(indexItemToStubEndpoint)
      : [];
  return {
    id: summary.id,
    name: summary.name,
    ...(summary.version ? { version: summary.version } : {}),
    ...(summary.description ? { description: summary.description } : {}),
    ...(summary.servers ? { servers: summary.servers } : {}),
    ...(summary.defaults ? { defaults: summary.defaults } : {}),
    folders: summary.folders,
    endpoints,
    ...(summary.wsSessions ? { wsSessions: summary.wsSessions } : {}),
    ...(summary.source ? { source: summary.source } : {}),
    updatedAt: summary.updatedAt,
  };
}
