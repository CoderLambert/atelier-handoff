/**
 * @file 提供导入集合的幂等合并引擎、字段级差异计算与按 key 筛选能力。
 * @implementation 基于 source 元数据与唯一合并键保留用户自定义断言、提取规则与本地修改。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { redactUrl } from '../redaction.js';
import type { ApiCollection, ApiEndpoint, ApiFolder, HttpMethod } from '../types.js';

export function getEndpointMergeKey(ep: ApiEndpoint): string {
  return ep.source?.externalId ?? `${ep.method}:${redactUrl(ep.url)}`;
}

function assignUniqueEndpointMergeKeys(
  endpoints: readonly ApiEndpoint[],
): Array<{ endpoint: ApiEndpoint; key: string }> {
  const counts = new Map<string, number>();
  return endpoints.map((endpoint) => {
    const base = getEndpointMergeKey(endpoint);
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return {
      endpoint,
      key: seen === 1 ? base : `${base}#${seen}`,
    };
  });
}

export function mergeImportedCollection(
  existingCollections: readonly ApiCollection[],
  incoming: ApiCollection,
  options?: { preserveUnmatched?: boolean },
): { collections: ApiCollection[]; added: number; updated: number; collectionId: string } {
  const matchIdx = existingCollections.findIndex(
    (c) =>
      c.id === incoming.id ||
      (incoming.source?.externalId &&
        c.source?.externalId &&
        c.source.externalId === incoming.source.externalId &&
        c.source.kind === incoming.source.kind),
  );

  const current = matchIdx === -1 ? undefined : existingCollections[matchIdx];
  if (!current) {
    return {
      collections: [...existingCollections, incoming],
      added: incoming.endpoints.length,
      updated: 0,
      collectionId: incoming.id,
    };
  }
  const existingByExternal = new Map<string, ApiEndpoint>();
  for (const ep of current.endpoints) {
    existingByExternal.set(getEndpointMergeKey(ep), ep);
  }

  let added = 0;
  let updated = 0;
  const mergedEndpoints: ApiEndpoint[] = [];
  const seenKeys = new Set<string>();

  for (const incEp of incoming.endpoints) {
    const key = getEndpointMergeKey(incEp);
    seenKeys.add(key);
    const prev = existingByExternal.get(key);
    if (!prev) {
      added += 1;
      mergedEndpoints.push(incEp);
    } else {
      updated += 1;
      // Preserve user-authored assertions, extractions, and auth if incoming doesn't define them
      mergedEndpoints.push({
        ...incEp,
        id: prev.id,
        assertions: prev.assertions.length > 0 ? prev.assertions : incEp.assertions,
        extractions: prev.extractions.length > 0 ? prev.extractions : incEp.extractions,
        auth: prev.auth.type !== 'none' ? prev.auth : incEp.auth,
        docMeta: incEp.docMeta ?? prev.docMeta,
      });
    }
  }

  // Keep manually added endpoints (or all unmatched existing endpoints during selective merge)
  const preserveUnmatched = Boolean(options?.preserveUnmatched);
  for (const prev of current.endpoints) {
    const key = getEndpointMergeKey(prev);
    if (!seenKeys.has(key) && (preserveUnmatched || prev.source?.kind === 'manual')) {
      mergedEndpoints.push(prev);
    }
  }

  // Merge folders by externalId or id
  const folderMap = new Map<string, ApiFolder>();
  for (const f of current.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }
  for (const f of incoming.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }

  // Merge data models (components.schemas) by name, preserving existing model IDs and manual models
  const currentSchemas = current.schemas ?? [];
  const incomingSchemas = incoming.schemas ?? [];
  let mergedSchemas = currentSchemas;
  if (incomingSchemas.length > 0) {
    const byName = new Map<string, (typeof currentSchemas)[number]>();
    for (const m of currentSchemas) {
      byName.set(m.name, m);
    }
    const nextSchemas: (typeof currentSchemas)[number][] = [];
    const seenSchemaNames = new Set<string>();
    for (const incModel of incomingSchemas) {
      seenSchemaNames.add(incModel.name);
      const prev = byName.get(incModel.name);
      if (prev) {
        nextSchemas.push({
          ...incModel,
          id: prev.id,
          collectionId: current.id,
        });
      } else {
        nextSchemas.push({
          ...incModel,
          collectionId: current.id,
        });
      }
    }
    for (const prev of currentSchemas) {
      if (!seenSchemaNames.has(prev.name)) {
        nextSchemas.push(prev);
      }
    }
    mergedSchemas = nextSchemas;
  }

  const mergedCollection: ApiCollection = {
    ...current,
    name: incoming.name,
    version: incoming.version ?? current.version,
    description: incoming.description ?? current.description,
    servers: incoming.servers && incoming.servers.length > 0 ? incoming.servers : current.servers,
    folders: [...folderMap.values()],
    endpoints: mergedEndpoints,
    ...(mergedSchemas.length > 0 ? { schemas: mergedSchemas } : {}),
    source: incoming.source ?? current.source,
    updatedAt: incoming.updatedAt,
  };

  const next = [...existingCollections];
  next[matchIdx] = mergedCollection;
  return {
    collections: next,
    added,
    updated,
    collectionId: mergedCollection.id,
  };
}

/* ── Environment Import (.env & Postman Environment JSON) ── */

