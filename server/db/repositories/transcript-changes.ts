/**
 * @file 持久化会话投影、修订序号和有界日志。
 * @implementation 在源写事务内消化变更键，保留稳定位置、范围隔离与删除墓碑。记录可定位的用户提问索引位。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { and, asc, eq, gt, lte } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  TranscriptSource,
  TranscriptSourceTable,
} from '#server/modules/sessions/transcript/changes-source.js';
import { buildTranscriptChange } from '#server/modules/sessions/transcript/changes-text.js';
import {
  materializeTranscriptEntry,
  projectTranscriptSource,
} from '#server/modules/sessions/transcript/history-projection.js';
import { transcriptEntrySchema } from '#shared/sessions/performance/projection.js';
import type { TranscriptChange } from '#shared/sessions/performance/change-feed.js';
import {
  transcriptChanges,
  transcriptEntries,
  transcriptPendingSources as pending,
  transcriptState,
} from '../schema/transcript-changes.js';
import { sessions } from '../schema/session-snapshot.js';
import { readTranscriptSource, transcriptRunExists } from './transcript-changes-source.js';
import { applyTranscriptSourceAuthority } from './transcript-changes-authority.js';

const retainedChanges = 512;
const batchSize = 128;

export function transcriptChangesRepository(db: BetterSQLite3Database) {
  function getState(sessionId: string) {
    return db.select().from(transcriptState).where(eq(transcriptState.sessionId, sessionId)).get();
  }

  function getSourceEntries(
    sessionId: string,
    sourceTable: TranscriptSourceTable,
    sourceId: string,
  ) {
    return db
      .select()
      .from(transcriptEntries)
      .where(
        and(
          eq(transcriptEntries.sessionId, sessionId),
          eq(transcriptEntries.sourceTable, sourceTable),
          eq(transcriptEntries.sourceId, sourceId),
        ),
      )
      .orderBy(asc(transcriptEntries.position))
      .all();
  }

  const entryKey = (sessionId: string, id: string) =>
    and(eq(transcriptEntries.sessionId, sessionId), eq(transcriptEntries.id, id));

  function hasSession(sessionId: string) {
    return Boolean(
      db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, sessionId)).get(),
    );
  }

  function markUnavailable(sessionId: string) {
    const current = getState(sessionId);
    if (current?.authority === 'invalid' || !hasSession(sessionId)) return false;
    const values = {
      sessionId,
      authority: 'invalid' as const,
      generation: randomUUID(),
      retainedAfter: current?.watermark ?? 0,
    };
    db.insert(transcriptState)
      .values(values)
      .onConflictDoUpdate({
        target: transcriptState.sessionId,
        set: values,
      })
      .run();
    db.delete(transcriptEntries).where(eq(transcriptEntries.sessionId, sessionId)).run();
    db.delete(transcriptChanges).where(eq(transcriptChanges.sessionId, sessionId)).run();
    return true;
  }

  function applySource(
    sessionId: string,
    sourceTable: TranscriptSourceTable,
    sourceId: string,
    source: TranscriptSource | undefined,
    persisted: ReturnType<typeof getState>,
  ) {
    if (persisted?.authority === 'invalid' || (!source && !persisted)) return false;
    const state = persisted ?? {
      sessionId,
      generation: randomUUID(),
      watermark: 0,
      retainedAfter: 0,
      nextPosition: 1,
      authority: 'unset' as const,
      projectId: null,
    };
    const authorityBefore = state.authority;
    const watermarkBefore = state.watermark;
    const positionBefore = state.nextPosition;
    let visibleSource = source;
    if (source && 'runId' in source.data && typeof source.data.runId === 'string') {
      if (!transcriptRunExists(db, source.data.runId, sessionId)) visibleSource = undefined;
    }
    if (!applyTranscriptSourceAuthority(state, visibleSource)) return markUnavailable(sessionId);
    if (!persisted) db.insert(transcriptState).values(state).run();

    const existing = getSourceEntries(sessionId, sourceTable, sourceId);
    const byId = new Map(existing.map((row) => [row.id, row]));

    function append(change: TranscriptChange) {
      db.insert(transcriptChanges)
        .values({
          sessionId,
          seq: change.seq,
          payload: JSON.stringify(change),
        })
        .run();
    }

    for (const draft of visibleSource ? projectTranscriptSource(visibleSource) : []) {
      const { entry, activeControl } = draft;
      const fingerprint = draft.fingerprint ?? null;
      const old = byId.get(entry.id);
      byId.delete(entry.id);
      if (
        old &&
        entry.kind !== 'tool' &&
        old.fingerprint === fingerprint &&
        old.activeControl === activeControl
      ) {
        const candidate = transcriptEntrySchema.safeParse(
          materializeTranscriptEntry(entry, old.position, old.revision),
        );
        if (!candidate.success) return markUnavailable(sessionId);
        if (old.payload === JSON.stringify(candidate.data)) continue;
      }

      const position = old?.position ?? state.nextPosition++;
      const revision = ++state.watermark;
      const result = transcriptEntrySchema.safeParse(
        materializeTranscriptEntry(entry, position, revision),
      );
      if (!result.success) return markUnavailable(sessionId);
      const projected = result.data;
      const values = {
        sessionId,
        id: projected.id,
        position,
        revision,
        runId: projected.runId,
        kind: projected.kind,
        sourceTable,
        sourceId,
        messageId: projected.kind === 'message' ? projected.messageId : null,
        activeControl,
        question:
          projected.kind === 'message' && projected.runId !== null && projected.role === 'user',
        payload: JSON.stringify(projected),
        fingerprint,
      };
      if (old)
        db.update(transcriptEntries).set(values).where(entryKey(sessionId, projected.id)).run();
      else db.insert(transcriptEntries).values(values).run();

      const previous = old && transcriptEntrySchema.parse(JSON.parse(old.payload));
      append(buildTranscriptChange(projected, previous));
    }

    function remove(entryId: string) {
      db.delete(transcriptEntries).where(entryKey(sessionId, entryId)).run();
      append({ type: 'remove', seq: ++state.watermark, entryId });
    }

    for (const { id } of byId.values()) remove(id);
    if (sourceTable === 'runs' && !source) {
      // A removed run cannot continue to authorize its formerly scoped child records.
      for (;;) {
        const children = db
          .select({ id: transcriptEntries.id })
          .from(transcriptEntries)
          .where(
            and(eq(transcriptEntries.sessionId, sessionId), eq(transcriptEntries.runId, sourceId)),
          )
          .limit(batchSize)
          .all();
        for (const { id } of children) remove(id);
        if (children.length < batchSize) break;
      }
    }

    const retainAfter = Math.max(0, state.watermark - retainedChanges);
    if (retainAfter > state.retainedAfter) {
      db.delete(transcriptChanges)
        .where(
          and(eq(transcriptChanges.sessionId, sessionId), lte(transcriptChanges.seq, retainAfter)),
        )
        .run();
      state.retainedAfter = retainAfter;
    }
    const visibleChange =
      watermarkBefore !== state.watermark || authorityBefore !== state.authority;
    if (visibleChange || positionBefore !== state.nextPosition) {
      db.update(transcriptState).set(state).where(eq(transcriptState.sessionId, sessionId)).run();
    }
    return visibleChange;
  }

  return {
    getState,
    getSourceEntries,
    getEntry(sessionId: string, id: string) {
      return db.select().from(transcriptEntries).where(entryKey(sessionId, id)).get();
    },
    readChanges(sessionId: string, after: number, limit: number) {
      return db
        .select()
        .from(transcriptChanges)
        .where(and(eq(transcriptChanges.sessionId, sessionId), gt(transcriptChanges.seq, after)))
        .orderBy(asc(transcriptChanges.seq))
        .limit(limit)
        .all();
    },
    markUnavailable,
    flush(): readonly string[] {
      const changedSessions = new Set<string>();
      for (;;) {
        const keys = db
          .select()
          .from(pending)
          .orderBy(asc(pending.queueOrder))
          .limit(batchSize)
          .all();
        for (const key of keys) {
          if (hasSession(key.sessionId)) {
            const state = getState(key.sessionId);
            let changed = false;
            try {
              if (state?.authority !== 'invalid') {
                const source = readTranscriptSource(db, key);
                changed = applySource(key.sessionId, key.sourceTable, key.sourceId, source, state);
              }
            } catch (error) {
              if (!(error instanceof AppError) || error.code !== 'INVALID_STORED_RECORD')
                throw error;
              changed = markUnavailable(key.sessionId);
            }
            if (changed) changedSessions.add(key.sessionId);
          }
          db.delete(pending).where(eq(pending.queueOrder, key.queueOrder)).run();
        }
        if (keys.length < batchSize) return [...changedSessions];
      }
    },
  };
}
