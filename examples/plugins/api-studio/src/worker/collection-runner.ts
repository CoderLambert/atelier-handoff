/**
 * @file examples/plugins/api-studio/src/worker/collection-runner.ts
 * @implementation API Studio 集合批量执行引擎（支持多用例展开、数据集驱动、Schema 校验与背压流式推送）。
 * @updated 2026-12-26
 */

import { randomUUID } from 'node:crypto';
import { expandRunTargetsWithCases } from '../shared/cases.js';
import {
  MAX_TEST_DATASET_BYTES,
  MAX_TEST_DATASET_ROWS,
  buildDatasetRowLabel,
  extractDatasetRowSecretKeys,
  extractDatasetRowSecretValues,
  mergeEnvWithDatasetRow,
} from '../shared/test-data.js';
import { buildSchemaRootDoc } from '../shared/data-models.js';
import {
  redactAssertions,
  redactSchemaViolations,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import {
  type CollectionRunItemResult,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type TestDatasetRow,
} from '../shared/types.js';
import { executeHttpRequest } from './http-executor.js';
import { secretResolver, upsertNonSecretEnvVar } from './credentials.js';
import {
  STREAM_WINDOW_BYTES,
  activeStreams,
  bridge,
  findEndpointById,
  pushHistory,
  resolveActiveEnvironment,
  runWorkspaceScan,
  workerState,
  type ActiveStreamState,
} from './runtime-state.js';

export interface RunCollectionParams {
  collectionId?: string | null;
  folderId?: string | null;
  endpointIds?: string[];
  envId?: string | null;
  datasetRows?: TestDatasetRow[];
  datasetName?: string;
  stopOnError?: boolean;
  blockCloudMetadata?: boolean;
  onChunk?: (chunk: CollectionRunStreamChunk) => void;
  isCancelled?: () => boolean;
  maxDurationMs?: number;
  allowLongTimeout?: boolean;
}

export function resolveSchemaRootDocForCollection(
  collectionId?: string | null,
): Record<string, unknown> | undefined {
  const targetColId =
    collectionId ?? workerState.activeCollectionId ?? workerState.collections[0]?.id ?? null;
  if (!targetColId) return undefined;
  if (workerState.studioDb) {
    const map = workerState.studioDb.getSchemaMapForCollection(targetColId);
    return buildSchemaRootDoc(map);
  }
  const memCol = workerState.collections.find((c) => c.id === targetColId);
  return buildSchemaRootDoc(memCol?.schemas);
}

export async function executeCollectionRun(
  params: RunCollectionParams,
): Promise<CollectionRunSummary> {
  if (workerState.collections.length === 0) {
    await runWorkspaceScan();
  }

  const requestedCollectionId = params.collectionId;
  const col = requestedCollectionId
    ? workerState.collections.find(
        (c) =>
          c.id === requestedCollectionId ||
          c.name.toLowerCase() === requestedCollectionId.toLowerCase(),
      )
    : workerState.collections[0];

  if (!col) {
    throw new Error(
      requestedCollectionId
        ? `Collection "${requestedCollectionId}" not found.`
        : 'No collections available. Import an OpenAPI/Postman spec or run /api-scan first.',
    );
  }

  const requestedFolderId = params.folderId;
  const folder = requestedFolderId
    ? col.folders.find(
        (f) =>
          f.id === requestedFolderId || f.name.toLowerCase() === requestedFolderId.toLowerCase(),
      )
    : null;

  const baseEndpoints = params.folderId
    ? col.endpoints.filter((ep) => ep.folderId === (folder?.id ?? params.folderId))
    : col.endpoints;
  const endpointFilter =
    params.endpointIds && params.endpointIds.length > 0 ? new Set(params.endpointIds) : null;
  const targetEndpoints = endpointFilter
    ? baseEndpoints.filter((ep) => endpointFilter.has(ep.id))
    : baseEndpoints;
  const runTargets = expandRunTargetsWithCases(targetEndpoints, true);

  const runId = `run-${randomUUID().slice(0, 10)}`;
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const env = resolveActiveEnvironment(params.envId);

  const safeDatasetRows: TestDatasetRow[] = Array.isArray(params.datasetRows)
    ? params.datasetRows.slice(0, MAX_TEST_DATASET_ROWS).map((raw) => {
        const clean: TestDatasetRow = Object.create(null) as TestDatasetRow;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          for (const [k, v] of Object.entries(raw)) {
            const key = k.trim();
            if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype')
              continue;
            clean[key] = typeof v === 'string' ? v : String(v ?? '');
          }
        }
        return clean;
      })
    : [];
  if (safeDatasetRows.length > 0) {
    const serializedBytes = Buffer.byteLength(JSON.stringify(safeDatasetRows), 'utf8');
    if (serializedBytes > MAX_TEST_DATASET_BYTES) {
      throw new Error(
        `Test dataset exceeds the ${Math.round(MAX_TEST_DATASET_BYTES / 1024)} KB limit.`,
      );
    }
  }
  const iterations: Array<{ row: TestDatasetRow | null; label?: string }> =
    safeDatasetRows.length > 0
      ? safeDatasetRows.map((row, idx) => ({ row, label: buildDatasetRowLabel(row, idx) }))
      : [{ row: null }];
  const totalRuns = runTargets.length * iterations.length;
  const datasetName =
    typeof params.datasetName === 'string' && params.datasetName.trim()
      ? params.datasetName.trim()
      : safeDatasetRows.length > 0
        ? 'Test Dataset'
        : undefined;

  params.onChunk?.({
    kind: 'start',
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...(datasetName ? { datasetName } : {}),
    ...(safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {}),
    total: totalRuns,
  });

  const items: CollectionRunItemResult[] = [];
  let passedCount = 0;
  let failedCount = 0;
  let stopped = false;

  for (let iterIdx = 0; iterIdx < iterations.length && !stopped; iterIdx++) {
    const iter = iterations[iterIdx];
    if (!iter) continue;
    const iterEnv = iter.row ? mergeEnvWithDatasetRow(env, iter.row) : env;
    const iterSecrets = iter.row ? extractDatasetRowSecretValues(iter.row, env) : undefined;
    const iterSecretKeys = iter.row ? extractDatasetRowSecretKeys(iter.row, env) : undefined;
    const iterSecretResolver = iter.row
      ? { ...secretResolver, setEnvSecret: async () => {} }
      : secretResolver;

    for (let i = 0; i < runTargets.length; i++) {
      if (params.isCancelled?.()) {
        stopped = true;
        break;
      }
      let remainingTimeoutMs: number | undefined;
      if (typeof params.maxDurationMs === 'number') {
        const elapsed = Date.now() - startMs;
        const remaining = params.maxDurationMs - elapsed;
        if (remaining < 500) {
          stopped = true;
          break;
        }
        remainingTimeoutMs = remaining;
      }
      const target = runTargets[i];
      if (!target) continue;
      const ep = target.endpoint;
      const execRes = await executeHttpRequest({
        endpoint: ep,
        collection: col,
        schemaRootDoc: resolveSchemaRootDocForCollection(col.id),
        environment: iterEnv,
        secrets: iterSecretResolver,
        cookieJar: workerState.cookies,
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: remainingTimeoutMs,
        allowLongTimeout: params.allowLongTimeout,
        blockCloudMetadata: params.blockCloudMetadata !== false,
        extraSecretValues: iterSecrets,
        extraSecretKeys: iterSecretKeys,
        onNonSecretExtracted: iter.row ? undefined : env ? upsertNonSecretEnvVar : undefined,
      });
      if (execRes.updatedCookieJar) {
        workerState.cookies = execRes.updatedCookieJar;
        workerState.studioDb?.setMeta('cookieJar', workerState.cookies);
      }
      pushHistory(execRes.historyEntry);

      const safeAssertions = redactAssertions(execRes.response.assertions, execRes.secretValues);
      const failedAssertions = safeAssertions.filter((a) => !a.passed);
      const schemaValid = execRes.response.schemaValidation?.checked
        ? execRes.response.schemaValidation.valid
        : undefined;
      const safeViolations = execRes.response.schemaValidation?.violations
        ? redactSchemaViolations(execRes.response.schemaValidation.violations, execRes.secretValues)
        : undefined;
      const itemPassed =
        !execRes.response.error &&
        execRes.response.ok &&
        failedAssertions.length === 0 &&
        schemaValid !== false;

      if (itemPassed) passedCount += 1;
      else failedCount += 1;

      const seqIndex = iterIdx * runTargets.length + i + 1;
      const item: CollectionRunItemResult = {
        index: seqIndex,
        total: totalRuns,
        endpointId: ep.id,
        endpointName: target.caseName ? `${ep.name} · ${target.caseName}` : ep.name,
        ...(iter.row ? { iterationIndex: iterIdx + 1, rowLabel: iter.label } : {}),
        ...(target.caseId ? { caseId: target.caseId } : {}),
        ...(target.caseName ? { caseName: target.caseName } : {}),
        method: ep.method,
        url: redactUrl(execRes.response.resolvedUrl || ep.url, execRes.secretValues),
        status: execRes.response.status,
        ok: execRes.response.ok,
        passed: itemPassed,
        durationMs: execRes.response.durationMs,
        sizeBytes: execRes.response.sizeBytes,
        error: execRes.response.error
          ? redactSecretsInString(execRes.response.error, execRes.secretValues)
          : undefined,
        assertionsPassed: safeAssertions.length - failedAssertions.length,
        assertionsTotal: safeAssertions.length,
        failedAssertions,
        schemaValid,
        schemaViolations: safeViolations,
      };
      items.push(item);
      params.onChunk?.({ kind: 'item', runId, item });

      if (!itemPassed && params.stopOnError) {
        stopped = true;
        break;
      }
    }
  }

  const summary: CollectionRunSummary = {
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...(datasetName ? { datasetName } : {}),
    ...(safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {}),
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startMs),
    total: totalRuns,
    passed: passedCount,
    failed: failedCount,
    items,
  };

  params.onChunk?.({ kind: 'summary', runId, summary });
  return summary;
}

