/**
 * @file 验证桌面命令路由与方案批准事务。
 * @implementation 以临时 SQLite 和替身运行器验证模式版本、修订决定、作用域、超时和重启恢复。
 * @updated 2026-11-30T04:01:45+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { channelAssistantProjectId } from '../shared/channels/channels.js';
import { desktopPairingHeader } from '../shared/desktop/host.js';
import {
  parseSessionCommand,
  planRevisionDetailSchema,
  sessionPlanModeSchema,
} from '../shared/sessions/session-commands.js';
import { emptyDraft, now } from '../shared/types.js';
import { createApp } from '../server/app.js';
import {
  activateLivePlan,
  awaitLivePlanReview,
  decideLivePlan,
  endLivePlan,
  livePlanReviewTimeoutMs,
  livePlanTitle,
} from '../server/modules/runs/plan/live-review.js';
import { Store } from '../server/store.js';

const runReceipt = z.object({ run: z.object({ id: z.uuid() }) });
const modeReceipt = z.object({ planMode: sessionPlanModeSchema.nullable() });

test('recognizes only exact known top-level commands', () => {
  assert.equal(parseSessionCommand(' /btw what came back? '), null);
  assert.deepEqual(parseSessionCommand('/plan'), { name: 'plan', argument: '' });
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
