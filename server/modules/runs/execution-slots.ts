/**
 * @file 判定活动运行和目录占用。
 * @implementation 按会话、重叠目录和全局运行数检查执行槽，为工作树保留原运行、审批、队列与分支保护。
 * @updated 2026-11-30T14:25:00+08:00
 */
import { z } from 'zod';
import { resolveRunScope, type RunScope } from '#shared/run/scope.js';
import { resolveConsumerRunScope } from '#server/infra/store/consumer-scope.js';
import { queuedIntent } from './message-input.js';
import { AppError, isWriteExecutionMode, type Run, type Session } from '#shared/types.js';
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
    executor?: Run['executor'],
    mode?: Run['mode'],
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
            (path === other &&
              (isWriteExecutionMode(mode, executor) ||
                isWriteExecutionMode(run.mode, run.executor))) ||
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
    if (active.length >= 3)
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
      for (const projectId of store.repos.projectSessionRefs.listProjectIdsBySession(session.id)) {
        try {
          scopes.push(resolveConsumerRunScope(store, session.id, projectId));
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
        }
      }
      const side = store.sideChats.get(session.id);
      if (side && !side.promoted) {
        try {
          scopes.push(resolveConsumerRunScope(store, session.id, side.projectId));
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
