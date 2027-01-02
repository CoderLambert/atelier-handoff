/**
 * @file 验证真实讨论 SDK、冻结上下文和发送时路由授权。
 * @implementation 本地真实 HTTP/SQLite/SDK，使用隔离工作区和回环 SSE 模型替身。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  emptyDraft,
  type AppConfig,
  type Run,
  type Session,
  type ToolCall,
} from '../../shared/types.js';
import { createApp } from '../../server/app.js';
import { sideChatRouteKey } from '../../server/modules/providers/side-chat-route.js';
import type { Store } from '../../server/store.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const at = '2026-11-29T00:00:00.000Z';
const options = { timeout: 30_000, skip: process.platform !== 'linux' };
const modelRequest = z.record(z.string(), z.unknown());
const accepted = z.object({ run: z.object({ id: z.string() }) });
const enqueued = z.object({ queuedMessage: z.object({ id: z.string() }) });
const failure = z.object({ error: z.object({ code: z.string() }) });

type Request = z.infer<typeof modelRequest>;
async function fixture(t: TestContext, respond: (request: Request, res: ServerResponse) => void) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-side-chat-test-'));
  const projectPath = join(root, 'project');
  const scratch = join(root, 'scratch');
  await Promise.all([mkdir(projectPath), mkdir(scratch)]);
  await writeFile(join(projectPath, 'secret.txt'), 'REAL_FILE_DO_NOT_READ');
  const previousTemp = process.env.TMPDIR;
  process.env.TMPDIR = scratch;
  const requests: Request[] = [];
  const errors: unknown[] = [];
  const loopback = createServer(async (req, res) => {
    try {
      if (req.url === '/health') return void res.writeHead(200).end('{}');
      if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages'))
        return void res.writeHead(404).end();
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = modelRequest.parse(JSON.parse(Buffer.concat(chunks).toString()));
      requests.push(body);
      respond(body, res);
    } catch (error) {
      errors.push(error);
      res.writeHead(400).end();
    }
  });
  await new Promise<void>((resolve) => loopback.listen(0, '127.0.0.1', resolve));
  const address = loopback.address();
  assert.ok(typeof address === 'object' && address);
  const pairing = randomUUID();
  const open = () => createApp({ root, data: join(root, 'state'), desktopPairing: pairing });
  let app = await open();
  t.after(async () => {
    try {
      await app.close();
      loopback.closeAllConnections();
      await new Promise<void>((resolve) => loopback.close(() => resolve()));
      assert.deepEqual(errors, []);
    } finally {
      if (previousTemp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = previousTemp;
      await rm(root, { recursive: true, force: true });
    }
  });
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${address.port}`,
    managedGateway: false,
    model: 'local-fixture-model',
    timeoutMs: 10_000,
    maxTurns: 3,
  };
  const { store } = app;
  store.setConfig(config);
  const headers = { 'x-atelier-desktop-pairing': pairing, 'content-type': 'application/json' };
  async function listen() {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const api = app.server.address();
    assert.ok(typeof api === 'object' && api);
    const origin = `http://127.0.0.1:${api.port}/api`;
    const boot = await fetch(origin + '/bootstrap', { headers });
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await boot.json());
    return { origin, csrfToken };
  }
  let connection = await listen();
  async function restart() {
    await app.close();
    app = await open();
    connection = await listen();
    return app.store;
  }
  function events(after: number) {
    return fetch(connection.origin + '/events', {
      headers: { ...headers, 'last-event-id': String(after) },
      signal: AbortSignal.timeout(5000),
    });
  }
  async function request(path: string, method = 'GET', value?: unknown, expected = 200) {
    const res = await fetch(connection.origin + path, {
      method,
      headers: { ...headers, 'x-atelier-token': connection.csrfToken },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
    });
    const text = await res.text();
    assert.equal(res.status, expected, text);
    return JSON.parse(text) as unknown;
  }
  const projectId = randomUUID();
  store.put('projects', {
    id: projectId,
    path: projectPath,
    name: 'Workspace',
    branch: '',
    available: true,
    createdAt: at,
  });
  const parent = store.put('sessions', {
    id: randomUUID(),
    projectId,
    title: 'Main',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: { ...emptyDraft(), text: 'UNSUBMITTED_DRAFT_DO_NOT_SEND' },
  });
  store.projectSessionRefs.attach(projectId, parent.id, at);
  const list = `/sessions/${parent.id}/side-chats`;
  const create = async (extra: { anchorMessageId?: string; empty?: true } = {}) => {
    const id = randomUUID();
    await request(list, 'POST', { idempotencyKey: id, ...extra }, 201);
    return { id, sidePath: `${list}/${id}`, path: `/sessions/${id}` };
  };
  const send = (path: string, text: string, extra = {}) =>
    request(path + '/messages', 'POST', { text, idempotencyKey: randomUUID(), ...extra }, 202);
  return {
    store,
    config,
    parent,
    request,
    create,
    send,
    requests,
    scratch,
    projectPath,
    restart,
    events,
  };
}

async function until<T>(read: () => T | undefined, label: string) {
  const end = Date.now() + 10_000;
  do {
    const value = read();
    if (value !== undefined) return value;
    await delay(30);
  } while (Date.now() < end);
  throw new Error(`Did not see ${label}`);
}

const done = (store: Store, id: string) =>
  until(() => {
    const run = store.get('runs', id);
    if (run.endedAt) return run;
  }, `terminal run ${id}`);

function putRun(
  store: Store,
  session: Session,
  config: AppConfig,
  id: string,
  status: Run['status'],
) {
  return store.put('runs', {
    id,
    sessionId: session.id,
    projectId: session.projectId,
    status,
    mode: 'readonly',
    prompt: 'RAW_INTERNAL_PROMPT',
    plan: [],
    startedAt: at,
    endedAt: status === 'completed' || status === 'stopped' ? at : null,
    createdAt: at,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    usage: null,
    config,
  });
}

function message(store: Store, run: Run, id: string, role: 'user' | 'assistant', text: string) {
  store.put('messages', { id, sessionId: run.sessionId, runId: run.id, role, text, createdAt: at });
}

function receipt(
  store: Store,
  run: Run,
  id: string,
  name: string,
  status: ToolCall['status'],
  subagentId?: string,
) {
  store.put('tools', {
    id,
    name,
    status,
    subagentId,
    runId: run.id,
    sessionId: run.sessionId,
    inputSummary: 'TOOL_PRIVATE_INPUT',
    output: 'TOOL_PRIVATE_BODY',
    startedAt: at,
    endedAt: status === 'succeeded' ? at : null,
  });
}

test(
  'discussion uses the real tool-free SDK with frozen history, then restores its own prior turn',
  options,
  async (t) => {
    const f = await fixture(t, ({ model }, res) =>
      sendModelReply(res, String(model), 'FIXTURE_DISCUSSION_ANSWER'),
    );
    const fRun = (config: AppConfig, status: Run['status'] = 'completed') =>
      putRun(f.store, f.parent, config, randomUUID(), status);
    const old = fRun({ ...f.config, gateway: 'http://127.0.0.1:65500' });
    message(f.store, old, randomUUID(), 'user', 'FOREIGN_ROUTE_DO_NOT_SEND');
    const current = fRun(f.config);
    const anchorMessageId = randomUUID();
    message(f.store, current, anchorMessageId, 'user', 'VISIBLE_SOURCE');
    receipt(f.store, current, randomUUID(), 'Read', 'succeeded');
    const child = await f.create({ anchorMessageId });
    message(f.store, current, randomUUID(), 'assistant', 'AFTER_ANCHOR_DO_NOT_SEND');
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jk4QAAAAASUVORK5CYII=';
    const uploaded = z.object({ attachment: z.object({ id: z.uuid() }) });
    const { attachment } = uploaded.parse(
      await f.request(
        child.path + '/attachments',
        'POST',
        { name: 'private.png', contentBase64: png },
        201,
      ),
    );
    const blank = await f.create({ empty: true });
    assert.equal(
      failure.parse(
        await f.request(
          blank.path + '/messages',
          'POST',
          {
            text: 'CROSS_THREAD_IMAGE',
            idempotencyKey: randomUUID(),
            attachmentIds: [attachment.id],
          },
          403,
        ),
      ).error.code,
      'CONTEXT_DENIED',
    );
    const started = accepted.parse(
      await f.send(child.path, 'FIRST_SIDE_TURN @secret.txt', { attachmentIds: [attachment.id] }),
    );
    const first = await done(f.store, started.run.id);
    assert.equal(first.status, 'completed', first.error ?? undefined);
    assert.equal(f.store.get('sessions', child.id).sdkSessionId, null);
    const next = accepted.parse(
      await f.send(child.path, 'SECOND_SIDE_TURN', { model: 'second-model' }),
    );
    const second = await done(f.store, next.run.id);
    assert.equal(second.status, 'completed', second.error ?? undefined);
    assert.equal(second.config.model, 'second-model');
    const wire = JSON.stringify(f.requests);
    assert.match(wire, /VISIBLE_SOURCE/u);
    assert.match(wire, /FIRST_SIDE_TURN @secret.txt/u);
    assert.ok(
      JSON.stringify(f.requests[0]).includes(png),
      'only the explicit attachment reached the model',
    );
    assert.ok(
      !JSON.stringify(f.requests.at(-1)).includes(png),
      'prior images are not resent implicitly',
    );
    assert.match(JSON.stringify(f.requests.at(-1)), /FIXTURE_DISCUSSION_ANSWER/u);
    assert.doesNotMatch(
      wire,
      /FOREIGN_ROUTE_DO_NOT_SEND|AFTER_ANCHOR_DO_NOT_SEND|TOOL_PRIVATE|REAL_FILE_DO_NOT_READ|UNSUBMITTED_DRAFT|RAW_INTERNAL_PROMPT/u,
    );
    assert.ok(
      f.requests.every(
        ({ tools }) => tools === undefined || (Array.isArray(tools) && !tools.length),
      ),
    );
    assert.ok(
      f.store.sessionSnapshots
        .readRecovery(child.id)
        .messages.some(({ text }) => text === 'FIXTURE_DISCUSSION_ANSWER'),
    );
    assert.equal(
      (await readdir(f.scratch)).filter((entry) => entry.startsWith('atelier-side-chat-')).length,
      0,
    );
  },
);

test(
  'discussion cancels independently and blocks queued input after its route changes',
  options,
  async (t) => {
    const f = await fixture(t, (_request, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
    });
    const child = await f.create({ empty: true });
    const { run } = accepted.parse(await f.send(child.path, 'WAITING_AT_GATEWAY'));
    await until(() => (f.requests.length ? true : undefined), 'model request');
    const { queuedMessage } = enqueued.parse(await f.send(child.path, 'QUEUED_DO_NOT_SEND'));
    f.store.setConfig({ ...f.config, gateway: 'http://127.0.0.1:65501' });
    await f.request(`/runs/${run.id}/stop`, 'POST', undefined, 200);
    const stopped = await done(f.store, run.id);
    assert.equal(stopped.status, 'stopped', stopped.error ?? undefined);
    const queued = await until(() => {
      const item = f.store.repos.messageQueue.findPending(child.id, queuedMessage.id);
      return item?.error ? item : undefined;
    }, 'queue route rejection');
    assert.match(queued.error ?? '', /路线/u);
    assert.equal(f.requests.length, 1);
    assert.equal(
      failure.parse(
        await f.request(
          child.path + '/messages',
          'POST',
          {
            text: 'NEW_DO_NOT_SEND',
            idempotencyKey: randomUUID(),
          },
          409,
        ),
      ).error.code,
      'SIDE_CHAT_ROUTE_CHANGED',
    );
  },
);

test(
  'restart interrupts an orphaned side run, replays its event and resumes each queued send once',
  options,
  async (t) => {
    const f = await fixture(t, ({ model }, res) =>
      sendModelReply(res, String(model), 'AFTER_RESTART'),
    );
    const child = await f.create({ empty: true });
    const orphan = putRun(
      f.store,
      f.store.get('sessions', child.id),
      f.config,
      randomUUID(),
      'running',
    );
    const routeKey = sideChatRouteKey(f.config);
    assert.ok(routeKey);
    f.store.update('runs', orphan.id, { sideChat: { mode: 'discussion', routeKey } });
    const { queuedMessage } = enqueued.parse(await f.send(child.path, 'PENDING_ON_RESTART'));
    const cursor = f.store.cursor();
    const state = await f.restart();
    assert.equal(state.get('runs', orphan.id).status, 'interrupted');
    assert.equal(state.repos.messageQueue.findPending(child.id, queuedMessage.id)?.paused, 1);
    assert.equal(f.requests.length, 0);

    const stream = await f.events(cursor);
    assert.equal(stream.status, 200);
    const reader = stream.body?.getReader();
    assert.ok(reader);
    const decoder = new TextDecoder();
    let replay = '';
    try {
      while (!replay.includes('run.finished')) {
        const { done, value } = await reader.read();
        assert.ok(!done);
        replay += decoder.decode(value, { stream: true });
      }
      assert.ok(replay.includes(orphan.id) && replay.includes(child.id));
    } finally {
      await reader.cancel();
    }

    await f.request(child.path + '/message-queue/resume', 'POST', {});
    await until(() => {
      const latest = state.repos.runs.latestBySession(child.id);
      return latest && latest.id !== orphan.id && latest.status === 'completed'
        ? latest
        : undefined;
    }, 'resumed side turn');
    assert.equal(state.repos.messageQueue.findPending(child.id, queuedMessage.id), undefined);
    assert.equal(f.requests.length, 1);
    assert.match(JSON.stringify(f.requests[0]), /PENDING_ON_RESTART/u);
  },
);

test('side route keys retain only verified managed route continuity', () => {
  const config = {
    model: 'x',
    gateway: 'http://127.0.0.1:12001',
    managedGateway: true,
    managedGatewayRouteId: 'first',
  };
  const key = sideChatRouteKey(config);
  assert.ok(key);
  assert.equal(sideChatRouteKey({ ...config, gateway: 'http://127.0.0.1:13001' }), key);
  assert.notEqual(sideChatRouteKey({ ...config, managedGatewayRouteId: 'second' }), key);
  assert.equal(sideChatRouteKey({ ...config, managedGatewayRouteId: undefined }), null);
  assert.equal(sideChatRouteKey({ ...config, gateway: 'https://outside.invalid' }), null);
});

test(
  'project execution requires a linked worktree and attaches it to the same child',
  options,
  async (t) => {
    const f = await fixture(t, ({ model }, res) =>
      sendModelReply(res, String(model), 'EXECUTION_FIXTURE_ANSWER'),
    );
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', f.projectPath, ...args], { encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    git('add', '--', 'secret.txt');
    git(
      '-c',
      'user.name=Atelier Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'Initial project',
    );
    const child = await f.create({ empty: true });
    const inputs = () => ({ text: 'EXECUTE_IN_CHILD', idempotencyKey: randomUUID(), mode: 'edit' });
    assert.equal(
      failure.parse(await f.request(child.path + '/messages', 'POST', inputs(), 403)).error.code,
      'SIDE_CHAT_MODE_DENIED',
    );
    await f.request(child.sidePath, 'PATCH', { mode: 'project' });
    assert.equal(
      failure.parse(await f.request(child.path + '/messages', 'POST', inputs(), 409)).error.code,
      'SIDE_CHAT_WORKTREE_REQUIRED',
    );
    const linked = {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'side-chat-fixture',
      base: { kind: 'head' },
      expectedOid: git('rev-parse', 'HEAD'),
    };
    const binding = z.object({ session: z.object({ id: z.string() }) });
    const url = child.sidePath + '/worktree';
    assert.equal(binding.parse(await f.request(url, 'POST', linked, 201)).session.id, child.id);
    assert.equal(binding.parse(await f.request(url, 'POST', linked, 201)).session.id, child.id);
    assert.equal(git('branch', '--show-current'), 'main');
    assert.equal(git('rev-parse', 'HEAD'), linked.expectedOid);
    assert.equal(f.store.gitWorktrees.forSession(f.parent.id), undefined);
    assert.deepEqual(f.store.gitWorktrees.sessions(linked.requestId), [child.id]);
    const { run } = accepted.parse(
      await f.request(child.path + '/messages', 'POST', inputs(), 202),
    );
    const terminal = await done(f.store, run.id);
    assert.equal(terminal.status, 'completed', terminal.error ?? undefined);
    assert.equal(terminal.mode, 'edit');
    assert.equal(terminal.sideChat?.mode, 'project');
    assert.notEqual(terminal.workspacePath, f.projectPath);
    assert.match(JSON.stringify(f.requests.at(-1)), /EXECUTE_IN_CHILD/u);
    assert.ok(f.requests.some(({ tools }) => Array.isArray(tools) && tools.length));
  },
);

for (const promoted of [false, true]) {
  test(
    `${promoted ? 'promoted' : 'project'} side chat stops immediately when the gateway is changed`,
    options,
    async (t) => {
      let originalRequest: ServerResponse | undefined;
      const f = await fixture(t, (_, res) => {
        originalRequest = res;
      });
      const forwarded: string[] = [];
      const other = createServer((req, res) => {
        if (req.url !== '/health') forwarded.push(req.url ?? '');
        res.end('{}');
      });
      await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
      t.after(() => {
        other.closeAllConnections();
        other.close();
      });
      const endpoint = other.address();
      assert.ok(endpoint && typeof endpoint !== 'string');
      const child = await f.create({ empty: true });
      await f.request(child.sidePath, 'PATCH', { mode: 'project' });
      if (promoted) await f.request(child.sidePath + '/promote', 'POST');
      const { run } = accepted.parse(await f.send(child.path, 'ROUTE_REVOKED_DURING_REQUEST'));
      const active = await until(() => originalRequest, 'original model request');
      await f.request('/config', 'PATCH', { gateway: `http://127.0.0.1:${endpoint.port}` });
      await until(() => active.destroyed || undefined, 'revoked original connection closed');
      const ended = await done(f.store, run.id);
      assert.equal(ended.status, 'interrupted');
      assert.match(ended.reason ?? '', /模型路线已变更/u);
      assert.deepEqual(forwarded, []);
      assert.equal(f.requests.length, 1);
      assert.equal(
        failure.parse(
          await f.request(
            child.path + '/messages',
            'POST',
            { text: 'SHOULD_NOT_REACH_REPLACEMENT', idempotencyKey: randomUUID() },
            409,
          ),
        ).error.code,
        'SIDE_CHAT_ROUTE_CHANGED',
      );
      assert.deepEqual(forwarded, []);
    },
  );
}

test('discussion refuses a tool block proposed by the model', options, async (t) => {
  const f = await fixture(t, ({ model }, res) =>
    sendModelReply(res, String(model), [
      { id: 'toolu_side_read', name: 'Read', input: { file_path: '/etc/hostname' } },
    ]),
  );
  const child = await f.create({ empty: true });
  const { run } = accepted.parse(await f.send(child.path, 'DECLINE_TOOL_BLOCK'));
  const ended = await done(f.store, run.id);
  assert.notEqual(ended.status, 'completed');
  assert.equal(f.store.repos.tools.listByRun(run.id).length, 0);
  assert.ok(
    f.requests.every(
      ({ tools }) => tools === undefined || (Array.isArray(tools) && tools.length === 0),
    ),
  );
});
