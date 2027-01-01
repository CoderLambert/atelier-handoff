/**
 * @file 验证 Telegram 配对、独立助手和项目会话关联。
 * @implementation 在隔离运行时验证四种执行模式、项目扩展、私聊和智能体边界、旧库升级及路由撤销。
 * @updated 2027-01-01T11:02:00-08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { SessionRouter } from '../../desktop/channels/session-router.mjs';
import { desktopT } from '../../desktop/host/i18n.mjs';
import type { ProjectChoice } from '../../desktop/channels/types.mjs';
import { ChannelServerClient } from '../../desktop/channels/server-client.mjs';
import { createApp } from '../../server/app.js';
import { commandsAvailable } from '../../server/infra/tools/commands.js';
import { Store } from '../../server/store.js';
import { emptyDraft } from '../../shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

async function originOf(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const bound = server.address();
  assert.ok(bound && typeof bound === 'object');
  return `http://127.0.0.1:${bound.port}`;
}

test('Telegram defaults to isolated chat, and only the current explicit route can send', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-channel-routing-'));
  const workspace = join(root, 'project');
  await mkdir(workspace);
  // Isolate POSIX HOME so host ~/.bashrc (e.g. VM/container shell rc with `cd ...`) cannot hijack SDK Bash cwd.
  const previousHome = process.env.HOME;
  if (process.platform !== 'win32') {
    const isolatedHome = join(root, 'home');
    await mkdir(isolatedHome);
    process.env.HOME = isolatedHome;
    t.after(() => {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
    });
  }
  execFileSync('git', ['init', '--quiet'], { cwd: workspace });
  const pairing = randomUUID();
  const model = 'telegram-loopback-fixture';
  const observed: string[][] = [];
  let requestedTool: FixtureTool | undefined;
  let interceptProbe: (() => Promise<void>) | undefined;
  let interceptModel: (() => Promise<void>) | undefined;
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
    if (interceptModel) {
      const wait = interceptModel;
      interceptModel = undefined;
      await wait();
    }
    const tool = requestedTool;
    requestedTool = undefined;
    sendModelReply(res, model, tool ? [tool] : 'Telegram test reply.');
  });
  t.after(() => gateway.close());
  const gatewayOrigin = await originOf(gateway);
  const app = await createApp({
    root: process.cwd(),
    data: join(root, 'data'),
    desktopPairing: pairing,
    nativeExecution: process.platform === 'linux',
  });
  t.after(() => app.close());
  // Registered after app.close() so SQLite handles are released before unlinking files;
  // maxRetries absorbs the brief EBUSY window Windows keeps after close.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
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
  const telegram = { botId: '700', generation: randomUUID() };
  await client.connectTelegram(telegram);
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
  assert.equal(first.targetKind, 'assistant');
  assert.equal(first.projectId, null);
  assert.equal(first.workspacePath, '');
  assert.equal(app.store.get('sessions', first.atelierSessionId).projectId, null);
  assert.deepEqual(app.store.list('projects'), []);
  assert.deepEqual((await client.fetchBootstrap()).projects, []);
  const two = await bind('200');
  assert.notEqual((await resolve(two)).atelierSessionId, first.atelierSessionId);
  const finished = async (runId: string, status: 'completed' | 'stopped' = 'completed') => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const run = app.store.get('runs', runId);
      if (run.status === status) return run;
      if (run.status === 'failed') assert.fail(run.error ?? run.reason ?? 'Failed');
      await delay(75);
    }
    assert.fail('Run did not complete.');
  };
  const standalone = await client.startSessionMessage(first, 'Say hello.');
  const assistantRun = await finished(standalone.runId);
  assert.equal(assistantRun.mode, 'readonly');
  assert.equal(assistantRun.projectId, null);
  assert.equal(assistantRun.workspaceFreeToolPolicy, 'text_only');
  assert.equal(
    await client.getAssistantText(first.atelierSessionId, standalone.runId),
    'Telegram test reply.',
  );
  assert.deepEqual(observed[0], []);

  const { project } = z
    .object({ project: z.object({ id: z.string() }) })
    .parse(await client.requestJson('POST', '/api/projects', { path: workspace }));
  const skill = app.store.put('extensions', {
    id: randomUUID(),
    projectId: project.id,
    kind: 'skill',
    name: 'telegram-fixture-skill',
    description: 'Test the project skill',
    source: 'local',
    enabled: true,
    version: 1,
    body: 'Reply to the Telegram fixture.',
    supported: true,
    userInvocable: true,
  });
  app.store.put('extensions', {
    id: randomUUID(),
    projectId: project.id,
    kind: 'mcp',
    name: 'telegram-fixture-mcp',
    description: 'Test the policy presented to the model',
    source: 'local',
    enabled: true,
    version: 1,
    autoUseInChat: true,
    status: 'connected',
    transport: { type: 'stdio', command: process.execPath, args: [], envNames: [] },
    tools: [
      { name: 'read_fixture', description: '' },
      { name: 'write_fixture', description: '' },
    ],
    allowedTools: [
      { name: 'read_fixture', access: 'read' },
      { name: 'write_fixture', access: 'approval' },
    ],
  });
  const presentedMcpTools = () =>
    observed.at(-1)?.filter((name) => /mcp__atelier__external_/u.test(name)).length;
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
  assert.ok(observed.at(-1)?.includes('Write'));
  assert.equal(presentedMcpTools(), 2);
  const mode = (executionMode: 'edit' | 'readonly' | 'native' | 'automatic', revision: string) =>
    client.setChannelSession({
      channel: one.channel,
      chatId: one.chatId,
      bindingId: one.id,
      target: { kind: 'session', sessionId: session.id },
      expectedRevision: revision,
      executionMode,
    });
  const readonlyRoute = await mode('readonly', linked.routeRevision);

  assert.equal(readonlyRoute.executionMode, 'readonly');
  assert.notEqual(readonlyRoute.routeRevision, linked.routeRevision);
  const readonlyRun = await finished(
    (await client.startSessionMessage(readonlyRoute, '/telegram-fixture-skill Read this.')).runId,
  );
  assert.equal(readonlyRun.mode, 'readonly');
  assert.ok(!observed.at(-1)?.includes('Write'));
  assert.equal(presentedMcpTools(), 1);
  assert.ok(readonlyRun.extensions?.some(({ id }) => id === skill.id));
  const group = await bind('-2001');
  await assert.rejects(
    client.setChannelSession({
      channel: group.channel,
      chatId: group.chatId,
      bindingId: group.id,
      expectedRevision: null,
      target: { kind: 'session', sessionId: session.id },
      executionMode: 'automatic',
    }),
    /仅可用于已配对的 Telegram 私聊/,
  );
  let beforeAutomatic = readonlyRoute;
  if (commandsAvailable()) {
    const controlled = await mode('edit', readonlyRoute.routeRevision);
    beforeAutomatic = controlled;
    const boundChat = { channel: one.channel, chatId: one.chatId, bindingId: one.id };
    await client.setMobileApproval({ ...boundChat, enabled: true });
    assert.equal(
      (await client.listBindings('telegram')).find(({ id }) => id === one.id)?.mobileApproval,
      true,
    );
    await assert.rejects(
      client.setMobileApproval({
        channel: group.channel,
        chatId: group.chatId,
        bindingId: group.id,
        enabled: true,
      }),
      { code: 'CHANNEL_APPROVAL_STALE' },
    );

    async function waitPermission(runId: string) {
      for (let index = 0; index < 100; index++) {
        const permission = app.store.list('permissions').find((item) => item.runId === runId);
        if (permission) return permission;
        await delay(50);
      }
      assert.fail('The SDK did not request tool approval.');
    }

    requestedTool = {
      name: 'Bash',
      id: 'toolu_telegram_mobile_approval',
      input: {
        command: 'touch approved-from-telegram.txt',
        description: 'Private fixture explanation',
      },
    };
    await client.admitTelegram(telegram, {
      updateId: 901,
      chatId: one.chatId,
      senderId: one.chatId,
      sourceMessageId: '901',
      privateChat: true,
      text: 'Request mobile approval.',
    });
    let source = app.store.repos.telegram.find(telegram.botId, 901);
    for (let attempt = 0; attempt < 100 && !source?.runId; attempt++) {
      await delay(50);
      source = app.store.repos.telegram.find(telegram.botId, 901);
    }
    assert.ok(source?.runId);
    const started = { runId: source.runId };
    const pending = await waitPermission(started.runId);
    assert.equal(
      (await client.listTelegramApprovals(telegram)).find(
        (item) => item.permissionId === pending.id,
      )?.sourceId,
      source.id,
    );
    assert.equal(await client.claimTelegramApproval(telegram, source.id, pending.id), true);
    assert.equal(await client.claimTelegramApproval(telegram, source.id, pending.id), false);
    const previewInput = {
      ...boundChat,
      routeRevision: controlled.routeRevision,
      runId: started.runId,
      permissionId: pending.id,
    };
    const preview = await client.getMobileApproval(previewInput);
    assert.equal(preview?.kind, 'mobile');
    if (preview?.kind !== 'mobile')
      assert.fail('The literal command should have a mobile preview.');
    assert.equal(preview.command, 'touch approved-from-telegram.txt');
    assert.ok(!JSON.stringify(preview).includes('Private fixture explanation'));
    assert.ok(Buffer.byteLength(`ap:a:${preview.token}`) <= 64);
    await assert.rejects(
      client.decideMobileApproval({
        channel: two.channel,
        chatId: two.chatId,
        bindingId: two.id,
        token: preview.token,
        decision: 'allow',
      }),
      { code: 'CHANNEL_APPROVAL_STALE' },
    );
    await client.setMobileApproval({ ...boundChat, enabled: false });
    assert.deepEqual(await client.getMobileApproval(previewInput), { kind: 'desktop' });
    await client.setMobileApproval({ ...boundChat, enabled: true });
    await assert.rejects(
      client.decideMobileApproval({
        ...boundChat,
        token: preview.token,
        decision: 'allow',
      }),
      { code: 'CHANNEL_APPROVAL_STALE' },
    );
    const refreshed = await client.getMobileApproval(previewInput);
    if (refreshed?.kind !== 'mobile') assert.fail('A fresh preview should be issued.');
    const decision = { ...boundChat, token: refreshed.token, decision: 'allow' } as const;
    const attempts = await Promise.allSettled([
      client.decideMobileApproval(decision),
      client.decideMobileApproval(decision),
    ]);
    assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
    await finished(started.runId);
    await access(join(workspace, 'approved-from-telegram.txt'));
    assert.equal(app.store.get('permissions', pending.id).decisionSource, 'telegram');

    requestedTool = {
      name: 'Bash',
      id: 'toolu_telegram_desktop_only',
      input: { command: 'touch refused.txt && true', description: 'Desktop only' },
    };
    const unsupported = await client.startSessionMessage(
      controlled,
      'Request desktop approval.',
      true,
    );
    const desktopOnly = await waitPermission(unsupported.runId);
    const compoundPreview = await client.getMobileApproval({
      ...previewInput,
      runId: unsupported.runId,
      permissionId: desktopOnly.id,
    });
    assert.equal(compoundPreview?.kind, 'mobile');
    assert.equal(compoundPreview.command, 'touch refused.txt && true');
    assert.equal(compoundPreview.project, 'project');
    await client.stopRun(unsupported.runId);
    await finished(unsupported.runId, 'stopped');
    await assert.rejects(access(join(workspace, 'refused.txt')), { code: 'ENOENT' });

    for (const outcome of ['deny', 'expired', 'desktop', 'stopped'] as const) {
      const file = `phone-${outcome}.txt`;
      requestedTool = {
        name: 'Bash',
        id: `toolu_telegram_phone_${outcome}`,
        input: { command: `touch ${file}`, description: 'Test approval lifecycle' },
      };
      const run = await client.startSessionMessage(controlled, 'Check approval lifecycle.', true);
      const permission = await waitPermission(run.runId);
      const card = await client.getMobileApproval({
        ...previewInput,
        runId: run.runId,
        permissionId: permission.id,
      });
      if (card?.kind !== 'mobile') assert.fail('Expected a mobile approval card.');
      const allow = { ...boundChat, token: card.token, decision: 'allow' } as const;
      if (outcome === 'deny') {
        await client.decideMobileApproval({ ...allow, decision: 'deny' });
        await finished(run.runId);
        assert.equal(app.store.get('permissions', permission.id).decisionSource, 'telegram');
      } else if (outcome === 'desktop') {
        await client.requestJson('POST', `/api/permissions/${permission.id}/decision`, {
          decision: 'deny',
          version: permission.version,
        });
        await finished(run.runId);
      } else {
        if (outcome === 'expired')
          app.store.update('permissions', permission.id, { expiresAt: new Date(0).toISOString() });
        else await client.stopRun(run.runId);
        await assert.rejects(client.decideMobileApproval(allow), {
          code: 'CHANNEL_APPROVAL_STALE',
        });
        if (outcome === 'expired') await client.stopRun(run.runId);
        await finished(run.runId, 'stopped');
      }
      await assert.rejects(client.decideMobileApproval(allow), { code: 'CHANNEL_APPROVAL_STALE' });
      await assert.rejects(access(join(workspace, file)), { code: 'ENOENT' });
    }
  }
  const automatic = await mode('automatic', beforeAutomatic.routeRevision);
  await assert.rejects(
    client.startSessionMessage(automatic, 'Invalid sender'),
    /仅可用于已配对的 Telegram 私聊/,
  );
  requestedTool = {
    name: 'Write',
    id: 'toolu_telegram_write',
    input: { file_path: join(workspace, 'automatic.txt'), content: 'approved' },
  };
  const automaticRun = await finished(
    (await client.startSessionMessage(automatic, 'Write one file.', true)).runId,
  );
  assert.equal(automaticRun.approvalMode, 'automatic');
  assert.equal(await readFile(join(workspace, 'automatic.txt'), 'utf8'), 'approved');
  assert.equal(
    app.store.list('permissions').find(({ runId }) => runId === automaticRun.id)?.decisionSource,
    'automatic',
  );

  if (process.platform === 'linux') {
    const native = await mode('native', automatic.routeRevision);
    requestedTool = {
      name: 'Bash',
      id: 'toolu_telegram_git',
      input: {
        command: 'git rev-parse --is-inside-work-tree',
        description: 'Check the isolated test repository',
      },
    };
    const hostRun = await finished(
      (await client.startSessionMessage(native, 'Check Git.', true)).runId,
    );
    assert.equal(hostRun.executor, 'native-v1');
    assert.ok(observed.some((tools) => tools.includes('Bash')));
    assert.match(
      app.store.list('tools').find(({ runId, name }) => runId === hostRun.id && name === 'Bash')
        ?.output ?? '',
      /true/,
    );
    const nativeGate = new EventEmitter();
    const waiting = once(nativeGate, 'waiting');
    const resume = once(nativeGate, 'resume');
    interceptModel = async () => {
      nativeGate.emit('waiting');
      await resume;
    };
    requestedTool = {
      name: 'Bash',
      id: 'toolu_telegram_revoked',
      input: { command: 'touch revoked.txt', description: 'Write the fixture only if authorized' },
    };
    const revoked = await client.startSessionMessage(native, 'Test mode revocation.', true);
    await waiting;
    try {
      await mode('readonly', native.routeRevision);
    } finally {
      nativeGate.emit('resume');
    }
    await finished(revoked.runId, 'stopped');
    await assert.rejects(access(join(workspace, 'revoked.txt')), { code: 'ENOENT' });
  }
  const previousSession = app.store.get('sessions', session.id);
  const next = await resolve(one, true);
  assert.notEqual(next.atelierSessionId, session.id);
  assert.equal(next.projectId, project.id);
  const agentPeer = await bind('400');
  const { agent } = z.object({ agent: z.object({ revisionId: z.string() }) }).parse(
    await client.requestJson('POST', `/api/projects/${project.id}/agents`, {
      name: 'Readonly fixture',
      instructions: 'Read the workspace.',
      mode: 'readonly',
      capabilities: ['read'],
    }),
  );
  const { session: agentSession } = z.object({ session: z.object({ id: z.string() }) }).parse(
    await client.requestJson('POST', '/api/sessions', {
      projectId: project.id,
      agentRevisionId: agent.revisionId,
    }),
  );
  const agentTarget = {
    channel: agentPeer.channel,
    chatId: agentPeer.chatId,
    bindingId: agentPeer.id,
    expectedRevision: null,
    target: { kind: 'session', sessionId: agentSession.id } as const,
  };
  await assert.rejects(client.setChannelSession({ ...agentTarget, executionMode: 'automatic' }), {
    code: 'AGENT_MODE_DENIED',
  });
  if (process.platform === 'linux')
    await assert.rejects(client.setChannelSession({ ...agentTarget, executionMode: 'native' }), {
      code: 'AGENT_MODE_DENIED',
    });
  const readonlyAgent = await client.setChannelSession({
    ...agentTarget,
    executionMode: 'readonly',
  });
  const restricted = await finished(
    (await client.startSessionMessage(readonlyAgent, 'Read files.')).runId,
  );
  assert.deepEqual(restricted.agent?.capabilities, ['read']);
  assert.equal(presentedMcpTools(), 0);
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
    executionMode: 'edit',
    sessionId: projectChannel.atelierSessionId,
    running: 0,
    queued: 0,
    approvals: 0,
    activeRuns: [],
  });
  const synthetic = {
    ...app.store.get('runs', standalone.runId),
    runScope: { kind: 'workspace', projectId: project.id, worktreeId: null },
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
  const groupCommand = await command(
    '/projects',
    { kind: 'project', projectId: project.id },
    false,
  );
  assert.ok(groupCommand.kind === 'command' && !groupCommand.buttons);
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
  const integrationRoute = await change({
    kind: 'session',
    sessionId: projectChannel.atelierSessionId,
  });
  const gateFor = () => {
    const emitter = new EventEmitter();
    return { promise: once(emitter, 'ready'), resolve: () => emitter.emit('ready') };
  };
  const started = gateFor();
  const unblock = gateFor();
  interceptModel = async () => {
    started.resolve();
    await unblock.promise;
  };
  const desktopRun = await client.requestJson<{ run: { id: string } }>(
    'POST',
    `/api/sessions/${integrationRoute.atelierSessionId}/messages`,
    { text: 'Desktop run blocks the queue.', idempotencyKey: randomUUID(), mode: 'readonly' },
  );
  await started.promise;
  const envelope = {
    updateId: 10001,
    chatId: one.chatId,
    senderId: one.chatId,
    sourceMessageId: '10001',
    privateChat: true,
    text: 'Follow up from Telegram.',
  };
  try {
    assert.equal((await client.admitTelegram(telegram, envelope)).paired, true);
    const queued = app.store.repos.telegram.find(telegram.botId, envelope.updateId);
    assert.ok(queued?.queueId);
    assert.equal(queued.state, 'queued');
    await client.admitTelegram(telegram, envelope);
    await assert.rejects(client.admitTelegram(telegram, { ...envelope, text: 'Conflict' }), {
      code: 'TELEGRAM_UPDATE_CONFLICT',
    });
    assert.equal(
      app.store.repos.messageQueue.listBySession(integrationRoute.atelierSessionId).length,
      1,
    );
    const firstOffers = await client.nextTelegramDelivery(telegram);
    const ack = firstOffers.find(({ id }) => id === queued.id);
    assert.ok(ack && ack.part === 0);
    const { id, part } = ack;
    assert.equal(await client.claimTelegramDelivery({ ...telegram, id, part }), true);
    await client.finishTelegramDelivery({
      ...telegram,
      id,
      part,
      outcome: 'unknown',
    });
    assert.equal(app.store.repos.telegram.findById(id)?.acknowledgementUnknown, true);
    assert.equal(
      (await client.getChannelActivity(one.channel, one.chatId, one.id)).deliveryUncertain,
      1,
    );
    unblock.resolve();
    await finished(desktopRun.run.id);
    let runId: string | null | undefined;
    for (let attempt = 0; attempt < 100 && !runId; attempt++) {
      runId = app.store.repos.telegram.find(telegram.botId, envelope.updateId)?.runId;
      if (!runId) await delay(50);
    }
    assert.ok(runId);
    await finished(runId);
    const stoppableStarted = gateFor();
    const stoppableUnblock = gateFor();
    interceptModel = async () => {
      stoppableStarted.resolve();
      await stoppableUnblock.promise;
    };
    const stoppableDesktopRun = await client.requestJson<{ run: { id: string } }>(
      'POST',
      `/api/sessions/${integrationRoute.atelierSessionId}/messages`,
      {
        text: 'Desktop run stopped from Telegram.',
        idempotencyKey: randomUUID(),
        mode: 'readonly',
      },
    );
    await stoppableStarted.promise;
    try {
      assert.equal(
        await client.stopTelegram(telegram, {
          channel: one.channel,
          chatId: one.chatId,
          bindingId: one.id,
        }),
        true,
      );
      await finished(stoppableDesktopRun.run.id, 'stopped');
    } finally {
      stoppableUnblock.resolve();
    }
    const terminalOffers = await client.nextTelegramDelivery(telegram);
    const final = terminalOffers.find((item) => item.id === id);
    assert.equal(final?.text, 'Telegram test reply.');
    assert.equal(final?.sourceMessageId, '10001');
    assert.equal(await client.claimTelegramDelivery({ ...telegram, id, part: 1 }), true);
    const nextGeneration = { ...telegram, generation: randomUUID() };
    await client.connectTelegram(nextGeneration);
    assert.equal(
      app.store.repos.telegram.find(telegram.botId, envelope.updateId)?.delivery,
      'unknown',
    );
    assert.equal(
      (await client.nextTelegramDelivery(nextGeneration)).some((item) => item.id === id),
      false,
    );
    await assert.rejects(client.nextTelegramDelivery(telegram), {
      code: 'TELEGRAM_TRANSPORT_CHANGED',
    });
  } finally {
    unblock.resolve();
  }

  const mergedTransport = { ...telegram, generation: randomUUID() };
  await client.connectTelegram(mergedTransport);
  const beforeBatchModelCalls = observed.length;
  for (const [updateId, text] of [
    [20001, 'Check the report.'],
    [20002, 'Only the latest three.'],
    [20003, 'Do not edit.'],
  ] as const)
    await client.admitTelegram(mergedTransport, {
      ...envelope,
      updateId,
      sourceMessageId: String(updateId),
      text,
      batchable: true,
    });
  let mergedRunId: string | null | undefined;
  for (let attempt = 0; attempt < 100 && !mergedRunId; attempt++) {
    mergedRunId = app.store.repos.telegram.find(telegram.botId, 20001)?.runId;
    if (!mergedRunId) await delay(50);
  }
  assert.ok(mergedRunId);
  const merged = await finished(mergedRunId);
  assert.equal(merged.prompt, 'Check the report.\n\nOnly the latest three.\n\nDo not edit.');
  assert.equal(observed.length, beforeBatchModelCalls + 1);
  for (const updateId of [20001, 20002, 20003])
    assert.equal(app.store.repos.telegram.find(telegram.botId, updateId)?.runId, mergedRunId);
  const batchAudit = app.store
    .runHistory(mergedRunId)
    .events.find(({ type }) => type === 'telegram.text_batch');
  assert.deepEqual(
    batchAudit?.payload.sources,
    [20001, 20002, 20003].map((updateId) => ({
      updateId,
      sourceMessageId: String(updateId),
    })),
  );
  assert.deepEqual(
    (await client.nextTelegramDelivery(mergedTransport))
      .filter(({ part }) => part === 0)
      .map(({ sourceMessageId }) => sourceMessageId),
    ['20001'],
  );

  app.store.update('sessions', projectChannel.atelierSessionId, { agentRevisionId: randomUUID() });
  await assert.rejects(resolve(one, true), /智能体或独立工作树/);
  app.store.update('sessions', projectChannel.atelierSessionId, { status: 'archived' });
  await assert.rejects(resolve(), /关联会话已归档或删除/);

  const legacy = await bind('300');
  app.store.channels.upsertSession({
    targetKind: 'project',
    channel: legacy.channel,
    chatId: legacy.chatId,
    atelierSessionId: session.id,
    projectId: project.id,
    workspacePath: workspace,
    updatedAt: new Date().toISOString(),
    routeRevision: '',
    assistantSessionId: null,
    executionMode: 'edit',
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
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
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
    targetKind: 'project',
    channel: 'telegram',
    chatId: '99',
    atelierSessionId: 'before',
    projectId: 'project',
    workspacePath: '/tmp/project',
    updatedAt: new Date().toISOString(),
    routeRevision: '',
    assistantSessionId: null,
    executionMode: 'edit',
  });
  first.close();
  const database = new DatabaseSync(join(directory, 'atelier.sqlite'));
  removeTranscriptSchema(database);
  database.exec(`
    DROP TABLE telegram_updates; DROP TABLE side_chats;
    ALTER TABLE channel_sessions DROP COLUMN target_kind;
    ALTER TABLE channel_sessions DROP COLUMN execution_mode;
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
    assert.equal(route.targetKind, 'project');
    assert.equal(route.routeRevision, '');
    assert.equal(route.assistantSessionId, null);
    assert.equal(route.executionMode, 'edit');
  } finally {
    upgraded.close();
  }
});

test('v17 route upgrade keeps controlled projects and readonly agent scopes', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-channel-mode-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const old = new Store(directory);
  const now = new Date().toISOString();
  for (const [id, withAgent] of [
    ['controlled', false],
    ['readonly-agent', true],
  ] as const) {
    old.put('sessions', {
      id,
      title: id,
      projectId: 'project',
      status: 'active',
      sdkSessionId: null,
      createdAt: now,
      updatedAt: now,
      draft: withAgent
        ? emptyDraft()
        : { ...emptyDraft(), mode: 'edit', executionPreference: 'native-v1' },
      ...(withAgent ? { agentRevisionId: randomUUID() } : {}),
    });
    old.channels.upsertSession({
      targetKind: 'project',
      channel: 'telegram',
      chatId: id,
      atelierSessionId: id,
      projectId: 'project',
      workspacePath: '/tmp/project',
      updatedAt: now,
      routeRevision: id,
      assistantSessionId: null,
      executionMode: 'edit',
    });
  }
  old.close();
  const database = new DatabaseSync(join(directory, 'atelier.sqlite'));
  removeTranscriptSchema(database);
  database.exec(
    'DROP TABLE telegram_updates; DROP TABLE side_chats; ALTER TABLE channel_sessions DROP COLUMN target_kind; ALTER TABLE channel_sessions DROP COLUMN execution_mode; PRAGMA user_version = 17;',
  );
  database.close();
  const upgraded = new Store(directory);
  try {
    assert.equal(upgraded.channels.getSession('telegram', 'controlled')?.executionMode, 'edit');
    assert.equal(
      upgraded.channels.getSession('telegram', 'readonly-agent')?.executionMode,
      'readonly',
    );
    assert.equal(
      upgraded.channels.getSession('telegram', 'readonly-agent')?.routeRevision,
      'readonly-agent',
    );
  } finally {
    upgraded.close();
  }
});
