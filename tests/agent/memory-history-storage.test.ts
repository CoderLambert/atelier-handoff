/**
 * @file 验证历史回忆只在授权的项目引用内限量取原消息。
 * @implementation 隔离 SQLite 检查游标连续性、受限会话、损坏或超长记录、来源撤销和实际查询计划。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import SQLite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { createMemoryHistoryRepository } from '#server/db/repositories/memory-history.js';
import { Store } from '#server/store.js';
import { emptyDraft, type Message } from '#shared/types.js';
import type { HistoryCursor } from '#shared/memory/history.js';

const at = '2027-01-01T00:00:00Z';
const visible = () => true;
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-history-'));
  const store = new Store(root);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const id of ['p', 'q'])
    store.put('projects', {
      id,
      path: join(root, id),
      name: id,
      branch: '',
      available: true,
      createdAt: at,
    });
  function session(id: string, projectId = 'p', createdAt = at) {
    store.put('sessions', {
      id,
      projectId,
      title: id,
      status: 'active',
      sdkSessionId: null,
      createdAt,
      updatedAt: at,
      draft: emptyDraft(),
    });
    store.projectSessionRefs.attach(projectId, id, createdAt);
  }
  function put(sessionId: string, id: string, text = id) {
    return store.put('messages', {
      id,
      sessionId,
      runId: 'r' + id,
      createdAt: at,
      role: 'user',
      text,
    });
  }
  return { store, session, put, repo: store.repos.memoryHistory };
}

test('page reads references by descending time and id, messages by descending rowid; rechecks source', (t) => {
  const { store, session, put, repo } = fixture(t);
  session('a');
  session('b');
  session('c', 'q');
  session('new', 'p', '2027-01-02T00:00:00Z');
  const a = put('a', 'z');
  const b = put('b', 'b1');
  put('c', 'foreign');
  const b2 = put('b', 'b0');
  const newer = put('new', 'n');
  const seen: string[] = [];
  const page = repo.page('p', undefined, (id) => {
    seen.push(id);
    return true;
  });
  assert.deepEqual(seen, ['new', 'b', 'a']);
  assert.deepEqual(page, { messages: [newer, b2, b, a], partial: false, next: null });
  assert.deepEqual(repo.page('p', { sessionId: 'b' }, visible).messages, [b2, b, a]);
  assert.deepEqual(repo.source('p', 'b', 'b1'), b);
  assert.equal(repo.source('p', 'a', 'b1'), undefined);
  assert.equal(repo.source('p', 'c', 'foreign'), undefined);
  assert.deepEqual(repo.page('p', { sessionId: 'c' }, visible), {
    messages: [],
    next: null,
    partial: true,
  });
  store.projectSessionRefs.detach('p', 'b');
  assert.equal(repo.source('p', 'b', 'b1'), undefined);
  assert.deepEqual(repo.page('p', { sessionId: 'b', before: 2 }, visible), {
    messages: [],
    next: null,
    partial: true,
  });
});

test('deletion, denied membership and detachment during authorization prevent fetching text', (t) => {
  const { store, session, put, repo } = fixture(t);
  for (const id of ['deleted', 'denied', 'revoked', 'ok']) {
    session(id);
    put(id, id);
  }
  store.repos.sessionDeletion.create(
    {
      id: 'op',
      rootSessionId: 'deleted',
      requestParentSessionId: null,
      version: '1',
      requestedAt: at,
      retryAt: at,
      attempts: 0,
      lastError: null,
      completedAt: null,
    },
    [{ sessionId: 'deleted', parentSessionId: null }],
  );
  const checked: string[] = [];
  const page = repo.page('p', undefined, (id) => {
    checked.push(id);
    if (id === 'revoked') store.projectSessionRefs.detach('p', id);
    return id !== 'denied';
  });
  assert.ok(!checked.includes('deleted'));
  assert.deepEqual(
    page.messages.map((m) => m.id),
    ['ok'],
  );
  assert.equal(repo.source('p', 'deleted', 'deleted'), undefined);
  assert.equal(repo.source('p', 'revoked', 'revoked'), undefined);
  store.delete('messages', 'ok');
  assert.equal(repo.source('p', 'ok', 'ok'), undefined);
});

test('exact 320 row pages do not repeat newer inserts or skip the next session', (t) => {
  const { store, session, put, repo } = fixture(t);
  session('a');
  session('b');
  put('a', 'older');
  store.transaction(() => {
    for (let i = 0; i < 640; i++) put('b', 'b' + i);
  });
  const first = repo.page('p', undefined, visible);
  assert.equal(first.messages.length, 320);
  assert.equal(first.messages[0]?.id, 'b639');
  assert.equal(first.messages.at(-1)?.id, 'b320');
  assert.deepEqual(first.next, { sessionId: 'b', before: 322 });
  put('b', 'inserted-after-first-page');
  session('newer');
  put('newer', 'other');
  const second = repo.page('p', first.next ?? undefined, visible);
  assert.equal(second.messages.length, 320);
  assert.equal(second.messages[0]?.id, 'b319');
  assert.equal(second.messages.at(-1)?.id, 'b0');
  assert.deepEqual(second.next, { sessionId: 'b', before: 1 });
  const third = repo.page('p', second.next ?? undefined, visible);
  assert.deepEqual(
    third.messages.map((m) => m.id),
    ['older'],
  );
  assert.equal(third.next, null);
});

test('denied references never leak through cursors, even across consecutive empty windows', (t) => {
  const { session, put, repo } = fixture(t);
  for (let i = 0; i < 51; i++) {
    const id = 's' + String(i).padStart(2, '0');
    session(id);
    put(id, id);
  }
  let cursor: HistoryCursor | undefined;
  const found: string[] = [];
  const seen: string[] = [];
  for (let i = 0; i < 5; i++) {
    const checked: string[] = [];
    const result = repo.page('p', cursor, (id) => {
      checked.push(id);
      return ['s34', 's00'].includes(id);
    });
    assert.ok(checked.length <= 16);
    seen.push(...checked);
    found.push(...result.messages.map((m) => m.id));
    if (!result.next) break;
    if (i === 0) assert.deepEqual(result.next, { sessionId: '', skip: 16 });
    assert.ok(['', 's34', 's00'].includes(result.next.sessionId));
    cursor = result.next;
  }
  assert.deepEqual(found, ['s34', 's00']);
  assert.equal(seen.length, 51);
  assert.equal(new Set(seen).size, 51);
});

test('byte budget, malformed records and oversized payloads do not block older messages', (t) => {
  const { store, session, put, repo } = fixture(t);
  session('s');
  const text = '字'.repeat(20500);
  store.transaction(() => {
    for (let i = 0; i < 72; i++) put('s', 'm' + i, text);
    put('s', 'too-big', '字'.repeat(22000));
    store.db
      .prepare('INSERT INTO messages (id,data) VALUES (?,?)')
      .run('bad', JSON.stringify({ id: 'bad', sessionId: 's' }));
    const wrong = { ...put('s', 'original'), id: 'spoof' };
    store.db
      .prepare('UPDATE messages SET data=? WHERE id=?')
      .run(JSON.stringify(wrong), 'original');
  });
  const items: Message[] = [];
  let cursor: HistoryCursor | undefined;
  for (let i = 0; i < 6; i++) {
    const result = repo.page('p', cursor, visible);
    if (!i) assert.equal(result.partial, true);
    assert.ok(
      result.messages.reduce((bytes, item) => bytes + Buffer.byteLength(JSON.stringify(item)), 0) <=
        2 * 1024 * 1024,
    );
    items.push(...result.messages);
    if (!result.next) break;
    assert.notDeepEqual(cursor, result.next);
    cursor = result.next;
  }
  assert.deepEqual(
    items.map((m) => m.id),
    Array.from({ length: 72 }, (_, i) => 'm' + (71 - i)),
  );
  for (const id of ['too-big', 'bad', 'original'])
    assert.equal(repo.source('p', 's', id), undefined);
});

test('320 skipped malformed records still advance the rowid cursor', (t) => {
  const { store, session, put, repo } = fixture(t);
  session('s');
  put('s', 'earlier');
  store.transaction(() => {
    const insert = store.db.prepare('INSERT INTO messages (id,data) VALUES (?,?)');
    for (let i = 0; i < 320; i++) insert.run('bad' + i, JSON.stringify({ sessionId: 's' }));
  });
  const empty = repo.page('p', undefined, visible);
  assert.deepEqual(empty, { messages: [], partial: true, next: { sessionId: 's', before: 2 } });
  const last = repo.page('p', empty.next ?? undefined, visible);
  assert.deepEqual(
    last.messages.map((m) => m.id),
    ['earlier'],
  );
  assert.equal(last.next, null);
});

test('generated queries seek indexed keys, and denied sessions issue no message query', (t) => {
  const { store, session, put } = fixture(t);
  session('s');
  put('s', 'm');
  const client = new SQLite(join(store.directory, 'atelier.sqlite'), { readonly: true });
  t.after(() => client.close());
  const plans: string[] = [];
  const orm = drizzle({
    client,
    logger: {
      logQuery(query, params) {
        const plan = client
          .prepare<unknown[], { detail: string }>('EXPLAIN QUERY PLAN ' + query)
          .all(...params);
        plans.push(...plan.map((row) => row.detail));
      },
    },
  });
  const repo = createMemoryHistoryRepository(orm);
  repo.page('p', undefined, () => false);
  assert.doesNotMatch(plans.join('\n'), /\bmessages\b/iu);
  repo.page('p', { sessionId: 's', before: 20 }, visible);
  repo.source('p', 's', 'm');
  const detail = [...new Set(plans)].join('\n');
  t.diagnostic(detail);
  assert.match(detail, /project_session_refs_project_created .*created_at.*session_id/u);
  assert.match(detail, /messages_snapshot_session .*session_id=.*rowid</u);
  assert.match(detail, /sqlite_autoindex_messages_1/u);
  assert.match(detail, /sqlite_autoindex_session_deletion_members_1/u);
  assert.doesNotMatch(detail, /\bSCAN\b|TEMP B-TREE/u);
});
