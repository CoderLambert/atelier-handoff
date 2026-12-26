/**
 * @file examples/plugins/api-studio/src/worker/handlers/commands-and-tools.ts
 * @implementation 处理 API Studio 斜杠命令（/api-scan、/api-run）与 MCP Worker 工具（端点列表/详情/发请求/跑集合/Schema 查询与引用分析）。
 * @updated 2026-12-26
 */

import {
  findSchemaUsages,
  generateTypeScriptFromSchema,
  generateZodFromSchema,
  inferSchemaRootType,
  resolveSchemaDeep,
} from '../../shared/data-models.js';
import { redactEndpointForExternal, redactUrl } from '../../shared/redaction.js';
import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type HttpMethod,
} from '../../shared/types.js';
import { buildRedactedResponseForMcp, executeHttpRequest } from '../http-executor.js';
import { secretResolver, upsertNonSecretEnvVar } from '../credentials.js';
import { executeCollectionRun, resolveSchemaRootDocForCollection } from '../collection-runner.js';
import {
  METHOD_SET,
  findEndpointById,
  pushHistory,
  resolveActiveEnvironment,
  runWorkspaceScan,
  workerState,
} from '../runtime-state.js';

export async function handleCommandsAndToolsRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'commands.apiScan': {
      const res = await runWorkspaceScan();
      const totalEndpoints = workerState.collections.reduce(
        (sum, c) => sum + c.endpoints.length,
        0,
      );
      const lines = [
        `Discovered spec files: ${res.discoveredFiles.length ? res.discoveredFiles.join(', ') : '(none)'}`,
        `Imported: +${res.added} new, ${res.updated} updated (${totalEndpoints} total endpoints across ${workerState.collections.length} workerState.collections)`,
      ];
      if (res.cliTools.length > 0) {
        lines.push(
          `External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(', ')}`,
        );
      }
      if (res.errors.length > 0) {
        lines.push(`Parse errors: ${res.errors.map((e) => `${e.file}: ${e.message}`).join('; ')}`);
      }
      return {
        message: `API Studio scan · ${res.discoveredFiles.length} specs · ${totalEndpoints} endpoints`,
        detail: lines.join('\n'),
      };
    }

    case 'commands.apiRun': {
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      const summary = await executeCollectionRun({
        collectionId: rawArgs || undefined,
        blockCloudMetadata: true,
      });
      const detailLines = summary.items.map((item) => {
        const statusStr = item.status !== null ? `HTTP ${item.status}` : 'ERR';
        const assertStr =
          item.assertionsTotal > 0
            ? ` · assertions ${item.assertionsPassed}/${item.assertionsTotal}`
            : '';
        const schemaStr =
          item.schemaValid === false
            ? ` · schema ${item.schemaViolations?.length ?? 0} issues`
            : item.schemaValid === true
              ? ' · schema OK'
              : '';
        return `[${item.passed ? 'PASS' : 'FAIL'}] ${item.method} ${item.url} · ${statusStr} · ${item.durationMs}ms${assertStr}${schemaStr}${item.error ? ` — ${item.error}` : ''}`;
      });
      return {
        message: `API Run (${summary.collectionName}) · ${summary.passed}/${summary.total} passed · ${summary.durationMs}ms`,
        detail: detailLines.join('\n') || '(no endpoints executed)',
      };
    }

    /* ── MCP Worker Tools ── */

    case 'tools.listEndpoints': {
      const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      const methodFilter =
        typeof input.method === 'string' ? input.method.trim().toUpperCase() : '';

      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const hits = workerState.studioDb.searchEndpointsFts({
          query,
          collectionId,
          method: methodFilter,
          limit: 100,
        });
        const summaries = workerState.studioDb.listCollectionSummaries();
        return {
          total: hits.length,
          collections: summaries.map((c) => ({
            id: c.id,
            name: c.name,
            endpointCount: c.endpointCount,
          })),
          endpoints: hits.map((h) => ({
            ...h,
            url: redactUrl(h.url),
          })),
        };
      }

      if (workerState.collections.length === 0) {
        await runWorkspaceScan();
      }

      const list: Array<{
        collectionId: string;
        collectionName: string;
        endpointId: string;
        name: string;
        method: HttpMethod;
        url: string;
        description?: string;
        hasResponseSchema: boolean;
      }> = [];

      for (const col of workerState.collections) {
        if (collectionId && col.id !== collectionId && col.name !== collectionId) continue;
        for (const ep of col.endpoints) {
          if (methodFilter && ep.method !== methodFilter) continue;
          if (
            query &&
            !ep.name.toLowerCase().includes(query) &&
            !ep.url.toLowerCase().includes(query) &&
            !(ep.description ?? '').toLowerCase().includes(query)
          ) {
            continue;
          }
          list.push({
            collectionId: col.id,
            collectionName: col.name,
            endpointId: ep.id,
            name: ep.name,
            method: ep.method,
            url: redactUrl(ep.url),
            description: ep.description,
            hasResponseSchema: Boolean(ep.responseSchema),
          });
        }
      }

      return {
        total: list.length,
        collections: workerState.collections.map((c) => ({
          id: c.id,
          name: c.name,
          endpointCount: c.endpoints.length,
        })),
        endpoints: list.slice(0, 100),
      };
    }

    case 'tools.getEndpoint': {
      const endpointId = String(input.endpointId ?? '').trim();
      if (!endpointId) throw new Error('endpointId is required.');
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const dbFound = workerState.studioDb.getEndpoint(endpointId);
        if (dbFound) {
          return {
            collectionId: dbFound.collectionId,
            collectionName: dbFound.collectionName,
            endpoint: redactEndpointForExternal(dbFound.endpoint),
          };
        }
      }
      if (workerState.collections.length === 0) await runWorkspaceScan();
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: redactEndpointForExternal(found.endpoint),
      };
    }

    case 'tools.sendRequest': {
      const endpointId = typeof input.endpointId === 'string' ? input.endpointId.trim() : '';
      let endpoint: ApiEndpoint;
      if (endpointId) {
        const dbFound = workerState.studioDb?.getEndpoint(endpointId);
        if (dbFound) {
          endpoint = { ...dbFound.endpoint };
        } else {
          if (workerState.collections.length === 0) await runWorkspaceScan();
          const found = findEndpointById(endpointId);
          if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
          endpoint = { ...found.endpoint };
        }
      } else {
        const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
        if (!rawUrl) throw new Error('Either endpointId or url is required.');
        const rawMethod = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
        endpoint = createEmptyEndpoint({
          name: `MCP ${rawMethod} ${rawUrl}`,
          method: (METHOD_SET.has(rawMethod) ? rawMethod : 'GET') as HttpMethod,
          url: rawUrl,
        });
      }

      if (typeof input.method === 'string' && METHOD_SET.has(input.method.toUpperCase())) {
        endpoint = { ...endpoint, method: input.method.toUpperCase() as HttpMethod };
      }
      if (typeof input.url === 'string' && input.url.trim()) {
        endpoint = { ...endpoint, url: input.url.trim() };
      }
      if (input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)) {
        const extraHeaders = Object.entries(input.headers as Record<string, unknown>).map(
          ([k, v]) => ({
            id: `mcp-h-${k}`,
            key: k,
            value: String(v ?? ''),
            enabled: true,
          }),
        );
        endpoint = { ...endpoint, headers: [...endpoint.headers, ...extraHeaders] };
      }
      if (input.query && typeof input.query === 'object' && !Array.isArray(input.query)) {
        const extraParams = Object.entries(input.query as Record<string, unknown>).map(
          ([k, v]) => ({
            id: `mcp-q-${k}`,
            key: k,
            value: String(v ?? ''),
            enabled: true,
          }),
        );
        endpoint = { ...endpoint, params: [...endpoint.params, ...extraParams] };
      }
      if (typeof input.body === 'string') {
        endpoint = {
          ...endpoint,
          body: {
            mode:
              input.body.trim().startsWith('{') || input.body.trim().startsWith('[')
                ? 'json'
                : 'text',
            content: input.body,
          },
        };
      }

      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
      const mcpColId = endpointId
        ? (workerState.studioDb?.getEndpoint(endpointId)?.collectionId ??
          findEndpointById(endpointId)?.collection.id ??
          workerState.activeCollectionId)
        : workerState.activeCollectionId;
      const mcpCol = mcpColId
        ? (workerState.collections.find((c) => c.id === mcpColId) ?? null)
        : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: mcpCol,
        environment: env,
        secrets: secretResolver,
        schemaRootDoc: resolveSchemaRootDocForCollection(mcpColId),
        timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        blockCloudMetadata: true,
        onNonSecretExtracted: upsertNonSecretEnvVar,
      });
      pushHistory(result.historyEntry);
      return buildRedactedResponseForMcp(result.response, result.secretValues);
    }

    case 'tools.runCollection': {
      const summary = await executeCollectionRun({
        collectionId: typeof input.collectionId === 'string' ? input.collectionId : undefined,
        folderId: typeof input.folderId === 'string' ? input.folderId : undefined,
        envId: typeof input.envId === 'string' ? input.envId : undefined,
        stopOnError: Boolean(input.stopOnError),
        blockCloudMetadata: true,
        maxDurationMs: 8_500,
      });
      return summary;
    }

    case 'tools.listSchemas': {
      const query = typeof input.query === 'string' ? input.query.trim() : '';
      const collectionId =
        typeof input.collectionId === 'string' ? input.collectionId.trim() : undefined;
      const limit =
        typeof input.limit === 'number' && Number.isFinite(input.limit)
          ? Math.max(1, Math.min(Math.round(input.limit), 200))
          : 50;
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const hits = workerState.studioDb.searchSchemasFts({
          query: query || undefined,
          collectionId,
          limit,
        });
        return { total: hits.length, schemas: hits };
      }
      if (workerState.collections.length === 0) await runWorkspaceScan();
      const out: Array<Record<string, unknown>> = [];
      const qLower = query.toLowerCase();
      for (const col of workerState.collections) {
        if (collectionId && col.id !== collectionId) continue;
        for (const s of col.schemas ?? []) {
          if (
            qLower &&
            !s.name.toLowerCase().includes(qLower) &&
            !(s.description ?? '').toLowerCase().includes(qLower) &&
            !(s.folderPath ?? '').toLowerCase().includes(qLower)
          ) {
            continue;
          }
          out.push({
            schemaId: s.id,
            collectionId: col.id,
            collectionName: col.name,
            name: s.name,
            ...(s.folderPath ? { folderPath: s.folderPath } : {}),
            ...(s.description ? { description: s.description } : {}),
          });
          if (out.length >= limit) break;
        }
        if (out.length >= limit) break;
      }
      return { total: out.length, schemas: out };
    }

    case 'tools.getSchema': {
      const schemaId = typeof input.schemaId === 'string' ? input.schemaId.trim() : '';
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      const resolveRefs = Boolean(input.resolveRefs);
      const format = typeof input.format === 'string' ? input.format : 'json-schema';
      if (!schemaId && !name) {
        throw new Error('Either schemaId or name is required.');
      }

      let found: { collectionId: string; collectionName: string; schema: ApiDataModel } | null =
        null;
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        if (schemaId) {
          found = workerState.studioDb.getSchema(schemaId);
        } else if (name) {
          const targetCols = collectionId
            ? [
                {
                  id: collectionId,
                  name:
                    workerState.studioDb
                      .listCollectionSummaries()
                      .find((c) => c.id === collectionId)?.name ?? collectionId,
                },
              ]
            : workerState.studioDb
                .listCollectionSummaries()
                .map((c) => ({ id: c.id, name: c.name }));
          for (const c of targetCols) {
            const byName = workerState.studioDb.getSchemaByName(c.id, name);
            if (byName) {
              found = { collectionId: c.id, collectionName: c.name, schema: byName };
              break;
            }
          }
        }
      }
      if (!found) {
        if (workerState.collections.length === 0) await runWorkspaceScan();
        for (const col of workerState.collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find((s) =>
            schemaId ? s.id === schemaId : s.name === name,
          );
          if (match) {
            found = { collectionId: col.id, collectionName: col.name, schema: match };
            break;
          }
        }
      }
      if (!found) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }

      const rootDoc = resolveSchemaRootDocForCollection(found.collectionId);
      const effectiveSchema = resolveRefs
        ? resolveSchemaDeep(found.schema.schema, rootDoc, 6)
        : found.schema.schema;
      const usages = workerState.studioDb
        ? workerState.studioDb.getSchemaUsages(found.collectionId, found.schema.name)
        : (() => {
            const c = workerState.collections.find((col) => col.id === found!.collectionId);
            return c ? findSchemaUsages(found!.schema.name, c.endpoints, c.schemas ?? []) : [];
          })();

      return {
        collectionId: found.collectionId,
        collectionName: found.collectionName,
        schema: {
          ...found.schema,
          schema: effectiveSchema,
        },
        usages,
        ...(format === 'typescript'
          ? { code: generateTypeScriptFromSchema(found.schema.name, found.schema.schema, rootDoc) }
          : format === 'zod'
            ? { code: generateZodFromSchema(found.schema.name, found.schema.schema, rootDoc) }
            : {}),
      };
    }

    case 'tools.schemaUsages': {
      const schemaId = typeof input.schemaId === 'string' ? input.schemaId.trim() : '';
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      if (!schemaId && !name) {
        throw new Error('Either schemaId or name is required.');
      }

      let targetCollectionId = '';
      let targetCollectionName = '';
      let targetSchemaName = '';
      let resolved = false;
      let resolvedFromDb = false;

      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        if (schemaId) {
          const found = workerState.studioDb.getSchema(schemaId);
          if (found) {
            targetCollectionId = found.collectionId;
            targetCollectionName = found.collectionName;
            targetSchemaName = found.schema.name;
            resolved = true;
            resolvedFromDb = true;
          }
        } else {
          const summaries = workerState.studioDb.listCollectionSummaries();
          const candidates = collectionId
            ? summaries.filter((c) => c.id === collectionId)
            : summaries;
          for (const c of candidates) {
            const byName = workerState.studioDb.getSchemaByName(c.id, name);
            if (byName) {
              targetCollectionId = c.id;
              targetCollectionName = c.name;
              targetSchemaName = byName.name;
              resolved = true;
              resolvedFromDb = true;
              break;
            }
          }
        }
      }

      if (!resolved) {
        if (workerState.collections.length === 0) await runWorkspaceScan();
        for (const col of workerState.collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find((s) =>
            schemaId ? s.id === schemaId : s.name === name,
          );
          if (match) {
            targetCollectionId = col.id;
            targetCollectionName = col.name;
            targetSchemaName = match.name;
            resolved = true;
            break;
          }
        }
      }

      if (!resolved || !targetCollectionId || !targetSchemaName) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }

      const usages =
        resolvedFromDb && workerState.studioDb
          ? workerState.studioDb.getSchemaUsages(targetCollectionId, targetSchemaName)
          : (() => {
              const col = workerState.collections.find((c) => c.id === targetCollectionId);
              return col
                ? findSchemaUsages(targetSchemaName, col.endpoints, col.schemas ?? [])
                : [];
            })();

      return {
        collectionId: targetCollectionId,
        collectionName: targetCollectionName || targetCollectionId,
        schemaName: targetSchemaName,
        totalUsages: usages.length,
        usages,
      };
    }

    default:
      throw new Error(`Unhandled commands/tools RPC: ${method}`);
  }
}
