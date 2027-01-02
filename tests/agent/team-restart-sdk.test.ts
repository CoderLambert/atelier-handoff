/**
 * @file 验证真实 SDK 子线程在父运行与存储重启之间保留身份和上下文。
 * @implementation 用隔离数据与本地模型网关核对续线 UUID，并用同项目其他会话验证越界读取与投递被拒绝。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import {
  ClaudeAgentSdkAdapter,
  type AgentRuntimeStartParams,
} from '#server/modules/runs/sdk/runtime-adapter.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const model = 'fixture-team-restart';
const taskId = 'reader';
const first = 'CHILD_READ_BEFORE_RESTART';
const followup = 'CHILD_CONTINUE_AFTER_RESTART';
const firstResult = 'CHILD_ORIGINAL_RECEIPT';
const resumedResult = 'CHILD_RESUMED_RECEIPT';
const unknownTask = 'Team task does not exist.';
const requestSchema = z.object({
  model: z.string(),
  system: z.unknown(),
  messages: z.array(z.unknown()),
  tools: z.array(z.object({ name: z.string() })).default([]),
});

function parentTool(
  response: ServerResponse,
  name: string,
  id: string,
  input: FixtureTool['input'],
) {
  sendModelReply(response, model, [{ name: 'mcp__atelier__' + name, id: 'toolu_' + id, input }]);
}

test(
  'real AgentRunner resumes the original child after Store reopen and denies another session',
  { timeout: 60_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'atelier-team-restart-'));
    const projectPath = join(directory, 'project');
    const dataPath = join(directory, 'data');
    const marker = 'READ_' + randomUUID();
    const errors: unknown[] = [];
    const childStages: string[] = [];
    const childStarts: Pick<AgentRuntimeStartParams, 'sessionId' | 'resumeSessionId'>[] = [];
    const previousToken = process.env.ATELIER_GATEWAY_TOKEN;
    const previousAgents = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    process.env.ATELIER_GATEWAY_TOKEN = 'fixture-restart';
    process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = join(directory, 'personal-agents');

    let phase: 'initial' | 'other' | 'resume' = 'initial';
    let store: Store | undefined;
    let runner: AgentRunner | undefined;
    const gateway = createServer(async (request, response) => {
      try {
        const chunks: Buffer[] = [];
        for await (const part of request) chunks.push(Buffer.from(part));
        const received = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString()));
        assert.equal(received.model, model);
        const history = JSON.stringify(received.messages);
        const tools = received.tools.map(({ name }) => name);
        if (JSON.stringify(received.system).includes('独立子任务')) {
          assert.ok(tools.includes('mcp__atelier_child__read_file'));
          assert.match(history, new RegExp(first));
          if (phase === 'resume') {
            assert.ok(history.includes(firstResult));
            assert.ok(history.includes(marker));
            assert.ok(history.includes(followup));
            childStages.push('resumed');
            sendModelReply(response, model, resumedResult);
          } else {
            assert.equal(phase, 'initial');
            if (history.includes('toolu_child_restart_read')) {
              assert.ok(history.includes(marker));
              childStages.push('verified');
              sendModelReply(response, model, firstResult + ' ' + marker);
            } else {
              childStages.push('read');
              sendModelReply(response, model, [
                {
                  name: 'mcp__atelier_child__read_file',
                  id: 'toolu_child_restart_read',
                  input: { path: 'README.md', limit: 1 },
                },
              ]);
            }
          }
          return;
        }
        if (phase === 'initial') {
          if (history.includes('toolu_wait_initial')) {
            assert.ok(history.includes(firstResult));
            assert.ok(history.includes(marker));
            sendModelReply(response, model, 'Initial child receipt collected.');
          } else if (history.includes('toolu_spawn_initial')) {
            parentTool(response, 'wait_agent', 'wait_initial', { ids: [taskId] });
          } else {
            parentTool(response, 'spawn_agent', 'spawn_initial', {
              id: taskId,
              name: 'README reader',
              prompt: first,
              readOnly: true,
            });
          }
        } else if (phase === 'other') {
          assert.doesNotMatch(history, new RegExp(firstResult + '|' + marker));
          if (history.includes('toolu_other_send')) {
            assert.ok(history.includes(unknownTask));
            sendModelReply(
              response,
              model,
              'This session cannot find or message the original child.',
            );
          } else if (history.includes('toolu_other_list')) {
            assert.match(history, /tasks\\?"\s*:\s*\[\]/);
            parentTool(response, 'send_message', 'other_send', {
              id: taskId,
              message: { id: 'forged-followup', text: 'Attempt across sessions' },
            });
          } else {
            parentTool(response, 'list_agents', 'other_list', {});
          }
        } else if (history.includes('toolu_resume_wait')) {
          assert.ok(history.includes(resumedResult));
          assert.ok(history.includes('acknowledged'));
          sendModelReply(response, model, 'Resumed child receipt collected.');
        } else if (history.includes('toolu_resume_send')) {
          parentTool(response, 'wait_agent', 'resume_wait', { ids: [taskId] });
        } else {
          parentTool(response, 'send_message', 'resume_send', {
            id: taskId,
            message: { id: 'after-restart', text: followup },
          });
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(response, model, 'Fixture assertion failed.');
      }
    });

    t.after(async () => {
      await runner?.shutdown();
      store?.close();
      if (gateway.listening) {
        gateway.closeAllConnections();
        await new Promise<void>((resolve) => gateway.close(() => resolve()));
      }
      if (previousToken === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = previousToken;
      if (previousAgents === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
      else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = previousAgents;
      await rm(directory, { recursive: true, force: true });
    });
    await mkdir(projectPath);
    await writeFile(join(projectPath, 'README.md'), marker + '\n');
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const gatewayUrl = 'http://127.0.0.1:' + address.port;

    class ObservedSdk extends ClaudeAgentSdkAdapter {
      override start(params: AgentRuntimeStartParams) {
        if (Object.hasOwn(params.toolOptions.mcpServers ?? {}, 'atelier_child')) {
          childStarts.push({
            sessionId: params.sessionId,
            resumeSessionId: params.resumeSessionId,
          });
        }
        return super.start(params);
      }
    }
    function bringUp() {
      const nextStore = new Store(dataPath);
      const nextRunner = new AgentRunner(
        nextStore,
        new PermissionService(nextStore),
        new FileRecords(nextStore),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new ObservedSdk(),
      );
      store = nextStore;
      runner = nextRunner;
      return { store: nextStore, runner: nextRunner };
    }
    const initial = bringUp();
    const project = initial.store.put('projects', {
      id: randomUUID(),
      name: 'Restart fixture',
      path: projectPath,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const createSession = (target: Store, title: string) =>
      target.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title,
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
    const session = createSession(initial.store, 'Original parent');
    async function execute(live: ReturnType<typeof bringUp>, sessionId: string, prompt: string) {
      const run = live.store.put('runs', {
        id: randomUUID(),
        projectId: project.id,
        sessionId,
        prompt,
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
          gateway: gatewayUrl,
          model,
          limitExecution: true,
          maxTurns: 12,
          timeoutMs: 18_000,
        },
      });
      await live.runner.start(run, prompt);
      assert.deepEqual(errors, []);
      const saved = live.store.get('runs', run.id);
      assert.equal(saved.status, 'completed', JSON.stringify(saved.error));
      return saved;
    }

    const before = await execute(initial, session.id, 'Delegate the README check.');
    assert.deepEqual(childStages, ['read', 'verified']);
    const threadId = childStarts[0]?.sessionId;
    assert.ok(threadId && z.uuid().safeParse(threadId).success);
    assert.equal(childStarts[0]?.resumeSessionId, undefined);
    await initial.runner.shutdown();
    initial.store.close();
    runner = undefined;
    store = undefined;

    const restarted = bringUp();
    restarted.store.recover();
    const restored = restarted.store.get('sessions', session.id);
    assert.equal(restored.id, session.id);
    assert.equal(restored.projectId, project.id);

    phase = 'other';
    const unrelated = createSession(restarted.store, 'Unrelated parent');
    await execute(restarted, unrelated.id, 'Try to find the child from the other session.');
    assert.equal(childStarts.length, 1);
    const rejected = restarted.store.sessionSnapshots.read(unrelated.id);
    assert.equal(rejected.subagents.length, 0);
    assert.ok(
      rejected.tools.some(
        (tool) =>
          tool.name === 'mcp__atelier__send_message' &&
          tool.status === 'failed' &&
          tool.output.includes(unknownTask),
      ),
    );

    phase = 'resume';
    const after = await execute(
      restarted,
      session.id,
      'Ask the original child for supporting details.',
    );
    assert.equal(after.sessionId, before.sessionId);
    assert.notEqual(after.id, before.id);
    assert.deepEqual(childStarts, [
      { sessionId: threadId, resumeSessionId: undefined },
      { sessionId: undefined, resumeSessionId: threadId },
    ]);
    assert.deepEqual(childStages, ['read', 'verified', 'resumed']);
    const original = restarted.store.sessionSnapshots.read(session.id);
    assert.deepEqual(
      new Set(original.subagents.map(({ runId }) => runId)),
      new Set([before.id, after.id]),
    );
    assert.equal(original.subagents.length, 2);
    assert.ok(
      original.subagents.every(
        (child) => child.sessionId === session.id && child.status === 'completed',
      ),
    );
    assert.ok(original.subagents.some((child) => child.summary === resumedResult));
    assert.equal(
      original.tools.filter((tool) => tool.name === 'mcp__atelier_child__read_file').length,
      1,
    );
  },
);