export interface EndpointFieldDiff {
  field: 'name' | 'method' | 'url' | 'headers' | 'params' | 'body' | 'auth' | 'docMeta';
  before?: string;
  after?: string;
}

export interface EndpointMergeDiffItem {
  key: string;
  incomingId: string;
  status: 'added' | 'updated' | 'unchanged';
  method: HttpMethod;
  name: string;
  url: string;
  changes: EndpointFieldDiff[];
}

export interface CollectionMergeDiffSummary {
  collectionName: string;
  existingCollectionId: string | null;
  existingCollectionName: string | null;
  added: number;
  updated: number;
  unchanged: number;
  preservedManual: number;
  items: EndpointMergeDiffItem[];
}

function summarizeKeyNames(rows: readonly { key: string; enabled: boolean }[]): string {
  const keys = rows
    .filter((r) => r.enabled && r.key.trim().length > 0)
    .map((r) => r.key.trim().toLowerCase())
    .sort();
  return keys.join(', ');
}

function summarizeDocMeta(ep: ApiEndpoint): string {
  const dm = ep.docMeta;
  return JSON.stringify({
    description: ep.description ?? '',
    deprecated: Boolean(dm?.deprecated),
    tags: dm?.tags ?? [],
    params: dm?.parameters?.length ?? 0,
    responses: dm?.responses?.length ?? 0,
  });
}

function computeEndpointFieldDiffs(prev: ApiEndpoint, incoming: ApiEndpoint): EndpointFieldDiff[] {
  const changes: EndpointFieldDiff[] = [];
  if (prev.name !== incoming.name) {
    changes.push({ field: 'name', before: prev.name, after: incoming.name });
  }
  if (prev.method !== incoming.method) {
    changes.push({ field: 'method', before: prev.method, after: incoming.method });
  }
  const prevUrl = redactUrl(prev.url);
  const nextUrl = redactUrl(incoming.url);
  if (prevUrl !== nextUrl) {
    changes.push({ field: 'url', before: prevUrl, after: nextUrl });
  }
  const prevHeaders = summarizeKeyNames(prev.headers);
  const nextHeaders = summarizeKeyNames(incoming.headers);
  if (prevHeaders !== nextHeaders) {
    changes.push({
      field: 'headers',
      before: prevHeaders || '(none)',
      after: nextHeaders || '(none)',
    });
  }
  const prevParams = summarizeKeyNames(prev.params);
  const nextParams = summarizeKeyNames(incoming.params);
  if (prevParams !== nextParams) {
    changes.push({
      field: 'params',
      before: prevParams || '(none)',
      after: nextParams || '(none)',
    });
  }
  const bodyChanged =
    prev.body.mode !== incoming.body.mode ||
    (prev.body.content ?? '') !== (incoming.body.content ?? '') ||
    summarizeKeyNames(prev.body.formRows ?? []) !== summarizeKeyNames(incoming.body.formRows ?? []);
  if (bodyChanged) {
    changes.push({
      field: 'body',
      before: prev.body.mode,
      after: incoming.body.mode,
    });
  }
  // Only compare auth type (never expose token/password literals in diff)
  const effectiveNextAuth = prev.auth.type !== 'none' ? prev.auth.type : incoming.auth.type;
  if (prev.auth.type !== effectiveNextAuth) {
    changes.push({
      field: 'auth',
      before: prev.auth.type,
      after: effectiveNextAuth,
    });
  }
  if (summarizeDocMeta(prev) !== summarizeDocMeta(incoming)) {
    changes.push({ field: 'docMeta' });
  }
  return changes;
}

