/**
 * @file 验证 v25 会话使用方迁移。
 * @implementation 用真实 SQLite 副本校验助手转换、路由轮换、精准撤销及中断后的回滚和重开。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import SQLite from 'better-sqlite3';
import { z } from 'zod';
import { LATEST_SCHEMA_VERSION } from '../../server/db/connection.js';
import { Store } from '../../server/store.js';
import { applySessionConsumerCutover } from '#server/db/migrations/apply-session-consumer-cutover.js';
import { openLegacyWorkbenchDatabase } from '../fixtures/legacy-workbench-database.js';

const timestamp = '2026-11-30T00:00:00.000Z';
const assistantProject = 'channel-assistant';
const userProject = 'user-project';

function legacyDatabase(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'atelier-v25-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const projectPath = join(directory, assistantProject);
  mkdirSync(projectPath);
  writeFileSync(join(projectPath, 'old-history.txt'), 'keep the directory');
  openLegacyWorkbenchDatabase(directory, 24).db.close();
  const path = join(directory, 'atelier.sqlite');
  const db = new SQLite(path);
  return { db, directory, path, projectPath };
}

function writeSession(db: SQLite.Database, id: string, patch: Record<string, unknown> = {}) {
  const data = {
    id,
    projectId: assistantProject,
    title: `Untouched title for ${id}`,
    status: 'active',
    sdkSessionId: randomUUID(),
    sdkConfigKey: 'legacy-resume-key',
    sdkMode: 'readonly',
    sdkCostTotal: 0.25,
    createdAt: timestamp,
    updatedAt: timestamp,
    draft: { text: 'untouched draft', mode: 'readonly', contextPaths: [], attachmentIds: [] },
    ...patch,
  };
  db.prepare('INSERT INTO sessions(id, data) VALUES (?, ?)').run(id, JSON.stringify(data));
  return data;
}

function writeProject(db: SQLite.Database, id: string, path: string) {
  db.prepare('INSERT INTO projects(id, data) VALUES (?, ?)').run(
    id,
    JSON.stringify({
      id,
      name: 'Telegram',
      path,
      branch: '',
      available: true,
      createdAt: timestamp,
    }),
  );
}

function writeRoute(
  db: SQLite.Database,
  chat: string,
  sessionId: string,
  workspace: string,
  options: {
    targetProject?: string;
    revision?: string;
    assistantSessionId?: string | null;
    paired?: boolean;
    mode?: string;
  } = {},
) {
  const revision = options.revision ?? randomUUID();
  const binding = `binding-${chat}`;
  if (options.paired !== false)
    db.prepare(
      `INSERT INTO channel_bindings(id, channel, chat_id, created_at)
      VALUES (?, 'telegram', ?, ?)`,
    ).run(binding, chat, timestamp);
  db.prepare(
    `INSERT INTO channel_sessions(channel, chat_id, atelier_session_id, project_id,
    workspace_path, updated_at, route_revision, assistant_session_id, execution_mode)
    VALUES ('telegram', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    chat,
    sessionId,
    options.targetProject ?? assistantProject,
    workspace,
    timestamp,
    revision,
    options.assistantSessionId === undefined ? sessionId : options.assistantSessionId,
    options.mode ?? 'readonly',
  );
  return { chat, sessionId, revision, binding };
}

type LegacyRoute = ReturnType<typeof writeRoute>;

function writeUpdate(
  db: SQLite.Database,
  route: LegacyRoute,
  id: string,
  updateId: number,
  options: {
    state?: 'queued' | 'received' | 'running' | 'outcome';
    delivery?: 'pending' | 'unknown' | 'sending' | 'suppressed' | 'sent';
    queueId?: string;
    runId?: string;
    batch?: string;
    batchSessionId?: string;
    binding?: string;
    revision?: string;
    chat?: string;
  } = {},
) {
  const isHead = options.batch === id;
  db.prepare(
    `INSERT INTO telegram_updates(id, bot_id, update_id, chat_id, private_chat,
    binding_id, route_revision, digest, text, state, queue_id, run_id, delivery, created_at,
    batch_id, batch_session_id, batch_open, batch_due_at, batch_control,
    next_part, message_id, acknowledgement_unknown)
    VALUES (?, 'old-bot', ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    updateId,
    options.chat ?? route.chat,
    options.binding ?? route.binding,
    options.revision ?? route.revision,
    `digest-${id}`,
    options.state === 'received' || !options.state ? 'unexecuted text' : null,
    options.state ?? 'received',
    options.queueId ?? null,
    options.runId ?? null,
    options.delivery ?? 'pending',
    timestamp,
    options.batch ?? null,
    options.batchSessionId ?? (options.batch ? route.sessionId : null),
    Number(isHead && !options.state),
    isHead ? 60_000 : null,
    isHead && !options.state ? 12 : null,
    options.delivery === 'sent' ? 1 : 0,
    options.delivery === 'sent' ? 'remote-message' : null,
    options.delivery === 'unknown' ? 1 : 0,
  );
}

function writeQueue(
  db: SQLite.Database,
  route: LegacyRoute,
  id: string,
  receipt: string | null,
  delivery: 'unknown' | 'sending' | 'waiting' | null = null,
  sessionId = route.sessionId,
) {
  const channelRoute = receipt && {
    channel: 'telegram',
    chatId: route.chat,
    bindingId: route.binding,
    routeRevision: route.revision,
    sourceId: receipt,
  };
  const data = JSON.stringify({
    text: 'queued text',
    createdAt: timestamp,
    intent: {
      request: { text: 'queued text', idempotencyKey: randomUUID() },
      ...(channelRoute ? { channelRoute } : {}),
    },
  });
  db.prepare(
    `INSERT INTO pending_messages(id, session_id, request_key, body_hash, data, delivery,
    target_run_id, paused, error) VALUES (?, ?, ?, 'unchanged hash', ?, ?, ?, 1, 'old error')`,
  ).run(id, sessionId, `request-${id}`, data, delivery, delivery ? 'historical-run' : null);
}

function protectedTables(db: Store['db'] | SQLite.Database) {
  return {
    projects: db.prepare('SELECT rowid, * FROM projects ORDER BY rowid').all(),
    runs: db.prepare('SELECT rowid, id, data FROM runs ORDER BY rowid').all(),
    messages: db.prepare('SELECT rowid, id, data FROM messages ORDER BY rowid').all(),
    events: db.prepare('SELECT * FROM events ORDER BY id').all(),
    refs: db.prepare('SELECT * FROM project_session_refs ORDER BY session_id').all(),
    bindings: db.prepare('SELECT * FROM channel_bindings ORDER BY id').all(),
  };
}

function state(db: Store['db'] | SQLite.Database) {
  const row = z.record(z.string(), z.unknown());
  const rows = (sql: string) => z.array(row).parse(db.prepare(sql).all());
  return {
    ...protectedTables(db),
    sessions: rows('SELECT rowid, id, data FROM sessions ORDER BY rowid'),
    routes: rows('SELECT * FROM channel_sessions ORDER BY chat_id'),
    receipts: rows('SELECT * FROM telegram_updates ORDER BY seq'),
    queues: rows('SELECT * FROM pending_messages ORDER BY seq'),
  };
}

function uuid(value: unknown) {
  return z.uuidv4().parse(value);
}

test('v25 upgrades only proven assistant history and rotates only confirmed live or explicitly detached routes', (t) => {
  const { db, directory, path, projectPath } = legacyDatabase(t);
  try {
    writeProject(db, assistantProject, projectPath);
    writeProject(db, userProject, '/user/workspace');
    const migrate = [
      writeSession(db, 'live'),
      writeSession(db, 'archived', { status: 'archived' }),
      writeSession(db, 'unreferenced'),
      writeSession(db, 'remembered'),
      writeSession(db, 'invalid-link'),
      writeSession(db, 'empty-link'),
      writeSession(db, 'unpaired'),
      writeSession(db, 'wrong-path'),
    ];
    const preserve = [
      writeSession(db, 'real', { projectId: userProject }),
      writeSession(db, 'already-projectless', { projectId: null }),
      writeSession(db, 'referenced'),
      writeSession(db, 'hidden'),
      writeSession(db, 'worktree'),
      writeSession(db, 'worktree-pending'),
      writeSession(db, 'deleting'),
      writeSession(db, 'agent', { agentRevisionId: randomUUID() }),
      writeSession(db, 'incomplete-fork', { creatingFork: true }),
      writeSession(db, 'conflicting-route'),
    ];
    db.exec(`INSERT INTO project_session_refs VALUES ('user-project', 'referenced', 'created');
      INSERT INTO side_chats(session_id, parent_session_id, project_id, mode, created_at,
        context_state, promoted, empty, seed)
        VALUES ('hidden', 'live', 'channel-assistant', 'discussion', 'created', 'none', 0, 1, '{}');
      INSERT INTO git_worktrees(id, project_id, repository_id, mode, branch)
        VALUES ('worktree', 'channel-assistant', 'repo', 'linked', 'branch');
      INSERT INTO git_session_worktrees VALUES ('worktree', 'worktree');
      INSERT INTO git_worktree_operations(id, worktree_id, request_hash, kind, state, session_id,
        branch, oid, created_at)
        VALUES ('pending-tree', 'worktree', 'hash', 'create', 'pending', 'worktree-pending',
          'branch', 'oid', 'created');
      INSERT INTO session_deletions(id, root_session_id, version, requested_at, retry_at)
        VALUES ('deletion', 'deleting', 'rev', 'created', 'retry');
      INSERT INTO session_deletion_members VALUES ('deleting', 'deletion', NULL);
      INSERT INTO runs(id, data) VALUES ('historical-run', json_object('id', 'historical-run',
        'sessionId', 'live', 'projectId', 'channel-assistant', 'status', 'completed',
        'sdkSessionId', 'old-sdk-id', 'channelRouteRevision', 'old-revision'));
      INSERT INTO messages(id, data) VALUES ('old-message', json_object('id', 'old-message',
        'sessionId', 'live', 'runId', 'historical-run', 'text', 'keep the history'));
      INSERT INTO events(run_id, session_id, seq, type, at, payload)
        VALUES ('historical-run', 'live', 1, 'run.finished', 'created', '{}');`);
    const live = writeRoute(db, '1', 'live', projectPath);
    const detachedRevision = randomUUID();
    const detached = writeRoute(db, '2', `deleted-route:${detachedRevision}`, projectPath, {
      revision: detachedRevision,
      assistantSessionId: null,
    });
    writeRoute(db, '3', 'real', '/user/workspace', {
      targetProject: userProject,
      assistantSessionId: 'remembered',
      mode: 'edit',
    });
    writeRoute(db, '4', 'archived', projectPath);
    writeRoute(db, '5', 'invalid-link', projectPath, {
      revision: 'aaaaaaaa-aaaa-4aaa-7aaa-aaaaaaaaaaaa',
    });
    writeRoute(db, '6', 'empty-link', projectPath, { revision: '' });
    writeRoute(db, '7', 'deleting', projectPath);
    writeRoute(db, '8', 'unpaired', projectPath, { paired: false });
    writeRoute(db, '9', 'wrong-path', '/other/path');
    writeRoute(db, '10', 'missing', projectPath, { assistantSessionId: null });
    writeRoute(db, '11', 'deleted-route:unrelated', projectPath, { assistantSessionId: null });
    writeRoute(db, '12', 'conflicting-route', '/user/workspace', { targetProject: userProject });
    writeRoute(db, '13', 'live', projectPath, { assistantSessionId: 'agent' });

    writeUpdate(db, live, 'received', 1);
    writeUpdate(db, live, 'buffered-head', 2, { batch: 'buffered-head' });
    writeUpdate(db, live, 'buffered-follower', 3, {
      batch: 'buffered-head',
      delivery: 'suppressed',
    });
    writeUpdate(db, detached, 'detached-receipt', 4);
    writeUpdate(db, live, 'queued-head', 5, {
      state: 'queued',
      queueId: 'queued',
      batch: 'queued-head',
    });
    writeUpdate(db, live, 'queued-follower', 6, {
      state: 'queued',
      queueId: 'queued',
      batch: 'queued-head',
      delivery: 'suppressed',
    });
    writeQueue(db, live, 'queued', 'queued-head');
    writeUpdate(db, live, 'desktop-lookalike', 7, { state: 'queued', queueId: 'desktop' });
    writeQueue(db, live, 'desktop', null);
    writeUpdate(db, live, 'not-referenced', 8);
    writeQueue(db, live, 'not-referenced', 'not-referenced');
    writeUpdate(db, live, 'wrong-binding', 9, {
      state: 'queued',
      queueId: 'wrong-binding',
      binding: 'another-binding',
    });
    writeQueue(db, live, 'wrong-binding', 'wrong-binding');
    writeUpdate(db, live, 'wrong-chat', 10, { state: 'queued', queueId: 'wrong-chat', chat: '99' });
    writeQueue(db, live, 'wrong-chat', 'wrong-chat');
    writeUpdate(db, live, 'wrong-revision', 11, {
      state: 'queued',
      queueId: 'wrong-revision',
      revision: randomUUID(),
    });
    writeQueue(db, live, 'wrong-revision', 'wrong-revision');
    writeUpdate(db, live, 'wrong-session', 12, { state: 'queued', queueId: 'wrong-session' });
    writeQueue(db, live, 'wrong-session', 'wrong-session', null, 'unreferenced');
    writeUpdate(db, live, 'queue-delivery-unknown', 13, {
      state: 'queued',
      queueId: 'queue-delivery-unknown',
    });
    writeQueue(db, live, 'queue-delivery-unknown', 'queue-delivery-unknown', 'unknown');
    writeUpdate(db, live, 'receipt-delivery-unknown', 14, {
      state: 'queued',
      queueId: 'receipt-delivery-unknown',
      delivery: 'unknown',
    });
    writeQueue(db, live, 'receipt-delivery-unknown', 'receipt-delivery-unknown');
    writeUpdate(db, live, 'receipt-sent', 15, {
      state: 'running',
      runId: 'historical-run',
      delivery: 'sent',
    });
    writeUpdate(db, live, 'receipt-sending', 16, { delivery: 'sending' });
    writeUpdate(db, live, 'other-session-batch', 17, {
      batch: 'other-session-batch',
      batchSessionId: 'real',
    });
    writeUpdate(db, live, 'shared-queue', 18, { state: 'queued', queueId: 'shared-queue' });
    writeUpdate(db, live, 'unknown-duplicate', 19, {
      state: 'queued',
      queueId: 'shared-queue',
      delivery: 'unknown',
    });
    writeQueue(db, live, 'shared-queue', 'shared-queue');
    writeUpdate(db, live, 'wrong-head', 20, { batch: 'wrong-head', delivery: 'unknown' });
    writeUpdate(db, live, 'wrong-head-follower', 21, {
      batch: 'wrong-head',
      delivery: 'suppressed',
    });
    writeUpdate(db, live, 'unbatched-queued', 22, {
      state: 'queued',
      queueId: 'unbatched-queue',
    });
    writeQueue(db, live, 'unbatched-queue', 'unbatched-queued');

    const before = state(db);
    db.close();
    const upgraded = new Store(directory);
    let after: ReturnType<typeof state>;
    try {
      assert.equal(
        upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
      upgraded.assertForeignKeyIntegrity();
      assert.equal(upgraded.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
      assert.deepEqual(protectedTables(upgraded.db), protectedTablesFrom(before));
      assert.equal(
        readFileSync(join(projectPath, 'old-history.txt'), 'utf8'),
        'keep the directory',
      );
      after = state(upgraded.db);
      assert.equal(after.sessions.length, before.sessions.length);
      for (const session of migrate) {
        const oldRow = before.sessions.find(({ id }) => id === session.id);
        const updated = after.sessions.find(({ id }) => id === session.id);
        assert.ok(oldRow && updated && typeof updated.data === 'string');
        assert.deepEqual(JSON.parse(updated.data), { ...session, projectId: null });
        assert.equal(updated.rowid, oldRow.rowid);
      }
      for (const session of preserve)
        assert.deepEqual(
          after.sessions.find(({ id }) => id === session.id),
          before.sessions.find(({ id }) => id === session.id),
        );
      assert.equal(after.routes.length, before.routes.length);
      for (const prior of before.routes) {
        const current = after.routes.find(({ chat_id }) => chat_id === prior.chat_id);
        assert.ok(current);
        if (prior.chat_id === live.chat || prior.chat_id === detached.chat) {
          const newRevision = uuid(current.route_revision);
          assert.notEqual(newRevision, prior.route_revision);
          assert.deepEqual(current, {
            ...prior,
            target_kind: 'assistant',
            workspace_path: '',
            route_revision: newRevision,
            atelier_session_id:
              prior.chat_id === detached.chat
                ? `deleted-route:${newRevision}`
                : prior.atelier_session_id,
          });
        } else assert.deepEqual(current, { ...prior, target_kind: 'project' });
      }
      assert.equal(after.queues.length, before.queues.length);
      for (const prior of before.queues)
        assert.deepEqual(
          after.queues.find(({ id }) => id === prior.id),
          prior.id === 'queued' || prior.id === 'unbatched-queue'
            ? { ...prior, withdrawn: 1, data: '{}', error: null }
            : prior,
        );
      assert.equal(after.receipts.length, before.receipts.length);
      const cancelled = new Set([
        'received',
        'buffered-head',
        'buffered-follower',
        'detached-receipt',
        'queued-head',
        'queued-follower',
        'unbatched-queued',
        'not-referenced',
      ]);
      for (const prior of before.receipts)
        assert.deepEqual(
          after.receipts.find(({ id }) => id === prior.id),
          typeof prior.id === 'string' && cancelled.has(prior.id)
            ? {
                ...prior,
                state: 'rejected',
                delivery: 'suppressed',
                text: null,
                batch_open: 0,
                batch_control: null,
                batch_error: 'CHANNEL_ROUTE_CHANGED',
              }
            : prior,
        );
      assert.throws(
        () => upgraded.db.exec("UPDATE channel_sessions SET target_kind = 'invalid'"),
        /CHECK constraint failed/,
      );
      assert.throws(
        () => upgraded.db.exec('UPDATE channel_sessions SET project_id = NULL'),
        /NOT NULL constraint failed/,
      );
    } finally {
      upgraded.close();
    }
    for (const replay of [false, true]) {
      if (replay) {
        const disk = new SQLite(path);
        try {
          disk.transaction(() => {
            applySessionConsumerCutover(disk);
            disk.pragma('user_version = ' + LATEST_SCHEMA_VERSION);
          })();
        } finally {
          disk.close();
        }
      }
      const reopened = new Store(directory);
      try {
        assert.equal(
          reopened.db.prepare('PRAGMA user_version').get()?.user_version,
          LATEST_SCHEMA_VERSION,
        );
        assert.deepEqual(state(reopened.db), after);
      } finally {
        reopened.close();
      }
    }
  } finally {
    if (db.open) db.close();
  }
});

function protectedTablesFrom({
  projects,
  runs,
  messages,
  events,
  refs,
  bindings,
}: ReturnType<typeof state>) {
  return { projects, runs, messages, events, refs, bindings };
}

test('v25 rolls back DDL, history update, queue withdrawal and received cancellation together on failure', (t) => {
  const { db, directory, path, projectPath } = legacyDatabase(t);
  try {
    writeProject(db, assistantProject, projectPath);
    writeSession(db, 's');
    const route = writeRoute(db, '1', 's', projectPath);
    writeUpdate(db, route, 'buffered', 1, { batch: 'buffered' });
    writeUpdate(db, route, 'queue-receipt', 2, { state: 'queued', queueId: 'q' });
    writeQueue(db, route, 'q', 'queue-receipt');
    db.exec(`CREATE TRIGGER stop_v25 BEFORE UPDATE OF route_revision ON channel_sessions
      BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END;`);
    const before = state(db);
    db.close();

    assert.throws(() => new Store(directory), /injected migration failure/);
    const rolledBack = new SQLite(path);
    try {
      assert.equal(rolledBack.pragma('user_version', { simple: true }), 24);
      assert.deepEqual(state(rolledBack), before);
      assert.equal(
        rolledBack
          .prepare(
            "SELECT name FROM pragma_table_info('channel_sessions') WHERE name='target_kind'",
          )
          .get(),
        undefined,
      );
      rolledBack.exec('DROP TRIGGER stop_v25;');
    } finally {
      rolledBack.close();
    }
    const retried = new Store(directory);
    try {
      assert.equal(
        retried.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
      assert.equal(
        retried.db
          .prepare("SELECT json_type(data, '$.projectId') AS type FROM sessions WHERE id = 's'")
          .get()?.type,
        'null',
      );
      assert.equal(
        retried.db.prepare("SELECT withdrawn FROM pending_messages WHERE id = 'q'").get()
          ?.withdrawn,
        1,
      );
      assert.equal(
        retried.db.prepare("SELECT batch_error FROM telegram_updates WHERE id = 'buffered'").get()
          ?.batch_error,
        'CHANNEL_ROUTE_CHANGED',
      );
      assert.equal(
        retried.db.prepare("SELECT target_kind FROM channel_sessions WHERE chat_id='1'").get()
          ?.target_kind,
        'assistant',
      );
      retried.assertForeignKeyIntegrity();
    } finally {
      retried.close();
    }
  } finally {
    if (db.open) db.close();
  }
});