export function drainStream(state: ActiveStreamState): void {
  if (state.cancelled) return;
  while (state.queue.length > 0 && state.sentBytes - state.ackedBytes < STREAM_WINDOW_BYTES) {
    const chunk = state.queue.shift();
    if (chunk === undefined) break;
    const bytes = Math.max(1, Buffer.byteLength(JSON.stringify(chunk), 'utf8'));
    state.sentBytes += bytes;
    process.send?.({ kind: 'stream.chunk', streamId: state.streamId, data: chunk });
  }
  if (state.queue.length === 0 && state.pendingEnd.hasEnd) {
    activeStreams.delete(state.streamId);
    process.send?.({
      kind: 'stream.end',
      streamId: state.streamId,
      result: state.pendingEnd.result ?? null,
    });
  }
}

export function enqueueStreamChunk(
  state: ActiveStreamState,
  chunk: CollectionRunStreamChunk,
): void {
  if (state.cancelled) return;
  state.queue.push(chunk);
  drainStream(state);
}

export async function handleStreamOpen(
  streamId: string,
  method: string,
  rawParams: unknown,
): Promise<void> {
  if (method !== 'stream.runCollection') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<
    string,
    unknown
  >;
  const state: ActiveStreamState = {
    streamId,
    cancelled: false,
    sentBytes: 0,
    ackedBytes: 0,
    queue: [],
    pendingEnd: { hasEnd: false },
  };
  activeStreams.set(streamId, state);
  process.send?.({ kind: 'stream.opened', streamId });

  try {
    const endpointIds = Array.isArray(input.endpointIds)
      ? input.endpointIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : undefined;
    const summary = await executeCollectionRun({
      collectionId: typeof input.collectionId === 'string' ? input.collectionId : undefined,
      folderId: typeof input.folderId === 'string' ? input.folderId : undefined,
      endpointIds: endpointIds && endpointIds.length > 0 ? endpointIds : undefined,
      envId: typeof input.envId === 'string' ? input.envId : undefined,
      datasetRows: Array.isArray(input.datasetRows)
        ? (input.datasetRows as TestDatasetRow[])
        : undefined,
      datasetName: typeof input.datasetName === 'string' ? input.datasetName : undefined,
      stopOnError: Boolean(input.stopOnError),
      blockCloudMetadata: input.blockCloudMetadata !== false,
      onChunk: (chunk) => enqueueStreamChunk(state, chunk),
      isCancelled: () => state.cancelled,
    });

    if (state.cancelled) return;
    state.pendingEnd = { hasEnd: true, result: summary };
    drainStream(state);
    bridge.emitEvent('state.updated', { reason: 'collection.run', runId: summary.runId });
  } catch (err) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: {
        code: 'COLLECTION_RUN_FAILED',
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}
