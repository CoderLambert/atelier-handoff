/**
 * @file 验证桌面命令路由与方案批准事务。
 * @implementation 以临时 SQLite 和替身运行器验证模式版本、修订决定、作用域、超时和重启恢复。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { channelAssistantProjectId } from '../../shared/channels/channels.js';
import { desktopPairingHeader } from '../../shared/desktop/host.js';
import {
  parseSessionCommand,
  planRevisionDetailSchema,
  sessionPlanModeSchema,
} from '../../shared/sessions/session-commands.js';
import { emptyDraft, now, type Run } from '../../shared/types.js';
import { createApp } from '../../server/app.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import {
  activateLivePlan,
  awaitLivePlanReview,
  decideLivePlan,
  endLivePlan,
  livePlanReviewTimeoutMs,
  livePlanTitle,
} from '../../server/modules/runs/plan/live-review.js';
import { Store } from '../../server/store.js';

const runReceipt = z.object({ run: z.object({ id: z.uuid() }) });
const modeReceipt = z.object({ planMode: sessionPlanModeSchema.nullable() });

test('recognizes only exact known top-level commands', () => {
  assert.equal(parseSessionCommand(' /btw what came back? '), null);
  assert.deepEqual(parseSessionCommand('/plan'), { name: 'plan', argument: '' });
  assert.deepEqual(parseSessionCommand('/compact keep key facts'), {
    name: 'compact',
    argument: 'keep key facts',
  });
  for (const text of ['/plan.md', '/btw-unrelated', 'please /btw', '> /btw', '```\n/plan'])
    assert.equal(parseSessionCommand(text), null);
});

test(
  'paired desktop starts a read-only plan and approves exactly one controlled run',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-plan-route-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = join(root, 'project');
    await mkdir(directory);
    const desktopPairing = randomUUID();
    const started: string[] = [];
    const app = await createApp({
      root: process.cwd(),
      data: join(root, 'data'),
      desktopPairing,
      runnerFactory: (store) => ({
        start(run) {
          started.push(run.id);
          store.update('runs', run.id, {
            status: 'completed',
            endedAt: now(),
            ...(run.purpose === 'plan-proposal'
              ? {
                  livePlan: undefined,
                  proposal: {
                    state: 'review',
                    revision: randomUUID(),
                    text: 'Verify the input, then update the fixture.',
                  },
                }
              : {}),
          });
        },
        stop() {},
        async shutdown() {},
      }),
    });
    t.after(() => app.close());
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const desktop = { [desktopPairingHeader]: desktopPairing };
    const bootstrap = await fetch(`${origin}/api/bootstrap`, { headers: desktop });
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await bootstrap.json());
    const headers = {
      ...desktop,
      'X-Atelier-Token': csrfToken,
      'Content-Type': 'application/json',
    };
    const project = app.store.put('projects', {
      id: randomUUID(),
      name: 'Fixture',
      path: directory,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = app.store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'Fixture session',
      status: 'active',
      sdkSessionId: null,
      createdAt: now(),
      updatedAt: now(),
      draft: { ...emptyDraft(), text: 'unsent draft' },
    });
    app.store.projectSessionRefs.attach(project.id, session.id, session.createdAt);
    const path = `/api/sessions/${session.id}`;
    const post = (suffix: string, data: unknown, paired = true) =>
      fetch(`${origin}${path}/${suffix}`, {
        method: 'POST',
        headers: paired
          ? headers
          : { 'X-Atelier-Token': csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    const planBody = { text: 'Plan the change', idempotencyKey: randomUUID() };
    assert.equal((await post('commands/plan', planBody, false)).status, 403);
    assert.equal((await post('messages', { ...planBody, purpose: 'plan-proposal' })).status, 400);
    const planning = await post('commands/plan', planBody);
    assert.equal(planning.status, 202);
    const receipt = z.object({ run: z.object({ id: z.uuid() }) });
    const {
      run: { id },
    } = receipt.parse(await planning.json());
    const proposal = app.store.get('runs', id);
    assert.equal(proposal.mode, 'readonly');
    assert.equal(proposal.purpose, 'plan-proposal');
    assert.equal(app.store.get('sessions', session.id).draft.text, 'unsent draft');
    assert.ok(proposal.proposal);
    const endpoint = `commands/plan/${id}`;
    const approved = { action: 'approve', revision: proposal.proposal.revision };
    assert.equal((await post(endpoint, { ...approved, revision: randomUUID() })).status, 409);
    const replies = await Promise.all([post(endpoint, approved), post(endpoint, approved)]);
    const accepted = [];
    for (const reply of replies) {
      assert.equal(reply.status, 202);
      accepted.push(receipt.parse(await reply.json()).run.id);
    }
    assert.deepEqual(accepted, [accepted[0], accepted[0]]);
    const executionId = accepted[0];
    assert.ok(executionId);
    const execution = app.store.get('runs', executionId);
    assert.equal(execution.mode, 'edit');
    assert.equal(execution.approvalMode, undefined);
    assert.match(execution.prompt, /Verify the input/);
    assert.equal(app.store.get('runs', id).proposal?.state, 'approved');
    assert.deepEqual(started, [id, executionId]);
  },
);

async function liveFixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-live-plan-route-'));
  const directory = join(root, 'project');
  const data = join(root, 'data');
  await mkdir(directory);
  const desktopPairing = randomUUID();
  const started: string[] = [];
  const app = await createApp({
    root: process.cwd(),
    data,
    desktopPairing,
    runnerFactory: (store) => ({
      start(run) {
        started.push(run.id);
        store.update('runs', run.id, { status: 'running', startedAt: now() });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  t.after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const desktop = { [desktopPairingHeader]: desktopPairing };
  const bootstrap = await fetch(`${origin}/api/bootstrap`, { headers: desktop });
  const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await bootstrap.json());
  const headers = { ...desktop, 'X-Atelier-Token': csrfToken, 'Content-Type': 'application/json' };
  const project = app.store.put('projects', {
    id: randomUUID(),
    name: 'Fixture',
    path: directory,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = app.store.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Fixture session',
    status: 'active',
    sdkSessionId: null,
    createdAt: now(),
    updatedAt: now(),
    draft: emptyDraft(),
  });
  app.store.projectSessionRefs.attach(project.id, session.id, session.createdAt);
  const route = (suffix: string, sessionId = session.id) =>
    `${origin}/api/sessions/${sessionId}/${suffix}`;
  const post = (suffix: string, input: unknown, sessionId?: string) =>
    fetch(route(suffix, sessionId), {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
  const get = (suffix: string, sessionId?: string) => fetch(route(suffix, sessionId), { headers });
  const finish = (id: string) => {
    endLivePlan(app.store, app.store.get('runs', id));
    app.store.update('runs', id, { status: 'completed', endedAt: now() });
    app.store.event(id, session.id, 'run.finished', { status: 'completed' });
  };
  return { ...app, session, data, directory, post, get, finish, started };
}

test(
  'ordinary edit send honors Plan; concurrent decisions rotate revisions and approve the same Run',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { store, session, post, get, finish, started, directory } = await liveFixture(t);
    const draft = {
      ...emptyDraft(),
      text: 'Plan safely',
      mode: 'edit' as const,
      executionPreference: 'native-v1' as const,
    };
    store.update('sessions', session.id, { draft });
    const eventTypes: string[] = [];
    store.events.on('event', (event) => {
      if (event.runId === `session-${session.id}`) eventTypes.push(event.type);
    });
    const mode = await post('commands/plan/mode', { mode: 'on', expectedVersion: null });
    assert.equal(mode.status, 200);
    const { planMode } = modeReceipt.parse(await mode.json());
    assert.equal(planMode?.mode, 'on');
    assert.equal(
      (await post('commands/plan/mode', { mode: 'off', expectedVersion: null })).status,
      409,
    );
    const input = {
      text: draft.text,
      mode: draft.mode,
      executionPreference: draft.executionPreference,
      idempotencyKey: randomUUID(),
    };
    assert.equal((await post('messages', { ...input, approvalMode: 'automatic' })).status, 400);
    assert.deepEqual(store.get('sessions', session.id).draft, draft);
    const accepted = await post('messages', input);
    assert.equal(accepted.status, 202);
    const {
      run: { id },
    } = runReceipt.parse(await accepted.json());
    const run = store.get('runs', id);
    assert.equal(run.purpose, 'plan-proposal');
    assert.equal(run.mode, 'readonly');
    assert.equal(run.executor, 'project-v1');
    assert.equal(store.get('sessions', session.id).draft.mode, 'edit');
    assert.equal(store.get('sessions', session.id).draft.executionPreference, 'native-v1');
    assert.equal(
      (await post('commands/plan/mode', { mode: 'off', expectedVersion: planMode?.version }))
        .status,
      409,
    );
    const abort = new AbortController();
    t.after(() => abort.abort());
    const firstText = '```md\n# example\n```\n\n# First title\n\nText.\n';
    assert.equal(livePlanTitle(firstText), 'First title');
    const wait = awaitLivePlanReview(
      store,
      run,
      {
        title: 'First title',
        text: firstText,
        sdkSessionId: 'sdk-session',
        toolUseId: 'first-tool',
      },
      abort.signal,
    );
    const first = store.get('runs', id).livePlan?.revisions.at(-1);
    assert.ok(first);
    const endpoint = `commands/plan/${id}`;
    const preview = `${endpoint}/revisions/${first.revision}`;
    const body = await get(preview);
    assert.equal(body.headers.get('Cache-Control'), 'no-store');
    assert.equal(planRevisionDetailSchema.parse(await body.json()).text, firstText);
    const other = store.put('sessions', { ...session, id: randomUUID() });
    assert.equal((await get(preview, other.id)).status, 404);
    const snapshot = await get('');
    assert.equal(JSON.stringify(await snapshot.json()).includes(firstText), false);
    const revise = { action: 'revise', revision: first.revision, feedback: 'Keep the first test.' };
    assert.equal((await post(endpoint, { ...revise, feedback: 'x'.repeat(4001) })).status, 400);
    for (const reply of await Promise.all([post(endpoint, revise), post(endpoint, revise)]))
      assert.equal(reply.status, 200);
    assert.deepEqual(await wait, {
      revision: first.revision,
      action: 'revise',
      feedback: revise.feedback,
    });
    const secondWait = awaitLivePlanReview(
      store,
      run,
      {
        title: 'Second title',
        text: '# Second title\n\nMore detail.',
        sdkSessionId: 'sdk-session',
        toolUseId: 'second-tool',
      },
      abort.signal,
    );
    const second = store.get('runs', id).livePlan?.revisions.at(-1);
    assert.ok(second);
    assert.notEqual(second.revision, first.revision);
    assert.equal((await post(endpoint, revise)).status, 409);
    const historical = planRevisionDetailSchema.parse(await (await get(preview)).json());
    assert.deepEqual(
      [historical.state, historical.text, historical.feedback],
      ['revised', firstText, revise.feedback],
    );
    const approve = { action: 'approve', revision: second.revision };
    const dismiss = { action: 'dismiss', revision: second.revision };
    assert.equal((await post(endpoint, approve, other.id)).status, 404);
    const project = store.get('projects', session.projectId!);
    store.update('projects', session.projectId!, { path: `${directory}-changed` });
    assert.equal((await post(endpoint, approve)).status, 409);
    store.update('projects', session.projectId!, { path: project.path });
    const replies = await Promise.all([post(endpoint, approve), post(endpoint, approve)]);
    assert.deepEqual(
      replies.map((reply) => reply.status),
      [200, 200],
    );
    assert.equal((await post(endpoint, dismiss)).status, 409);
    assert.equal((await secondWait).action, 'approve');
    assert.equal(store.get('runs', id).mode, 'readonly');
    assert.equal(store.get('runs', id).livePlan?.revisions.at(-1)?.state, 'approving');
    assert.throws(
      () =>
        activateLivePlan(store, run, {
          revision: second.revision,
          sdkSessionId: 'other-sdk',
          toolUseId: 'second-tool',
          workspace: directory,
        }),
      { code: 'PLAN_STALE' },
    );
    activateLivePlan(store, run, {
      revision: second.revision,
      sdkSessionId: 'sdk-session',
      toolUseId: 'second-tool',
      workspace: directory,
    });
    assert.equal(store.get('runs', id).mode, 'edit');
    assert.equal(store.get('runs', id).livePlan?.phase, 'editing');
    assert.equal(store.get('sessions', session.id).planMode?.mode, 'off');
    finish(id);
    assert.equal((await post(endpoint, approve)).status, 200);
    assert.equal(runReceipt.parse(await (await post('messages', input)).json()).run.id, id);
    assert.deepEqual(started, [id]);
    assert.ok(eventTypes.includes('session.plan_changed'));
  },
);

test(
  'pending Plan does not mutate ordinary queue; startup recovery never replays an unfulfilled approval',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { store, session, data, post, get, finish, started } = await liveFixture(t);
    const ordinary = await post('messages', {
      text: 'ordinary task',
      mode: 'edit',
      idempotencyKey: randomUUID(),
    });
    const {
      run: { id: ordinaryId },
    } = runReceipt.parse(await ordinary.json());
    const queued = await post('messages', {
      text: 'old queued task',
      mode: 'edit',
      idempotencyKey: randomUUID(),
    });
    assert.equal(queued.status, 202);
    assert.ok(
      z.object({ queuedMessage: z.object({ id: z.uuid() }) }).parse(await queued.json())
        .queuedMessage.id,
    );
    const mode = await post('commands/plan/mode', { mode: 'on', expectedVersion: null });
    const { planMode } = modeReceipt.parse(await mode.json());
    assert.deepEqual([planMode?.mode, planMode?.pending], ['off', 'on']);
    const input = { text: 'future plan', mode: 'edit', idempotencyKey: randomUUID() };
    assert.equal((await post('messages', input)).status, 409);
    assert.equal(store.get('runs', ordinaryId).mode, 'edit');
    assert.equal(store.get('runs', ordinaryId).livePlan, undefined);
    const dispatched = new Promise<string>((resolve) => {
      store.events.on('event', (event) => {
        if (event.type === 'run.created' && event.runId !== ordinaryId) resolve(event.runId);
      });
    });
    finish(ordinaryId);
    const queuedId = await dispatched;
    assert.equal(store.get('runs', queuedId).prompt, 'old queued task');
    assert.equal(store.get('runs', queuedId).mode, 'edit');
    assert.equal(store.get('runs', queuedId).livePlan, undefined);
    assert.equal(store.get('sessions', session.id).planMode?.pending, 'on');
    finish(queuedId);
    const planning = await post('messages', input);
    const {
      run: { id },
    } = runReceipt.parse(await planning.json());
    const run = store.get('runs', id);
    const controller = new AbortController();
    t.after(() => controller.abort());
    const text = '# Before crash\n\nPersist this text.';
    const wait = awaitLivePlanReview(
      store,
      run,
      { title: 'Before crash', text, sdkSessionId: 'sdk-a', toolUseId: 'tool-a' },
      controller.signal,
    );
    const revision = store.get('runs', id).livePlan?.revisions.at(-1)?.revision;
    assert.ok(revision);
    const decision = { action: 'approve' as const, revision };
    const endpoint = `commands/plan/${id}`;
    assert.equal((await post(endpoint, decision)).status, 200);
    assert.equal((await wait).action, 'approve');
    const restarted = new Store(data);
    try {
      restarted.recover();
      const after = restarted.get('runs', id);
      assert.deepEqual(
        [after.status, after.mode, after.livePlan?.phase],
        ['interrupted', 'readonly', 'ended'],
      );
      assert.equal(after.livePlan?.revisions.at(-1)?.state, 'interrupted');
      assert.equal(restarted.get('sessions', session.id).planMode?.mode, 'on');
      assert.throws(() => decideLivePlan(restarted, session.id, id, decision), {
        code: 'PLAN_STALE',
      });
      assert.equal(
        planRevisionDetailSchema.parse(
          await (await get(`${endpoint}/revisions/${revision}`)).json(),
        ).text,
        text,
      );
      assert.deepEqual(started, [ordinaryId, queuedId, id]);
    } finally {
      restarted.close();
    }
  },
);

test(
  'mode is unavailable in archived, channel, scheduled and side sessions; dismissal, cancellation and timeout retain Plan',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { store, session, post, finish } = await liveFixture(t);
    const mode = { mode: 'on', expectedVersion: null };
    const archived = store.put('sessions', { ...session, id: randomUUID(), status: 'archived' });
    const scheduled = store.put('sessions', { ...session, id: randomUUID(), origin: 'schedule' });
    const channel = store.put('sessions', {
      ...session,
      id: randomUUID(),
      projectId: channelAssistantProjectId,
    });
    const side = store.put('sessions', { ...session, id: randomUUID() });
    store.sideChats.insert({
      sessionId: side.id,
      parentSessionId: session.id,
      projectId: side.projectId!,
      mode: 'discussion',
      contextState: 'none',
      createdAt: now(),
      anchorMessageId: null,
      promoted: false,
      requestedAnchorMessageId: null,
      empty: true,
      routeKey: null,
      seed: { version: 1, history: [], toolReceipts: [] },
    });
    assert.equal((await post('commands/plan/mode', mode, side.id)).status, 404);
    store.sideChats.promote(side.id);
    for (const id of [archived.id, scheduled.id, channel.id, side.id]) {
      assert.equal((await post('commands/plan/mode', mode, id)).status, 403);
      assert.equal(
        (await post('commands/plan', { text: 'Plan this', idempotencyKey: randomUUID() }, id))
          .status,
        403,
      );
    }
    const start = async () => {
      const response = await post('messages', { text: 'Plan this', idempotencyKey: randomUUID() });
      assert.equal(response.status, 202);
      return store.get('runs', runReceipt.parse(await response.json()).run.id);
    };
    assert.equal((await post('commands/plan/mode', mode)).status, 200);
    const controller = new AbortController();
    t.after(() => controller.abort());
    const proposed = {
      title: 'Only plan',
      text: '# Only plan\n\nNo edits.',
      sdkSessionId: 'sdk-a',
      toolUseId: 'tool-a',
    };
    const first = await start();
    const firstWait = awaitLivePlanReview(store, first, proposed, controller.signal);
    const firstRevision = store.get('runs', first.id).livePlan?.revisions.at(-1)?.revision;
    assert.ok(firstRevision);
    const firstEndpoint = `commands/plan/${first.id}`;
    assert.equal(
      (await post(firstEndpoint, { action: 'dismiss', revision: firstRevision })).status,
      200,
    );
    assert.equal((await firstWait).action, 'dismiss');
    finish(first.id);
    assert.equal(store.get('runs', first.id).livePlan?.revisions.at(-1)?.state, 'dismissed');
    const second = await start();
    const secondWait = awaitLivePlanReview(store, second, proposed, controller.signal);
    controller.abort();
    assert.equal((await secondWait).action, 'interrupted');
    finish(second.id);
    const third = await start();
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const expired = awaitLivePlanReview(store, third, proposed, new AbortController().signal);
    t.mock.timers.tick(livePlanReviewTimeoutMs);
    assert.equal((await expired).action, 'expired');
    t.mock.timers.reset();
    assert.equal(store.get('runs', third.id).livePlan?.revisions.at(-1)?.state, 'expired');
    assert.equal(store.get('sessions', session.id).planMode?.mode, 'on');
  },
);

test(
  'real SDK enforces explicit 200K compact window on ark-code-latest, executes /compact, and preserves partial usage on stop',
  { skip: process.platform !== 'linux', timeout: 45_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-compact-sdk-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = join(root, 'project');
    await mkdir(directory);
    let requestCount = 0;
    const sentPayloads: string[] = [];
    let holdToolResolve: (() => void) | undefined;
    let holdToolStarted = new Promise<void>((resolve) => {
      holdToolResolve = resolve;
    });
    const resetHoldTool = () => {
      holdToolStarted = new Promise<void>((resolve) => {
        holdToolResolve = resolve;
      });
    };
    const gateway = createServer(async (req, res) => {
      if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        model?: string;
        messages?: unknown[];
      };
      const model = body.model ?? 'ark-code-latest';
      requestCount++;
      const all = JSON.stringify(body.messages ?? []);
      sentPayloads.push(all);
      if (requestCount === 1) {
        sendModelReply(res, model, 'Initial answer.');
        return;
      }
      if (all.includes('STOP_ME_AFTER_TOOL')) {
        sendModelReply(res, model, [
          { name: 'Bash', id: `toolu_wait_${requestCount}`, input: { command: 'sleep 20' } },
        ]);
        holdToolResolve?.();
        return;
      }
      sendModelReply(res, model, 'Compacted summary of earlier turns.');
    });
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    const gwAddress = gateway.address();
    assert.ok(gwAddress && typeof gwAddress !== 'string');
    const previousToken = process.env.ATELIER_GATEWAY_TOKEN;
    process.env.ATELIER_GATEWAY_TOKEN = 'synthetic-compact-token';
    t.after(() => {
      gateway.closeAllConnections();
      gateway.close();
      if (previousToken === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = previousToken;
    });

    const desktopPairing = randomUUID();
    const app = await createApp({
      root: process.cwd(),
      data: join(root, 'data'),
      nativeExecution: true,
      desktopPairing,
    });
    app.store.setConfig({
      ...app.store.config(),
      gateway: `http://127.0.0.1:${gwAddress.port}`,
      model: 'ark-code-latest',
      managedGateway: false,
    });
    t.after(() => app.close());
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const addr = app.server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = `http://127.0.0.1:${addr.port}`;
    const desktop = { [desktopPairingHeader]: desktopPairing };
    const csrfRes = await fetch(base + '/api/bootstrap', { headers: desktop });
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await csrfRes.json());
    const headers = {
      ...desktop,
      'content-type': 'application/json',
      'X-Atelier-Token': csrfToken,
    };

    const project = app.store.put('projects', {
      id: randomUUID(),
      name: 'CompactFixture',
      path: directory,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = app.store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'CompactFixture',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    app.store.projectSessionRefs.attach(project.id, session.id, session.createdAt);

    // 1. Fresh session without SDK context rejects /compact with 409
    const earlyCompact = await fetch(`${base}/api/sessions/${session.id}/commands/compact`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(earlyCompact.status, 409);

    // 2. First normal native-v1 run on ark-code-latest gets explicit 200K window (not 1M)
    const firstRes = await fetch(`${base}/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: 'Hello fixture',
        mode: 'edit',
        executionPreference: 'native-v1',
        model: 'ark-code-latest',
        idempotencyKey: randomUUID(),
      }),
    });
    const firstBody = await firstRes.text();
    assert.equal(firstRes.status, 202, firstBody);
    const { run: firstRun } = runReceipt.parse(JSON.parse(firstBody));
    const waitRun = async (runId: string) => {
      for (let i = 0; i < 120; i++) {
        const res = await fetch(`${base}/api/runs/${runId}`, { headers: desktop });
        const detail = (await res.json()) as {
          run?: Run;
          events?: { type: string; payload: Record<string, unknown> }[];
        };
        if (detail.run?.endedAt) return { run: detail.run, events: detail.events ?? [] };
        await delay(100);
      }
      throw new Error(
        `Timed out waiting for run ${runId}: ${JSON.stringify(app.store.get('runs', runId))}`,
      );
    };
    const firstDetail = await waitRun(firstRun.id);
    assert.equal(firstDetail.run.status, 'completed');
    assert.equal(firstDetail.run.contextUsage?.windowTokens, 200_000);

    // 3. /compact executes natively on the resumed SDK session and records sdk.compacted
    const compactRes = await fetch(`${base}/api/sessions/${session.id}/commands/compact`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ focus: 'keep key facts' }),
    });
    assert.equal(compactRes.status, 202);
    const { run: compactRun } = runReceipt.parse(await compactRes.json());
    const compactDetail = await waitRun(compactRun.id);
    assert.equal(compactDetail.run.status, 'completed');
    assert.ok(
      compactDetail.events.some((event) => event.type === 'sdk.compacted'),
      'manual /compact emits sdk.compacted event',
    );
    assert.equal(compactDetail.run.contextUsage?.windowTokens, 200_000);

    // 4. Stopping a run mid-flight after 1 assistant turn preserves partial usage & turn count
    const preStopSdkSessionId = app.store.get('sessions', session.id).sdkSessionId;
    const stopRes = await fetch(`${base}/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: 'STOP_ME_AFTER_TOOL',
        mode: 'edit',
        executionPreference: 'native-v1',
        model: 'ark-code-latest',
        idempotencyKey: randomUUID(),
      }),
    });
    assert.equal(stopRes.status, 202);
    const { run: stopRun } = runReceipt.parse(await stopRes.json());
    await holdToolStarted;
    await delay(200);
    await fetch(`${base}/api/runs/${stopRun.id}/stop`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const stopDetail = await waitRun(stopRun.id);
    assert.equal(stopDetail.run.status, 'stopped');
    assert.ok(stopDetail.run.usage, 'stopped run retains partial token usage');
    assert.equal(stopDetail.run.usage?.complete, false);
    assert.ok((stopDetail.run.usage?.outputTokens ?? 0) > 0);
    const partial = stopDetail.events.find((event) => event.type === 'sdk.partial_summary');
    assert.equal(partial?.payload.turns, 1);

    // 5. /compact after a stopped run recovers via native SDK forkSession and runs native /compact
    assert.equal(app.store.get('sessions', session.id).sdkConfigKey, undefined);
    const postStopCompactRes = await fetch(`${base}/api/sessions/${session.id}/commands/compact`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ focus: 'keep stopped progress' }),
    });
    assert.equal(postStopCompactRes.status, 202);
    const { run: postStopCompactRun } = runReceipt.parse(await postStopCompactRes.json());
    const postStopCompactDetail = await waitRun(postStopCompactRun.id);
    assert.equal(postStopCompactDetail.run.status, 'completed');
    assert.ok(
      postStopCompactDetail.events.some(
        (event) => event.type === 'sdk.notice' && event.payload.type === 'compact_fork_recovered',
      ),
      'interrupted session /compact forks cleanly from last completed native anchor',
    );
    assert.ok(
      postStopCompactDetail.events.some((event) => event.type === 'sdk.compacted'),
      'post-stop /compact executes native SDK compaction and emits sdk.compacted',
    );
    assert.ok(
      !sentPayloads.some((payload) => payload.includes('<prior_conversation>')),
      'native /compact never injects improvised <prior_conversation> prompt',
    );
    const recoveredSession = app.store.get('sessions', session.id);
    assert.ok(recoveredSession.sdkConfigKey);
    assert.notEqual(recoveredSession.sdkSessionId, preStopSdkSessionId);

    // 6. Session whose very first turn was interrupted (no completed anchor) rejects /compact with 409
    const unfinishedSession = app.store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'UnfinishedFirstTurn',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    app.store.projectSessionRefs.attach(
      project.id,
      unfinishedSession.id,
      unfinishedSession.createdAt,
    );
    resetHoldTool();
    const firstInterruptRes = await fetch(`${base}/api/sessions/${unfinishedSession.id}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: 'STOP_ME_AFTER_TOOL',
        mode: 'edit',
        executionPreference: 'native-v1',
        model: 'ark-code-latest',
        idempotencyKey: randomUUID(),
      }),
    });
    assert.equal(firstInterruptRes.status, 202);
    const { run: firstInterruptRun } = runReceipt.parse(await firstInterruptRes.json());
    await holdToolStarted;
    await delay(200);
    await fetch(`${base}/api/runs/${firstInterruptRun.id}/stop`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const firstInterruptDetail = await waitRun(firstInterruptRun.id);
    assert.equal(firstInterruptDetail.run.status, 'stopped');
    const unavailableCompact = await fetch(
      `${base}/api/sessions/${unfinishedSession.id}/commands/compact`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      },
    );
    assert.equal(unavailableCompact.status, 409);
  },
);
