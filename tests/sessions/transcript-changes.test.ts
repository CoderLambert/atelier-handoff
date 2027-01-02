/**
 * @file 验证 SQLite 会话增量的事务、重放、保留窗和旧库升级。
 * @implementation 使用临时原生数据库与正式 Store 路径验证变更、修订和服务读取。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import {
  getTranscriptGeneration,
  readTranscriptChanges,
} from '#server/modules/sessions/transcript/changes.js';
import { Store } from '#server/store.js';
import {
  transcriptChangesQuerySchema,
  applyTranscriptTextChange,
} from '#shared/sessions/performance/change-feed.js';
import { transcriptEntrySchema } from '#shared/sessions/performance/projection.js';
import { AppError, emptyDraft, type Message, type Run, type Session } from '#shared/types.js';

const at = '2027-01-01T00:00:00Z';
const projectId = 'fixture-project';
const instanceId = 'fixture-instance';

const session = (id: string): Session => ({
  id,
  projectId,
  title: id,
  status: 'active',
  sdkSessionId: null,
  draft: emptyDraft(),
  createdAt: at,
  updatedAt: at,
});

const run = (sessionId: string, id: string): Run => ({
  id,
  sessionId,
  projectId,
  prompt: 'fixture',
  mode: 'readonly',
  status: 'running',
  createdAt: at,
  startedAt: at,
  endedAt: null,
  error: null,
  reason: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: { gateway: 'fixture', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
});

const message = (source: Run, text = 'initial'): Message => ({
  id: source.id + '-message',
  runId: source.id,
  sessionId: source.sessionId,
  role: 'assistant',
  text,
  createdAt: at,
});

function scope(store: Store, sessionId: string) {
  return {
    sessionId,
    projectId,
    instanceId,
    generation: getTranscriptGeneration(store, sessionId, projectId),
  };
}

function replay(store: Store, selected: ReturnType<typeof scope>, after: number) {
  return readTranscriptChanges(
    store,
    selected,
    transcriptChangesQuerySchema.parse({
      instanceId: selected.instanceId,
      generation: selected.generation,
      after: String(after),
      projectId,
    }),
  );
}

function expectError(code: string) {
  return (error: unknown) => error instanceof AppError && error.code === code;
}

async function withStore(work: (store: Store, path: string) => void) {
  const path = await mkdtemp(join(tmpdir(), 'atelier-transcript-changes-'));
  const store = new Store(path);
  try {
    work(store, path);
  } finally {
    store.close();
    await rm(path, { recursive: true, force: true });
  }
}

test('source writes, immutable positions, text deltas and removals share the committed watermark', async () => {
  await withStore((store) => {
    const first = run('first', 'run-1');
    const second = run('second', 'run-2');
    const value = message(first);
    store.put('sessions', session(first.sessionId));
    store.put('sessions', session(second.sessionId));
    store.transaction(() => {
      store.put('runs', first);
      store.put('runs', second);
      store.put('messages', value);
      store.put('messages', message(second));
      store.update('messages', value.id, { text: 'first commit' });
    });
    const selected = scope(store, first.sessionId);
    const initial = replay(store, selected, 0);
    assert.equal(initial.through, 2);
    const initialChange = initial.changes.at(-1);
    assert(initialChange?.type === 'upsert' && initialChange.entry.kind === 'message');
    assert.deepEqual(initialChange.entry.text, { format: 'inline', text: 'first commit' });
    const before = initialChange.entry;

    store.update('messages', value.id, { text: 'first commit appended' });
    const append = replay(store, selected, 2).changes[0];
    assert(append?.type === 'text.append');
    assert.equal(append.baseRevision, before.revision);
    assert.equal(append.start, 'first commit'.length);
    assert.equal(applyTranscriptTextChange(before, append).status, 'apply');
    store.update('messages', value.id, { text: '\u{1F680}'.repeat(12_000) });
    const replacement = replay(store, selected, 3).changes[0];
    assert(replacement?.type === 'text.replace' && replacement.text.format === 'reference');
    const live = store.repos.transcriptChanges.getEntry(first.sessionId, before.id);
    assert(live);
    assert.equal(live.position, before.position);
    assert.equal(live.revision, replacement.seq);
    assert.equal(replacement.text.revision, live.revision);

    store.delete('messages', value.id);
    assert.deepEqual(replay(store, selected, 4).changes, [
      { type: 'remove', seq: 5, entryId: before.id },
    ]);
    assert.equal(store.repos.transcriptChanges.getEntry(first.sessionId, before.id), undefined);
    assert.equal(replay(store, scope(store, second.sessionId), 0).through, 2);
    const lookup = store.db
      .prepare(`
      EXPLAIN QUERY PLAN SELECT * FROM transcript_entries
      WHERE session_id = ? AND source_table = ? AND source_id = ? ORDER BY position
    `)
      .all(first.sessionId, 'messages', value.id);
    assert.match(
      String(lookup[0]?.detail),
      /transcript_entry_source.*session_id=\?.*source_table=\?.*source_id=\?/,
    );

    assert.deepEqual(replay(store, selected, 5).changes, []);
  });
});

test('thinking revisions and cascaded subagent removals participate in replay', async () => {
  await withStore((store) => {
    const activeRun = run('cascade', 'cascade-run');
    const value = message(activeRun);
    const thinking = {
      id: 'thought',
      kind: 'thinking' as const,
      order: 2,
      at,
      start: 0,
      end: 0,
      thinking: 'first',
    };
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    store.put('messages', { ...value, transcriptParts: [thinking] });
    store.startSubagent({
      id: 'cascade-agent',
      sessionId: activeRun.sessionId,
      runId: activeRun.id,
      kind: 'explore',
      title: 'Fixture',
      startedAt: at,
      endedAt: null,
      summary: null,
      status: 'running',
    });

    const selected = scope(store, activeRun.sessionId);
    const initial = replay(store, selected, 0);
    const thinkingEntry = initial.changes.find(
      (change) => change.type === 'upsert' && change.entry.kind === 'thinking',
    );
    const subagent = initial.changes.find(
      (change) => change.type === 'upsert' && change.entry.kind === 'subagent',
    );
    assert(thinkingEntry?.type === 'upsert' && subagent?.type === 'upsert');
    store.update('messages', value.id, {
      transcriptParts: [{ ...thinking, thinking: 'first then more' }],
    });
    const appended = replay(store, selected, initial.through);
    assert.equal(appended.changes.length, 1);
    assert.deepEqual(appended.changes[0], {
      type: 'text.append',
      seq: appended.through,
      target: 'thinking',
      entryId: thinkingEntry.entry.id,
      baseRevision: thinkingEntry.seq,
      start: 5,
      text: ' then more',
    });
    store.delete('runs', activeRun.id);
    const removed = replay(store, selected, appended.through);
    assert(
      removed.changes.some(
        (change) => change.type === 'remove' && change.entryId === subagent.entry.id,
      ),
    );
    assert(
      removed.changes.some(
        (change) => change.type === 'remove' && change.entryId === thinkingEntry.entry.id,
      ),
    );
    assert.equal(
      store.repos.transcriptChanges.getEntry(activeRun.sessionId, subagent.entry.id),
      undefined,
    );
    assert.equal(
      store.repos.transcriptChanges.getEntry(activeRun.sessionId, thinkingEntry.entry.id),
      undefined,
    );
  });
});

test('rollback, nested savepoint, and bypass writes preserve the replay window', async () => {
  await withStore((store) => {
    const activeRun = run('rollback', 'rollback-run');
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    const selected = scope(store, activeRun.sessionId);
    const cursor = replay(store, selected, 0).through;
    const value = message(activeRun);
    const notices: unknown[] = [];
    store.events.on('ephemeral', (event) => notices.push(event));

    assert.throws(
      () =>
        store.transaction(() => {
          store.put('messages', value);
          throw new Error('abort outer');
        }),
      /abort outer/,
    );
    assert.throws(
      () => store.repos.documents.put('messages', value),
      /FOREIGN KEY constraint failed/,
    );
    assert.equal(replay(store, selected, cursor).through, cursor);
    assert.equal(notices.length, 0);

    store.transaction(() => {
      store.put('messages', value);
      assert.throws(
        () =>
          store.transaction(() => {
            store.update('messages', value.id, { text: 'aborted' });
            throw new Error('abort savepoint');
          }),
        /abort savepoint/,
      );
    });
    assert.equal(store.get('messages', value.id).text, 'initial');
    assert.equal(replay(store, selected, cursor).through, cursor + 1);
    assert.equal(notices.length, 1);
  });
});

test('retention and stale or future cursors are explicit, with byte-bounded progress', async () => {
  await withStore((store) => {
    const activeRun = run('retention', 'retention-run');
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    const value = message(activeRun);
    store.put('messages', value);
    const selected = scope(store, activeRun.sessionId);

    for (let index = 0; index < 528; index++) {
      // Differing leading characters force whole replacements, testing page size separately from count.
      store.update('messages', value.id, { text: (index % 2 ? 'A' : 'B').repeat(8_000) + index });
    }

    const state = store.repos.transcriptChanges.getState(activeRun.sessionId);
    assert(state && state.retainedAfter > 0);
    assert.throws(
      () => replay(store, selected, state.retainedAfter - 1),
      expectError('SESSION_TRANSCRIPT_CURSOR_EXPIRED'),
    );
    assert.throws(
      () => replay(store, selected, state.watermark + 1),
      expectError('SESSION_TRANSCRIPT_CURSOR_EXPIRED'),
    );
    assert.throws(
      () => replay(store, { ...selected, generation: 'other' }, state.retainedAfter),
      expectError('SESSION_TRANSCRIPT_CURSOR_EXPIRED'),
    );
    let after = state.retainedAfter;
    let page = replay(store, selected, after);
    assert(page.hasMore);
    assert(page.changes.length < 64);
    const retained = state.watermark - state.retainedAfter;
    while (page.hasMore) {
      assert(page.through > after);
      after = page.through;
      page = replay(store, selected, after);
    }
    assert.equal(page.through - state.retainedAfter, retained);
    assert.equal(retained, 512);
  });
});

test('run authority remains closed after removing the source of mixed project history', async () => {
  await withStore((store) => {
    const activeRun = run('mixed', 'mixed-original');
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    const selected = scope(store, activeRun.sessionId);
    const other = { ...run(activeRun.sessionId, 'mixed-other'), projectId: 'other-project' };
    store.put('runs', other);
    assert.throws(() => replay(store, selected, 0), expectError('SESSION_TRANSCRIPT_UNAVAILABLE'));
    store.delete('runs', other.id);
    assert.throws(
      () => getTranscriptGeneration(store, activeRun.sessionId, other.projectId),
      expectError('SESSION_TRANSCRIPT_UNAVAILABLE'),
    );
    assert.throws(() => replay(store, selected, 0), expectError('SESSION_TRANSCRIPT_UNAVAILABLE'));
  });
});

test('an explicit run scope conflicting with its project revokes replay while workspace-free still works', async () => {
  await withStore((store) => {
    const activeRun = run('conflict', 'conflict-run');
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    store.put('messages', message(activeRun));
    const selected = scope(store, activeRun.sessionId);
    store.update('runs', activeRun.id, { runScope: { kind: 'workspace', projectId: 'elsewhere' } });
    assert.throws(() => replay(store, selected, 0), expectError('SESSION_TRANSCRIPT_UNAVAILABLE'));
    assert.equal(store.repos.transcriptChanges.readChanges(activeRun.sessionId, 0, 1).length, 0);

    const free = {
      ...run('free', 'free-run'),
      projectId: null,
      runScope: { kind: 'workspace_free' as const },
    };
    store.put('sessions', { ...session(free.sessionId), projectId: null });
    store.put('runs', free);
    store.put('messages', message(free));
    assert.equal(store.repos.transcriptChanges.getState(free.sessionId)?.watermark, 2);
    const generation = getTranscriptGeneration(store, free.sessionId, null);
    const freeScope = { sessionId: free.sessionId, projectId: null, instanceId, generation };
    assert.equal(
      readTranscriptChanges(
        store,
        freeScope,
        transcriptChangesQuerySchema.parse({
          instanceId,
          generation,
          after: '0',
        }),
      ).through,
      2,
    );
  });
});

test('an invalid source document commits to its existing store path and affects only its transcript', async () => {
  await withStore((store) => {
    const activeRun = run('invalid', 'invalid-run');
    store.put('sessions', session(activeRun.sessionId));
    store.put('runs', activeRun);
    const selected = scope(store, activeRun.sessionId);
    store.transaction(() => {
      store.db
        .prepare('INSERT INTO messages(id,data) VALUES (?,?)')
        .run('bad', JSON.stringify({ id: 'bad', sessionId: activeRun.sessionId, text: 'legacy' }));
    });
    assert.equal(store.repos.documents.get('messages', 'bad').text, 'legacy');
    assert.throws(() => replay(store, selected, 0), expectError('SESSION_TRANSCRIPT_UNAVAILABLE'));
    assert.notEqual(
      store.repos.transcriptChanges.getState(activeRun.sessionId)?.generation,
      selected.generation,
    );
    const other = run('healthy', 'healthy-run');
    store.put('sessions', session(other.sessionId));
    store.put('runs', other);
    assert.equal(replay(store, scope(store, other.sessionId), 0).through, 1);
  });
});

test('v40 data backfills once and commits live deltas with the same generation after reopening', async () => {
  const path = await mkdtemp(join(tmpdir(), 'atelier-transcript-v40-'));
  try {
    const connection = openWorkbenchDatabase(join(path, 'atelier.sqlite'));
    try {
      connection.configurePragmas();
      for (const migration of connection.migrations.filter(({ version }) => version <= 41))
        connection.writeTransaction(migration.apply);
      const activeRun = run('legacy', 'legacy-run');
      connection.repos.documents.put('sessions', session(activeRun.sessionId));
      connection.repos.documents.put('runs', activeRun);
      connection.repos.documents.put('messages', message(activeRun, 'old'));
      const duplicate = { id: 'repeat', role: 'user', createdAt: at, text: 'old' } as const;
      connection.repos.documents.put('sessions', {
        ...session('duplicates'),
        inheritedMessages: [duplicate, duplicate],
      });
      const malformed = run('malformed', 'malformed-run');
      connection.repos.documents.put('sessions', session(malformed.sessionId));
      connection.repos.documents.put('runs', malformed);
      connection.db
        .prepare('INSERT INTO messages(id,data) VALUES (?,?)')
        .run(
          'legacy-malformed',
          JSON.stringify({ id: 'legacy-malformed', sessionId: malformed.sessionId }),
        );

      const upgrade = connection.migrations.find(({ version }) => version === 42);
      assert(upgrade);
      assert.throws(
        () =>
          connection.writeTransaction(() => {
            upgrade.apply();
            throw new Error('interrupt upgrade');
          }),
        /interrupt upgrade/,
      );
      assert.equal(connection.readUserVersion(), 41);
      assert.equal(
        connection.db
          .prepare("SELECT name FROM sqlite_master WHERE name = 'transcript_state'")
          .get(),
        undefined,
      );
      assert.equal(connection.repos.documents.get('messages', 'legacy-run-message').text, 'old');
    } finally {
      connection.db.close();
    }
    const first = new Store(path);
    const selected = scope(first, 'legacy');
    try {
      assert.throws(
        () => scope(first, 'duplicates'),
        expectError('SESSION_TRANSCRIPT_UNAVAILABLE'),
      );
      assert.equal(first.get('sessions', 'duplicates').inheritedMessages?.length, 2);
      assert.throws(() => scope(first, 'malformed'), expectError('SESSION_TRANSCRIPT_UNAVAILABLE'));
      assert.equal(
        first.repos.documents.get('messages', 'legacy-malformed').id,
        'legacy-malformed',
      );
      const existing = first.repos.transcriptChanges.getSourceEntries(
        'legacy',
        'messages',
        'legacy-run-message',
      );
      const row = existing[0];
      assert(row);
      assert.equal(row.revision, 0);
      assert.equal(transcriptEntrySchema.parse(JSON.parse(row.payload)).kind, 'message');
      assert.equal(replay(first, selected, 0).through, 0);
      first.update('messages', 'legacy-run-message', { text: 'old plus new' });
    } finally {
      first.close();
    }
    const reopened = new Store(path);
    try {
      assert.equal(scope(reopened, 'legacy').generation, selected.generation);
      const page = replay(reopened, selected, 0);
      assert.equal(page.through, 1);
      assert.equal(page.changes[0]?.type, 'text.append');
    } finally {
      reopened.close();
    }
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
