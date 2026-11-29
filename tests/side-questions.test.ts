/**
 * @file 验证独立旁问的上下文、SDK 隔离与取消。
 * @implementation 使用临时 SQLite 和回环模型，观测真实锁定 SDK 的请求与进程清理，不访问付费模型。
 * @updated 2026-11-29T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { channelAssistantProjectId } from '../shared/channels.js';
import {
  emptyDraft,
  type AppConfig,
  type Run,
  type Session,
  type ToolCall,
} from '../shared/types.js';
import { createGatewayService } from '../server/modules/gateway/service.js';
import { createSideQuestions } from '../server/modules/sessions/side-questions.js';
import { Store } from '../server/store.js';
import { sendModelReply } from './fixtures/subagent-gateway.js';

const at = '2026-11-29T00:00:00.000Z';
const options = { timeout: 20_000, skip: process.platform !== 'linux' };
const signal = new AbortController().signal;

const requestBody = z.record(z.string(), z.unknown());
type Request = { pathname: string; auth: string | undefined; body: z.infer<typeof requestBody> };

async function fixture(t: TestContext, respond: (request: Request, res: ServerResponse) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-side-questions-test-'));
  const state = join(dir, 'state');
  const worktree = join(dir, 'project');
  const scratch = join(dir, 'scratch');
  await Promise.all([mkdir(worktree), mkdir(scratch)]);
  const previousTemp = process.env.TMPDIR;
  process.env.TMPDIR = scratch;
  const store = new Store(state);
  const requests: Request[] = [];
  const errors: unknown[] = [];
  const loopback = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const raw: unknown = JSON.parse(Buffer.concat(chunks).toString());
      const body = requestBody.parse(raw);
      const request = {
        pathname: new URL(req.url ?? '', 'http://127.0.0.1').pathname,
        auth: req.headers.authorization,
        body,
      };
      requests.push(request);
      respond(request, res);
    } catch (error) {
      errors.push(error);
      res.writeHead(400).end();
    }
  });
  loopback.listen(0, '127.0.0.1');
  await once(loopback, 'listening');
  const address = loopback.address();
  assert.ok(address && typeof address === 'object');
  const config: AppConfig = {
    gateway: `http://127.0.0.1:${address.port}`,
    managedGateway: false,
    model: 'side-fixture-default',
    timeoutMs: 10_000,
    maxTurns: 1,
  };
  store.setConfig(config);
  const gateway = createGatewayService({
    settings: { config: () => store.config(), setConfig: (value) => store.setConfig(value) },
    nativeExecution: false,
    magpie: config.gateway,
  });
  let stopping = false;
  const deleting = new Set<string>();
  const side = createSideQuestions({
    store,
    gateway,
    isShuttingDown: () => stopping,
    isSessionDeleting: (id) => deleting.has(id),
  });
  t.after(async () => {
    await side.close();
    await gateway.dispose();
    loopback.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      loopback.close((error) => (error ? reject(error) : resolve())),
    );
    store.close();
    if (previousTemp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previousTemp;
    await rm(dir, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  function addSession(id: string, projectId = 'project', path = worktree) {
    store.put('projects', {
      id: projectId,
      name: projectId,
      path,
      branch: '',
      available: true,
      createdAt: at,
    });
    return store.put('sessions', {
      id,
      projectId,
      title: id,
      status: 'active' as const,
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: { ...emptyDraft(), text: 'UNSUBMITTED_DRAFT', model: 'draft-wrong-model' },
    });
  }
  return {
    side,
    deleting,
    addSession,
    store,
    config,
    requests,
    scratch,
    worktree,
    state,
    gateway,
    stop: () => {
      stopping = true;
    },
  };
}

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
  'side question sends only committed, bounded context through the locked SDK',
  options,
  async (t) => {
    const f = await fixture(t, ({ body }, res) =>
      sendModelReply(res, String(body.model), 'fixture answer'),
    );
    const session = f.addSession('session');
    const completed = putRun(f.store, session, f.config, 'completed', 'completed');
    const stopped = putRun(f.store, session, f.config, 'stopped', 'stopped');
    const active = putRun(
      f.store,
      session,
      { ...f.config, model: 'side-fixture-pinned' },
      'active',
      'awaiting_permission',
    );
    message(f.store, completed, 'done-user', 'user', 'VISIBLE_USER');
    message(
      f.store,
      completed,
      'done-assistant',
      'assistant',
      'VISIBLE_ANSWER password=RAW_CREDENTIAL_VALUE ghp_SyntheticOnlyExampleNotARealToken',
    );
    message(f.store, active, 'active-user', 'user', 'VISIBLE_CURRENT_USER');
    message(f.store, active, 'active-assistant', 'assistant', 'STREAMING_ASSISTANT');
    message(f.store, stopped, 'stopped-assistant', 'assistant', 'INCOMPLETE_STOPPED');
    receipt(f.store, active, 'selected', 'Read', 'succeeded');
    receipt(f.store, active, 'pending-permission', 'Grep', 'awaiting_permission');
    receipt(f.store, completed, 'subagent-tool', 'Glob', 'succeeded', 'agent');
    receipt(f.store, completed, 'unselected', 'Bash', 'succeeded');
    const neighbor = f.addSession('neighbor', 'other-project', join(f.worktree, 'other'));
    message(
      f.store,
      putRun(f.store, neighbor, f.config, 'other-run', 'completed'),
      'other',
      'user',
      'CROSS_PROJECT',
    );
    await writeFile(join(f.worktree, 'CLAUDE.md'), 'PROJECT_MEMORY');
    await writeFile(join(f.worktree, 'private.txt'), 'FILE_CONTENT_OUTSIDE_SNAPSHOT');
    const before = f.store.sessionSnapshots.read(session.id);
    assert.deepEqual(
      await f.side.ask(session, '/btw @private.txt @mcp-fixture:resource QUESTION', signal),
      {
        answer: 'fixture answer',
        contextLimited: true,
      },
    );
    assert.equal(f.requests.length, 1);
    const request = f.requests[0];
    assert.ok(request);
    assert.equal(request.pathname, '/v1/messages');
    assert.equal(request.body.model, 'side-fixture-pinned');
    assert.equal(request.body.max_tokens, 2048);
    assert.deepEqual(request.body.tools ?? [], []);
    const body = JSON.stringify(request.body);
    for (const visible of [
      'VISIBLE_USER',
      'VISIBLE_ANSWER',
      'VISIBLE_CURRENT_USER',
      '/btw @private.txt @mcp-fixture:resource QUESTION',
      'Read',
      '[redacted]',
    ])
      assert.ok(body.includes(visible), visible);
    for (const hidden of [
      'STREAMING_ASSISTANT',
      'INCOMPLETE_STOPPED',
      'UNSUBMITTED_DRAFT',
      'RAW_CREDENTIAL_VALUE',
      'ghp_SyntheticOnlyExampleNotARealToken',
      'TOOL_PRIVATE_INPUT',
      'TOOL_PRIVATE_BODY',
      'CROSS_PROJECT',
      'PROJECT_MEMORY',
      'FILE_CONTENT_OUTSIDE_SNAPSHOT',
      'RAW_INTERNAL_PROMPT',
      'Grep',
      'Glob',
      'Bash',
      'cache_control',
    ])
      assert.ok(!body.includes(hidden), hidden);
    assert.deepEqual(f.store.sessionSnapshots.read(session.id), before);
    assert.deepEqual(await readdir(f.scratch), []);
    assert.ok(!(await readdir(f.state)).includes('sdk'));
  },
);

test(
  'fork history without route provenance is omitted from the model request',
  options,
  async (t) => {
    const f = await fixture(t, ({ body }, res) =>
      sendModelReply(res, String(body.model), 'fork answer'),
    );
    const session = f.addSession('fork');
    f.store.update('sessions', session.id, {
      inheritedMessages: [
        { id: 'old-user', role: 'user', text: 'UNVERIFIED_FORK_USER', createdAt: at },
        { id: 'old-assistant', role: 'assistant', text: 'UNVERIFIED_FORK_REPLY', createdAt: at },
      ],
    });
    const run = putRun(f.store, session, f.config, 'fork-current', 'completed');
    message(f.store, run, 'current-user', 'user', 'AUTHORIZED_FORK_LOCAL_MESSAGE');
    const before = f.store.get('sessions', session.id);

    assert.deepEqual(await f.side.ask(session, 'Summarize what is available.', signal), {
      answer: 'fork answer',
      contextLimited: true,
    });
    assert.equal(f.requests.length, 1);
    const body = JSON.stringify(f.requests[0]?.body);
    assert.match(body, /AUTHORIZED_FORK_LOCAL_MESSAGE/);
    assert.doesNotMatch(body, /UNVERIFIED_FORK_(?:USER|REPLY)/);
    assert.deepEqual(f.store.get('sessions', session.id), before);
  },
);

test('reasoning blocks are ignored while the text answer is returned', options, async (t) => {
  const f = await fixture(t, ({ body }, res) =>
    sendModelReply(res, String(body.model), [
      { thinking: 'PROVIDER_REASONING', signature: 'fixture-signature' },
      'answer after reasoning',
    ]),
  );
  const session = f.addSession('session');
  const run = putRun(f.store, session, f.config, 'run', 'completed');
  message(f.store, run, 'user', 'user', 'VISIBLE');
  assert.deepEqual(await f.side.ask(session, 'question', signal), {
    answer: 'answer after reasoning',
    contextLimited: false,
  });
});

test(
  'redacted_thinking blocks are ignored while the text answer is returned',
  options,
  async (t) => {
    const f = await fixture(t, ({ body }, res) =>
      sendModelReply(res, String(body.model), [
        { redactedThinking: 'REDACTED_REASONING' },
        'answer after redacted reasoning',
      ]),
    );
    const session = f.addSession('session');
    const run = putRun(f.store, session, f.config, 'run', 'completed');
    message(f.store, run, 'user', 'user', 'VISIBLE');
    assert.deepEqual(await f.side.ask(session, 'question', signal), {
      answer: 'answer after redacted reasoning',
      contextLimited: false,
    });
  },
);

test(
  'oversized history keeps recent context and selected gateway authorization without draft input',
  options,
  async (t) => {
    const f = await fixture(t, ({ body }, res) =>
      sendModelReply(res, String(body.model), 'bounded'),
    );
    const previous = process.env.ATELIER_MAGPIE_TOKEN;
    process.env.ATELIER_MAGPIE_TOKEN = 'fake-magpie-passphrase';
    t.after(() => {
      if (previous === undefined) delete process.env.ATELIER_MAGPIE_TOKEN;
      else process.env.ATELIER_MAGPIE_TOKEN = previous;
    });
    const session = f.addSession('session');
    const run = putRun(
      f.store,
      session,
      { ...f.config, model: 'magpie:side-magpie-model' },
      'run',
      'completed',
    );
    message(f.store, run, 'oldest', 'user', 'OLDEST_MARKER');
    for (let i = 0; i < 18; i++)
      message(f.store, run, `large-${i}`, 'assistant', '界'.repeat(4_200));
    message(f.store, run, 'newest', 'user', 'NEWEST_MARKER');
    await assert.rejects(f.side.ask(session, 'no fallback', signal), errorCode('MAGPIE_DISABLED'));
    assert.equal(f.requests.length, 0);
    f.gateway.update({ magpieEnabled: true });
    assert.deepEqual(await f.side.ask(session, 'LONG_CONTEXT', signal), {
      answer: 'bounded',
      contextLimited: true,
    });
    const request = f.requests[0];
    assert.ok(request);
    assert.equal(request.body.model, 'side-magpie-model');
    assert.equal(request.auth, 'Bearer fake-magpie-passphrase');
    const body = JSON.stringify(request.body);
    assert.ok(body.includes('NEWEST_MARKER'));
    assert.ok(!body.includes('OLDEST_MARKER'));
    assert.ok(!body.includes('UNSUBMITTED_DRAFT'));
    assert.ok(!body.includes('fake-magpie-passphrase'));
    assert.ok(Buffer.byteLength(body) < 22 * 1024);
  },
);

function latch() {
  let open = () => {};
  const done = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, done };
}

const errorCode = (code: string) => ({ code });

function stopWaiting() {
  return AbortSignal.timeout(8_000);
}

test(
  'side query completes independently of a held main SDK turn; aborting either does not stop the other',
  options,
  async (t) => {
    let mainStarted = latch();
    let sideStarted = latch();
    const sideDisconnected = latch();
    let mainRes: ServerResponse | undefined;
    let sideRes: ServerResponse | undefined;
    const f = await fixture(t, ({ body }, res) => {
      const data = JSON.stringify(body.messages);
      if (data.includes('MAIN_FIRST') || data.includes('MAIN_SECOND')) {
        mainRes = res;
        mainStarted.open();
      } else if (data.includes('HELD_SIDE')) {
        sideRes = res;
        sideStarted.open();
        res.once('close', sideDisconnected.open);
      } else sendModelReply(res, String(body.model), 'quick side answer');
    });
    const session = f.addSession('session');
    const mainCwd = join(f.worktree, 'main');
    await mkdir(mainCwd);
    function main(prompt: string, cancel: AbortController) {
      const sdk = query({
        prompt,
        options: {
          cwd: mainCwd,
          model: f.config.model,
          tools: [],
          settingSources: [],
          strictMcpConfig: true,
          abortController: cancel,
          persistSession: true,
          verbatimPrompts: true,
          env: {
            HOME: mainCwd,
            CLAUDE_CONFIG_DIR: join(mainCwd, 'config'),
            PATH: process.env.PATH,
            ANTHROPIC_BASE_URL: f.config.gateway,
            ANTHROPIC_AUTH_TOKEN: 'local-only',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
          },
        },
      });
      const result = (async () => {
        try {
          for await (const data of sdk)
            if (data.type === 'result' && data.subtype === 'success') return data.result;
        } finally {
          sdk.close();
        }
      })();
      t.after(() => {
        cancel.abort();
        sdk.close();
      });
      return result;
    }

    const firstMain = main('MAIN_FIRST', new AbortController());
    await mainStarted.done;
    assert.equal(
      (await f.side.ask(session, 'QUICK_SIDE', stopWaiting())).answer,
      'quick side answer',
    );
    assert.ok(mainRes && !mainRes.writableEnded);
    const canceledSide = new AbortController();
    const awaitingSide = f.side.ask(session, 'HELD_SIDE first', canceledSide.signal);
    const sideError = assert.rejects(awaitingSide, { name: 'AbortError' });
    await sideStarted.done;
    canceledSide.abort();
    await Promise.all([sideError, sideDisconnected.done]);
    assert.equal(mainRes.destroyed, false);
    sendModelReply(mainRes, f.config.model, 'first main answer');
    assert.equal(await firstMain, 'first main answer');

    mainStarted = latch();
    sideStarted = latch();
    const canceledMain = new AbortController();
    const secondMain = main('MAIN_SECOND', canceledMain);
    const mainError = assert.rejects(secondMain, /Claude Code process aborted by user/u);
    await mainStarted.done;
    const secondSide = f.side.ask(session, 'HELD_SIDE second', stopWaiting());
    await sideStarted.done;
    canceledMain.abort();
    await mainError;
    assert.ok(sideRes && !sideRes.destroyed);
    sendModelReply(sideRes, f.config.model, 'second side answer');
    assert.equal((await secondSide).answer, 'second side answer');
    assert.ok(
      f.requests.every(({ body }) => {
        const text = JSON.stringify(body.messages);
        return !(text.includes('MAIN_') && text.includes('_SIDE'));
      }),
    );
    assert.deepEqual(await readdir(f.scratch), []);
  },
);

// Cancellation must close the SDK's network request, not just discard its eventual result.
test(
  'deletion, archival, gateway revocation and shutdown cancel live side queries and release slots',
  options,
  async (t) => {
    let arrived = latch();
    let closed = latch();
    const f = await fixture(t, ({ body }, res) => {
      const marker = JSON.stringify(body.messages);
      if (marker.includes('HOLD')) {
        res.once('close', closed.open);
        arrived.open();
      } else sendModelReply(res, String(body.model), 'after release');
    });
    const first = f.addSession('first');
    const second = f.addSession('second');
    const third = f.addSession('third');
    const preCanceled = AbortSignal.abort();
    await assert.rejects(f.side.ask(first, 'never sent', preCanceled), { name: 'AbortError' });
    await assert.rejects(f.side.ask(first, ' '.repeat(10), signal), errorCode('INVALID_INPUT'));
    await assert.rejects(f.side.ask(first, 'x'.repeat(4001), signal), errorCode('INVALID_INPUT'));
    await assert.rejects(
      f.side.ask({ ...first, projectId: 'elsewhere' }, 'never sent', signal),
      errorCode('CONTEXT_DENIED'),
    );
    const channel = f.addSession('channel', channelAssistantProjectId, join(f.worktree, 'channel'));
    await assert.rejects(f.side.ask(channel, 'never sent', signal), errorCode('CONTEXT_DENIED'));
    assert.equal(f.requests.length, 0);

    const firstQuery = f.side.ask(first, 'HOLD_DELETION', stopWaiting());
    const firstEnded = assert.rejects(firstQuery, errorCode('CONTEXT_DENIED'));
    await arrived.done;
    await assert.rejects(f.side.ask(first, 'busy', signal), errorCode('SIDE_QUESTION_BUSY'));
    const firstClosed = closed;
    arrived = latch();
    closed = latch();
    const secondQuery = f.side.ask(second, 'HOLD_REVOKED', stopWaiting());
    const secondEnded = assert.rejects(secondQuery, errorCode('CONTEXT_DENIED'));
    await arrived.done;
    await assert.rejects(f.side.ask(third, 'global busy', signal), errorCode('SIDE_QUESTION_BUSY'));
    f.deleting.add(first.id);
    await Promise.all([f.side.cancelSession(first.id), firstEnded, firstClosed.done]);
    assert.equal(f.store.get('sessions', first.id).status, 'active');
    await assert.rejects(
      f.side.ask(first, 'never sent during cleanup', signal),
      errorCode('CONTEXT_DENIED'),
    );
    assert.equal((await f.side.ask(third, 'third can run', stopWaiting())).answer, 'after release');
    // The actual target change is validated without a shared gateway event or route callback.
    f.store.setConfig({ ...f.config, gateway: f.config.gateway + '/revoked' });
    await Promise.all([secondEnded, closed.done]);
    putRun(f.store, third, f.config, 'old-gateway-run', 'completed');
    const requestCount = f.requests.length;
    await assert.rejects(
      f.side.ask(third, 'do not reroute history', signal),
      errorCode('CONTEXT_DENIED'),
    );
    assert.equal(f.requests.length, requestCount);
    f.store.setConfig(f.config);

    arrived = latch();
    closed = latch();
    const archivedQuery = f.side.ask(second, 'HOLD_ARCHIVED', stopWaiting());
    const archived = assert.rejects(archivedQuery, errorCode('SESSION_ARCHIVED'));
    await arrived.done;
    f.store.update('sessions', second.id, { status: 'archived' });
    f.store.event(`session-${second.id}`, second.id, 'session.updated', {});
    await Promise.all([archived, closed.done]);

    arrived = latch();
    closed = latch();
    const shuttingQuery = f.side.ask(third, 'HOLD_SHUTDOWN', stopWaiting());
    const ended = assert.rejects(shuttingQuery, errorCode('SHUTTING_DOWN'));
    await arrived.done;
    f.stop();
    const close = f.side.close();
    assert.equal(f.side.close(), close);
    await Promise.all([close, ended, closed.done]);
    await assert.rejects(f.side.ask(third, 'after shutdown', signal), errorCode('SHUTTING_DOWN'));
    assert.deepEqual(await readdir(f.scratch), []);
  },
);

test(
  'malformed tool requests and oversized responses fail closed without retries or filesystem effects',
  options,
  async (t) => {
    let destination = 'unused';
    const f = await fixture(t, ({ body }, res) => {
      const data = JSON.stringify(body.messages);
      if (data.includes('TRY_TOOL')) {
        sendModelReply(res, String(body.model), [
          {
            name: 'Write',
            id: 'toolu_fixture_write',
            input: { file_path: destination, content: 'UNAUTHORIZED_EFFECT' },
          },
        ]);
      } else if (data.includes('TOO_LONG')) {
        sendModelReply(res, String(body.model), '界'.repeat(5_000));
      } else if (data.includes('GATEWAY_ERROR')) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            type: 'error',
            error: { type: 'api_error', message: 'PRIVATE_UPSTREAM_ERROR_PAYLOAD' },
          }),
        );
      } else sendModelReply(res, String(body.model), 'ok');
    });
    const session = f.addSession('session');
    destination = join(f.worktree, 'should-not-write.txt');
    await assert.rejects(
      f.side.ask(session, 'TRY_TOOL', stopWaiting()),
      errorCode('SIDE_QUESTION_FAILED'),
    );
    await assert.rejects(readFile(destination), errorCode('ENOENT'));
    assert.equal(f.requests.length, 1);
    await assert.rejects(
      f.side.ask(session, 'TOO_LONG', stopWaiting()),
      errorCode('SIDE_QUESTION_OUTPUT_LIMIT'),
    );
    await assert.rejects(f.side.ask(session, 'GATEWAY_ERROR', stopWaiting()), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes('PRIVATE_UPSTREAM_ERROR_PAYLOAD'));
      return 'code' in error && error.code === 'SIDE_QUESTION_FAILED';
    });
    assert.equal(f.requests.length, 3);
    const result = await f.side.ask(session, 'AFTER_FAILURE', stopWaiting());
    assert.deepEqual(result, { answer: 'ok', contextLimited: false });
    assert.deepEqual(await readdir(f.scratch), []);
  },
);

test(
  'managed Shunt restart allows same route identity across port change, rejects upstream change or missing route identity without leaking history',
  options,
  async (t) => {
    const f = await fixture(t, ({ body }, res) =>
      sendModelReply(res, String(body.model), 'managed restart ok'),
    );
    const previousManaged = process.env.ATELIER_MANAGED_GATEWAY;
    const previousRouteId = process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID;
    t.after(() => {
      if (previousManaged === undefined) delete process.env.ATELIER_MANAGED_GATEWAY;
      else process.env.ATELIER_MANAGED_GATEWAY = previousManaged;
      if (previousRouteId === undefined) delete process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID;
      else process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID = previousRouteId;
    });

    // 1. Same managed Shunt restarted on a new ephemeral loopback port with same route identity -> allowed.
    const managedUrl = f.config.gateway.replace('localhost', '127.0.0.1');
    const routeIdentityA = 'route-fingerprint-upstream-a';
    process.env.ATELIER_MANAGED_GATEWAY = managedUrl;
    process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID = routeIdentityA;
    const managedGateway = createGatewayService({
      settings: { config: () => f.store.config(), setConfig: (value) => f.store.setConfig(value) },
      nativeExecution: false,
    });
    const managedSide = createSideQuestions({
      store: f.store,
      gateway: managedGateway,
      isShuttingDown: () => false,
      isSessionDeleting: () => false,
    });
    t.after(async () => {
      await managedSide.close();
      await managedGateway.dispose();
    });
    f.store.setConfig({ ...f.config, gateway: managedUrl, managedGateway: true });

    const managedSession = f.addSession('managed-session');
    const oldPort = managedUrl.endsWith(':1') ? 'http://127.0.0.1:2' : 'http://127.0.0.1:1';
    putRun(
      f.store,
      managedSession,
      {
        ...f.config,
        gateway: oldPort,
        managedGateway: true,
        managedGatewayRouteId: routeIdentityA,
      },
      'managed-run',
      'completed',
    );
    assert.deepEqual(await managedSide.ask(managedSession, 'still works?', signal), {
      answer: 'managed restart ok',
      contextLimited: false,
    });
    const requestsAfterAllowed = f.requests.length;

    // 2. Port changed AND upstream route identity changed -> rejected before any history is transmitted.
    const changedUpstreamSession = f.addSession('changed-upstream-session');
    const changedRun = putRun(
      f.store,
      changedUpstreamSession,
      {
        ...f.config,
        gateway: oldPort,
        managedGateway: true,
        managedGatewayRouteId: 'route-fingerprint-upstream-old',
      },
      'changed-upstream-run',
      'completed',
    );
    message(f.store, changedRun, 'changed-user-msg', 'user', 'SENSITIVE_HISTORY_MUST_NOT_LEAK');
    await assert.rejects(() => managedSide.ask(changedUpstreamSession, 'should reject', signal), {
      code: 'CONTEXT_DENIED',
      status: 403,
    });
    assert.equal(f.requests.length, requestsAfterAllowed);

    // 2b. Same URL (port unchanged) BUT upstream route identity changed -> rejected with 0 requests.
    const sameUrlChangedSession = f.addSession('same-url-changed-route-session');
    const sameUrlChangedRun = putRun(
      f.store,
      sameUrlChangedSession,
      {
        ...f.config,
        gateway: managedUrl,
        managedGateway: true,
        managedGatewayRouteId: 'route-fingerprint-upstream-old',
      },
      'same-url-changed-run',
      'completed',
    );
    message(
      f.store,
      sameUrlChangedRun,
      'same-url-user-msg',
      'user',
      'SAME_URL_OLD_UPSTREAM_SECRET',
    );
    await assert.rejects(
      () =>
        managedSide.ask(sameUrlChangedSession, 'should reject same-url upstream change', signal),
      {
        code: 'CONTEXT_DENIED',
        status: 403,
      },
    );
    assert.equal(f.requests.length, requestsAfterAllowed);

    // 2c. Mixed-route history: earlier Run on old route, latest Run on current route -> old route text excluded.
    const mixedSession = f.addSession('mixed-route-session');
    const oldRouteRun = putRun(
      f.store,
      mixedSession,
      {
        ...f.config,
        gateway: oldPort,
        managedGateway: true,
        managedGatewayRouteId: 'route-fingerprint-upstream-old',
      },
      'mixed-old-run',
      'completed',
    );
    message(f.store, oldRouteRun, 'mixed-old-msg', 'user', 'OLD_ROUTE_HISTORY_MUST_NOT_LEAK');
    const currentRouteRun = putRun(
      f.store,
      mixedSession,
      {
        ...f.config,
        gateway: managedUrl,
        managedGateway: true,
        managedGatewayRouteId: routeIdentityA,
      },
      'mixed-current-run',
      'completed',
    );
    message(f.store, currentRouteRun, 'mixed-current-msg', 'user', 'CURRENT_ROUTE_VISIBLE_TEXT');
    const mixedAnswer = await managedSide.ask(mixedSession, 'what is visible?', signal);
    assert.deepEqual(mixedAnswer, {
      answer: 'managed restart ok',
      contextLimited: true,
    });
    const lastRequestBody = JSON.stringify(f.requests.at(-1)?.body ?? '');
    assert.ok(lastRequestBody.includes('CURRENT_ROUTE_VISIBLE_TEXT'));
    assert.ok(!lastRequestBody.includes('OLD_ROUTE_HISTORY_MUST_NOT_LEAK'));
    const requestsAfterMixed = f.requests.length;

    // 3. Legacy managed Run without managedGatewayRouteId -> cannot prove same upstream -> rejected.
    const legacyManagedSession = f.addSession('legacy-managed-session');
    putRun(
      f.store,
      legacyManagedSession,
      { ...f.config, gateway: oldPort, managedGateway: true },
      'legacy-managed-run',
      'completed',
    );
    await assert.rejects(
      () => managedSide.ask(legacyManagedSession, 'should reject legacy', signal),
      {
        code: 'CONTEXT_DENIED',
        status: 403,
      },
    );
    assert.equal(f.requests.length, requestsAfterMixed);

    // 4. External localhost route changed port (not managed) -> rejected with CONTEXT_DENIED.
    delete process.env.ATELIER_MANAGED_GATEWAY;
    delete process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID;
    f.store.setConfig({ ...f.config, gateway: managedUrl, managedGateway: false });
    const externalSession = f.addSession('external-session');
    putRun(
      f.store,
      externalSession,
      { ...f.config, gateway: oldPort, managedGateway: false },
      'external-run',
      'completed',
    );
    await assert.rejects(() => f.side.ask(externalSession, 'should fail', signal), {
      code: 'CONTEXT_DENIED',
      status: 403,
    });
    assert.equal(f.requests.length, requestsAfterMixed);
  },
);
