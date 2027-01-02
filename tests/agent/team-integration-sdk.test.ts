/**
 * @file 验证父 AgentRunner 从 MCP 创建并启用角色并派发原生 SDK 子任务。
 * @implementation 使用隔离工作区和本地 SSE 网关核对真实父子调用、项目文件与版本授权回执。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const parentModel = 'fixture-main';
const childModel = 'fixture-child';
const input =
  'Create and enable a reader, ask it to read the first line, and ask for supporting details.';
const roleName = 'review-readme';
const marker = `README_${randomUUID()}`;
const privateMarker = `PRIVATE_ONLY_${randomUUID()}`;
const roleInstructions = 'Use Read to verify the first line. Role marker: REVIEW_README_FIXTURE.';
const firstTask = 'CHILD_README_FIRST';
const continuation = 'CHILD_README_MORE';
const requestSchema = z.object({
  model: z.string(),
  system: z.unknown(),
  messages: z.array(z.unknown()),
  tools: z.array(z.object({ name: z.string() })).default([]),
});

function parentTool(name: string, id: string, input: FixtureTool['input']): [FixtureTool] {
  return [{ name: 'mcp__atelier__' + name, id: 'toolu_' + id, input }];
}

test(
  'normal AgentRunner MCP creates an enabled role, dispatches it and collects same-thread follow-up',
  { timeout: 45000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-team-integration-'));
    const projectPath = join(dir, 'project');
    await mkdir(projectPath);
    const store = new Store(join(projectPath, '.data'));
    await writeFile(join(store.directory, 'private-evidence.txt'), privateMarker);
    await writeFile(join(projectPath, 'README.md'), `${marker}\n`);
    const previousHome = process.env.HOME;
    const previousToken = process.env.ATELIER_GATEWAY_TOKEN;
    const previousAgents = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    process.env.HOME = dir;
    process.env.ATELIER_GATEWAY_TOKEN = 'fixture-only';
    process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = join(dir, 'personal-agents');

    const errors: unknown[] = [];
    const stages: string[] = [];
    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const part of req) chunks.push(Buffer.from(part));
        const { model, system, messages, tools } = requestSchema.parse(
          JSON.parse(Buffer.concat(chunks).toString()),
        );
        const history = JSON.stringify(messages);
        if (model === childModel) {
          assert.match(JSON.stringify(system), /REVIEW_README_FIXTURE/);
          assert.deepEqual(tools.map(({ name }) => name).sort(), [
            'mcp__atelier_child__find_files',
            'mcp__atelier_child__read_file',
            'mcp__atelier_child__search_files',
          ]);
          assert.match(history, new RegExp(firstTask));
          if (history.includes(continuation)) {
            assert.match(history, /CHILD_FIRST_DONE/);
            assert.match(history, new RegExp(marker));
            stages.push('child-resume');
            sendModelReply(res, model, 'CHILD_CONTINUATION_DONE');
          } else if (history.includes('toolu_child_read')) {
            assert.match(history, new RegExp(marker));
            assert.doesNotMatch(history, new RegExp(privateMarker));
            stages.push('child-report');
            sendModelReply(res, model, `CHILD_FIRST_DONE ${marker}`);
          } else {
            stages.push('child-read');
            sendModelReply(res, model, [
              {
                name: 'mcp__atelier_child__read_file',
                id: 'toolu_child_read',
                input: { path: 'README.md', limit: 1 },
              },
              {
                name: 'mcp__atelier_child__read_file',
                id: 'toolu_private_read',
                input: { path: '.data/private-evidence.txt' },
              },
              {
                name: 'mcp__atelier_child__find_files',
                id: 'toolu_private_find',
                input: { query: '.DATA/private-evidence' },
              },
              {
                name: 'mcp__atelier_child__search_files',
                id: 'toolu_private_search',
                input: { query: 'PRIVATE_ONLY_' },
              },
              {
                name: 'mcp__atelier_child__find_files',
                id: 'toolu_public_find',
                input: { query: 'README' },
              },
              {
                name: 'mcp__atelier_child__search_files',
                id: 'toolu_public_search',
                input: { query: 'README_' },
              },
            ]);
          }
          return;
        }
        assert.equal(model, parentModel);
        assert.doesNotMatch(JSON.stringify(system), /REVIEW_README_FIXTURE/);
        for (const name of ['manage_agent', 'spawn_agent', 'wait_agent', 'send_message'])
          assert.ok(
            tools.some((item) => item.name === 'mcp__atelier__' + name),
            name,
          );
        if (history.includes('toolu_second_wait')) {
          assert.match(history, /CHILD_CONTINUATION_DONE/);
          assert.match(history, /acknowledged/);
          stages.push('parent-collected');
          sendModelReply(res, model, `Parent verified ${marker} and the follow-up.`);
        } else if (history.includes('toolu_followup')) {
          sendModelReply(res, model, parentTool('wait_agent', 'second_wait', { ids: ['readme'] }));
        } else if (history.includes('toolu_first_wait')) {
          assert.match(history, /CHILD_FIRST_DONE/);
          assert.match(history, new RegExp(marker));
          sendModelReply(
            res,
            model,
            parentTool('send_message', 'followup', {
              id: 'readme',
              message: { id: 'more-info', text: continuation },
            }),
          );
        } else if (history.includes('toolu_spawn')) {
          sendModelReply(res, model, parentTool('wait_agent', 'first_wait', { ids: ['readme'] }));
        } else if (history.includes('toolu_create')) {
          assert.match(history, /"enabled"\s*:\s*true|\\"enabled\\"\s*:\s*true/);
          sendModelReply(
            res,
            model,
            parentTool('spawn_agent', 'spawn', {
              id: 'readme',
              name: 'Check README',
              roleSlug: roleName,
              readOnly: true,
              prompt: firstTask,
              model: childModel,
            }),
          );
        } else {
          sendModelReply(
            res,
            model,
            parentTool('manage_agent', 'create', {
              operation: {
                action: 'create',
                name: roleName,
                description: 'Verify the first line of README',
                instructions: roleInstructions,
                tools: ['Read', 'Glob', 'Grep'],
                enable: true,
              },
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
      await rm(dir, { recursive: true, force: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      if (previousToken === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = previousToken;
      if (previousAgents === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
      else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = previousAgents;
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
    const run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt: input,
      mode: 'edit',
      approvalMode: 'automatic',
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
        limitExecution: true,
        maxTurns: 12,
        timeoutMs: 30000,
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
    await runner.start(run, input);
    assert.deepEqual(errors, []);
    assert.deepEqual(stages, ['child-read', 'child-report', 'child-resume', 'parent-collected']);
    const current = store.get('runs', run.id);
    assert.equal(current.status, 'completed', JSON.stringify(current.error));
    const role = store.get('projects', project.id).autoSubagents?.[0];
    assert.equal(role?.slug, roleName);
    assert.match(
      await readFile(join(projectPath, '.claude', 'agents', roleName + '.md'), 'utf8'),
      /REVIEW_README_FIXTURE/,
    );
    const snapshot = store.sessionSnapshots.read(session.id);
    assert.equal(snapshot.subagents.length, 2);
    assert.ok(
      snapshot.subagents.every(
        (child) => child.roleVersion === role?.version && child.status === 'completed',
      ),
    );
    assert.equal(snapshot.tools.filter((tool) => tool.name === 'Read').length, 0);
    const read = snapshot.tools.find((tool) => tool.id.endsWith(':toolu_child_read'));
    assert.equal(read?.status, 'succeeded');
    assert.equal(
      read.subagentId,
      snapshot.subagents.find((child) => child.summary?.includes(marker))?.id,
    );
    assert.match(read.output, new RegExp(marker));
    for (const id of ['toolu_private_read', 'toolu_private_find']) {
      const denied = snapshot.tools.find((tool) => tool.id.endsWith(':' + id));
      assert.equal(denied?.status, 'failed');
      assert.match(denied.output, /内部数据/);
    }
    const search = snapshot.tools.find((tool) => tool.id.endsWith(':toolu_private_search'));
    assert.equal(search?.status, 'succeeded');
    assert.match(search.output, /"matches":\[\]/);
    const publicFind = snapshot.tools.find((tool) => tool.id.endsWith(':toolu_public_find'));
    assert.equal(publicFind?.status, 'succeeded');
    assert.match(publicFind.output, /README\.md/);
    const publicSearch = snapshot.tools.find((tool) => tool.id.endsWith(':toolu_public_search'));
    assert.equal(publicSearch?.status, 'succeeded');
    assert.match(publicSearch.output, new RegExp(marker));
    assert.ok(
      snapshot.permissions.some(
        (permission) =>
          permission.toolCallId.includes('toolu_create') && permission.status === 'allowed',
      ),
    );
  },
);
