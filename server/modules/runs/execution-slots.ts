/**
 * @file 判定活动运行和目录占用。
 * @implementation 所有运行复核会话、目录与租约，仅普通主会话交互免除数量限制，工作树占用仍覆盖审批、队列与分支。
 * @updated 2027-01-01T00:22:00+08:00
 */
import { z } from 'zod';
import { resolveRunScope, type RunScope } from '#shared/run/scope.js';
import {
  resolveAuthorizedMemberships,
  resolveConsumerRunScope,
} from '#server/infra/store/consumer-scope.js';
import { queuedIntent } from './message-input.js';
import { AppError, type Session } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { directoriesOverlap } from '#server/modules/git/index.js';

const queuedEnvelope = z.object({ intent: z.unknown() });

export function createExecutionSlots({
  store,
  directory,
  assertUnlocked,
  hasPending,
  usingForkSource,
}: {
  store: Pick<Store, 'list' | 'get' | 'repos' | 'sideChats' | 'gitWorktrees'>;
  directory(session: Session, scope: RunScope): string;
  assertUnlocked(path: string): void;
  hasPending(sessionId: string): boolean;
  usingForkSource(sessionId: string): boolean;
}) {
  const sameSessionRunning = (id: string) => store.repos.runs.hasActiveBySession(id);

  const runDirectory = (
    run: Parameters<typeof resolveRunScope>[0] & { workspacePath?: string },
  ) => {
    const scope = resolveRunScope(run);
    return scope.kind === 'workspace'
      ? (run.workspacePath ?? store.get('projects', scope.projectId).path)
      : null;
  };

  function assertExecutionSlot(
    sessionId: string,
    path: string | null,
    source: 'interactive' | 'restricted' = 'restricted',
  ) {
    const side = store.sideChats.get(sessionId);
    const discussion = side?.mode === 'discussion' && !side.promoted;
    if (path !== null && !discussion) assertUnlocked(path);
    const active = store.repos.runs.listActive();
    if (
      active.some((run) => {
        if (run.sessionId === sessionId) return true;
        const other = runDirectory(run);
        if (path === null || other === null) return false;
        return (
          !discussion &&
          run.sideChat?.mode !== 'discussion' &&
          ((path !== other && directoriesOverlap(path, other)) ||
            (path === other && run.sideChat?.mode === 'project' && run.mode === 'edit') ||
            (path === other &&
              side?.mode === 'project' &&
              !side.promoted &&
              store.gitWorktrees.forSession(sessionId)?.mode === 'linked'))
        );
      })
    )
      throw new AppError(
        'RUN_ACTIVE',
        '该项目或重叠目录已有活动运行，请先处理审批或停止后再发送。',
        409,
      );
    // Ticket stages use the ordinary message path but have their own session ownership.
    if (
      active.length >= 3 &&
      (source !== 'interactive' ||
        (side && !side.promoted) ||
        store.repos.tickets.findSessionRef(sessionId))
    )
      throw new AppError('SERVER_BUSY', '同时最多执行 3 个会话，请稍后发送。', 409, true);
  }

  function directoryInUse(path: string) {
    const active = store.repos.runs.listActive();
    if (
      active.some((run) => {
        const other = runDirectory(run);
        return other !== null && directoriesOverlap(path, other);
      })
    )
      return true;
    const pendingApprovals = new Set(
      store.repos.permissions.listPending().map(({ sessionId }) => sessionId),
    );
    return store.list('sessions').some((session) => {
      const queued = hasPending(session.id);
      if (!queued && !pendingApprovals.has(session.id) && !usingForkSource(session.id))
        return false;
      const scopes: RunScope[] = [];
      if (queued)
        for (const row of store.repos.messageQueue.listBySession(session.id)) {
          try {
            const intent = queuedIntent.safeParse(
              queuedEnvelope.parse(JSON.parse(row.data)).intent,
            );
            if (intent.success && intent.data.runScope) scopes.push(intent.data.runScope);
          } catch {
            /* Invalid queue data cannot select a workspace. */
          }
        }
      for (const projectId of resolveAuthorizedMemberships(store, session.id)) {
        try {
          scopes.push(resolveConsumerRunScope(store, session.id, projectId));
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
        }
      }
      return scopes.some((scope) => {
        if (scope.kind === 'workspace_free') return false;
        try {
          return directoriesOverlap(path, directory(session, scope));
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          return false;
        }
      });
    });
  }

  return { assertExecutionSlot, sameSessionRunning, directoryInUse };
}
