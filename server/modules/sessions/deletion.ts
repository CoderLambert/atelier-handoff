import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors.js';
import type {
  SessionDeletionPreview,
  SessionDeletionStatus,
} from '../../../shared/session-deletion.js';
import type { Store } from '../../store.js';
import type {
  DeletionImpact,
  SessionDeletionMember,
  SessionDeletionOperation,
  SessionDeletionParticipant,
} from './deletion-types.js';

const notFound = () => new AppError('NOT_FOUND', '会话或删除操作不存在。', 404);
const changed = () =>
  new AppError('SESSION_DELETION_CHANGED', '删除影响已变化，请重新确认。', 409, true);

export function createSessionDeletion({
  store,
  participants,
  children,
  validateRoot,
  clean,
  clock = () => new Date(),
}: {
  store: Pick<
    Store,
    'get' | 'transaction' | 'readTransaction' | 'event' | 'repos' | 'runReceipts' | 'sessionEvents'
  >;
  participants: readonly SessionDeletionParticipant[];
  children(id: string): readonly string[];
  validateRoot(id: string, parentId: string | null): void;
  clean(id: string): Promise<void>;
  clock?(): Date;
}) {
  const repo = store.repos.sessionDeletion;
  let active: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopping = false;

  function status(operation: SessionDeletionOperation): SessionDeletionStatus {
    return {
      operationId: operation.id,
      rootSessionId: operation.rootSessionId,
      sessionIds: repo.members(operation.id).map(({ sessionId }) => sessionId),
      state: operation.completedAt ? 'completed' : operation.lastError ? 'retrying' : 'pending',
    };
  }

  function inspect(
    id: string,
    parentId: string | null,
  ): { preview: SessionDeletionPreview; targets: SessionDeletionMember[] } {
    validateRoot(id, parentId);
    const root = store.get('sessions', id);
    const targets = [{ sessionId: id, parentSessionId: parentId }];
    const impacts: DeletionImpact[] = [];
    for (const childId of [...children(id)].sort()) {
      const child = store.get('sessions', childId);
      if (child.projectId !== root.projectId)
        throw new AppError('CONTEXT_DENIED', '侧聊不属于来源项目。', 409);
      targets.push({ sessionId: childId, parentSessionId: id });
      impacts.push({ kind: 'delete', code: 'side_chat', sessionId: childId, label: child.title });
    }
    for (const { sessionId } of targets) {
      impacts.push({ kind: 'delete', code: 'session_content', sessionId });
      for (const participant of participants) impacts.push(...participant.inspect(sessionId));
    }
    impacts.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return {
      targets,
      preview: {
        version: createHash('sha256')
          .update(JSON.stringify([targets, impacts]))
          .digest('hex'),
        sessionIds: targets.map(({ sessionId }) => sessionId),
        impacts: impacts.map(({ revision: _revision, ...impact }) => impact),
      },
    };
  }

  function confirm(id: string, parentId: string | null, version: string): SessionDeletionStatus {
    const result = store.transaction(() => {
      const prior = repo.findForRoot(id);
      if (prior) {
        if (prior.requestParentSessionId !== parentId) throw notFound();
        if (prior.version !== version) throw changed();
        return { operation: prior, created: false };
      }
      const { preview, targets } = inspect(id, parentId);
      if (preview.version !== version) throw changed();
      if (preview.impacts.some(({ kind }) => kind === 'blocker'))
        throw new AppError('SESSION_DELETION_BLOCKED', '请先处理会话的删除阻塞项。', 409, true);
      const at = clock().toISOString();
      const operation = {
        id: randomUUID(),
        rootSessionId: id,
        requestParentSessionId: parentId,
        version,
        requestedAt: at,
        retryAt: at,
        attempts: 0,
        lastError: null,
        completedAt: null,
      };
      repo.create(operation, targets);
      for (const { sessionId, parentSessionId } of targets) {
        for (const participant of participants) participant.detach?.(sessionId);
        store.event(`deleted-${sessionId}`, '', 'session.deletion.accepted', {
          operationId: operation.id,
          sessionId,
          ...(parentSessionId ? { parentSessionId } : {}),
        });
      }
      return { operation, created: true };
    });
    wake();
    if (result.created) {
      for (const participant of participants) {
        try {
          participant.afterCommit?.();
        } catch (error) {
          console.warn(
            'session deletion: notification failed',
            error instanceof Error ? error.name : 'Unknown',
          );
        }
      }
    }
    return status(result.operation);
  }

  async function processDue() {
    while (!stopping) {
      const operation = repo.next();
      if (!operation) return;
      const delay = Date.parse(operation.retryAt) - clock().getTime();
      if (delay > 0) {
        timer = setTimeout(wake, delay);
        timer.unref();
        return;
      }
      const targets = repo.members(operation.id);
      try {
        for (const { sessionId } of targets) await clean(sessionId);
        store.transaction(() => {
          if (!repo.complete(operation.id, clock().toISOString())) return;
          for (const { sessionId, parentSessionId } of targets) {
            store.runReceipts.deleteForSession(sessionId);
            store.repos.messageQueue.deleteForSession(sessionId);
            store.sessionEvents.deleteForSession(sessionId);
            repo.purgeSession(sessionId);
            store.event(`deleted-${sessionId}`, '', 'session.deleted', {
              sessionId,
              ...(parentSessionId ? { parentSessionId } : {}),
            });
          }
        });
      } catch {
        const attempts = operation.attempts + 1;
        const backoff = Math.min(60_000, 1_000 * 2 ** Math.min(attempts - 1, 6));
        repo.defer(
          operation.id,
          attempts,
          new Date(clock().getTime() + backoff).toISOString(),
          'SESSION_CLEANUP_FAILED',
        );
        console.warn('session deletion: cleanup will retry', { attempts });
      }
    }
  }

  function wake() {
    if (stopping || active) return;
    clearTimeout(timer);
    active = Promise.resolve()
      .then(processDue)
      .catch(() => {
        console.warn('session deletion: worker will retry');
        if (!stopping) {
          timer = setTimeout(wake, 1_000);
          timer.unref();
        }
      })
      .finally(() => {
        active = undefined;
      });
  }

  return {
    preview: (id: string, parentId: string | null) =>
      store.readTransaction(() => inspect(id, parentId).preview),
    confirm,
    status(id: string) {
      const operation = repo.find(id);
      if (!operation) throw notFound();
      return status(operation);
    },
    start: wake,
    async close() {
      stopping = true;
      clearTimeout(timer);
      await active;
    },
  };
}

export type SessionDeletion = ReturnType<typeof createSessionDeletion>;
