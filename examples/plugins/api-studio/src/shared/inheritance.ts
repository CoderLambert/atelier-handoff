/**
 * @file 解析集合与目录层级的认证继承链及全局公共参数（Headers / Query / Cookies）。
 * @implementation 按 Collection → 祖先目录 → 当前目录 → 接口的顺序解析继承配置（带环检测），支持单接口覆盖或禁用特定继承项，并为 Worker 执行引擎与客户端只读继承展示提供统一纯函数。
 * @updated 2026-12-19T22:25:00-08:00
 */
import type {
  ApiCollection,
  ApiEndpoint,
  ApiFolder,
  AuthConfig,
  CollectionSummary,
  KeyValueRow,
  SharedRequestDefaults,
} from './types.js';

export type InheritanceSourceKind = 'endpoint' | 'folder' | 'collection' | 'none';

export interface InheritanceScopeRef {
  kind: InheritanceSourceKind;
  id?: string;
  name?: string;
}

export interface ResolvedEffectiveAuth {
  auth: AuthConfig;
  source: InheritanceScopeRef;
}

export interface InheritedKeyValueRow {
  row: KeyValueRow;
  sourceKind: 'collection' | 'folder';
  sourceId: string;
  sourceName: string;
  overriddenByEndpoint: boolean;
  disabledByEndpoint: boolean;
}

type ScopeNode = {
  kind: 'collection' | 'folder';
  id: string;
  name: string;
  defaults?: SharedRequestDefaults;
};

type CollectionLike = Pick<
  ApiCollection | CollectionSummary,
  'id' | 'name' | 'folders' | 'defaults'
>;

function normalizeKey(kind: 'headers' | 'params' | 'cookies', key: string): string {
  const trimmed = key.trim();
  return kind === 'headers' ? trimmed.toLowerCase() : trimmed;
}

/**
 * Returns ancestor scope chain ordered from root (collection) to leaf (closest folder).
 * Guards against malformed cyclic folder parentId chains.
 */
export function resolveScopeChain(
  collection: CollectionLike | null | undefined,
  folderId?: string | null,
): ScopeNode[] {
  if (!collection) return [];
  const chain: ScopeNode[] = [
    {
      kind: 'collection',
      id: collection.id,
      name: collection.name,
      defaults: collection.defaults,
    },
  ];
  if (!folderId) return chain;

  const folderMap = new Map<string, ApiFolder>();
  for (const f of collection.folders ?? []) {
    folderMap.set(f.id, f);
  }

  const foldersLeafToRoot: ScopeNode[] = [];
  const visited = new Set<string>();
  let curId: string | null | undefined = folderId;
  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const folder = folderMap.get(curId);
    if (!folder) break;
    foldersLeafToRoot.push({
      kind: 'folder',
      id: folder.id,
      name: folder.name,
      defaults: folder.defaults,
    });
    curId = folder.parentId ?? null;
  }

  foldersLeafToRoot.reverse();
  return [...chain, ...foldersLeafToRoot];
}

/**
 * Resolves the effective auth for an endpoint by walking endpoint -> leaf folder -> ... -> collection.
 * Stops at the first non-'inherit' auth configuration.
 */
export function resolveEffectiveAuth(
  collection: CollectionLike | null | undefined,
  endpoint: Pick<ApiEndpoint, 'id' | 'name' | 'folderId' | 'auth'>,
): ResolvedEffectiveAuth {
  if (endpoint.auth.type !== 'inherit') {
    return {
      auth: endpoint.auth,
      source: {
        kind: endpoint.auth.type === 'none' ? 'none' : 'endpoint',
        id: endpoint.id,
        name: endpoint.name,
      },
    };
  }

  const chain = resolveScopeChain(collection, endpoint.folderId);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const node = chain[i];
    const auth = node?.defaults?.auth;
    if (!auth || auth.type === 'inherit') continue;
    return {
      auth,
      source: {
        kind: auth.type === 'none' ? 'none' : node.kind,
        id: node.id,
        name: node.name,
      },
    };
  }

  return {
    auth: { type: 'none' },
    source: { kind: 'none' },
  };
}

/**
 * Resolves inherited headers, query params, or cookies for an endpoint.
 * Child scopes override parent scopes with the same normalized key.
 */
