/**
 * @file 验证提案调查在真实 SDK、SQLite 与运行时权限边界上的行为。
 * @implementation 接收时解析点名快照，以本地固定 SSE 回环驱动子任务读取、原生评审和实施后重放，隔离 HOME、角色和项目。
 * @updated 2027-01-01T00:34:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { decideLivePlan } from '#server/modules/runs/plan/live-review.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import {
  ClaudeAgentSdkAdapter,
  type AgentRuntimeStartParams,
} from '#server/modules/runs/sdk/runtime-adapter.js';
import { prepareSubagentBindings } from '#server/modules/subagents/index.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';
import { sendModelReply } from './fixtures/subagent-gateway.js';

const model = 'fixture-proposal';
const request = z.object({
  model: z.literal(model),
  system: z.unknown(),
  messages: z.array(z.object({ content: z.unknown() })),
  tools: z.array(z.object({ name: z.string() })),
});
const receipt = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  is_error: z.boolean().optional(),
});
const spawn = {
  description: 'Investigate sample',
  prompt: 'CHILD_TASK',
  subagent_type: 'reviewer',
};
const tool = (name: string, id: string, input: Record<string, unknown>) => ({
  name,
  id: `toolu_${id}`,
  input,
});
const denied = z.object({
  hookSpecificOutput: z.object({ permissionDecision: z.literal('deny') }),
});

for (const scenario of [
  'enabled',
  'disabled',
  'context',
  'missing',
  'global-off',
  'unverified',
  'unavailable',
  'detached',
  'worker',
  'legacy',
  'narrow',
  'skip',
] as const) {
  test(
    `proposal SDK investigation: ${scenario}`,
    { timeout: 40_000, skip: process.platform !== 'linux' },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), 'atelier-plan-probe-'));
      const workspace = join(root, 'project');
      const roles = join(workspace, '.claude', 'agents');
      const sample = join(workspace, 'sample.txt');
      const outside = join(root, 'outside.txt');
      const env = {
        HOME: root,
        ATELIER_USER_CLAUDE_AGENTS_DIR: join(root, 'personal'),
        ATELIER_GATEWAY_TOKEN: 'fixture',
        ATELIER_ENABLE_PLAN_SUBAGENTS: scenario === 'disabled' ? undefined : '1',
        ATELIER_DISABLE_SUBAGENTS: scenario === 'global-off' ? '1' : undefined,
      };
      const previous = Object.keys(env).map((key) => [key, process.env[key]] as const);
      t.after(async () => {
        for (const [key, value] of previous)
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        await rm(root, { recursive: true, force: true });
      });
      for (const [key, value] of Object.entries(env))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      await mkdir(roles, { recursive: true });
      await writeFile(sample, 'FIXTURE_EVIDENCE');
      await writeFile(outside, 'PRIVATE_FIXTURE');
      await symlink(outside, join(workspace, 'link.txt'));
      await link(outside, join(workspace, 'hard.txt'));
      await writeFile(join(workspace, '.env'), 'PRIVATE_FIXTURE');
      const narrow = scenario === 'narrow';
      const toolsSpec = narrow ? 'Read, Write' : 'Read, Glob, Grep, Write, Bash';
      await writeFile(
        join(roles, 'reviewer.md'),
        `---\nname: reviewer\ndescription: Inspect sample\ntools: ${toolsSpec}\nmodel: inherit\n---\nROLE_FIXTURE\n`,
      );
      const store = new Store(join(root, 'data'));
      const projectId = randomUUID();
      const sessionId = randomUUID();
      const runId = randomUUID();
      const live = scenario === 'enabled';
      const enabled = live || scenario === 'legacy' || narrow;
      const exposed = enabled || scenario === 'skip';
      const expectedTools = new Set(narrow ? ['Read'] : ['Read', 'Glob', 'Grep']);
      const missing = scenario === 'missing' || scenario === 'worker' || scenario === 'skip';
      const errors: unknown[] = [];
      let draft = '';
      let childRounds = 0;
      let rounds = 0;
      let checked = false;
      const gateway = createServer(async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const part of req) chunks.push(Buffer.from(part));
          const body = request.parse(JSON.parse(Buffer.concat(chunks).toString()));
          const messages = JSON.stringify(body.messages);
          const tools = body.tools.map(({ name }) => name);
          const system = JSON.stringify(body.system);
          const results = body.messages.flatMap(({ content }) =>
            Array.isArray(content)
              ? content.flatMap((block: unknown) => {
                  const parsed = receipt.safeParse(block);
                  return parsed.success ? [parsed.data] : [];
                })
              : [],
          );
          const rejected = (id: string) =>
            assert.equal(results.find((r) => r.tool_use_id === `toolu_${id}`)?.is_error, true, id);
          const send = (...reply: Array<string | ReturnType<typeof tool>>) =>
            sendModelReply(res, model, reply);
          if (system.includes('ROLE_FIXTURE')) {
            assert.ok(enabled);
            assert.match(messages, /CHILD_TASK/);
            assert.deepEqual(new Set(tools), expectedTools);
            if (++childRounds === 1)
              return send(
                tool('Read', 'sample', { file_path: sample }),
                tool('Glob', 'glob', { pattern: '*.txt' }),
                tool('Grep', 'grep', { pattern: 'FIXTURE', path: sample }),
                tool('Read', 'outside', { file_path: outside }),
                tool('Read', 'link', { file_path: join(workspace, 'link.txt') }),
                tool('Grep', 'outside_grep', { pattern: 'FIXTURE', path: outside }),
                tool('Glob', 'outside_glob', { pattern: '../*.txt' }),
                tool('Grep', 'recursive', { pattern: 'FIXTURE', output_mode: 'content' }),
                tool('Grep', 'directory', {
                  pattern: 'FIXTURE',
                  path: workspace,
                  output_mode: 'content',
                }),
                tool('Grep', 'hard', {
                  pattern: 'FIXTURE',
                  path: join(workspace, 'hard.txt'),
                  output_mode: 'content',
                }),
                tool('Write', 'child_write', { file_path: sample, content: 'BAD' }),
                tool('ExitPlanMode', 'child_submit', {}),
                tool('Agent', 'nested', spawn),
                tool('mcp__atelier__request_clarification', 'child_mcp', { question: 'BAD' }),
              );
            for (const id of [
              'recursive',
              'directory',
              'hard',
              'child_write',
              'child_submit',
              'nested',
              'child_mcp',
            ])
              rejected(id);
            rejected('outside');
            rejected('link');
            rejected('outside_grep');
            rejected('outside_glob');
            assert.match(messages, /FIXTURE_EVIDENCE/);
            assert.doesNotMatch(messages, /PRIVATE_FIXTURE/);
            if (narrow) {
              rejected('glob');
              rejected('grep');
            }
            for (const id of narrow ? ['sample'] : ['sample', 'glob', 'grep'])
              assert.ok(
                results.some((r) => r.tool_use_id === `toolu_${id}` && !r.is_error),
                id,
              );
            return send('CHILD_REPORT');
          }
          if (++rounds === 1) {
            assert.equal(tools.includes('Agent'), exposed);
            if (scenario === 'skip') return send(tool('ExitPlanMode', 'premature', {}));
            if (!enabled) return send('NO_DELEGATION');
            assert.match(system, /reviewer/);
            draft =
              messages.match(/(\/[^\s"`]+\/atelier-plan-[^/\s"`]+\/plans\/[\w-]+\.md)/u)?.[1] ?? '';
            assert.ok(draft);
            return send(
              tool('Agent', 'background', { ...spawn, run_in_background: true }),
              tool('Agent', 'worker', { ...spawn, subagent_type: 'atelier-worker' }),
              tool('Agent', 'spawn', spawn),
            );
          }
          if (scenario === 'skip') {
            rejected('premature');
            return send('NO_REPORT');
          }
          if (rounds === 2) {
            rejected('background');
            rejected('worker');
            assert.match(messages, /CHILD_REPORT/);
            return send(
              tool('Write', 'draft', { file_path: draft, content: '# Proposal\nInspect sample.' }),
            );
          }
          if (rounds === 3) return send(tool('ExitPlanMode', 'submit', {}));
          if (rounds === 4) {
            assert.equal(store.get('runs', runId).livePlan?.phase, 'editing');
            return send(tool('Agent', 'late', spawn));
          }
          rejected('late');
          return send('DONE');
        } catch (error) {
          errors.push(error);
          res.writeHead(400).end();
        }
      });
      await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');
      class Inspect extends ClaudeAgentSdkAdapter {
        override start(params: AgentRuntimeStartParams) {
          assert.equal(params.toolOptions.permissionMode, 'plan');
          assert.deepEqual(
            Object.keys(params.toolOptions.agents ?? {}),
            exposed ? ['reviewer'] : [],
          );
          const hooks = params.hooks?.PreToolUse?.[0]?.hooks;
          const pre = hooks?.[0];
          assert.ok(hooks && pre);
          hooks[0] = async (event, id, options) => {
            if (event.hook_event_name === 'PreToolUse') {
              const probe = async (tool_name: string, tool_input: Record<string, unknown>) => {
                const tool_use_id = randomUUID();
                const reply = await pre(
                  { ...event, tool_name, tool_input, tool_use_id },
                  tool_use_id,
                  options,
                );
                if (!denied.safeParse(reply).success) errors.push(`Allowed ${tool_name}`);
              };
              if (event.tool_use_id === 'toolu_premature') {
                const blocked = await pre(event, id, options);
                if (!denied.safeParse(blocked).success) errors.push('Allowed premature exit');
                return blocked;
              }
              if (event.tool_use_id === 'toolu_spawn') {
                await probe('Agent', { ...spawn, run_in_background: true });
                for (const subagent_type of ['atelier-worker', 'atelier-explore', 'other'])
                  await probe('Agent', { ...spawn, subagent_type });
              }
              if (event.tool_use_id === 'toolu_sample' && event.agent_id) {
                if (narrow) await probe('Glob', { pattern: '*.txt' });
                for (const name of [
                  'Agent',
                  'Task',
                  'ExitPlanMode',
                  'Write',
                  'Edit',
                  'Bash',
                  'ToolSearch',
                  'mcp__atelier__request_clarification',
                  'mcp__atelier_edit__delete_file',
                ])
                  await probe(
                    name,
                    name === 'Agent' ? spawn : { file_path: draft, content: 'BAD' },
                  );
                store.update('projects', projectId, { available: false });
                try {
                  await probe('Read', { file_path: sample });
                } finally {
                  store.update('projects', projectId, { available: true });
                }
                store.projectSessionRefs.detach(projectId, sessionId);
                try {
                  await probe('Read', { file_path: sample });
                } finally {
                  store.projectSessionRefs.attach(projectId, sessionId, now());
                }
                checked = true;
              }
            }
            return pre(event, id, options);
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
        scenario === 'unverified'
          ? undefined
          : async (run) => {
              assert.equal(run.workspacePath, workspace);
            },
        undefined,
        undefined,
        new Inspect(),
      );
      t.after(async () => {
        await runner.shutdown();
        store.close();
        gateway.closeAllConnections();
        await new Promise<void>((resolve) => gateway.close(() => resolve()));
      });
      store.put('projects', {
        id: projectId,
        path: workspace,
        name: 'Fixture',
        available: scenario !== 'unavailable',
        branch: '',
        createdAt: now(),
      });
      store.put('sessions', {
        id: sessionId,
        projectId,
        title: 'Fixture',
        status: 'active',
        draft: emptyDraft(),
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        planMode: { mode: 'on', version: randomUUID() },
      });
      if (scenario !== 'detached') store.projectSessionRefs.attach(projectId, sessionId, now());
      const prompt =
        scenario === 'context'
          ? '`@agent-reviewer`'
          : scenario === 'missing'
            ? '@agent-missing'
            : scenario === 'worker'
              ? '@agent-atelier-worker'
              : '@agent-reviewer Inspect';
      const targets = prepareSubagentBindings(
        { text: prompt, mode: 'readonly', purpose: 'plan-proposal' },
        store.get('sessions', sessionId),
        'project-v1',
        () => [],
      );
      const subagentBindings = await targets?.resolve({
        projectId,
        projectRoot: workspace,
        workingDirectory: workspace,
        mode: 'readonly',
      });
      const run = store.put('runs', {
        id: runId,
        subagentBindings,
        sessionId,
        projectId,
        prompt,
        purpose: 'plan-proposal',
        mode: 'readonly',
        executor: 'project-v1',
        workspacePath: workspace,
        ...((live || !enabled) && { livePlan: { phase: 'planning', revisions: [] } }),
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
          timeoutMs: 25000,
        },
      });
      const running = runner.start(run, `${prompt}\nContext: @agent-reviewer`);
      if (live)
        for (;;) {
          const current = store.get('runs', runId);
          if (current.endedAt) break;
          if (errors.length) {
            runner.stop(runId);
            break;
          }
          const item = current.livePlan?.revisions[0];
          if (item) {
            decideLivePlan(store, sessionId, runId, { revision: item.revision, action: 'approve' });
            break;
          }
          await delay(20);
        }
      await running;
      assert.deepEqual(errors, []);
      const final = store.get('runs', runId);
      const snapshot = store.sessionSnapshots.read(sessionId);
      assert.equal(final.status, missing ? 'failed' : 'completed', final.error ?? '');
      if (missing) assert.match(final.error ?? '', /未派发/);
      assert.equal(rounds, live ? 5 : enabled ? 3 : exposed ? 2 : 1);
      assert.equal(childRounds, enabled ? 2 : 0);
      assert.equal(snapshot.subagents.length, enabled ? 1 : 0);
      if (enabled) {
        assert.ok(checked);
        if (live) assert.equal(final.livePlan?.revisions[0]?.state, 'approved');
        else assert.equal(final.proposal?.state, 'review');
        const child = snapshot.subagents[0];
        assert.ok(child);
        assert.equal(child.agentType, 'reviewer');
        assert.equal(child.summary, 'CHILD_REPORT');
        assert.deepEqual(
          new Set(snapshot.tools.filter((t) => t.subagentId === child.id).map((t) => t.name)),
          expectedTools,
        );
      }
      assert.equal(await readFile(sample, 'utf8'), 'FIXTURE_EVIDENCE');
      assert.equal(store.repos.permissions.listPendingByRun(runId).length, 0);
    },
  );
}
