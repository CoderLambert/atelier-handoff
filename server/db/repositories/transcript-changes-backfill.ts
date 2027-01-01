/**
 * @file 将旧记录批量安装为转录基线。
 * @implementation 复用预备语句，以有限缓存分摊会话位置和运行归属查询。记录可定位的用户提问索引位。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { AppError } from '#shared/errors.js';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { TranscriptSource } from '#server/modules/sessions/transcript/changes-source.js';
import {
  materializeTranscriptEntry,
  projectTranscriptSource,
} from '#server/modules/sessions/transcript/history-projection.js';
import { transcriptEntrySchema } from '#shared/sessions/performance/projection.js';
import { runs } from '../schema/session-snapshot.js';
import { transcriptEntries, transcriptState } from '../schema/transcript-changes.js';
import { applyTranscriptSourceAuthority } from './transcript-changes-authority.js';

const cacheSize = 128;
type State = Pick<
  typeof transcriptState.$inferSelect,
  'sessionId' | 'nextPosition' | 'authority' | 'projectId'
>;

export function prepareTranscriptBackfill(
  db: BetterSQLite3Database,
  markUnavailable: (sessionId: string) => void,
) {
  // Prepare only after the migration has created v42's tables in the current transaction.
  const sessionId = sql.placeholder('sessionId');
  const selectState = db
    .select({
      sessionId: transcriptState.sessionId,
      nextPosition: transcriptState.nextPosition,
      authority: transcriptState.authority,
      projectId: transcriptState.projectId,
    })
    .from(transcriptState)
    .where(eq(transcriptState.sessionId, sessionId))
    .prepare();
  const insertState = db
    .insert(transcriptState)
    .values({
      sessionId,
      generation: sql.placeholder('generation'),
    })
    .prepare();
  function updateState(state: State) {
    const { sessionId: id, ...values } = state;
    db.update(transcriptState).set(values).where(eq(transcriptState.sessionId, id)).run();
  }
  const findRun = db
    .select({ sessionId: runs.sessionId })
    .from(runs)
    .where(eq(runs.id, sql.placeholder('runId')))
    .prepare();
  const insertEntry = db
    .insert(transcriptEntries)
    .values({
      sessionId,
      id: sql.placeholder('id'),
      position: sql.placeholder('position'),
      revision: 0,
      runId: sql.placeholder('runId'),
      kind: sql.placeholder('kind'),
      sourceTable: sql.placeholder('sourceTable'),
      sourceId: sql.placeholder('sourceId'),
      messageId: sql.placeholder('messageId'),
      activeControl: sql.placeholder('activeControl'),
      question: sql.placeholder('question'),
      payload: sql.placeholder('payload'),
      fingerprint: sql.placeholder('fingerprint'),
    })
    .prepare();

  const states = new Map<string, State | null>();
  const runSessions = new Map<string, string | null>();

  function getState(id: string, newSession: boolean): State | null {
    let state = states.get(id);
    if (state !== undefined) {
      states.delete(id);
    } else if (newSession) {
      insertState.run({ sessionId: id, generation: randomUUID() });
      state = { sessionId: id, nextPosition: 1, authority: 'unset', projectId: null };
    } else {
      state = selectState.get({ sessionId: id }) ?? null;
    }
    states.set(id, state);
    if (states.size > cacheSize) {
      const oldest = states.entries().next().value;
      if (oldest) {
        if (oldest[1] && oldest[1].authority !== 'invalid') updateState(oldest[1]);
        states.delete(oldest[0]);
      }
    }
    return state;
  }

  function getRunSession(runId: string): string | null {
    const cached = runSessions.get(runId);
    if (cached !== undefined) return cached;
    const found = findRun.get({ runId })?.sessionId ?? null;
    if (runSessions.size >= cacheSize) {
      const oldest = runSessions.keys().next().value;
      if (oldest !== undefined) runSessions.delete(oldest);
    }
    runSessions.set(runId, found);
    return found;
  }

  function invalidate(id: string) {
    markUnavailable(id);
    states.delete(id);
  }

  return {
    install(source: TranscriptSource) {
      const state = getState(source.sessionId, source.table === 'sessions');
      if (!state || state.authority === 'invalid') return;
      if ('runId' in source.data && getRunSession(source.data.runId) !== source.sessionId) return;
      if (!applyTranscriptSourceAuthority(state, source)) {
        invalidate(source.sessionId);
        return;
      }
      let drafts;
      try {
        drafts = projectTranscriptSource(source);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'INVALID_STORED_RECORD') throw error;
        invalidate(source.sessionId);
        return;
      }
      for (const draft of drafts) {
        const position = state.nextPosition++;
        const result = transcriptEntrySchema.safeParse(
          materializeTranscriptEntry(draft.entry, position, 0),
        );
        if (!result.success) {
          invalidate(source.sessionId);
          return;
        }
        const { data: entry } = result;
        insertEntry.run({
          sessionId: source.sessionId,
          id: entry.id,
          position,
          runId: entry.runId,
          kind: entry.kind,
          sourceTable: source.table,
          sourceId: source.id,
          messageId: entry.kind === 'message' ? entry.messageId : null,
          activeControl: draft.activeControl,
          question: entry.kind === 'message' && entry.runId !== null && entry.role === 'user',
          payload: JSON.stringify(entry),
          fingerprint: draft.fingerprint ?? null,
        });
      }
    },
    invalidate,
    finish() {
      for (const state of states.values()) {
        if (state && state.authority !== 'invalid') updateState(state);
      }
    },
  };
}
