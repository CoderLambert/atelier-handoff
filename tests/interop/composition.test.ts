/**
 * @file 验证跨引擎工具装配与用户可见的委派授权范围。
 * @implementation 核对扩展项目隔离、原生权限队列、工具来源、配置开关、显式回信与隔离的本地引擎调用。
 * @updated 2027-01-01T21:45:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { collaborationViewSchema } from '#shared/sessions/interop/collaboration.js';

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile, rename } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { fixture as dispatchFixture } from './fixtures/dispatch.js';
import { createCollaborationRuntime } from '#server/modules/runs/index.js';
import { createApp } from '#server/app.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import { interopCreatedSchema } from '#shared/sessions/interop/http.js';
import { localResponses } from '../../scripts/linux/interop/fixtures.mjs';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import { until } from '../fixtures/terminal-process-double.js';

test('collaboration view only admits supported engines for a target', () => {
  const view = {
    available: true,
    targets: [{ sessionId: 'other', engine: 'acp', busy: false }],
    tasks: [],
  };
  assert.equal(collaborationViewSchema.safeParse(view).success, false);
});

test('live role, confirmed delegation and generation gate sensitive tool registration', async (t) => {
  const { store } = await dispatchFixture(t);
  const run = store.get('runs', 'r');
  const scope = { kind: 'workspace', projectId: 'p' } as const;
  store.projectSessionRefs.attach('p', 's', run.createdAt);
  assert.ok(
    store.interop.createBinding({
      sessionId: 's',
      engine: 'codex',
      generation: 2,
      profileId: 'verified',
      nativeSessionId: null,
      scope,
    }),
  );
  function unexpected(): never {
    throw new Error('unexpected approval, start or stop');
  }
  const runtime = createCollaborationRuntime({
    store,
    enabled: true,
    profileId: 'verified',
    isShuttingDown: () => false,
    createRun: unexpected,
    runner: { stop: unexpected },
    execution: { sameSessionRunning: () => false, assertExecutionSlot: unexpected },
    worktrees: { directory: () => store.get('projects', 'p').path, assertUnlocked: unexpected },
    messageQueue: { hasPending: () => false },
  });
  try {
    const { bind } = runtime;
    assert.ok(bind);
    assert.equal(bind(run, 'acp', unexpected), undefined);
    assert.equal(bind({ ...run, retryOf: 'prior' }, 'codex', unexpected), undefined);
    assert.equal(bind(run, 'claude', unexpected)?.can('send'), false);
    const tools = bind(run, 'codex', unexpected);
    assert.ok(tools);
    assert.ok(tools.can('delegate'));
    const id = randomUUID();
    const signal = new AbortController().signal;
    const request = { id, signal, verify: () => {} };
    const context = {
      toolCallId: id,
      signal,
      scope,
      runId: 'r',
      sessionId: 's',
      generation: 2,
      actor: { kind: 'main' } as const,
    };
    assert.deepEqual(await tools.invoke('list', {}, { ...request, context }), []);
    await assert.rejects(tools.invoke('list', {}, request));
    for (const actor of [{ kind: 'unknown' }, { kind: 'subagent', subagentId: 'worker' }] as const)
      await assert.rejects(
        tools.invoke('list', {}, { ...request, context: { ...context, actor } }),
      );
    await assert.rejects(tools.invoke('list', { actor: 'main' }, { ...request, context }));
    assert.ok(store.interop.advanceBinding('s', 2));
    assert.equal(tools.can('delegate'), false);
    await assert.rejects(tools.invoke('list', {}, { ...request, context }));
    const readonly = store.update('runs', 'r', { mode: 'readonly' });
    const restricted = bind(readonly, 'codex', unexpected);
    assert.ok(restricted);
    for (const name of ['delegate', 'send', 'list', 'cancel'] as const)
      assert.equal(restricted.can(name), false);
    assert.equal(store.list('permissions').length, 0);
  } finally {
    await runtime.close();
  }
});

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return 'http://127.0.0.1:' + address.port;
}

type Engine = 'claude' | 'codex';
function script(
  parent: Engine,
  scenario: 'success' | 'deny' | 'cancel' | 'reject-reply' | 'tool-cancel',
) {
  const messageId = randomUUID();
  const replyId = randomUUID();
  let targetSessionId = '';
  const requests: { engine: Engine; body: string }[] = [];
  function next(engine: Engine, body: string) {
    requests.push({ engine, body });
    const index = requests.filter((r) => r.engine === engine).length;
    const taskId = body.replaceAll('\\', '').match(/"taskId"\s*:\s*"([a-f0-9-]{36})"/u)?.[1];
    if (engine === parent) {
      if (index === 1)
        return {
          name: 'agent_delegate',
          args: {
            targetSessionId,
            messageId,
            summary: 'Review only this summary',
            deadline: new Date(Date.now() + 120000).toISOString(),
          },
        };
      if (taskId && index === 2 && scenario === 'tool-cancel')
        return { name: 'agent_cancel', args: { taskId } };
      if (taskId && index === 2) return { name: 'agent_wait', args: { taskId, timeoutMs: 20000 } };
      if (taskId && index === 3) return { name: 'agent_result', args: { taskId } };
      return { text: 'Parent done' };
    }
    if (scenario === 'cancel' || scenario === 'tool-cancel') return { hold: true } as const;
    if (taskId && index === 1)
      return {
        name: 'agent_send',
        args: { taskId, messageId: replyId, replyTo: messageId, summary: 'Approved review reply' },
      };
    return { text: 'Private child transcript' };
  }
  return {
    requests,
    target(id: string) {
      targetSessionId = id;
    },
    next,
    replyId,
  };
}
async function fixture(
  root: string,
  plan: ReturnType<typeof script>,
  enabled: boolean,
  trusted = false,
) {
  const executable = process.env.ATELIER_TEST_CODEX_BIN;
  const pairing = randomUUID();
  const model = 'fixture-session-evidence-resume';
  const home = join(root, 'home'),
    profile = join(root, 'profile'),
    project = join(root, 'project');
  await Promise.all([home, profile, project].map((path) => mkdir(path)));
  const previous = process.env;
  const local = await localResponses((body) => plan.next('codex', body));
  const gateway = createServer((req, res) => {
    void (async () => {
      const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (path === '/health') return res.writeHead(200).end();
      if (path !== '/v1/messages') return res.writeHead(404).end();
      let body = '';
      req.setEncoding('utf8');
      for await (const part of req) body += part;
      const step = plan.next('claude', body);
      if ('hold' in step) return;
      if (step.name !== undefined)
        sendModelReply(res, model, [
          { name: 'mcp__atelier__' + step.name, id: 'toolu_' + randomUUID(), input: step.args },
        ]);
      else sendModelReply(res, model, step.text);
    })().catch(() => res.destroy());
  });
  let active: Awaited<ReturnType<typeof createApp>> | undefined;
  async function close() {
    try {
      await active?.close();
    } finally {
      local.close();
      gateway.closeAllConnections();
      gateway.close();
      process.env = previous;
    }
  }
  try {
    process.env = {
      HOME: home,
      PATH: '/usr/bin:/bin',
      SHELL: '/bin/sh',
      ATELIER_CODEX_BIN: executable ?? join(root, 'missing'),
      ATELIER_CODEX_HOME: profile,
      ...(trusted && { ATELIER_CODEX_TRUSTED_PROJECT: project }),
      ...(enabled && { ATELIER_INTEROP_COLLABORATION: '1' }),
    };
    await writeFile(join(profile, 'config.toml'), local.config);
    const gatewayUrl = await listen(gateway);
    const app = await createApp({
      root,
      data: join(root, 'data'),
      desktopPairing: pairing,
      nativeExecution: true,
      permissionTtlMs: 12000,
    });
    active = app;
    const { store } = app;
    store.setConfig({
      ...store.config(),
      gateway: gatewayUrl,
      managedGateway: false,
      magpieEnabled: false,
      model,
      limitExecution: true,
      maxTurns: 8,
      timeoutMs: 45000,
    });
    const origin = await listen(app.server);
    const headers: Record<string, string> = {
      Origin: origin,
      'Content-Type': 'application/json',
      [desktopPairingHeader]: pairing,
    };
    async function request(path: string, body?: object, status?: number) {
      const response = await fetch(origin + '/api/' + path, {
        headers,
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(18000),
      });
      const value: unknown = await response.json();
      assert.ok(
        status ? response.status === status : response.ok,
        path + ' ' + response.status + ' ' + JSON.stringify(value).slice(0, 300),
      );
      return value;
    }
    headers['x-atelier-token'] = z
      .object({ csrfToken: z.string() })
      .parse(await request('bootstrap')).csrfToken;
    const projectId = z
      .object({ project: z.object({ id: z.uuid() }) })
      .parse(await request('projects', { path: project })).project.id;
    const create = async (engine: Engine) =>
      interopCreatedSchema.parse(await request('interop/sessions', { projectId, engine })).target
        .sessionId;
    const view = async (sessionId: string) =>
      collaborationViewSchema.parse(
        await request('interop/collaboration?projectId=' + projectId + '&sessionId=' + sessionId),
      );
    return { close, store, create, view, request, projectId };
  } catch (error) {
    await close();
    throw error;
  }
}

test('paired runtime without the separate switch exposes no collaboration history or cancellation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-collab-disabled-'));
  try {
    const f = await fixture(root, script('claude', 'success'), false);
    try {
      const sessionId = await f.create('claude');
      await f.request(
        'sessions/' + sessionId + '/messages',
        { text: 'invalid', idempotencyKey: randomUUID(), mode: 'edit', codexAccess: 'full-access' },
        409,
      );
      await f.request('interop/codex?sessionId=' + sessionId, undefined, 409);
      await f.request('interop/codex', { sessionId, action: 'fork' }, 409);
      await f.request(
        'sessions/' + sessionId + '/messages',
        { text: 'invalid', idempotencyKey: randomUUID(), codexMode: 'plan' },
        409,
      );
      await f.request('interop/codex', { sessionId, action: 'fork', threadId: 'injected' }, 400);
      await f.request('interop/codex', { sessionId, action: 'usage', cwd: '/tmp/other' }, 400);
      assert.deepEqual(await f.view(sessionId), {
        available: false,
        reason: 'disabled',
        tasks: [],
        targets: [],
      });
      await f.request(
        'interop/collaboration/cancel',
        { sessionId, projectId: f.projectId, taskId: randomUUID() },
        403,
      );
    } finally {
      await f.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const [parent, scenario] of [
  ['claude', 'success'],
  ['codex', 'success'],
  ['claude', 'deny'],
  ['claude', 'cancel'],
  ['claude', 'reject-reply'],
  ['claude', 'tool-cancel'],
] as const)
  test(
    'real isolated SDK and CLI: ' + parent + ' delegates, ' + scenario,
    { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 65000 },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), 'atelier-collab-paired-'));
      try {
        const plan = script(parent, scenario);
        const f = await fixture(root, plan, true);
        const { request, view, store, projectId } = f;
        try {
          const sessionId = await f.create(parent);
          const targetSessionId = await f.create(parent === 'claude' ? 'codex' : 'claude');
          const other = await f.create('claude');
          plan.target(targetSessionId);
          const initial = await view(sessionId);
          assert.ok(
            initial.available &&
              initial.targets.some((p) => p.sessionId === targetSessionId && !p.busy),
          );
          assert.ok(!initial.targets.some((p) => p.sessionId === sessionId));
          await request(
            'interop/collaboration?projectId=' + randomUUID() + '&sessionId=' + sessionId,
            undefined,
            403,
          );
          const runId = z.object({ run: z.object({ id: z.uuid() }) }).parse(
            await request('sessions/' + sessionId + '/messages', {
              text: 'Delegate a review',
              idempotencyKey: randomUUID(),
              permissionTier: 'approval',
            }),
          ).run.id;
          const current = () => store.get('runs', runId);
          let cancelled = false;
          const decisions: string[] = [];
          const pending = () => store.list('permissions').find((p) => p.status === 'pending');
          while (!current().endedAt) {
            await until(
              () =>
                !!current().endedAt ||
                !!pending() ||
                (scenario === 'cancel' &&
                  !cancelled &&
                  plan.requests.some((r) => r.engine !== parent)),
              28000,
            );
            const permission = pending();
            if (permission) {
              assert.equal(permission.kind, 'mcp');
              const action = permission.command?.includes('"action":"delegate"')
                ? 'delegate'
                : permission.command?.includes('"action":"send"')
                  ? 'send'
                  : permission.command?.includes('"action":"cancel"')
                    ? 'cancel'
                    : 'native';
              decisions.push(action);
              await request('permissions/' + permission.id + '/decision', {
                decision:
                  scenario === 'deny' || (scenario === 'reject-reply' && action === 'send')
                    ? 'deny'
                    : 'allow',
                version: permission.version,
              });
            }
            if (
              scenario === 'cancel' &&
              !cancelled &&
              plan.requests.some((r) => r.engine !== parent)
            ) {
              const task = (await view(sessionId)).tasks[0];
              assert.ok(task);
              await request(
                'interop/collaboration/cancel',
                { projectId, sessionId: other, taskId: task.taskId },
                403,
              );
              await request('interop/collaboration/cancel', {
                projectId,
                sessionId,
                taskId: task.taskId,
              });
              cancelled = true;
            }
          }
          const result = await view(sessionId);
          const summary = {
            status: current().status,
            error: current().error,
            decisions,
            requests: plan.requests.map((r) => r.engine),
            tools: store.list('tools').map((tool) => ({
              name: tool.name,
              status: tool.status,
              output: tool.output.slice(0, 150),
            })),
            result,
          };
          t.diagnostic(JSON.stringify(summary));
          assert.equal(current().status, 'completed');
          assert.deepEqual((await view(other)).tasks, []);
          assert.deepEqual((await view(targetSessionId)).tasks, []);
          if (scenario === 'deny') {
            assert.deepEqual(decisions, ['delegate']);
            assert.deepEqual(result.tasks, []);
            assert.equal(store.list('runs').length, 1);
            return;
          }
          assert.equal(result.tasks.length, 1);
          const task = result.tasks[0];
          assert.ok(task && task.targetSessionId === targetSessionId);
          const stopped = scenario === 'cancel' || scenario === 'tool-cancel';
          assert.equal(task.status, stopped ? 'cancelled' : 'completed');
          assert.ok(decisions.includes('native') || stopped);
          if (scenario === 'tool-cancel') assert.ok(decisions.includes('cancel'));
          if (scenario === 'reject-reply') {
            assert.ok(decisions.includes('send'));
            assert.deepEqual(task.replies, []);
            assert.ok(
              !plan.requests
                .filter((r) => r.engine === parent)
                .at(-1)
                ?.body.includes('Approved review reply'),
            );
          }
          assert.ok(decisions.includes('delegate'));
          if (scenario === 'success') {
            assert.ok(decisions.includes('send'));
            assert.deepEqual(task.replies, [
              { messageId: plan.replyId, summary: 'Approved review reply' },
            ]);
            assert.ok(
              plan.requests
                .filter((r) => r.engine === parent)
                .at(-1)
                ?.body.includes('Approved review reply'),
            );
            assert.ok(!JSON.stringify(result).includes('Private child transcript'));
            const binding = store.interop.binding(targetSessionId);
            assert.ok(binding && store.interop.advanceBinding(targetSessionId, binding.generation));
            assert.deepEqual((await view(sessionId)).tasks, result.tasks);
            store.update('sessions', targetSessionId, { status: 'archived' });
            assert.deepEqual((await view(sessionId)).tasks, []);
          }
        } finally {
          await f.close();
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

test(
  'Codex keeps access decisions per message even within edit mode',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 45000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-native-'));
    try {
      const plan = script('claude', 'cancel');
      const f = await fixture(root, plan, false);
      try {
        const sessionId = await f.create('codex');
        const isolated = await f.request('interop/codex', { sessionId, action: 'extensions' });
        z.object({
          extensions: z.object({
            trusted: z.literal(false),
            plugins: z.null(),
            hooks: z.null(),
            mcp: z.null(),
          }),
        }).parse(isolated);
        const endpoint = 'sessions/' + sessionId;
        const send = (opts: Record<string, unknown>, status?: number) =>
          f.request(
            endpoint + '/messages',
            {
              text: 'hold',
              idempotencyKey: randomUUID(),
              mode: 'edit',
              codexAccess: 'full-access',
              ...opts,
            },
            status,
          );
        await send({ text: '/plan' }, 409);
        await send({ text: '/default answer', codexMode: 'plan' }, 409);
        await send({ mode: 'readonly' }, 409);
        await send({ permissionTier: 'approval' }, 409);
        const runId = z.object({ run: z.object({ id: z.uuid() }) }).parse(await send({})).run.id;
        await until(() => plan.requests.length > 0 || !!f.store.get('runs', runId).endedAt, 20000);
        assert.equal(f.store.get('runs', runId).config.codexAccess, 'full-access');
        const planned = z
          .object({
            queuedMessage: z.object({
              id: z.uuid(),
              codexMode: z.literal('plan'),
              insertion: z.string().optional(),
            }),
          })
          .parse(await send({ text: '/plan analyze' })).queuedMessage;
        assert.notEqual(planned.insertion, 'live');
        await f.request(
          endpoint + '/message-queue/' + planned.id + '/insert',
          { runId, mode: 'live' },
          409,
        );
        const { queuedMessage } = z
          .object({
            queuedMessage: z.object({
              id: z.uuid(),
              codexAccess: z.literal('auto'),
              insertion: z.string().optional(),
            }),
          })
          .parse(await send({ codexAccess: 'auto' }));
        assert.notEqual(queuedMessage.insertion, 'live');
        await f.request(
          endpoint + '/message-queue/' + queuedMessage.id + '/insert',
          { runId, mode: 'live' },
          409,
        );
      } finally {
        await f.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test(
  'explicit extension profiles are scoped to one project and cannot be switched by clients',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 45000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-extensions-'));
    try {
      const plan = script('claude', 'success');
      const f = await fixture(root, plan, false, true);
      try {
        const sessionId = await f.create('codex');
        const action = { action: 'extensions', sessionId };
        await f.request('interop/codex', { ...action, trusted: true }, 400);
        const out = await f.request('interop/codex', action);
        z.object({
          extensions: z.object({ trusted: z.literal(true), skills: z.array(z.string()) }),
        }).parse(out);
        assert.ok(!JSON.stringify(out).includes(root));
        const path = join(root, 'other');
        await mkdir(path);
        const projectId = z
          .object({ project: z.object({ id: z.uuid() }) })
          .parse(await f.request('projects', { path })).project.id;
        const engines = z
          .object({ engines: z.array(z.object({ engine: z.string(), available: z.boolean() })) })
          .parse(await f.request('interop/engines?projectId=' + projectId)).engines;
        assert.equal(engines.find((engine) => engine.engine === 'codex')?.available, false);
        await rename(join(root, 'profile'), join(root, 'moved'));
        await mkdir(join(root, 'profile'));
        await f.request('interop/codex', action, 409);
        assert.equal(plan.requests.length, 0);
      } finally {
        await f.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test(
  'Codex side fork inherits completed history without interrupting the active parent turn',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 45000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-codex-side-'));
    try {
      const plan = script('claude', 'success');
      const next = plan.next;
      let holding = false;
      plan.next = (engine, body) => {
        if (!holding && engine === 'codex' && body.includes('unfinished-parent-tail-165')) {
          holding = true;
          return { hold: true } as const;
        }
        return next(engine, body);
      };
      const f = await fixture(root, plan, false);
      try {
        const sessionId = await f.create('codex');
        const action = { sessionId, action: 'fork', side: true, question: 'check independently' };
        await f.request('interop/codex', action, 409);
        await f.request('interop/codex', { ...action, side: false }, 400);
        const start = async (id: string, text: string) =>
          z.object({ run: z.object({ id: z.uuid() }) }).parse(
            await f.request('sessions/' + id + '/messages', {
              text,
              idempotencyKey: randomUUID(),
              codexAccess: 'read-only',
            }),
          ).run;
        const send = async (id: string, text: string) => {
          const run = await start(id, text);
          await until(() => !!f.store.get('runs', run.id).endedAt, 18000);
          assert.equal(f.store.get('runs', run.id).status, 'completed');
        };
        await send(sessionId, 'parent-reference-36');
        const parent = await start(sessionId, 'unfinished-parent-tail-165');
        await until(() => holding, 18000);
        assert.equal(f.store.get('runs', parent.id).status, 'running');
        await f.request('interop/codex', { action: 'fork', sessionId }, 409);
        const fork = z
          .object({ sessionId: z.uuid() })
          .parse(await f.request('interop/codex', action)).sessionId;
        assert.notEqual(fork, sessionId);
        const draft = () => f.store.get('sessions', fork).draft;
        assert.equal(draft().text, action.question);
        assert.equal(draft().mode, 'readonly');
        assert.deepEqual(draft().codexOrigin, { sessionId, side: true, pane: true });
        assert.equal(draft().codexAccess, 'read-only');
        const listIds = async () =>
          z
            .object({ items: z.array(z.object({ id: z.string() })) })
            .parse(await f.request('sessions'))
            .items.map(({ id }) => id);
        assert.ok(!(await listIds()).includes(fork));
        const reopen = () => f.request('interop/codex', { sessionId, action: 'fork', side: true });
        assert.deepEqual(await reopen(), { sessionId: fork });
        await f.request('interop/codex', { ...action, question: 'would overwrite' }, 409);
        assert.equal(plan.requests.length, 1);
        await send(fork, action.question);
        assert.deepEqual(draft().codexOrigin, { sessionId, side: true, pane: true });
        assert.match(plan.requests.at(-1)?.body ?? '', /parent-reference-36/);
        assert.doesNotMatch(plan.requests.at(-1)?.body ?? '', /unfinished-parent-tail-165/);
        assert.equal(f.store.get('runs', parent.id).status, 'running');
        await f.request('runs/' + parent.id + '/stop', {});
        await until(() => !!f.store.get('runs', parent.id).endedAt, 18000);
        await f.request('interop/codex', { sessionId: fork, action: 'promote-side' });
        assert.deepEqual(draft().codexOrigin, { sessionId, side: true });
        assert.ok((await listIds()).includes(fork));
        await send(sessionId, 'resume-parent');
        assert.doesNotMatch(plan.requests.at(-1)?.body ?? '', /check independently/);
      } finally {
        await f.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
