/**
 * @file 验证点名派发的真实 SDK 请求、任务归属和父运行回执。
 * @implementation 使用临时项目、隔离用户目录和固定 SSE 回环，区分本轮点名、附加资料、漏派与不可用。
 * @updated 2027-01-02T02:12:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { listSubagents } from '#server/modules/subagents/index.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import {
  ClaudeAgentSdkAdapter,
  type AgentRuntimeStartParams,
} from '#server/modules/runs/sdk/runtime-adapter.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type Run } from '#shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const model = 'fixture-dynamic';
const requestSchema = z.object({
  model: z.string(),
  messages: z.array(z.unknown()),
  system: z.unknown(),
  tools: z.array(z.object({ name: z.string() })),
});

for (const scenario of [
  'dispatch',
  'auto',
  'native',
  'partial',
  'skip',
  'unavailable',
  'context',
] as const) {
  test(`dynamic SDK delegation: ${scenario}`, { timeout: 40_000 }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-dynamic-'));
    const projectPath = join(dir, 'project');
    const roles = join(projectPath, '.claude', 'agents');
    const sample = join(projectPath, 'sample.txt');
    const env = {
      HOME: dir,
      ATELIER_USER_CLAUDE_AGENTS_DIR: join(dir, 'personal-agents'),
      ATELIER_GATEWAY_TOKEN: 'fixture-only',
    };
    const previous = Object.entries(env).map(([name]) => [name, process.env[name]] as const);
    Object.assign(process.env, env);
    t.after(async () => {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await rm(dir, { recursive: true, force: true });
    });
    await mkdir(roles, { recursive: true });
    await writeFile(sample, 'SAMPLE_EVIDENCE');
    for (const name of ['audit-api', 'audit-ui', 'context-only']) {
      await writeFile(
        join(roles, `${name}.md`),
        `---\nname: ${name}\ndescription: Inspect interfaces\ntools: Read\nmodel: inherit\n---\nROLE_${name}\n`,
      );
    }
    const prompt = {
      auto: '把读取文件首行的任务分配给合适的子代理',
      dispatch: '@agent-audit-api 检查接口',
      native: '@agent-audit-api 检查接口',
      partial: '@agent-audit-api 和 @agent-audit-ui 分别检查',
      skip: '@agent-audit-api 检查接口',
      unavailable: '@agent-missing-role 检查接口',
      context: '检查接口',
    }[scenario];
    const dispatch = scenario === 'auto' || scenario === 'partial' || scenario === 'dispatch';
    const errors: unknown[] = [];
    let parentSystem = '';
    let childRead = false;
    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const part of req) chunks.push(Buffer.from(part));
        const body = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString()));
        const messages = JSON.stringify(body.messages);
        const system = JSON.stringify(body.system);
        assert.equal(body.model, model);
        if (system.includes('ROLE_audit-api')) {
          assert.ok(dispatch);
          assert.match(messages, /CHILD_TASK/);
          assert.doesNotMatch(messages, /context-only/);
          assert.deepEqual(
            body.tools.map(({ name }) => name),
            ['Read'],
          );
          if (!messages.includes('toolu_read')) {
            sendModelReply(res, model, [
              { name: 'Read', id: 'toolu_read', input: { file_path: sample } },
            ]);
          } else {
            assert.match(messages, /SAMPLE_EVIDENCE/);
            childRead = true;
            sendModelReply(res, model, 'CHILD_REPORT');
          }
        } else {
          parentSystem = system;
          if (dispatch && !messages.includes('toolu_spawn')) {
            sendModelReply(res, model, [
              {
                name: 'Agent',
                id: 'toolu_spawn',
                input: {
                  description: 'Inspect sample',
                  prompt: 'CHILD_TASK',
                  subagent_type: 'audit-api',
                  run_in_background: false,
                },
              },
            ]);
          } else sendModelReply(res, model, 'PARENT_CLAIMS_COMPLETION');
        }
      } catch (error) {
        errors.push(error);
        res.writeHead(400).end();
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const store = new Store(join(dir, 'data'));
    const inspected: string[] = [];
    class InspectingAdapter extends ClaudeAgentSdkAdapter {
      override start(params: AgentRuntimeStartParams) {
        const names = Object.keys(params.toolOptions.agents ?? {});
        assert.ok(!names.includes('context-only'));
        const pre = params.hooks?.PreToolUse?.[0]?.hooks;
        const authorize = pre?.[0];
        assert.ok(pre && authorize);
        pre[0] = async (event, id, options) => {
          if (
            event.hook_event_name === 'PreToolUse' &&
            event.tool_name === 'Read' &&
            event.agent_id
          ) {
            // Reuse the real SDK actor while live: neither the builtin explore set nor another role's tools apply.
            for (const tool_name of [
              'Grep',
              'ToolSearch',
              'Agent',
              'mcp__atelier__preview_subagent',
            ]) {
              const tool_use_id = `blocked_${tool_name}`;
              const reply = await authorize(
                { ...event, tool_name, tool_use_id, tool_input: { pattern: 'sample' } },
                tool_use_id,
                options,
              );
              const decision = z
                .object({ hookSpecificOutput: z.object({ permissionDecision: z.literal('deny') }) })
                .safeParse(reply);
              if (decision.success) inspected.push(tool_name);
            }
          }
          return authorize(event, id, options);
        };
        return super.start(params);
      }
    }
    const runner = new AgentRunner(
      store,
      new PermissionService(store),
      new FileRecords(store),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      new InspectingAdapter(),
    );
    t.after(async () => {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    });
    const project = store.put('projects', {
      id: randomUUID(),
      name: 'Fixture',
      path: projectPath,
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
    const picked = (
      await listSubagents({
        projectId: project.id,
        projectRoot: projectPath,
        profiles: [],
        mode: 'edit',
      })
    ).items.find((i) => i.slug === 'audit-api');
    assert.ok(picked);
    const grants = [
      { id: picked.id, slug: picked.slug, source: picked.source, version: picked.version },
    ];
    if (scenario === 'auto') store.update('projects', project.id, { autoSubagents: grants });
    const run: Run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt,
      ...(scenario === 'auto' ? { subagentBindings: grants } : {}),
      mode: scenario === 'native' || scenario === 'auto' ? 'edit' : 'readonly',
      executor: scenario === 'native' ? 'native-v1' : 'project-v1',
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
        maxTurns: 10,
        timeoutMs: 25_000,
      },
    });
    await runner.start(run, `${prompt}\n附加资料：@agent-context-only`);
    assert.deepEqual(errors, []);
    const final = store.get('runs', run.id);
    const snapshot = store.sessionSnapshots.read(session.id);
    assert.ok(!/context-only|ROLE_audit-api/.test(parentSystem));
    if (scenario !== 'context')
      assert.ok(
        parentSystem.includes(scenario === 'unavailable' ? 'missing-role' : 'audit-api'),
        final.error ?? '缺少点名指令',
      );
    assert.equal(snapshot.subagents.length, dispatch ? 1 : 0, JSON.stringify(final.error));
    if (dispatch) {
      assert.ok(childRead);
      assert.deepEqual(inspected, [
        'Grep',
        'ToolSearch',
        'Agent',
        'mcp__atelier__preview_subagent',
      ]);
      const [child] = snapshot.subagents;
      assert.equal(child?.agentType, 'audit-api');
      assert.equal(child?.displayName, 'audit-api');
      assert.equal(child?.roleSource, 'project_file');
      assert.match(child?.roleVersion ?? '', /^[a-f0-9]{64}$/);
      assert.equal(child?.summary, 'CHILD_REPORT');
      assert.equal(snapshot.tools.find((tool) => tool.name === 'Read')?.subagentId, child?.id);
    }
    if (scenario === 'auto' || scenario === 'dispatch' || scenario === 'context') {
      assert.equal(final.status, 'completed', final.error ?? '');
    } else {
      assert.equal(final.status, 'failed');
      assert.match(final.error ?? '', /未派发/);
      assert.match(
        final.error ?? '',
        scenario === 'unavailable'
          ? /missing-role/
          : scenario === 'partial'
            ? /audit-ui/
            : /audit-api/,
      );
      if (scenario === 'partial') assert.doesNotMatch(final.error ?? '', /audit-api/);
    }
  });
}
