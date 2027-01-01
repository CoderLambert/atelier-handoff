/**
 * @file 为分页窗口补齐会话操作、活动运行与工作树信息。
 * @implementation 在读事务内关联当前窗口与活动控制条目，异步工作树读取后再验授权及代次。
 * @updated 2027-01-01T13:26:00+08:00
 */
import type { TranscriptContextRequest } from '#shared/sessions/performance/context.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { Store } from '#server/store.js';
import type { createGetSessionSnapshot } from '../get-session-snapshot.js';
import { resolveConsumerRunScope } from '#server/infra/store/consumer-scope.js';
import { transcriptError } from './access.js';

export async function readTranscriptContext(
  store: Store,
  scope: TranscriptScope,
  input: TranscriptContextRequest,
  snapshot: ReturnType<typeof createGetSessionSnapshot>,
  worktrees: Pick<DevelopmentWorktrees, 'sessionWorkspace'>,
) {
  const { sessionId: id, projectId } = scope;
  const selected = resolveConsumerRunScope(store, id, projectId);
  const result = store.readTransaction(() => {
    const controls = store.repos.transcriptHistory
      .read({ sessionId: id, runId: undefined, view: 'controls' }, 'before', undefined, 96)
      .map((r) => r.readEntry());
    if (controls.length === 96) {
      const active = store.repos.transcriptHistory.activeRuns(id);
      const seen = new Set(controls.map((c) => c.id));
      for (const row of active) if (!seen.has(row.id)) controls.push(row);
    }
    const companions = store.repos.transcriptHistory.companions(id, input.partMessageIds);
    const runIds = [
      ...new Set([...input.runIds, ...controls.flatMap((c) => (c.runId ? [c.runId] : []))]),
    ];
    const records = snapshot(id, { ...input, runIds });
    if (records.runs.some((r) => r.projectId !== projectId))
      throw transcriptError('SESSION_TRANSCRIPT_UNAVAILABLE');
    const engine = store.repos.interop.binding(id)?.engine;
    return {
      ...records,
      scope,
      controls,
      companions,
      cursor: store.cursor(),
      project: projectId ? store.get('projects', projectId) : null,
      ...(engine && { session: { ...records.session, engine } }),
      ...(selected.kind !== 'workspace' || store.sideChats.get(id)
        ? { canFork: false as const }
        : {}),
    };
  });
  const workspace =
    selected.kind === 'workspace'
      ? await worktrees.sessionWorkspace(result.session, selected)
      : undefined;
  return { ...result, workspace };
}
