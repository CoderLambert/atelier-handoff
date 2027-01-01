/**
 * @file 构造会话回执的范围路径与标识校验。
 * @implementation 保留项目、运行时代次与修订的校验信息。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { ApiError } from '@/api/client';
import { isSameTranscriptScope, type TranscriptScope } from '@shared/sessions/performance/identity';

export function transcriptPath(scope: TranscriptScope, resource: string, params?: URLSearchParams) {
  const query = params ?? new URLSearchParams();
  if (scope.projectId !== null) query.set('projectId', scope.projectId);
  const path = `/api/sessions/${encodeURIComponent(scope.sessionId)}/transcript/${resource}`;
  return query.size ? `${path}?${query}` : path;
}

export function generationQuery(scope: TranscriptScope, revision: number) {
  return new URLSearchParams({
    instanceId: scope.instanceId,
    generation: scope.generation,
    revision: String(revision),
  });
}

export function checkScope(expected: TranscriptScope, actual: TranscriptScope) {
  if (!isSameTranscriptScope(expected, actual))
    throw new ApiError(
      'SESSION_TRANSCRIPT_CURSOR_EXPIRED',
      410,
      'SESSION_TRANSCRIPT_CURSOR_EXPIRED',
    );
}

export function transcriptReceiptChanged() {
  return new ApiError(
    'SESSION_TRANSCRIPT_CONTENT_CHANGED',
    409,
    'SESSION_TRANSCRIPT_CONTENT_CHANGED',
  );
}