export function computeCollectionMergeDiff(
  existingCollections: readonly ApiCollection[],
  incoming: ApiCollection,
): CollectionMergeDiffSummary {
  const match = existingCollections.find(
    (c) =>
      c.id === incoming.id ||
      (incoming.source?.externalId &&
        c.source?.externalId &&
        c.source.externalId === incoming.source.externalId &&
        c.source.kind === incoming.source.kind),
  );

  const incomingKeyed = assignUniqueEndpointMergeKeys(incoming.endpoints);
  if (!match) {
    const items: EndpointMergeDiffItem[] = incomingKeyed.map(({ endpoint: ep, key }) => ({
      key,
      incomingId: ep.id,
      status: 'added',
      method: ep.method,
      name: ep.name,
      url: redactUrl(ep.url),
      changes: [],
    }));
    return {
      collectionName: incoming.name,
      existingCollectionId: null,
      existingCollectionName: null,
      added: items.length,
      updated: 0,
      unchanged: 0,
      preservedManual: 0,
      items,
    };
  }

  const existingKeyed = assignUniqueEndpointMergeKeys(match.endpoints);
  const existingByKey = new Map<string, ApiEndpoint>();
  for (const { endpoint: ep, key } of existingKeyed) {
    existingByKey.set(key, ep);
  }

  const seenKeys = new Set<string>();
  const items: EndpointMergeDiffItem[] = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (const { endpoint: ep, key } of incomingKeyed) {
    seenKeys.add(key);
    const prev = existingByKey.get(key);
    if (!prev) {
      added += 1;
      items.push({
        key,
        incomingId: ep.id,
        status: 'added',
        method: ep.method,
        name: ep.name,
        url: redactUrl(ep.url),
        changes: [],
      });
    } else {
      const changes = computeEndpointFieldDiffs(prev, ep);
      if (changes.length > 0) {
        updated += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: 'updated',
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes,
        });
      } else {
        unchanged += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: 'unchanged',
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes: [],
        });
      }
    }
  }

  let preservedManual = 0;
  for (const { endpoint: prev, key } of existingKeyed) {
    if (!seenKeys.has(key) && prev.source?.kind === 'manual') {
      preservedManual += 1;
    }
  }

  return {
    collectionName: incoming.name,
    existingCollectionId: match.id,
    existingCollectionName: match.name,
    added,
    updated,
    unchanged,
    preservedManual,
    items,
  };
}

export function filterIncomingCollectionByKeys(
  incoming: ApiCollection,
  selectedKeys: ReadonlySet<string> | readonly string[],
): ApiCollection {
  const keySet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys);
  const keptEndpoints = assignUniqueEndpointMergeKeys(incoming.endpoints)
    .filter(({ key }) => keySet.has(key))
    .map(({ endpoint }) => endpoint);
  const folderById = new Map(incoming.folders.map((f) => [f.id, f]));
  const keptFolderIds = new Set<string>();
  for (const ep of keptEndpoints) {
    let cur = ep.folderId ?? null;
    const guard = new Set<string>();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      keptFolderIds.add(cur);
      cur = folderById.get(cur)?.parentId ?? null;
    }
  }
  const keptFolders = incoming.folders.filter((f) => keptFolderIds.has(f.id));
  return {
    ...incoming,
    folders: keptFolders,
    endpoints: keptEndpoints,
  };
}
