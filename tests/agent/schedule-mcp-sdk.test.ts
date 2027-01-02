/**
 * @file 验证定时任务工具的 SDK 输入解析与一次性票据校验。
 * @implementation 用实际 AgentRunner、回环模型及临时 SQLite 检查默认值、规范化、无效输入和票据拒绝。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AgentProfiles } from '../../server/infra/agent/profiles.js';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { ProjectExtensions } from '../../server/infra/skills/extensions.js';
import { createScheduleService } from '../../server/modules/schedules/service.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now, type Run } from '../../shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const model = 'schedule-sdk-fixture';
const createTool = 'mcp__atelier__create_scheduled_task';
const listTool = 'mcp__atelier__list_scheduled_tasks';
const interval = { kind: 'interval', everySeconds: 1800 };
const common = { prompt: 'Report fixture status', mode: 'readonly', notifyPolicy: 'always' };
const cases: FixtureTool[] = [
  {
    id: 'toolu_interval',
    name: createTool,
    input: { ...common, title: 'Interval fixture', timing: interval },
  },
  {
    id: 'toolu_daily',
    name: createTool,
    input: { ...common, title: '  Daily fixture  ', timing: { kind: 'daily', time: '09:00' } },
  },
  {
    id: 'toolu_invalid',
    name: createTool,
    input: { ...common, title: 'Invalid fixture', timing: { ...interval, everySeconds: 1 } },
  },
  {
    id: 'toolu_unknown',
    name: createTool,
    input: { ...common, title: 'Unknown fixture', timing: interval, unknownField: true },
  },
  { id: 'toolu_list', name: listTool, input: {} },
  { id: 'toolu_list_files', name: 'Glob', input: { pattern: '*' } },
];
const messagesSchema = z.object({ messages: z.array(z.object({ content: z.unknown() })) });
const receiptSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  is_error: z.boolean().optional(),
  content: z.unknown(),
});

test(
  'real SDK creates schedules with omitted defaults without admitting invalid input',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-schedule-mcp-sdk-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const store = new Store(join(dir, 'data'));
    const schedules = createScheduleService({
      store,
      agents: new AgentProfiles(store, new ProjectExtensions(store, false)),
    });
    const runner = new AgentRunner(
      store,
      new PermissionService(store),
      new FileRecords(store),
      undefined,
      undefined,
      undefined,
      undefined,
      {
        ...schedules,
        trigger: () => {
          throw new Error('Unexpected schedule dispatch in fixture');
        },
      },
    );
    const errors: unknown[] = [];
    const receipts = new Map<string, z.infer<typeof receiptSchema>>();
    let requests = 0;
    const gateway = createServer(async (request, response) => {
      try {
        assert.equal(request.url?.split('?')[0], '/v1/messages');
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = messagesSchema.parse(JSON.parse(Buffer.concat(chunks).toString()));
        if (++requests === 1) {
          sendModelReply(response, model, cases);
          return;
        }
        for (const { content } of body.messages) {
          if (!Array.isArray(content)) continue;
          for (const block of content) {
            const parsed = receiptSchema.safeParse(block);
            if (parsed.success) receipts.set(parsed.data.tool_use_id, parsed.data);
          }
        }
        sendModelReply(response, model, 'Fixture complete');
      } catch (error) {
        errors.push(error);
        response.writeHead(400).end();
      }
    });
    const previousToken = process.env.ATELIER_GATEWAY_TOKEN;
    process.env.ATELIER_GATEWAY_TOKEN = 'synthetic-schedule-test';
    try {
      await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');
      store.put('projects', {
        id: 'fixture-project',
        name: 'Fixture',
        path: projectPath,
        branch: '',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: 'fixture-session',
        projectId: 'fixture-project',
        title: 'Fixture',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
      store.projectSessionRefs.attach('fixture-project', session.id, session.createdAt);
      const run: Run = store.put('runs', {
        id: 'fixture-run',
        projectId: 'fixture-project',
        sessionId: 'fixture-session',
        prompt: 'Create the fixture schedules.',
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
          maxTurns: 4,
          timeoutMs: 30_000,
        },
      });
      await runner.start(run, run.prompt);
      assert.deepEqual(errors, []);
      const finished = store.get('runs', run.id);
      assert.equal(finished.status, 'completed', finished.error ?? undefined);
      assert.equal(requests, 2);
      for (const id of ['toolu_interval', 'toolu_daily', 'toolu_list', 'toolu_list_files']) {
        const result = receipts.get(id);
        assert.ok(result && !result.is_error, `${id}: ${JSON.stringify(result)}`);
      }
      for (const id of ['toolu_invalid', 'toolu_unknown']) {
        assert.equal(receipts.get(id)?.is_error, true, id);
      }
      const tasks = schedules.list({ projectId: run.projectId! });
      assert.equal(tasks.length, 2);
      const intervalTask = tasks.find(({ title }) => title === 'Interval fixture');
      const dailyTask = tasks.find(({ title }) => title === 'Daily fixture');
      assert.ok(intervalTask && dailyTask);
      assert.equal(intervalTask.timing.kind, 'interval');
      assert.equal(intervalTask.timing.everySeconds, 1800);
      assert.ok(intervalTask.timing.anchorAt && intervalTask.nextRunAt);
      assert.equal(
        Date.parse(intervalTask.nextRunAt) - Date.parse(intervalTask.timing.anchorAt),
        1_800_000,
      );
      assert.deepEqual(dailyTask.timing, { kind: 'daily', time: '09:00', everyDays: 1 });
      assert.equal(intervalTask.targetMode, 'new_once');
      assert.equal(intervalTask.executionPreference, 'project-v1');
      assert.equal(intervalTask.notifyPolicy, 'always');
      assert.equal(intervalTask.mode, 'readonly');
    } finally {
      await runner.shutdown();
      if (previousToken === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = previousToken;
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
