/**
 * @file 提供会话投影水位检查及连续的有界增量页。
 * @implementation 在同一读事务内验证授权代次、保留窗和完整序列，预算内推进最后一条已返回变更。
 * @updated 2027-01-01T15:00:00+08:00
 */
import type { z } from 'zod';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import {
  transcriptChangesSchema,
  type TranscriptChanges,
  type transcriptChangesQuerySchema,
} from '#shared/sessions/performance/change-feed.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { Store } from '#server/store.js';
import { transcriptError } from './access.js';

type State = ReturnType<Store['repos']['transcriptChanges']['getState']>;

function authorizedGeneration(state: State, projectId: string | null): string {
  if (
    state?.authority === 'mixed' ||
    state?.authority === 'invalid' ||
    (state?.authority === 'project' && state.projectId !== projectId)
  ) {
    throw transcriptError('SESSION_TRANSCRIPT_UNAVAILABLE');
  }
  return state?.generation ?? 'unmaterialized';
}

export function getTranscriptGeneration(
  store: Store,
  sessionId: string,
  projectId: string | null,
): string {
  return authorizedGeneration(store.repos.transcriptChanges.getState(sessionId), projectId);
}

export function readTranscriptChanges(
  store: Store,
  scope: TranscriptScope,
  query: z.infer<typeof transcriptChangesQuerySchema>,
): TranscriptChanges {
  return store.readTransaction(() => {
    const { sessionId, projectId } = scope;
    const { after } = query;
    const state = store.repos.transcriptChanges.getState(sessionId);
    const currentGeneration = authorizedGeneration(state, projectId);
    const { watermark = 0, retainedAfter = 0 } = state ?? {};
    if (
      query.instanceId !== scope.instanceId ||
      query.generation !== currentGeneration ||
      scope.generation !== currentGeneration ||
      (query.projectId !== undefined && query.projectId !== projectId) ||
      after < retainedAfter ||
      after > watermark
    ) {
      throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
    }

    const page = { version: 1, scope, after, through: after, changes: [], hasMore: false } as const;
    const changes: unknown[] = [];
    const rows = store.repos.transcriptChanges.readChanges(
      sessionId,
      after,
      transcriptLimits.changes.entries,
    );
    let through = after;
    let bytes = transcriptJsonBytes(page);
    for (const row of rows) {
      if (row.seq !== through + 1 || row.seq > watermark)
        throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');

      const nextBytes =
        bytes +
        Buffer.byteLength(row.payload) +
        (changes.length ? 1 : 0) +
        String(row.seq).length -
        String(through).length;
      if (nextBytes > transcriptLimits.changes.bytes) break;
      bytes = nextBytes;
      changes.push(JSON.parse(row.payload));
      through = row.seq;
    }

    const response = transcriptChangesSchema.safeParse({
      ...page,
      changes,
      through,
      hasMore: through < watermark,
    });
    if (!response.success) throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
    return response.data;
  });
}
