/**
 * @file 验证父主会话等待团队时，真实 SDK 接收用户纠偏并继续原子线程。
 * @implementation 两个本地 SSE 模型替身留住第一个子轮，按用户输入、等待回执和子轮确认顺序驱动 SDK。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const parentModel = 'fixture-main';
const childModel = 'fixture-child';
const parentCorrection = 'USER_CORRECTION_FIXTURE';
const childCorrection = 'CHILD_CORRECTION_FIXTURE';
const request = z.object({ model: z.string(), messages: z.array(z.unknown()) });
const parentTool = (name: string, id: string, input: FixtureTool['input']): [FixtureTool] => [
  { name: 'mcp__atelier__' + name, id: 'toolu_' + id, input },
];

test(
  'SDK pulls the user correction during team wait and the same child receives it',
  { timeout: 40_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-team-steer-'));
    const workspace = join(root, 'work');
    await mkdir(workspace);
    const store = new Store(join(root, 'db'));
    const previousHome = process.env.HOME;
    const previous = process.env.ATELIER_GATEWAY_TOKEN;
    process.env.HOME = root;
    process.env.ATELIER_GATEWAY_TOKEN = 'fixture-only';
    const errors: unknown[] = [];
    let firstChild: ServerResponse | undefined;
    let childCorrected = false;
    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const part of req) chunks.push(Buffer.from(part));
        const { model, messages } = request.parse(JSON.parse(Buffer.concat(chunks).toString()));
        const history = JSON.stringify(messages);
        if (model === childModel) {
          if (history.includes(childCorrection)) {
            childCorrected = true;
            sendModelReply(res, model, 'CHILD_VERIFIED_CORRECTION');
          } else {
            assert.equal(firstChild, undefined);
            firstChild = res;
          }
          return;
        }
        assert.equal(model, parentModel);
        if (history.includes('toolu_final_wait')) {
          assert.match(history, /CHILD_VERIFIED_CORRECTION/);
          assert.match(history, /acknowledged/);
          sendModelReply(res, model, 'PARENT_VERIFIED_CORRECTION');
        } else if (history.includes('toolu_forward')) {
          assert.match(history, /queued|delivering|acknowledged/);
          assert.ok(firstChild);
          sendModelReply(firstChild, childModel, 'CHILD_FIRST_RESULT');
          sendModelReply(res, model, parentTool('wait_agent', 'final_wait', { ids: ['reader'] }));
        } else if (history.includes('toolu_wait')) {
          assert.match(history, /steered/);
          assert.match(history, new RegExp(parentCorrection));
          sendModelReply(
            res,
            model,
            parentTool('send_message', 'forward', {
              id: 'reader',
              message: { id: 'fix', text: childCorrection },
            }),
          );
        } else if (history.includes('toolu_spawn')) {
          sendModelReply(res, model, parentTool('wait_agent', 'wait', { ids: ['reader'] }));
        } else {
          sendModelReply(
            res,
            model,
            parentTool('spawn_agent', 'spawn', {
              id: 'reader',
              name: 'Read',
              prompt: 'Inspect the project',
              readOnly: true,
              model: childModel,
            }),
          );
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, parentModel, 'Fixture assertion failed.');
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
    t.after(async () => {
      await runner.shutdown();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      store.close();
      await rm(root, { recursive: true, force: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      if (previous === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = previous;
    });
    const project = store.put('projects', {
      id: randomUUID(),
      name: 'Fixture',
      path: workspace,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'Fixture',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const run = store.put('runs', {
      id: randomUUID(),
      sessionId: session.id,
      projectId: project.id,
      prompt: 'Delegate a read',
      mode: 'edit',
      executor: 'project-v1',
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
        model: parentModel,
        timeoutMs: 30_000,
        maxTurns: 12,
        limitExecution: true,
      },
    });
    runner.teamModelCatalog = async () => ({
      config: run.config,
      catalog: {
        defaultModel: parentModel,
        routesAvailable: true,
        models: [{ id: childModel }],
        discovery: {
          routes: { status: 'ready', modelCount: 1 },
          codex: { status: 'skipped', modelCount: 0 },
        },
      },
    });
    const finished = runner.start(run, run.prompt);
    for (let tries = 0; tries < 300; tries++) {
      if (
        firstChild &&
        runner.canInsertNext(run.id) &&
        store.list('tools').some((tool) => tool.id.endsWith('toolu_wait') && !tool.endedAt)
      )
        break;
      await pause(20);
    }
    assert.ok(firstChild, JSON.stringify(errors));
    assert.equal(runner.canInsertNow(run.id), true);
    assert.equal(runner.canInsertNext(run.id), true);
    let dispatched = 0;
    let confirmed = 0;
    await runner.insert(run.id, {
      id: randomUUID(),
      text: parentCorrection,
      priority: 'now',
      dispatched() {
        dispatched++;
      },
      confirmed() {
        confirmed++;
      },
      released() {},
    });
    await finished;
    assert.deepEqual(errors, []);
    assert.equal(dispatched, 1);
    assert.equal(confirmed, 1);
    assert.equal(childCorrected, true);
    const snapshot = store.sessionSnapshots.read(session.id);
    assert.equal(store.get('runs', run.id).status, 'completed');
    assert.ok(
      snapshot.tools.some(
        (tool) => tool.id.endsWith('toolu_wait') && tool.output.includes('steered'),
      ),
    );
    assert.equal(snapshot.subagents.length, 1);
    assert.match(snapshot.subagents[0]?.summary ?? '', /CHILD_VERIFIED_CORRECTION/);
  },
);
