/**
 * @file 提供会话引擎的绑定和运行代次比较写入。
 * @implementation 复核实际项目、工作树、会话与运行代次，Claude 线程轮换只以已持久化的 SDK 回执为准，原生标识禁止跨会话复用。
 * @updated 2027-01-01T02:56:00+08:00
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { z } from 'zod';
import { decodeRecord, records } from '#server/db/mappers/session-records.js';
import { validated } from '#server/db/mappers/interop/records.js';
import { now } from '#shared/errors.js';
import { projects, sessions } from '#server/db/schema/session-snapshot.js';
import { sessionDeletionMembers } from '#server/db/schema/session-deletion.js';
import { gitSessionWorktrees, gitWorktrees } from '#server/db/schema/git-worktrees.js';
import { engineBindingSchema, resolveSessionEngine } from '#shared/sessions/interop/index.js';
import { bindings } from '#server/db/schema/interop/tables.js';

function decode(row: typeof bindings.$inferSelect) {
  return validated(engineBindingSchema, {
    sessionId: row.sessionId,
    engine: row.engine,
    ...(row.profileId ? { profileId: row.profileId } : {}),
    scope:
      row.projectId === null
        ? { kind: 'workspace_free' }
        : { kind: 'workspace', projectId: row.projectId, worktreeId: row.worktreeId },
    nativeSessionId: row.nativeSessionId,
    generation: row.generation,
  });
}

export function bindingRepository(db: BetterSQLite3Database) {
  function binding(sessionId: string) {
    const row = db.select().from(bindings).where(eq(bindings.sessionId, sessionId)).get();
    return row && decode(row);
  }
  // Changing the project or worktree must not silently retarget an active thread.
  function matchesSession(value: z.infer<typeof engineBindingSchema>) {
    const row = db
      .select({
        id: sessions.id,
        data: sessions.data,
        worktree: gitSessionWorktrees.worktreeId,
        worktreeProject: gitWorktrees.projectId,
      })
      .from(sessions)
      .leftJoin(sessionDeletionMembers, eq(sessions.id, sessionDeletionMembers.sessionId))
      .leftJoin(gitSessionWorktrees, eq(sessions.id, gitSessionWorktrees.sessionId))
      .leftJoin(gitWorktrees, eq(gitSessionWorktrees.worktreeId, gitWorktrees.id))
      .where(and(eq(sessions.id, value.sessionId), isNull(sessionDeletionMembers.sessionId)))
      .get();
    if (!row) return false;
    const session = decodeRecord(records.sessions, row);
    if (session.status !== 'active') return false;
    if (Object.hasOwn(session, 'engine')) {
      const selected = resolveSessionEngine(session);
      if (!selected.available || selected.engine !== value.engine) return false;
    }
    // Claude's SDK owns its existing resume identity. Never import it from a caller.
    if (
      value.engine === 'claude'
        ? value.nativeSessionId !== session.sdkSessionId
        : session.sdkSessionId !== null
    )
      return false;
    if (value.scope.kind === 'workspace_free')
      return session.projectId === null && row.worktree === null;
    if (
      session.projectId !== value.scope.projectId ||
      row.worktree !== (value.scope.worktreeId ?? null) ||
      (row.worktree && row.worktreeProject !== session.projectId)
    )
      return false;
    const project = db.select().from(projects).where(eq(projects.id, session.projectId)).get();
    return !!project && decodeRecord(records.projects, project).available;
  }
  function currentBinding(sessionId: string, generation: number) {
    const current = binding(sessionId);
    return current?.generation === generation && matchesSession(current) ? current : undefined;
  }
  function createBinding(raw: unknown) {
    const value = validated(engineBindingSchema, raw);
    const workspace = value.scope.kind === 'workspace' ? value.scope : null;
    return db.transaction(
      () => {
        if (!matchesSession(value)) return false;
        return (
          db
            .insert(bindings)
            .values({
              sessionId: value.sessionId,
              engine: value.engine,
              profileId: value.profileId ?? '',
              projectId: workspace?.projectId ?? null,
              worktreeId: workspace?.worktreeId ?? null,
              nativeSessionId: value.nativeSessionId,
              generation: value.generation,
              updatedAt: now(),
            })
            .onConflictDoNothing()
            .run().changes === 1
        );
      },
      { behavior: 'immediate' },
    );
  }
  function advanceBinding(sessionId: string, generation: number) {
    return db.transaction(
      () => {
        const current = currentBinding(sessionId, generation);
        if (!current) return undefined;
        const next = engineBindingSchema.parse({ ...current, generation: generation + 1 });
        const updated = db
          .update(bindings)
          .set({ generation: next.generation, updatedAt: now() })
          .where(and(eq(bindings.sessionId, sessionId), eq(bindings.generation, generation)))
          .run();
        return updated.changes === 1 ? next : undefined;
      },
      { behavior: 'immediate' },
    );
  }
  function syncClaudeBinding(sessionId: string, generation: number) {
    return db.transaction(
      () => {
        const current = binding(sessionId);
        if (current?.engine !== 'claude' || current.generation !== generation) return false;
        const row = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
        if (!row) return false;
        const nativeSessionId = decodeRecord(records.sessions, row).sdkSessionId;
        if (!nativeSessionId) return current.nativeSessionId === null && matchesSession(current);
        return saveThread(sessionId, generation, nativeSessionId, true);
      },
      { behavior: 'immediate' },
    );
  }
  function attachThread(sessionId: string, generation: number, threadId: string) {
    return saveThread(sessionId, generation, threadId, false);
  }
  function saveThread(
    sessionId: string,
    generation: number,
    threadId: string,
    confirmedClaude: boolean,
  ) {
    const nativeSessionId = validated(engineBindingSchema.shape.nativeSessionId.unwrap(), threadId);
    return db.transaction(
      () => {
        const current = binding(sessionId);
        if (
          !current ||
          current.generation !== generation ||
          !matchesSession({ ...current, nativeSessionId })
        )
          return false;
        if (current.nativeSessionId === nativeSessionId) return true;
        if (current.nativeSessionId !== null && !confirmedClaude) return false;
        const owner = db
          .select({ id: bindings.sessionId })
          .from(bindings)
          .where(
            and(
              eq(bindings.engine, current.engine),
              eq(bindings.profileId, current.profileId ?? ''),
              eq(bindings.nativeSessionId, nativeSessionId),
            ),
          )
          .get();
        if (owner) return false;
        return (
          db
            .update(bindings)
            .set({ nativeSessionId, updatedAt: now() })
            .where(
              and(
                eq(bindings.sessionId, sessionId),
                eq(bindings.generation, generation),
                current.nativeSessionId === null
                  ? isNull(bindings.nativeSessionId)
                  : eq(bindings.nativeSessionId, current.nativeSessionId),
              ),
            )
            .run().changes === 1
        );
      },
      { behavior: 'immediate' },
    );
  }
  return {
    currentBinding,
    binding,
    createBinding,
    advanceBinding,
    attachThread,
    syncClaudeBinding,
  };
}
