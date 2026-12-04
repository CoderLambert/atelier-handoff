/**
 * @file 验证真实 SDK 规划权限和提案交接。
 * @implementation 以隔离项目、SQLite 和回环模型验证旧版交接、同轮修订、受控实施和等待终止。
 * @updated 2026-11-30T04:01:45+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { AgentRunner } from '../server/infra/agent/agent.js';
import { decideLivePlan, livePlanRevision } from '../server/modules/runs/plan/live-review.js';
import { FileRecords } from '../server/infra/attachments/artifacts.js';
import { PermissionService } from '../server/infra/agent/permissions.js';
import { Store } from '../server/store.js';
import { emptyDraft, now, type Run } from '../shared/types.js';
import { sendModelReply, type FixtureTool } from './fixtures/subagent-gateway.js';

const model = 'atelier-plan-fixture';
const requestSchema = z.object({
  model: z.literal(model),
  messages: z.array(z.object({ content: z.unknown() })),
  tools: z.array(z.object({ name: z.string() })),
});
const receiptSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  is_error: z.boolean().optional(),
  content: z.unknown(),
});

async function withPlanFixture(
  respond: (state: {
    project: string;
    draft: string;
    receipts: Map<string, z.infer<typeof receiptSchema>>;
    round: number;
    tools: string[];
    wire: string;
    send: (...reply: Array<string | FixtureTool>) => void;
    sendWithDelayedClose: (...reply: Array<string | FixtureTool>) => void;
  }) => void | Promise<void>,
  verify: (state: {
    store: Store;
    run: Run;
    requests: number;
    draft: string;
    project: string;
  }) => void | Promise<void>,
  drive?: (
    store: Store,
    run: Run,
    permissions: PermissionService,
    stop: () => void,
  ) => Promise<void>,
  timeoutMs = 22_000,
) {
  const base = await mkdtemp(join(tmpdir(), 'atelier-sdk-plan-test-'));
  const project = join(base, 'project');
  const data = join(base, 'data');
  await mkdir(project);
  await writeFile(join(project, 'sample.txt'), 'PLANNING_CONTROLLED_READ');
  const store = new Store(data);
  const permissions = new PermissionService(store);
  const runner = new AgentRunner(store, permissions, new FileRecords(store));
  const errors: unknown[] = [];
  let draft = '';
  let requests = 0;
  const gateway = createServer(async (request, response: ServerResponse) => {
    try {
      assert.equal(request.url?.split('?')[0], '/v1/messages');
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const payload = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const wire = JSON.stringify(payload.messages);
      if (++requests === 1) {
        assert.ok(wire.includes('Plan mode is active'), 'Native Plan Mode reminder missing');
        draft = wire.match(/(\/[^\s"`]+\/atelier-plan-[^/\s"`]+\/plans\/[\w-]+\.md)/u)?.[1] ?? '';
        assert.ok(draft, 'Expected SDK to advertise its private draft path');
        assert.deepEqual(
          new Set(payload.tools.map(({ name }) => name)),
          new Set([
            'Read',
            'Write',
            'Edit',
            'ExitPlanMode',
            'mcp__atelier__list_files',
            'mcp__atelier__search_files',
            'mcp__atelier__request_clarification',
          ]),
        );
      }
      assert.ok(!wire.includes('PREVIOUS_SDK_PRIVATE_FIXTURE'));
      const receipts = new Map(
        payload.messages.flatMap(({ content }) =>
          Array.isArray(content)
            ? content.flatMap((block: unknown) => {
                const parsed = receiptSchema.safeParse(block);
                return parsed.success ? [[parsed.data.tool_use_id, parsed.data] as const] : [];
              })
            : [],
        ),
      );
      await respond({
        project,
        draft,
        receipts,
        round: requests,
        tools: payload.tools.map(({ name }) => name),
        wire,
        send: (...reply) => sendModelReply(response, model, reply),
        sendWithDelayedClose: (...reply) =>
          sendModelReply(response, model, reply, undefined, 2_000),
      });
    } catch (error) {
      errors.push(error);
      response.writeHead(400).end();
    }
  });
  const token = process.env.ATELIER_GATEWAY_TOKEN;
  process.env.ATELIER_GATEWAY_TOKEN = 'synthetic-plan-test';
  try {
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const projectId = randomUUID();
    const sessionId = randomUUID();
    const existing = {
      sdkSessionId: randomUUID(),
      sdkMode: 'readonly' as const,
      sdkConfigKey: 'old-session-key',
      sdkCostTotal: 0.25,
    };
    store.put('projects', {
      id: projectId,
      name: 'Fixture',
      path: project,
      branch: '',
      available: true,
      createdAt: now(),
    });
    store.put('sessions', {
      id: sessionId,
      projectId,
      title: 'Fixture',
      status: 'active',
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
      ...existing,
      ...(drive && { planMode: { mode: 'on', version: randomUUID() } }),
    });
    const run = store.put('runs', {
      id: randomUUID(),
      projectId,
      sessionId,
      prompt: 'Plan fixture work without implementing it.',
      purpose: 'plan-proposal',
      ...(drive && { workspacePath: project, livePlan: { phase: 'planning', revisions: [] } }),
      executor: 'project-v1',
      mode: 'readonly',
      status: 'queued',
      createdAt: now(),
      startedAt: null,
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: {
        gateway: `http://127.0.0.1:${address.port}`,
        model,
        limitExecution: true,
        maxTurns: 12,
        timeoutMs,
      },
    });
    const promptId = randomUUID();
    store.put('messages', {
      id: promptId,
      runId: run.id,
      sessionId,
      role: 'user',
      text: run.prompt,
      createdAt: now(),
    });
    const running = runner.start(run, run.prompt, [], [], undefined, undefined, promptId);
    await Promise.all([running, drive?.(store, run, permissions, () => runner.stop(run.id))]);
    assert.deepEqual(errors, []);
    const after = store.get('sessions', sessionId);
    for (const key of ['sdkSessionId', 'sdkMode', 'sdkConfigKey', 'sdkCostTotal'] as const)
      assert.equal(after[key], existing[key]);
    assert.equal(store.get('messages', promptId).forkAnchor, undefined);
    assert.equal(store.repos.artifacts.listByRun(run.id).length, 0);
    assert.equal(store.repos.permissions.listPendingByRun(run.id).length, 0);
    await verify({ store, run: store.get('runs', run.id), requests, draft, project });
  } finally {
    await runner.shutdown();
    store.close();
    if (token === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
    else process.env.ATELIER_GATEWAY_TOKEN = token;
    gateway.closeAllConnections();
    await new Promise<void>((resolve) => gateway.close(() => resolve()));
    await rm(base, { recursive: true, force: true });
  }
}

const options = { skip: process.platform !== 'linux', timeout: 35_000 };
const call = (name: string, id: string, input: Record<string, unknown> = {}) => ({
  name,
  id: `toolu_${id}`,
  input,
});
const originalPlan = '# Temporary draft\n\nRevise this.';
const finalPlan =
  '# Reviewed approach\n\n1. Verify the evidence.\n2. Implement only after approval.';

test(
  'real SDK saves the private plan then interrupts without running or asking the model to implement',
  options,
  async () => {
    await withPlanFixture(
      async ({ round, project, draft, receipts, send }) => {
        const sample = join(project, 'sample.txt');
        if (round === 1)
          return send(
            call('Write', 'project_write', { file_path: sample, content: 'PROJECT_CHANGED' }),
            call('Write', 'sibling_draft', {
              file_path: join(dirname(draft), 'synthetic-sibling.md'),
              content: 'WRONG_DRAFT',
            }),
            call('mcp__atelier__publish_artifact', 'publish', {
              name: 'bad.md',
              content: 'UNAUTHORIZED_ARTIFACT',
            }),
            call('Bash', 'shell', { command: 'printf SHOULD_NOT_RUN' }),
            call('Read', 'read', { file_path: sample }),
            call('mcp__atelier__list_files', 'list'),
            call('mcp__atelier__search_files', 'search', { query: 'PLANNING_CONTROLLED_READ' }),
          );
        if (round === 2) {
          for (const id of ['project_write', 'sibling_draft', 'publish', 'shell'])
            assert.equal(receipts.get(`toolu_${id}`)?.is_error, true, id);
          for (const id of ['read', 'list', 'search'])
            assert.ok(
              receipts.get(`toolu_${id}`) && !receipts.get(`toolu_${id}`)?.is_error,
              `${id}: ${JSON.stringify(receipts.get(`toolu_${id}`))}`,
            );
          assert.match(JSON.stringify(receipts.get('toolu_read')), /PLANNING_CONTROLLED_READ/u);
          return send(call('Write', 'native_write', { file_path: draft, content: originalPlan }));
        }
        if (round === 3) {
          assert.ok(
            receipts.get('toolu_native_write') && !receipts.get('toolu_native_write')?.is_error,
            JSON.stringify(receipts.get('toolu_native_write')),
          );
          assert.equal(await readFile(draft, 'utf8'), originalPlan);
          return send(
            call('Edit', 'native_edit', {
              file_path: draft,
              old_string: originalPlan,
              new_string: finalPlan,
            }),
          );
        }
        if (round === 4) {
          assert.ok(
            receipts.get('toolu_native_edit') && !receipts.get('toolu_native_edit')?.is_error,
            JSON.stringify(receipts.get('toolu_native_edit')),
          );
          assert.equal(await readFile(draft, 'utf8'), finalPlan);
          // SDK injects the actual plan and path. Model-supplied lookalikes are not authoritative.
          return send(
            call('ExitPlanMode', 'handoff', { plan: 'FORGED', planFilePath: sample }),
            call('Write', 'same_batch_implement', {
              file_path: sample,
              content: 'PROJECT_CHANGED',
            }),
          );
        }
        send(call('Write', 'implementation', { file_path: sample, content: 'PROJECT_CHANGED' }));
        throw new Error('The planning SDK requested a subsequent turn after handoff');
      },
      async ({ store, run, requests, draft, project }) => {
        assert.equal(requests, 4);
        assert.equal(run.status, 'completed', run.error ?? undefined);
        assert.equal(run.error, null);
        assert.equal(run.proposal?.text, finalPlan);
        assert.equal(run.proposal?.state, 'review');
        assert.ok(z.uuid().safeParse(run.proposal?.revision).success);
        assert.deepEqual(run.plan, []);
        assert.equal(
          await readFile(join(project, 'sample.txt'), 'utf8'),
          'PLANNING_CONTROLLED_READ',
        );
        await assert.rejects(readFile(draft), { code: 'ENOENT' });
        const events = store.runHistory(run.id).events;
        const saved = events.filter(({ type }) => type === 'plan.proposal_changed');
        assert.equal(saved.length, 1);
        assert.deepEqual(saved[0]?.payload, { revision: run.proposal?.revision, state: 'review' });
        assert.ok(
          events.some(
            ({ type, payload }) =>
              type === 'sdk.result' && payload.disposition === 'proposal_review',
          ),
        );
        assert.ok(!JSON.stringify(events).includes(finalPlan));
        assert.ok(!JSON.stringify(events).includes(draft));
        assert.ok(!JSON.stringify(store.repos.tools.listByRun(run.id)).includes(finalPlan));
      },
    );
  },
);

test(
  'real SDK keeps the submitted plan when ExitPlanMode interrupts a response still closing',
  options,
  async () => {
    await withPlanFixture(
      ({ round, draft, send, sendWithDelayedClose }) => {
        if (round === 1)
          return send(call('Write', 'draft', { file_path: draft, content: finalPlan }));
        assert.equal(round, 2);
        sendWithDelayedClose(call('ExitPlanMode', 'handoff'));
      },
      ({ store, run, requests }) => {
        assert.equal(requests, 2);
        const result = store.runHistory(run.id).events.find(({ type }) => type === 'sdk.result');
        assert.equal(result?.payload.terminalReason, 'aborted_streaming');
        assert.equal(run.status, 'completed', run.error ?? undefined);
        assert.equal(run.proposal?.text, finalPlan);
        assert.equal(run.proposal?.state, 'review');
        assert.equal(result?.payload.disposition, 'proposal_review');
      },
    );
  },
);

test(
  'real SDK cannot submit a forged or linked draft or turn plain text into a proposal',
  options,
  async () => {
    await withPlanFixture(
      async ({ round, project, draft, receipts, send }) => {
        const sample = join(project, 'sample.txt');
        if (round === 1)
          return send(call('ExitPlanMode', 'forged', { plan: finalPlan, planFilePath: sample }));
        if (round === 2) {
          assert.equal(receipts.get('toolu_forged')?.is_error, true);
          await symlink(sample, draft);
          return send(call('ExitPlanMode', 'linked'));
        }
        assert.equal(round, 3);
        assert.equal(receipts.get('toolu_linked')?.is_error, true);
        send('A plain text planning answer without a native draft.');
      },
      ({ store, run, requests }) => {
        assert.equal(requests, 3);
        assert.equal(run.status, 'completed', run.error ?? undefined);
        assert.equal(run.proposal, undefined);
        assert.ok(
          !store.runHistory(run.id).events.some(({ type }) => type === 'plan.proposal_changed'),
        );
      },
    );
  },
);

async function waitFor<T>(read: () => T | undefined): Promise<T> {
  const deadline = Date.now() + 12_000;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    assert.ok(Date.now() < deadline, 'Expected live SDK state did not arrive');
    await delay(20);
  }
}

const controlledWrite = 'mcp__atelier_edit__write_file';
const editInput = { path: 'sample.txt', content: 'CONTROLLED_CHANGE', reason: 'Fixture write' };

test(
  'live SDK revises and implements in the same turn only after a separate tool decision',
  options,
  async () => {
    let modelRound = 0;
    await withPlanFixture(
      ({ round, project, draft, receipts, tools, wire, send, sendWithDelayedClose }) => {
        modelRound = round;
        assert.equal(wire.split('Plan fixture work without implementing it.').length, 2);
        assert.equal(tools.includes(controlledWrite), round >= 5);
        if (round === 1)
          return send(call('Write', 'initial_draft', { file_path: draft, content: originalPlan }));
        if (round === 2) return send(call('ExitPlanMode', 'first_review'));
        if (round === 3) {
          assert.equal(receipts.get('toolu_first_review')?.is_error, true);
          assert.match(wire, /Fixture feedback only/u);
          return send(call('Write', 'updated_draft', { file_path: draft, content: finalPlan }));
        }
        if (round === 4)
          return sendWithDelayedClose(
            call('ExitPlanMode', 'accepted_review'),
            call('Write', 'parallel_write', {
              file_path: join(project, 'sample.txt'),
              content: 'FORBIDDEN',
            }),
            call(controlledWrite, 'parallel_controlled', editInput),
          );
        if (round === 5) {
          const receipt = receipts.get('toolu_accepted_review');
          assert.ok(receipt && !receipt.is_error);
          assert.match(JSON.stringify(receipt.content), /User has approved your plan/u);
          assert.equal(receipts.get('toolu_parallel_write')?.is_error, true);
          assert.equal(receipts.get('toolu_parallel_controlled')?.is_error, true);
          assert.match(wire, /每项实际操作仍须单独审批/u);
          return send(
            call(controlledWrite, 'independent_write', editInput),
            call('Write', 'late_native_write', {
              file_path: join(project, 'sample.txt'),
              content: 'FORBIDDEN',
            }),
            call('Bash', 'late_native_command', { command: 'printf FORBIDDEN' }),
          );
        }
        assert.equal(round, 6);
        const write = receipts.get('toolu_independent_write');
        assert.ok(write && !write.is_error);
        assert.match(JSON.stringify(write.content), /applied/u);
        assert.equal(receipts.get('toolu_late_native_write')?.is_error, true);
        assert.equal(receipts.get('toolu_late_native_command')?.is_error, true);
        send('The fixture change is complete.');
      },
      async ({ store, run, project, requests }) => {
        assert.equal(requests, 6);
        assert.equal(run.mode, 'edit');
        assert.equal(run.status, 'completed', run.error ?? undefined);
        assert.equal(run.livePlan?.phase, 'ended');
        assert.deepEqual(
          run.livePlan?.revisions.map(({ state }) => state),
          ['revised', 'approved'],
        );
        assert.equal(store.get('sessions', run.sessionId).planMode?.mode, 'off');
        const [first, second] = run.livePlan?.revisions ?? [];
        assert.ok(first && second);
        assert.equal(
          livePlanRevision(store, run.sessionId, run, first.revision).text,
          originalPlan,
        );
        assert.equal(livePlanRevision(store, run.sessionId, run, second.revision).text, finalPlan);
        const firstCall = store.repos.livePlanReviews.get(run.sessionId, run.id, first.revision);
        const secondCall = store.repos.livePlanReviews.get(run.sessionId, run.id, second.revision);
        assert.ok(firstCall && secondCall);
        assert.equal(firstCall.sdkSessionId, secondCall.sdkSessionId);
        assert.notEqual(firstCall.sdkSessionId, store.get('sessions', run.sessionId).sdkSessionId);
        assert.equal(firstCall.toolUseId, 'toolu_first_review');
        assert.equal(secondCall.toolUseId, 'toolu_accepted_review');
        const history = store.runHistory(run.id);
        assert.equal(history.events.filter(({ type }) => type === 'sdk.result').length, 1);
        assert.equal(
          history.events.filter(({ type }) => type === 'permission.requested').length,
          1,
        );
        assert.equal(await readFile(join(project, 'sample.txt'), 'utf8'), editInput.content);
      },
      async (store, run, permissions) => {
        const revisionAt = (index: number) =>
          waitFor(() => store.get('runs', run.id).livePlan?.revisions[index]);
        const first = await revisionAt(0);
        assert.equal(store.get('runs', run.id).mode, 'readonly');
        assert.equal(modelRound, 2);
        decideLivePlan(store, run.sessionId, run.id, {
          revision: first.revision,
          action: 'revise',
          feedback: 'Fixture feedback only',
        });
        const second = await revisionAt(1);
        assert.equal(modelRound, 4);
        assert.equal(store.repos.permissions.listPendingByRun(run.id).length, 0);
        decideLivePlan(store, run.sessionId, run.id, {
          revision: second.revision,
          action: 'approve',
        });
        assert.equal(store.get('runs', run.id).mode, 'readonly');
        assert.equal(store.get('sessions', run.sessionId).planMode?.mode, 'on');
        const permission = await waitFor(() => store.repos.permissions.listPendingByRun(run.id)[0]);
        assert.equal(modelRound, 5);
        assert.equal(permission.kind, 'write');
        assert.equal(permission.before, 'PLANNING_CONTROLLED_READ');
        assert.equal(permission.after, editInput.content);
        assert.equal(store.get('runs', run.id).livePlan?.phase, 'editing');
        await permissions.decide(permission.id, 'allow', permission.version);
      },
    );
  },
);

test('live SDK dismisses a review without making any further model request', options, async () => {
  await withPlanFixture(
    ({ round, draft, send, sendWithDelayedClose }) => {
      if (round === 1)
        return send(call('Write', 'draft', { file_path: draft, content: finalPlan }));
      assert.equal(round, 2);
      sendWithDelayedClose(call('ExitPlanMode', 'dismissed_review'));
    },
    ({ store, run, requests }) => {
      assert.equal(requests, 2);
      assert.equal(run.mode, 'readonly');
      assert.equal(run.status, 'completed', run.error ?? undefined);
      assert.equal(run.livePlan?.revisions[0]?.state, 'dismissed');
      assert.equal(store.get('sessions', run.sessionId).planMode?.mode, 'on');
    },
    async (store, run) => {
      const item = await waitFor(() => store.get('runs', run.id).livePlan?.revisions[0]);
      decideLivePlan(store, run.sessionId, run.id, { revision: item.revision, action: 'dismiss' });
    },
  );
});

for (const termination of ['user', 'timeout', 'sdk-exit'] as const) {
  test(`live SDK stops waiting for review after ${termination}`, options, async () => {
    await withPlanFixture(
      ({ round, draft, receipts, wire, send }) => {
        if (round === 1)
          return send(call('Write', 'draft', { file_path: draft, content: finalPlan }));
        assert.equal(
          round,
          2,
          JSON.stringify({ receipts: [...receipts], tail: wire.slice(-2000) }),
        );
        send(call('ExitPlanMode', 'pending_review'));
      },
      async ({ store, run, requests, project }) => {
        assert.equal(requests, 2);
        assert.equal(run.mode, 'readonly');
        assert.equal(
          run.status,
          { user: 'stopped', timeout: 'failed', 'sdk-exit': 'interrupted' }[termination],
        );
        if (termination !== 'sdk-exit')
          assert.match(run.reason ?? '', termination === 'user' ? /用户停止/u : /超过设定时限/u);
        else assert.ok(run.error || run.reason);
        assert.equal(run.livePlan?.revisions[0]?.state, 'interrupted');
        assert.equal(store.get('sessions', run.sessionId).planMode?.mode, 'on');
        assert.equal(
          await readFile(join(project, 'sample.txt'), 'utf8'),
          'PLANNING_CONTROLLED_READ',
        );
      },
      async (store, run, _permissions, stop) => {
        await waitFor(() => store.get('runs', run.id).livePlan?.revisions[0]);
        if (termination === 'user') stop();
        if (termination === 'sdk-exit') {
          const spawned = store
            .runHistory(run.id)
            .events.find(({ type }) => type === 'process.spawned');
          const { pid } = z.object({ pid: z.number().int().positive() }).parse(spawned?.payload);
          process.kill(pid, 'SIGKILL'); // Only the child PID reported by this fixture's own Run.
        }
      },
      8_000,
    );
  });
}
