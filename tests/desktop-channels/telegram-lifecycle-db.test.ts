/**
 * @file 验证 Telegram 入站去重、准入和分片投递的 SQLite 持久语义。
 * @implementation 在隔离数据根检查旧库升级、事务回滚、游标分页、重复领取和重开后未知投递。
 * @updated 2027-01-01T11:02:00-08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';
import { emptyDraft } from '../../shared/types.js';

const at = '2026-11-30T04:00:00.000Z';
const fixture = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-telegram-db-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};
const input = (updateId: number, botId = '111') => ({
  botId,
  updateId,
  chatId: '42',
  senderId: '42',
  sourceMessageId: String(updateId),
  privateChat: true,
  bindingId: 'binding',
  routeRevision: 'revision',
  digest: `digest:${updateId}`,
  text: 'sample input',
  createdAt: at,
});

test('v21 upgrades a v19 database without rewriting existing records and reopens', (t) => {
  const root = fixture(t);
  const project = {
    id: 'project',
    path: root,
    name: 'Before v20',
    available: true,
    branch: '',
    createdAt: at,
  };
  const old = new Store(root);
  try {
    old.put('projects', project);
    removeTranscriptSchema(old.db);
    old.db.exec('DROP TABLE telegram_updates; PRAGMA user_version=19;');
    assert.equal(old.db.prepare('PRAGMA user_version').get()?.user_version, 19);
  } finally {
    old.close();
  }
  const upgraded = new Store(root);
  let id: string;
  try {
    assert.equal(
      upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
      LATEST_SCHEMA_VERSION,
    );
    assert.deepEqual(upgraded.get('projects', project.id), project);
    assert.deepEqual(upgraded.repos.telegram.listTracked('111', 10), []);
    id = upgraded.repos.telegram.admit(input(1)).id;
    assert.equal(upgraded.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
    upgraded.assertForeignKeyIntegrity();
  } finally {
    upgraded.close();
  }
  const reopened = new Store(root);
  try {
    assert.equal(reopened.repos.telegram.find('111', 1)?.id, id);
    assert.deepEqual(reopened.get('projects', project.id), project);
  } finally {
    reopened.close();
  }
});

test('admission replays the original snapshot and rolls back together with a queue write', (t) => {
  const root = fixture(t);
  const store = new Store(root);
  try {
    store.put('projects', {
      id: 'project',
      path: root,
      name: 'fixture',
      available: true,
      branch: '',
      createdAt: at,
    });
    store.put('sessions', {
      id: 'session',
      projectId: 'project',
      title: 'fixture',
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: emptyDraft(),
    });
    const repo = store.repos.telegram;
    const update = input(9);
    const first = store.transaction(() => repo.admit(update));
    assert.match(first.id, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
    assert.equal(first.state, 'received');
    assert.equal(first.nextPart, 0);
    assert.deepEqual(
      repo.admit({
        ...update,
        text: 'late',
        digest: 'conflict',
        routeRevision: 'new',
        state: 'rejected',
      }),
      first,
    );
    assert.deepEqual(repo.findById(first.id), first);
    assert.deepEqual(repo.find(update.botId, update.updateId), first);
    assert.notEqual(repo.admit(input(9, '222')).id, first.id);
    assert.equal(repo.findById('missing'), undefined);
    assert.equal(repo.setAdmission(first.id, 'queued'), 0);
    assert.equal(repo.setAdmission(first.id, 'running'), 0);

    const queued = {
      id: 'queue',
      sessionId: 'session',
      requestKey: 'request',
      bodyHash: 'hash',
      data: '{}',
    };
    assert.throws(
      () =>
        store.transaction(() => {
          const row = repo.admit(input(10));
          store.repos.messageQueue.enqueue(queued);
          assert.equal(repo.setAdmission(row.id, 'queued', queued.id), 1);
          throw new Error('rollback');
        }),
      /rollback/,
    );
    assert.equal(store.repos.messageQueue.findByRequestKey(queued.requestKey), undefined);
    assert.equal(repo.find('111', 10), undefined);

    assert.equal(repo.setAdmission(first.id, 'queued', queued.id), 1);
    assert.equal(repo.setAdmission(first.id, 'queued', 'rebound'), 0);
    assert.equal(repo.setAdmission(first.id, 'running', 'rebound', 'run'), 0);
    assert.equal(repo.setAdmission(first.id, 'running', undefined, 'run'), 1);
    assert.equal(repo.setAdmission(first.id, 'received'), 0);
    assert.equal(repo.setAdmission(first.id, 'outcome', undefined, 'new-run'), 0);
    assert.equal(repo.setAdmission(first.id, 'outcome'), 1);
    assert.deepEqual(repo.admit(update), {
      ...first,
      state: 'outcome',
      text: null,
      queueId: 'queue',
      runId: 'run',
    });

    const ignored = repo.admit({ ...input(7), state: 'ignored' });
    assert.equal(ignored.text, null);
    assert.equal(ignored.delivery, 'suppressed');
    assert.deepEqual(repo.admit(input(7)), ignored);
    const rejected = repo.admit(input(8));
    assert.equal(repo.setAdmission(rejected.id, 'rejected'), 1);
    assert.equal(repo.findById(rejected.id)?.text, null);
    assert.equal(repo.findById(rejected.id)?.delivery, 'suppressed');
    assert.equal(repo.setAdmission(rejected.id, 'queued', queued.id), 0);
  } finally {
    store.close();
  }
});

test('tracking pages by receipt order across pending states only and isolates bots', (t) => {
  const store = new Store(fixture(t));
  try {
    const repo = store.repos.telegram;
    const oldest = repo.admit(input(900));
    const sent = repo.admit(input(700));
    const sending = repo.admit(input(600));
    const suppressed = repo.admit(input(500));
    const unknown = repo.admit(input(400));
    const running = repo.admit(input(300));
    const outcome = repo.admit(input(200));
    repo.admit(input(100));
    const other = repo.admit(input(1, '222'));

    assert.equal(repo.setAdmission(oldest.id, 'queued', 'queue'), 1);
    assert.equal(repo.setAdmission(running.id, 'running', null, 'run'), 1);
    for (const row of [sent, sending, suppressed, unknown, outcome, other])
      assert.equal(repo.setAdmission(row.id, 'outcome'), 1);
    assert.equal(repo.claimDelivery(sent.id, 0), 1);
    assert.equal(repo.finishDelivery(sent.id, 0, { final: true }), 1);
    assert.equal(repo.claimDelivery(sending.id, 0), 1);
    assert.equal(repo.suppressDelivery(suppressed.id, 0), 1);
    assert.equal(repo.claimDelivery(unknown.id, 0), 1);
    assert.equal(repo.finishDelivery(unknown.id, 0, { retryable: false }), 1);

    const page = repo.listTracked('111', 2);
    assert.deepEqual(
      page.map((entry) => entry.id),
      [oldest.id, running.id],
    );
    assert.deepEqual(
      repo.listTracked('111', 2, running.seq).map((entry) => entry.id),
      [outcome.id],
    );
    assert.deepEqual(repo.listTracked('111', 2, outcome.seq), []);
    assert.deepEqual(
      repo.listTracked('222', 2).map((entry) => entry.id),
      [other.id],
    );
    assert.throws(() => repo.listTracked('111', -1), RangeError);
    assert.match(
      String(
        store.db
          .prepare(
            `EXPLAIN QUERY PLAN
      SELECT id FROM telegram_updates
      WHERE bot_id = ? AND delivery = 'pending' AND state IN ('queued', 'running', 'outcome') AND seq > ?
      ORDER BY seq LIMIT ?`,
          )
          .get('111', 0, 2)?.detail,
      ),
      /SEARCH.*telegram_updates_tracking/,
    );
  } finally {
    store.close();
  }
});

test('delivery compares state and part, advances only on success, and never automatically resends unknowns', (t) => {
  const root = fixture(t);
  const store = new Store(root);
  let id: string;
  let otherId: string;
  try {
    const repo = store.repos.telegram;
    id = repo.admit(input(1)).id;
    otherId = repo.admit(input(1, '222')).id;
    assert.equal(repo.claimDelivery(id, 0), 0);
    assert.equal(repo.setAdmission(id, 'running', undefined, 'run'), 1);
    assert.equal(repo.finishDelivery(id, 0, {}), 0);
    assert.equal(repo.claimDelivery(id, 1), 0);
    assert.equal(repo.claimDelivery(id, 0), 1);
    assert.equal(repo.claimDelivery(id, 0), 0);
    assert.equal(repo.finishDelivery(id, 1, {}), 0);
    assert.equal(repo.finishDelivery(id, 0, { retryable: true }), 1);
    assert.equal(repo.findById(id)?.nextPart, 0);
    assert.equal(repo.finishDelivery(id, 0, {}), 0);
    assert.equal(repo.claimDelivery(id, 0), 1);
    assert.equal(repo.finishDelivery(id, 0, { messageId: 'telegram-message' }), 1);
    assert.equal(repo.claimDelivery(id, 0), 0);
    assert.equal(repo.claimDelivery(id, 1), 1);
    assert.equal(repo.finishDelivery(id, 1, {}), 1);
    assert.equal(repo.findById(id)?.messageId, 'telegram-message');
    assert.equal(repo.claimDelivery(id, 2), 1);
    assert.equal(repo.suppressDelivery(id, 2), 0);
    assert.equal(repo.setAdmission(otherId, 'outcome'), 1);
    assert.equal(repo.claimDelivery(otherId, 0), 1);
  } finally {
    store.close();
  }
  const restarted = new Store(root);
  try {
    const repo = restarted.repos.telegram;
    assert.equal(repo.findById(id)?.delivery, 'sending');
    assert.equal(repo.recoverSending('111'), 1);
    assert.equal(repo.recoverSending('111'), 0);
    assert.equal(repo.findById(id)?.delivery, 'unknown');
    assert.equal(repo.findById(id)?.nextPart, 2);
    assert.equal(repo.findById(id)?.messageId, 'telegram-message');
    assert.equal(repo.claimDelivery(id, 2), 0);
    assert.equal(repo.finishDelivery(id, 2, { final: true }), 0);
    assert.deepEqual(repo.listTracked('111', 10), []);
    assert.equal(repo.findById(otherId)?.delivery, 'sending');
    assert.equal(repo.suppressDelivery(otherId, 0, 'sending'), 1);
    assert.equal(repo.findById(otherId)?.delivery, 'suppressed');
  } finally {
    restarted.close();
  }
});
