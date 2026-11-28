/**
 * @file 验证 Telegram 配对、独立助手和项目会话关联。
 * @implementation 启动隔离运行时，覆盖持久化路由、旧映射和发送前权限复核。
 * @updated 2026-11-29T12:00:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { SessionRouter } from '../desktop/channels/session-router.mjs';
import { desktopT } from '../desktop/host/i18n.mjs';
import type { ProjectChoice } from '../desktop/channels/types.mjs';
import { ChannelServerClient } from '../desktop/channels/server-client.mjs';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import { sendModelReply } from './fixtures/subagent-gateway.js';

async function originOf(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const bound = server.address();
  assert.ok(bound && typeof bound === 'object');
  return `http://127.0.0.1:${bound.port}`;
}

test('Telegram defaults to isolated chat, and only the current explicit route can send', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-channel-routing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(root, 'project');
  await mkdir(workspace);
  const pairing = randomUUID();
  const model = 'telegram-loopback-fixture';
  const observed: string[][] = [];
  let interceptProbe: (() => Promise<void>) | undefined;
  const gateway = createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) {
      if (req.url === '/health' && interceptProbe) {
        const wait = interceptProbe;
        interceptProbe = undefined;
        await wait();
      }
      res.end('{}');
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    const request = z
      .object({
        tools: z.array(z.object({ name: z.string() })).default([]),
      })
      .parse(JSON.parse(raw));
    observed.push(request.tools.map(({ name }) => name));
    sendModelReply(res, model, 'Telegram test reply.');
  });
  t.after(() => gateway.close());
  const gatewayOrigin = await originOf(gateway);
  const app = await createApp({
    root: process.cwd(),
    data: join(root, 'data'),
    desktopPairing: pairing,
  });
  t.after(() => app.close());
  app.store.setConfig({
    ...app.store.config(),
    gateway: gatewayOrigin,
    managedGateway: false,
    model,
  });
  const origin = await originOf(app.server);
  const client = new ChannelServerClient(() => ({ origin, pairing }));
  const bind = (chatId: string) =>
    client.upsertBinding({
      id: randomUUID(),
      channel: 'telegram',
      chatId,
      label: chatId,
      username: null,
    });
  const one = await bind('100');
  const resolve = (binding = one, fresh = false) =>
    client.resolveChannelSession({
      channel: binding.channel,
      chatId: binding.chatId,
      bindingId: binding.id,
      fresh,
    });

  const [first, same] = await Promise.all([resolve(), resolve()]);
  assert.equal(first.atelierSessionId, same.atelierSessionId);
  assert.deepEqual((await client.fetchBootstrap()).projects, []);
  const two = await bind('200');
  assert.notEqual((await resolve(two)).atelierSessionId, first.atelierSessionId);
  const finished = async (runId: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const run = app.store.get('runs', runId);
      if (run.status === 'completed') return run;
      if (run.status === 'failed') assert.fail(run.error ?? run.reason ?? 'Failed');
      await delay(75);
    }
    assert.fail('Run did not complete.');
  };
  const standalone = await client.startSessionMessage(first, 'Say hello.');
  assert.equal((await finished(standalone.runId)).mode, 'readonly');
  assert.equal(
    await client.getAssistantText(first.atelierSessionId, standalone.runId),
    'Telegram test reply.',
  );
  assert.deepEqual(observed[0], []);

  const { project } = z
    .object({ project: z.object({ id: z.string() }) })
    .parse(await client.requestJson('POST', '/api/projects', { path: workspace }));
  const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(
    await client.requestJson('POST', '/api/sessions', {
      projectId: project.id,
      title: 'Existing',
    }),
  );
  const change = async (
    target:
      | { kind: 'assistant' }
      | { kind: 'session'; sessionId: string }
      | { kind: 'project'; projectId: string },
    expectedRevision?: string | null,
  ) =>
    client.setChannelSession({
      channel: one.channel,
      chatId: one.chatId,
      bindingId: one.id,
      target,
      expectedRevision:
        expectedRevision === undefined
          ? ((await client.getChannelSession(one.channel, one.chatId))?.routeRevision ?? null)
          : expectedRevision,
    });

  const linked = await change({ kind: 'session', sessionId: session.id });
  assert.equal(linked.atelierSessionId, session.id);
  assert.equal((await resolve()).projectId, project.id);
  const desktopDraft = {
    ...app.store.get('sessions', session.id).draft,
    mode: 'edit',
    executionPreference: 'native-v1',
    text: 'Say hello from the project.',
  } as const;
  app.store.update('sessions', session.id, { draft: desktopDraft });
  const connected = await client.startSessionMessage(linked, 'Say hello from the project.');
  const projectRun = await finished(connected.runId);
  assert.equal(projectRun.mode, 'edit');
  assert.equal(projectRun.executor, 'project-v1');
  assert.deepEqual(app.store.get('sessions', session.id).draft, desktopDraft);
  assert.ok(observed.at(-1)?.includes('mcp__atelier__write_file'));
  const previousSession = app.store.get('sessions', session.id);
  const next = await resolve(one, true);
  assert.notEqual(next.atelierSessionId, session.id);
  assert.equal(next.projectId, project.id);
  await assert.rejects(change({ kind: 'assistant' }, linked.routeRevision), /会话关联已变化/);
  const initialHistory = await change({ kind: 'assistant' });
  assert.equal(initialHistory.atelierSessionId, first.atelierSessionId);
  assert.notEqual(initialHistory.routeRevision, first.routeRevision);
  await assert.rejects(client.startSessionMessage(linked, 'stale route'), /会话关联已变化/);
  const projectChannel = await change({ kind: 'project', projectId: project.id });
  assert.equal(projectChannel.projectId, project.id);
  assert.notEqual(projectChannel.atelierSessionId, session.id);
  assert.ok((await client.listChannelProjects()).some(({ id }) => id === project.id));
  assert.deepEqual(await client.getChannelActivity(one.channel, one.chatId, one.id), {
    projectName: app.store.get('projects', project.id).name,
    sessionId: projectChannel.atelierSessionId,
    running: 0,
    queued: 0,
    approvals: 0,
    activeRuns: [],
  });
  const synthetic = {
    ...app.store.get('runs', standalone.runId),
    id: randomUUID(),
    projectId: project.id,
    sessionId: session.id,
    status: 'awaiting_permission',
  } as const;
  app.store.put('runs', synthetic);
  const activity = await client.getChannelActivity(one.channel, one.chatId, one.id);
  assert.equal(activity.running, 1);
  assert.deepEqual(activity.activeRuns, [
    {
      id: synthetic.id,
      sessionTitle: app.store.get('sessions', session.id).title,
      status: 'awaiting_permission',
    },
  ]);
  assert.equal((await client.getChannelActivity(two.channel, two.chatId, two.id)).running, 0);
  await assert.rejects(client.getChannelActivity(one.channel, one.chatId, two.id), {
    code: 'CHANNEL_BINDING_CHANGED',
  });
  app.store.update('runs', synthetic.id, { status: 'completed' });
  const gate = new EventEmitter();
  const gateReached = once(gate, 'reached');
  const releaseGate = once(gate, 'release');
  interceptProbe = async () => {
    gate.emit('reached');
    await releaseGate;
  };
  const rejected = assert.rejects(
    client.startSessionMessage(projectChannel, 'Require a current route through commit.'),
    /会话关联已变化/,
  );
  await gateReached;
  try {
    await change({ kind: 'assistant' });
  } finally {
    gate.emit('release');
  }
  await rejected;
  assert.ok(
    app.store.list('runs').every(({ sessionId }) => sessionId !== projectChannel.atelierSessionId),
  );
  const router = new SessionRouter(client, desktopT);
  const command = (text: string, projectAction?: ProjectChoice, privateChat = true) =>
    router.routeMessage(
      {
        channel: one.channel,
        chatId: one.chatId,
        messageId: '1',
        senderId: one.chatId,
        senderName: 'Tester',
        senderUsername: null,
        receivedAt: new Date().toISOString(),
        privateChat,
        projectAction,
        text,
      },
      one.id,
    );
  const modelCalls = observed.length;
  const group = await command('/projects', { kind: 'project', projectId: project.id }, false);
  assert.ok(group.kind === 'command' && !group.buttons);
  assert.equal(
    (await client.getChannelSession(one.channel, one.chatId))?.projectId,
    first.projectId,
  );
  const list = await command('/projects');
  assert.ok(
    list.kind === 'command' &&
      list.buttons?.some(
        ({ action }) => action.kind === 'project' && action.projectId === project.id,
      ),
  );
  assert.equal(
    (await command('/projects', { kind: 'project', projectId: project.id })).kind,
    'command',
  );
  const switched = await client.getChannelSession(one.channel, one.chatId);
  assert.equal(switched?.projectId, project.id);
  await command('/projects', { kind: 'project', projectId: project.id });
  assert.equal(
    (await client.getChannelSession(one.channel, one.chatId))?.routeRevision,
    switched?.routeRevision,
  );
  assert.equal((await command('/status')).kind, 'command');
  assert.equal((await command('/new')).kind, 'command');
  assert.equal((await command('/stop')).kind, 'command');
  assert.equal(observed.length, modelCalls);
  await change({ kind: 'session', sessionId: projectChannel.atelierSessionId });
  app.store.update('sessions', projectChannel.atelierSessionId, { agentRevisionId: randomUUID() });
  await assert.rejects(resolve(one, true), /智能体或独立工作树/);
  app.store.update('sessions', projectChannel.atelierSessionId, { status: 'archived' });
  await assert.rejects(resolve(), /关联会话已归档或删除/);

  const legacy = await bind('300');
  app.store.channels.upsertSession({
    channel: legacy.channel,
    chatId: legacy.chatId,
    atelierSessionId: session.id,
    projectId: project.id,
    workspacePath: workspace,
    updatedAt: new Date().toISOString(),
    routeRevision: '',
    assistantSessionId: null,
  });
  const migrated = await resolve(legacy);
  assert.notEqual(migrated.projectId, project.id);
  assert.deepEqual(app.store.get('sessions', session.id), previousSession);

  await client.deleteBinding(one.channel, one.chatId);
  const rebound = await bind(one.chatId);
  await assert.rejects(resolve(one), /配对已变化/);
  assert.notEqual((await resolve(rebound)).atelierSessionId, first.atelierSessionId);
});

test('v16 channel routes remain stored and upgrade without gaining a verified route revision', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-channel-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = new Store(directory);
  first.channels.upsertBinding({
    id: randomUUID(),
    chatId: '99',
    channel: 'telegram',
    label: 'Before',
    username: null,
    createdAt: new Date().toISOString(),
  });
  first.channels.upsertSession({
    channel: 'telegram',
    chatId: '99',
    atelierSessionId: 'before',
    projectId: 'project',
    workspacePath: '/tmp/project',
    updatedAt: new Date().toISOString(),
    routeRevision: '',
    assistantSessionId: null,
  });
  first.close();
  const database = new DatabaseSync(join(directory, 'atelier.sqlite'));
  database.exec(`
    ALTER TABLE channel_sessions DROP COLUMN route_revision;
    ALTER TABLE channel_sessions DROP COLUMN assistant_session_id;
    PRAGMA user_version = 16;
  `);
  database.close();
  const upgraded = new Store(directory);
  try {
    assert.equal(upgraded.channels.findBinding('telegram', '99')?.label, 'Before');
    const route = upgraded.channels.getSession('telegram', '99');
    assert.equal(route?.atelierSessionId, 'before');
    assert.equal(route.routeRevision, '');
    assert.equal(route.assistantSessionId, null);
  } finally {
    upgraded.close();
  }
});
