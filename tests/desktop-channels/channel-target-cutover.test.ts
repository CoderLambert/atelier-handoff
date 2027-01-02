/**
 * @file 验证切流后的通道作用域、持久 Telegram 投递和失效路由。
 * @implementation 使用临时 SQLite、回环模型及锁定的 SDK；测试不需要项目仓库或 Telegram 凭据。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { ChannelServerClient } from '../../desktop/channels/server-client.mjs';
import { createApp } from '../../server/app.js';
import { requireChannelQueueRoute } from '../../server/infra/store/channel-queue-route.js';
import { createChannelSessionRouting } from '../../server/modules/channels/session-routing.js';
import { Store } from '../../server/store.js';
import { channelSessionMappingSchema } from '../../shared/channels/channels.js';
import { emptyDraft } from '../../shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const model = 'channel-target-cutover-fixture';
const desktopHistory = 'Desktop-private turn must not cross policy scopes.';
const assistantTurn = 'Reply to this Telegram turn.';
const reply = 'Reply from the fixture.';

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const result = read();
    if (result !== undefined) return result;
    await delay(25);
  }
  assert.fail('Timed out waiting for channel state.');
}

test('durable Telegram assistant is projectless and isolated from desktop tools and history', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-channel-target-cutover-'));
  const requests: { tools: { name: string }[]; messages: unknown[] }[] = [];
  const gateway = createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) {
      res.end('{}');
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    requests.push(
      z
        .object({
          tools: z.array(z.object({ name: z.string() })).default([]),
          messages: z.array(z.unknown()),
        })
        .parse(JSON.parse(raw)),
    );
    sendModelReply(res, model, reply);
  });
  t.after(() => gateway.close());
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const modelAddress = gateway.address();
  assert.ok(modelAddress && typeof modelAddress === 'object');
  const pairing = randomUUID();
  const app = await createApp({ root: process.cwd(), data: directory, desktopPairing: pairing });
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });
  app.store.setConfig({
    ...app.store.config(),
    gateway: `http://127.0.0.1:${modelAddress.port}`,
    managedGateway: false,
    model,
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const client = new ChannelServerClient(() => ({
    pairing,
    origin: `http://127.0.0.1:${address.port}`,
  }));
  const transport = { botId: '42', generation: randomUUID() };
  await client.connectTelegram(transport);
  const {
    id: bindingId,
    chatId,
    channel,
  } = await client.upsertBinding({
    channel: 'telegram',
    id: randomUUID(),
    chatId: '100',
    label: 'Fixture',
    username: null,
  });
  const mapping = await client.resolveChannelSession({ channel, chatId, bindingId, fresh: false });
  assert.equal(mapping.targetKind, 'assistant');
  assert.equal(mapping.projectId, null);
  assert.equal(mapping.workspacePath, '');
  assert.equal(app.store.get('sessions', mapping.atelierSessionId).projectId, null);
  assert.deepEqual(app.store.list('projects'), []);
  await assert.rejects(access(join(directory, 'channel-assistant')), { code: 'ENOENT' });
  assert.equal(
    channelSessionMappingSchema.safeParse({ ...mapping, projectId: 'channel-assistant' }).success,
    false,
  );

  const finish = (id: string) =>
    until(() => {
      const run = app.store.get('runs', id);
      if (run.status === 'failed') assert.fail(run.error ?? run.reason ?? 'Run failed');
      return run.status === 'completed' ? run : undefined;
    });
  const { run } = z.object({ run: z.object({ id: z.string() }) }).parse(
    await client.requestJson('POST', `/api/sessions/${mapping.atelierSessionId}/messages`, {
      text: desktopHistory,
      mode: 'readonly',
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal((await finish(run.id)).workspaceFreeToolPolicy, 'cross_project_readonly');
  assert.ok(
    requests.some(({ tools }) =>
      tools.some(({ name }) => name === 'mcp__atelier__list_cross_project_scheduled_tasks'),
    ),
  );

  const update = {
    updateId: 123,
    chatId,
    senderId: chatId,
    privateChat: true,
    sourceMessageId: '123',
    text: assistantTurn,
    batchable: false,
  };
  const beforeTelegram = requests.length;
  await client.admitTelegram(transport, update);
  await client.admitTelegram(transport, update);
  const receipt = await until(() => {
    const row = app.store.repos.telegram.find(transport.botId, update.updateId);
    return row?.runId ? { id: row.id, runId: row.runId } : undefined;
  });
  const completed = await finish(receipt.runId);
  assert.deepEqual(completed.runScope, { kind: 'workspace_free' });
  assert.equal(completed.workspaceFreeToolPolicy, 'text_only');
  assert.equal(completed.projectId, null);
  const telegramCalls = requests.slice(beforeTelegram);
  assert.ok(telegramCalls.some(({ messages }) => JSON.stringify(messages).includes(assistantTurn)));
  for (const { tools, messages } of telegramCalls) {
    assert.deepEqual(tools, []);
    assert.doesNotMatch(JSON.stringify(messages), /Desktop-private turn/u);
  }
  const firstOffer = (await client.nextTelegramDelivery(transport)).find(
    ({ id }) => id === receipt.id,
  );
  if (firstOffer?.part === 0) {
    const delivery = { ...transport, id: receipt.id, part: 0 };
    assert.equal(await client.claimTelegramDelivery(delivery), true);
    await client.finishTelegramDelivery({ ...delivery, outcome: 'sent' });
  }
  const final = (await client.nextTelegramDelivery(transport)).find(({ id }) => id === receipt.id);
  assert.equal(final?.text, reply);
  assert.equal(final?.sourceMessageId, update.sourceMessageId);
  assert.equal(app.store.list('runs').length, 2);
});

test('legacy project route uses current references and never treats the old project field as authority', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-channel-project-refs-'));
  const store = new Store(directory);
  t.after(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const updatedAt = new Date().toISOString();
  const project = async (name: string) => {
    const id = randomUUID();
    const path = join(directory, name);
    await mkdir(path);
    return store.put('projects', {
      id,
      name: id,
      path,
      branch: '',
      available: true,
      createdAt: updatedAt,
    });
  };
  const legacy = await project('legacy');
  const current = await project('current');
  const session = store.put('sessions', {
    id: randomUUID(),
    title: 'Existing',
    projectId: legacy.id,
    status: 'active',
    sdkSessionId: null,
    createdAt: updatedAt,
    updatedAt,
    draft: emptyDraft(),
  });
  const channel = 'telegram' as const;
  const chatId = '100';
  const bindingId = randomUUID();
  const routeRevision = randomUUID();
  const source = { channel, chatId, bindingId, routeRevision };
  store.channels.upsertBinding({
    channel,
    chatId,
    id: bindingId,
    label: 'Fixture',
    username: null,
    createdAt: updatedAt,
  });
  const old = store.channels.upsertSession({
    channel,
    chatId,
    routeRevision,
    atelierSessionId: session.id,
    targetKind: 'project',
    projectId: legacy.id,
    workspacePath: legacy.path,
    updatedAt,
    assistantSessionId: null,
    executionMode: 'readonly',
  });
  const routing = createChannelSessionRouting(
    store,
    {
      create: async () => assert.fail('An invalid project route must not create a replacement'),
    },
    async () => assert.fail('A stale route must not start a run'),
    {
      nativeExecution: false,
      agents: { requireReady: () => assert.fail('Fixture has no agent') },
      stopRun: (run) => run,
    },
  );
  assert.deepEqual(
    routing.get(channel, chatId),
    old,
    'the stored revision remains visible for repair',
  );
  assert.throws(() => requireChannelQueueRoute(store, source, session.id), {
    code: 'CHANNEL_ROUTE_CHANGED',
  });
  await assert.rejects(routing.resolve({ ...source, fresh: false }), {
    code: 'CHANNEL_ROUTE_CHANGED',
  });
  assert.equal(routing.activity(source).sessionId, null);

  for (const project of [legacy, current])
    store.projectSessionRefs.attach(project.id, session.id, updatedAt);
  assert.equal(requireChannelQueueRoute(store, source, session.id).projectId, legacy.id);
  const set = (projectId?: string) =>
    routing.set({
      ...source,
      expectedRevision: routeRevision,
      target: { kind: 'session', sessionId: session.id, projectId },
    });
  assert.throws(() => set(), { code: 'CHANNEL_PROJECT_REQUIRED' });
  store.projectSessionRefs.detach(legacy.id, session.id);
  const selected = await set(current.id);
  assert.equal(selected.projectId, current.id);
  assert.equal(store.get('sessions', session.id).projectId, legacy.id);
  assert.throws(() => requireChannelQueueRoute(store, source), { code: 'CHANNEL_ROUTE_CHANGED' });
  const live = { ...source, routeRevision: selected.routeRevision };
  assert.equal(requireChannelQueueRoute(store, live).projectId, current.id);
  const worktreeId = randomUUID();
  store.gitWorktrees.saveWorktree({
    id: worktreeId,
    projectId: legacy.id,
    repositoryId: 'fixture',
    mode: 'in_place',
    branch: 'fixture',
    directoryIdentity: null,
    adminIdentity: null,
    snapshotId: null,
    snapshotDigest: null,
    retained: null,
    rebuildable: [],
  });
  store.gitWorktrees.bind(session.id, worktreeId);
  assert.throws(() => requireChannelQueueRoute(store, live), { code: 'CHANNEL_ROUTE_CHANGED' });
  store.gitWorktrees.unbind(session.id);
  store.projectSessionRefs.detach(current.id, session.id);
  assert.throws(() => requireChannelQueueRoute(store, live), { code: 'CHANNEL_ROUTE_CHANGED' });
});
