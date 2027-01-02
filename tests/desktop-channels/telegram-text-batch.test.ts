/**
 * @file 验证 Telegram 连发的边界和可恢复派发。
 * @implementation 用虚拟时间测试合并判定，并通过隔离 SQLite、HTTP 和运行时检查控制围栏及恢复状态。
 * @updated 2027-01-01T11:02:00-08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ChannelServerClient } from '../../desktop/channels/server-client.mjs';
import { createApp } from '../../server/app.js';
import { createTelegramInbox } from '../../server/modules/channels/telegram/inbox.js';
import { createChannelSessionRouting } from '../../server/modules/channels/session-routing.js';
import { emptyDraft } from '../../shared/types.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';
import { extendTelegramBatch } from '../../server/modules/channels/telegram/text-batch.js';
import { composerTextLimit } from '../../shared/sessions/message-quotes.js';

const scope = { senderId: '100', bindingId: 'binding', routeRevision: 'revision' };
const head = { ...scope, batchDueAt: 1300, createdAt: new Date(1000).toISOString() };
const row = { ...scope, text: 'b' };
const body = [{ text: 'a' }];

test('Telegram virtual clock: quiet gap, maximum wait, limits, and authorization key', () => {
  assert.equal(extendTelegramBatch(head, row, body, 1299), 1599);
  assert.equal(extendTelegramBatch(head, row, body, 1300), undefined);
  assert.equal(extendTelegramBatch({ ...head, batchDueAt: 2480 }, row, body, 2400), 2500);
  assert.equal(
    extendTelegramBatch(
      head,
      row,
      Array.from({ length: 7 }, () => body[0] ?? { text: '' }),
      1100,
    ),
    1100,
  );
  assert.equal(
    extendTelegramBatch(
      head,
      row,
      Array.from({ length: 8 }, () => ({ text: 'a' })),
      1100,
    ),
    undefined,
  );
  assert.equal(
    extendTelegramBatch(head, { ...row, text: 'B'.repeat(composerTextLimit - 3) }, body, 1100),
    1100,
  );
  assert.equal(
    extendTelegramBatch(head, { ...row, text: 'B'.repeat(composerTextLimit - 2) }, body, 1100),
    undefined,
  );
  for (const key of ['senderId', 'bindingId', 'routeRevision'] as const)
    assert.equal(extendTelegramBatch(head, { ...row, [key]: 'other' }, body, 1100), undefined);
});

async function until<T>(read: () => T | undefined) {
  for (let i = 0; i < 100; i++) {
    const result = read();
    if (result !== undefined) return result;
    await delay(25);
  }
  assert.fail('Timed out waiting for persisted Telegram dispatch');
}

test('Telegram batches survive runtime reopen and join the shared queue once, paused', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-telegram-batch-'));
  const pairing = randomUUID();
  const options = { root: process.cwd(), data: root, desktopPairing: pairing };
  async function open() {
    const app = await createApp(options);
    await new Promise<void>((done) => app.server.listen(0, '127.0.0.1', done));
    const bound = app.server.address();
    assert.ok(bound && typeof bound === 'object');
    const client = new ChannelServerClient(() => ({
      origin: `http://127.0.0.1:${bound.port}`,
      pairing,
    }));
    return { app, client };
  }
  let active: Awaited<ReturnType<typeof open>> | undefined;
  t.after(async () => {
    await active?.app.close();
    await rm(root, { recursive: true, force: true });
  });
  active = await open();
  const first = active;
  const identity = { botId: '500', generation: randomUUID() };
  await first.client.connectTelegram(identity);
  const bind = (chatId: string) =>
    first.client.upsertBinding({
      channel: 'telegram',
      id: randomUUID(),
      chatId,
      label: 'Test',
      username: null,
    });
  const chat = await bind('100');
  const envelope = (updateId: number, text: string, chatId = chat.chatId) => ({
    chatId,
    updateId,
    text,
    senderId: chatId,
    privateChat: true,
    sourceMessageId: String(updateId),
    batchable: true,
  });
  const admission = [envelope(1, 'one'), envelope(2, 'two'), envelope(3, 'three')];
  for (const message of admission) await first.client.admitTelegram(identity, message);
  const route = await first.client.getChannelSession('telegram', chat.chatId);
  assert.ok(route);
  // Simulate a /new long enough to cross the deadline. No model work may leapfrog it.
  assert.equal(await first.client.reserveTelegramControl(identity, 4, chat.chatId, true), true);
  assert.equal(await first.client.reserveTelegramControl(identity, 4, chat.chatId, true), false);
  assert.equal(first.app.store.repos.telegram.find(identity.botId, 3)?.state, 'received');
  await first.app.close();
  active = await open();
  const second = active;
  const nextIdentity = { ...identity, generation: randomUUID() };
  await second.client.connectTelegram(nextIdentity);
  await assert.rejects(first.client.admitTelegram(identity, envelope(5, 'not connected')));
  for (const message of admission) await second.client.admitTelegram(nextIdentity, message);
  await assert.rejects(second.client.admitTelegram(nextIdentity, envelope(2, 'different')), {
    code: 'TELEGRAM_UPDATE_CONFLICT',
  });
  const { store } = second.app;
  const queued = await until(
    () => store.repos.messageQueue.listBySession(route.atelierSessionId)[0],
  );
  assert.equal(queued.paused, 1);
  assert.equal(store.repos.messageQueue.listBySession(route.atelierSessionId).length, 1);
  assert.equal(store.repos.telegram.countQueued(route.atelierSessionId), 3);
  assert.equal(store.list('runs').length, 0);
  const source = store.repos.telegram.find(nextIdentity.botId, 1);
  assert.ok(source);
  const members = store.repos.telegram.batches.members(source.id);
  assert.deepEqual(
    members.map((item) => [item.sourceMessageId, item.queueId, item.text]),
    [
      ['1', queued.id, null],
      ['2', queued.id, null],
      ['3', queued.id, null],
    ],
  );
  assert.match(queued.data, /one\\n\\ntwo\\n\\nthree/u);
  const en = new ChannelServerClient(
    () => {
      const bound = second.app.server.address();
      assert.ok(bound && typeof bound === 'object');
      return { origin: `http://127.0.0.1:${bound.port}`, pairing };
    },
    () => 'en',
  );
  const item = (await en.nextTelegramDelivery(nextIdentity)).find(({ id }) => id === source.id);
  assert.equal(item?.text, 'Combined 3 messages into one turn; queued for execution.');
  const offers = await second.client.nextTelegramDelivery(nextIdentity);
  assert.deepEqual(
    offers.map(({ sourceMessageId, text }) => [sourceMessageId, text]),
    [['1', '已将 3 条消息合并为一轮，等待执行。']],
  );
  assert.equal(
    await second.client.reserveTelegramControl(nextIdentity, 4, chat.chatId, true),
    false,
  );
  await second.client.finishTelegramControl(nextIdentity, 4, chat.chatId);
  // /new takes the old route out in the same transaction; replay keeps the old receipt.
  await second.client.admitTelegram(nextIdentity, envelope(6, 'old route'));
  await second.client.reserveTelegramControl(nextIdentity, 7, chat.chatId, true);
  const fresh = await second.client.resolveChannelSession({
    channel: 'telegram',
    bindingId: chat.id,
    chatId: chat.chatId,
    fresh: true,
  });
  await second.client.finishTelegramControl(nextIdentity, 7, chat.chatId);
  await second.client.admitTelegram(nextIdentity, envelope(6, 'old route'));
  const canceled = store.repos.telegram.find(nextIdentity.botId, 6);
  assert.equal(canceled?.state, 'rejected');
  assert.equal(canceled?.batchError, 'CHANNEL_ROUTE_CHANGED');
  assert.equal(canceled?.routeRevision, route.routeRevision);
  assert.equal(store.repos.messageQueue.listBySession(fresh.atelierSessionId).length, 0);
});

test('a v20 database from the Plan candidate also upgrades without losing its existing data', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-telegram-other-v20-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const old = new Store(root);
  try {
    removeTranscriptSchema(old.db);
    old.db.exec(
      "DROP TABLE telegram_updates; CREATE TABLE IF NOT EXISTS live_plan_reviews (revision TEXT PRIMARY KEY); CREATE TABLE plan_candidate_fixture (value TEXT NOT NULL); INSERT INTO plan_candidate_fixture VALUES ('keep'); PRAGMA user_version=20;",
    );
  } finally {
    old.close();
  }
  const upgraded = new Store(root);
  try {
    assert.deepEqual(upgraded.db.prepare('SELECT value FROM plan_candidate_fixture').get(), {
      value: 'keep',
    });
    assert.equal(
      upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
      LATEST_SCHEMA_VERSION,
    );
    assert.equal(upgraded.repos.telegram.countQueued('empty'), 0);
    assert.equal(upgraded.repos.telegram.batches.nextHead('500'), undefined);
  } finally {
    upgraded.close();
  }
});

test('v20 migration preserves a pending Telegram receipt and its replay digest', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-telegram-v20-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const old = new Store(root);
  try {
    removeTranscriptSchema(old.db);
    old.db.exec('DROP TABLE telegram_updates');
    old.db.exec(
      readFileSync(
        new URL('../../server/db/migrations/0020-telegram-lifecycle.sql', import.meta.url),
        'utf8',
      ),
    );
    old.db
      .prepare(
        `INSERT INTO telegram_updates
      (id,bot_id,update_id,chat_id,sender_id,source_message_id,private_chat,digest,text,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        'receipt',
        '500',
        5,
        '100',
        '100',
        '3',
        1,
        'legacy-digest',
        'legacy body',
        '2026-11-30T00:00:00.000Z',
      );
    assert.equal(old.db.prepare('PRAGMA user_version').get()?.user_version, 20);
  } finally {
    old.close();
  }
  const upgraded = new Store(root);
  try {
    const row = upgraded.repos.telegram.find('500', 5);
    assert.equal(
      upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
      LATEST_SCHEMA_VERSION,
    );
    assert.ok(row);
    assert.deepEqual(
      [row.id, row.seq, row.digest, row.text, row.batchId, row.batchPause],
      ['receipt', 1, 'legacy-digest', 'legacy body', null, false],
    );
    assert.equal(upgraded.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
  } finally {
    upgraded.close();
  }
});

test('disabling text batching preserves standalone receipts and current control boundaries', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-telegram-batch-disabled-'));
  const store = new Store(root);
  const identity = { botId: '500', generation: randomUUID() };
  const bindingId = randomUUID();
  const revision = randomUUID();
  const sessionId = randomUUID();
  const timestamp = new Date().toISOString();
  const sent: string[] = [];
  const inbox = createTelegramInbox(
    store,
    createChannelSessionRouting(
      store,
      {
        create: async () => {
          throw new Error('Test route must already exist');
        },
      },
      async (_sessionId, request) => {
        const source = store.repos.telegram.batches.nextHead(identity.botId);
        assert.ok(source && typeof request === 'object' && request && 'text' in request);
        assert.equal(typeof request.text, 'string');
        if (typeof request.text !== 'string') assert.fail('Missing standalone input');
        sent.push(request.text);
        const id = randomUUID();
        assert.equal(store.repos.telegram.setAdmission(source.id, 'queued', id), 1);
        return { queuedMessage: { id, text: request.text, createdAt: timestamp, error: null } };
      },
      {
        agents: {
          requireReady: () => {
            throw new Error('Test does not bind an agent');
          },
        },
        nativeExecution: false,
        stopRun: (run) => run,
      },
    ),
    { batchEnabled: false },
  );
  t.after(async () => {
    await inbox.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  inbox.connect(identity);
  store.channels.upsertBinding({
    id: bindingId,
    channel: 'telegram',
    chatId: '100',
    label: 'Test',
    username: null,
    createdAt: timestamp,
  });
  store.put('sessions', {
    id: sessionId,
    projectId: null,
    title: 'Test',
    status: 'active',
    sdkSessionId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    draft: emptyDraft(),
  });
  store.channels.upsertSession({
    targetKind: 'assistant',
    channel: 'telegram',
    chatId: '100',
    atelierSessionId: sessionId,
    projectId: null,
    workspacePath: '',
    updatedAt: timestamp,
    routeRevision: revision,
    assistantSessionId: null,
    executionMode: 'readonly',
  });
  for (const updateId of [1, 2, 3])
    await inbox.admit(identity, {
      chatId: '100',
      senderId: '100',
      sourceMessageId: String(updateId),
      privateChat: true,
      updateId,
      text: String(updateId),
      batchable: true,
    });
  await until(() => (sent.length === 3 ? sent : undefined));
  assert.deepEqual(sent, ['1', '2', '3']);
  const receipts = [1, 2, 3].map((id) => store.repos.telegram.find(identity.botId, id));
  assert.ok(receipts.every((item) => item?.batchId === item?.id && item?.state === 'queued'));
  assert.equal(new Set(receipts.map((item) => item?.queueId)).size, 3);
});
