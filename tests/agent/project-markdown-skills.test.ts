/**
 * @file 验证项目目录 Skill 不再发现，旧安装的 Skill 仍按范围挂载。
 * @implementation 使用隔离文件系统、SQLite 和真实 SDK 的回环模型替身验证安全边界。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { applySkillScope, SkillInheritance } from '../../server/infra/skills/inheritance.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now } from '../../shared/types.js';
import { seedLegacySkill } from '../fixtures/legacy-skill.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const linux = { skip: process.platform !== 'linux' };
const model = 'fixture-project-markdown';
const prompt = 'Check the project Markdown fixture.';
const description = 'PROJECT_MARKDOWN_DESCRIPTION';
const marker = 'PROJECT_MARKDOWN_BODY';
const canonicalSkill = 'atelier-skills:legacy-notes';
const document =
  '---\nname: display-notes\ndescription: REPO_DIRECTORY_DESCRIPTION\n---\nREPO_DIRECTORY_BODY\n';

function catalog(root: string) {
  return join(root, '.claude', 'skills');
}

async function install(root: string, slug: string, body = document) {
  const directory = join(catalog(root), slug);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'SKILL.md'), body);
  return directory;
}

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'atelier-project-markdown-'));
  const store = new Store(join(base, 'data'));
  t.after(async () => {
    store.close();
    await rm(base, { recursive: true, force: true });
  });
  const directory = join(base, 'project');
  const home = join(base, 'home');
  const project = store.put('projects', {
    id: randomUUID(),
    name: 'Markdown fixture',
    path: directory,
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = store.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Markdown fixture',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  const inheritance = new SkillInheritance(store.skillInheritance, home);
  const context = {
    projectId: project.id,
    sessionId: session.id,
    native: false,
  };
  const bundle = { prompt, used: [], mcp: [] };
  return { base, directory, home, project, session, store, inheritance, context, bundle };
}

test(
  'locked SDK ignores project directory Skills and only exposes a legacy installed Skill to its parent',
  { ...linux, timeout: 30_000 },
  async (t) => {
    const { directory, project, session, store, inheritance, context, bundle } = await fixture(t);
    await install(directory, 'notes');
    await install(directory, 'unlisted', '---\ndescription: UNLISTED_MARKER\n---\nUnlisted body');
    assert.deepEqual(
      inheritance.snapshot(context).view.items.filter((item) => item.source !== 'builtin'),
      [],
    );
    const notes = seedLegacySkill(store, project.id, {
      name: 'legacy-notes',
      description,
      body: marker,
    });
    const installed = [notes];
    const snapshot = inheritance.snapshot({ ...context, installed }, true);
    const { skills } = applySkillScope(snapshot, bundle, installed, [], prompt);
    const main: string[] = [];
    const child: string[] = [];
    const gateway = createServer(async (req, res) => {
      if (!req.url?.startsWith('/v1/messages')) {
        res.writeHead(404).end();
        return;
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      const isParent = body.includes(prompt);
      (isParent ? main : child).push(body);
      const skillCall = (id: string, skill: string) => ({
        name: 'Skill',
        id: `toolu_${id}`,
        input: { skill },
      });
      if (!isParent) {
        sendModelReply(
          res,
          model,
          child.length === 1 ? [skillCall('child_notes', canonicalSkill)] : 'Child done',
        );
      } else if (main.length === 1) {
        sendModelReply(res, model, [
          skillCall('alias_notes', 'legacy-notes'),
          skillCall('unlisted', 'workspace-skills:unlisted'),
          skillCall('canonical_notes', canonicalSkill),
        ]);
      } else if (main.length === 2) {
        sendModelReply(res, model, [
          {
            name: 'Agent',
            id: 'toolu_markdown_child',
            input: {
              description: 'Review skill isolation',
              prompt: 'CHILD_SCOPE_FIXTURE',
              subagent_type: 'atelier-explore',
            },
          },
        ]);
      } else sendModelReply(res, model, 'Parent done');
    });
    t.after(() => {
      gateway.closeAllConnections();
      return new Promise<void>((resolve) => gateway.close(() => resolve()));
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
    const run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt,
      mode: 'edit',
      executor: 'project-v1',
      approvalMode: 'automatic',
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
        maxTurns: 8,
        timeoutMs: 20_000,
        limitExecution: true,
      },
    });
    await runner.start(run, prompt, [], skills);
    const finished = store.get('runs', run.id);
    const { events } = store.runHistory(run.id);
    assert.equal(finished.status, 'completed', JSON.stringify(finished));
    assert.ok(main[0]?.includes(description));
    assert.ok(main[0]?.includes(canonicalSkill));
    assert.ok(!main[0]?.includes(marker));
    assert.ok(
      main.every((request) => !/UNLISTED_MARKER|REPO_DIRECTORY_(DESCRIPTION|BODY)/u.test(request)),
    );
    assert.ok(main.slice(1).some((request) => request.includes(marker)));
    assert.ok(child[0]?.includes('CHILD_SCOPE_FIXTURE'), 'SDK executed a child query');
    for (const [index, request] of child.entries()) {
      const toolNames = JSON.parse(request).tools?.map((tool: { name?: string }) => tool.name);
      assert.ok(
        !request.includes(description) &&
          !request.includes(marker) &&
          !toolNames?.includes('Skill'),
        JSON.stringify({
          index,
          description: request.includes(description),
          marker: request.includes(marker),
          toolNames,
        }),
      );
    }
    assert.ok(events.some(({ type }) => type === 'skills.discovered'));
    const invoked = events.filter(({ type }) => type === 'skill.invoked');
    assert.deepEqual(
      invoked.map(({ payload }) => payload.extensionId),
      [notes.id],
    );
    assert.ok(
      events.some(
        ({ type, payload }) =>
          type === 'tool.blocked' && String(payload.toolCallId).endsWith(':toolu_alias_notes'),
      ),
    );
  },
);
