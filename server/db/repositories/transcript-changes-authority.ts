/**
 * @file 复核投影使用的运行归属。
 * @implementation 历史回填与实时提交共用范围一致性判定，保存已出现的异属历史。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { resolveRunScope } from '#shared/run/scope.js';
import type { TranscriptSource } from '#server/modules/sessions/transcript/changes-source.js';
import type { transcriptState } from '../schema/transcript-changes.js';

export function applyTranscriptSourceAuthority(
  state: Pick<typeof transcriptState.$inferSelect, 'authority' | 'projectId'>,
  source: TranscriptSource | undefined,
): boolean {
  if (source?.table !== 'runs' && source?.table !== 'artifacts') return true;
  const { projectId } = source.data;
  if (source.table === 'runs') {
    const scope = resolveRunScope(source.data);
    if ((scope.kind === 'workspace' ? scope.projectId : null) !== projectId) return false;
  }
  if (state.authority === 'unset') {
    state.authority = 'project';
    state.projectId = projectId;
  } else if (state.projectId !== projectId) {
    state.authority = 'mixed';
  }
  return true;
}