export function resolveInheritedRows(
  collection: CollectionLike | null | undefined,
  endpoint: Pick<
    ApiEndpoint,
    | 'folderId'
    | 'headers'
    | 'params'
    | 'cookies'
    | 'disabledInheritedHeaders'
    | 'disabledInheritedParams'
    | 'disabledInheritedCookies'
  >,
  kind: 'headers' | 'params' | 'cookies',
): InheritedKeyValueRow[] {
  const chain = resolveScopeChain(collection, endpoint.folderId);
  if (chain.length === 0) return [];

  const ownRows: readonly KeyValueRow[] =
    kind === 'headers'
      ? endpoint.headers
      : kind === 'params'
        ? endpoint.params
        : (endpoint.cookies ?? []);

  const ownEnabledKeys = new Set<string>();
  for (const r of ownRows) {
    if (r.enabled && r.key.trim()) {
      ownEnabledKeys.add(normalizeKey(kind, r.key));
    }
  }

  const disabledRaw: readonly string[] =
    kind === 'headers'
      ? (endpoint.disabledInheritedHeaders ?? [])
      : kind === 'params'
        ? (endpoint.disabledInheritedParams ?? [])
        : (endpoint.disabledInheritedCookies ?? []);
  const disabledSet = new Set(disabledRaw.map((k) => normalizeKey(kind, k)));

  // Walk root -> leaf so closer folder overrides collection/parent folder on same key
  const mergedOrder: string[] = [];
  const mergedMap = new Map<
    string,
    Omit<InheritedKeyValueRow, 'overriddenByEndpoint' | 'disabledByEndpoint'>
  >();

  for (const node of chain) {
    const rows = node.defaults?.[kind] ?? [];
    for (const row of rows) {
      if (!row.enabled || !row.key.trim()) continue;
      const norm = normalizeKey(kind, row.key);
      if (!mergedMap.has(norm)) {
        mergedOrder.push(norm);
      }
      mergedMap.set(norm, {
        row,
        sourceKind: node.kind,
        sourceId: node.id,
        sourceName: node.name,
      });
    }
  }

  return mergedOrder.flatMap((norm) => {
    const entry = mergedMap.get(norm);
    if (!entry) return [];
    return [
      {
        ...entry,
        overriddenByEndpoint: ownEnabledKeys.has(norm),
        disabledByEndpoint: disabledSet.has(norm),
      },
    ];
  });
}

/**
 * Merges active inherited rows (excluding disabled/overridden ones) with endpoint's own rows
 * for HTTP execution.
 */
export function mergeEffectiveKeyValueRows(
  collection: CollectionLike | null | undefined,
  endpoint: Pick<
    ApiEndpoint,
    | 'folderId'
    | 'headers'
    | 'params'
    | 'cookies'
    | 'disabledInheritedHeaders'
    | 'disabledInheritedParams'
    | 'disabledInheritedCookies'
  >,
  kind: 'headers' | 'params' | 'cookies',
): KeyValueRow[] {
  const inherited = resolveInheritedRows(collection, endpoint, kind);
  const activeInherited = inherited
    .filter((item) => !item.disabledByEndpoint && !item.overriddenByEndpoint)
    .map((item) => item.row);
  const ownRows: readonly KeyValueRow[] =
    kind === 'headers'
      ? endpoint.headers
      : kind === 'params'
        ? endpoint.params
        : (endpoint.cookies ?? []);
  return [...activeInherited, ...ownRows];
}

export function countActiveInheritedDefaults(
  collection: CollectionLike | null | undefined,
  folderId?: string | null,
): { hasAuth: boolean; headers: number; params: number; cookies: number } {
  const chain = resolveScopeChain(collection, folderId);
  let hasAuth = false;
  const hKeys = new Set<string>();
  const pKeys = new Set<string>();
  const cKeys = new Set<string>();
  for (const node of chain) {
    const d = node.defaults;
    if (!d) continue;
    if (d.auth && d.auth.type !== 'inherit' && d.auth.type !== 'none') {
      hasAuth = true;
    } else if (d.auth?.type === 'none') {
      hasAuth = false;
    }
    for (const r of d.headers ?? []) {
      if (r.enabled && r.key.trim()) hKeys.add(r.key.trim().toLowerCase());
    }
    for (const r of d.params ?? []) {
      if (r.enabled && r.key.trim()) pKeys.add(r.key.trim());
    }
    for (const r of d.cookies ?? []) {
      if (r.enabled && r.key.trim()) cKeys.add(r.key.trim());
    }
  }
  return {
    hasAuth,
    headers: hKeys.size,
    params: pKeys.size,
    cookies: cKeys.size,
  };
}
