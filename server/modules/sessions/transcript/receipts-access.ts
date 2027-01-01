/**
 * @file 核验工具回执、审批与权威记录的会话归属。
 * @implementation 点查实体与对应投影修订；所有目标缺失或越界统一返回不可用。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { resolveRunScope } from '#shared/run/scope.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { Permission, ToolCall } from '#shared/run/types.js';
import type { Table } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { authorizeTranscript, transcriptError } from './access.js';
import { getTranscriptGeneration } from './changes.js';
import { transcriptEntryId } from './history-source-ids.js';

export const transcriptTargetUnavailable = () =>
  transcriptError('SESSION_TRANSCRIPT_TARGET_UNAVAILABLE');
export const transcriptContentChanged = () => transcriptError('SESSION_TRANSCRIPT_CONTENT_CHANGED');

export function findTranscriptRecord<K extends Table>(store: Store, table: K, id: string) {
  try {
    return store.get(table, id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) return undefined;
    throw error;
  }
}

export function requireTranscriptRun(store: Store, scope: TranscriptScope, runId: string) {
  const run = findTranscriptRecord(store, 'runs', runId);
  if (!run || run.sessionId !== scope.sessionId || run.projectId !== scope.projectId)
    throw transcriptTargetUnavailable();
  const runScope = resolveRunScope(run);
  const runProjectId = runScope.kind === 'workspace' ? runScope.projectId : null;
  if (runProjectId !== scope.projectId) throw transcriptTargetUnavailable();
  return run;
}

export function requireTranscriptTool(store: Store, scope: TranscriptScope, toolCallId: string) {
  const tool = findTranscriptRecord(store, 'tools', toolCallId);
  if (!tool || tool.sessionId !== scope.sessionId) throw transcriptTargetUnavailable();
  requireTranscriptRun(store, scope, tool.runId);
  return tool;
}

export function requireTranscriptToolPermission(
  store: Store,
  tool: ToolCall,
  permissionId: string,
): Permission {
  const permission = findTranscriptRecord(store, 'permissions', permissionId);
  if (
    !permission ||
    permission.sessionId !== tool.sessionId ||
    permission.runId !== tool.runId ||
    permission.toolCallId !== tool.id
  )
    throw transcriptTargetUnavailable();
  return permission;
}

export function transcriptReceiptRevision(
  store: Store,
  scope: TranscriptScope,
  kind: 'tool' | 'permission',
  id: string,
): number {
  const entry = store.repos.transcriptChanges.getEntry(
    scope.sessionId,
    transcriptEntryId(kind, id),
  );
  if (!entry || entry.kind !== kind || entry.sourceId !== id) throw transcriptTargetUnavailable();
  return entry.revision;
}

export function authorizeReceiptScope(
  store: Store,
  scope: TranscriptScope,
  requested: Pick<TranscriptScope, 'instanceId' | 'generation'> = scope,
): void {
  authorizeTranscript(store, scope.sessionId, scope.projectId);
  if (
    requested.instanceId !== scope.instanceId ||
    requested.generation !== scope.generation ||
    getTranscriptGeneration(store, scope.sessionId, scope.projectId) !== scope.generation
  )
    throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
}
