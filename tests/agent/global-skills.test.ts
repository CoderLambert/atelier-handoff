/**
 * @file 验证应用级 Skill 的安装、复制、隔离以及按轮手动调用。
 * @implementation 通过运行时 HTTP 与临时 SQLite 数据根，记录模型输入及实际挂载范围。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createApp } from '../../server/app.js';
import { ProjectExtensions } from '../../server/infra/skills/extensions.js';
import type { RunSkill } from '../../server/infra/skills/run-skills.js';
import { Store } from '../../server/store.js';
import { skillInheritanceViewSchema } from '../../shared/extensions/skill-inheritance.js';
import { type Run } from '../../shared/types.js';
import { seedLegacySkill } from '../fixtures/legacy-skill.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ident = z.object({ id: z.uuid() });
const item = ident.extend({
  projectId: z.string(),
  version: z.number(),
  kind: z.literal('skill'),
  enabled: z.boolean(),
  autoInvoke: z.boolean().optional(),
  copiedFrom: ident.extend({ version: z.number() }).optional(),
});
const response = z.object({ item });
const error = z.object({ error: z.object({ code: z.string() }) });

test('global Skill CRUD and copy do not alter project ownership, automatic scope or Agent revisions', async (t) => {
  const state = await mkdtemp(join(tmpdir(), 'atelier-global-skill-data-'));
  const workspace = await mkdtemp(join(tmpdir(), 'atelier-global-skill-project-'));
  const second = await mkdtemp(join(tmpdir(), 'atelier-global-skill-other-'));
  const seen: { run: Run; prompt: string; skills: RunSkill[] }[] = [];
  const app = await createApp({
    root,
    data: state,
    runnerFactory: (store) => ({
      start(run, prompt, _mcp, skills = []) {
        seen.push({ run, prompt, skills });
        if (run.prompt !== 'hold queue') store.update('runs', run.id, { status: 'completed' });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  let closed = false;
  t.after(async () => {
    if (!closed) await app.close();
    for (const directory of [state, workspace, second])
      await rm(directory, { recursive: true, force: true });
  });
  await mkdir(join(workspace, '.claude', 'skills'), { recursive: true });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const { port } = address;
  let token = '';
  async function api(
    path: string,
    method = 'GET',
    payload?: unknown,
    status = 200,
  ): Promise<unknown> {
    const reply = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': token },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const result: unknown = await reply.json();
    assert.equal(reply.status, status, JSON.stringify(result));
    return result;
  }
  token = z.object({ csrfToken: z.string() }).parse(await api('/bootstrap')).csrfToken;
  assert.deepEqual(await api('/skills'), { items: [] });
  const weather = response.parse(
    await api(
      '/skills',
      'POST',
      {
        kind: 'skill',
        name: 'weather',
        description: 'Weather docs',
        enabled: true,
        body: 'Only text: [$ARGUMENTS]',
        autoInvoke: true,
        projectId: randomUUID(),
      },
      201,
    ),
  ).item;
  assert.equal(weather.autoInvoke, false);
  const createProject = async (path: string) =>
    z.object({ project: ident }).parse(await api('/projects', 'POST', { path }, 201)).project.id;
  const a = await createProject(workspace);
  const b = await createProject(second);
  const endpoint = `/projects/${a}/extensions`;
  const createSession = async (projectId: string, agentRevisionId?: string) =>
    z
      .object({ session: ident })
      .parse(await api('/sessions', 'POST', { projectId, agentRevisionId }, 201)).session.id;
  const one = await createSession(a);
  const two = await createSession(b);
  const send = (
    session: string,
    text: string,
    selection?: { id: string; version: number } | { id: string; version: number }[],
    status = 202,
    slashSelectionId?: string,
  ) =>
    api(
      `/sessions/${session}/messages`,
      'POST',
      {
        text,
        idempotencyKey: randomUUID(),
        extensionSelections: Array.isArray(selection) ? selection : selection ? [selection] : [],
        slashSelectionId,
      },
      status,
    );
  const legacy = {
    ...seedLegacySkill(app.store, a, {
      name: 'legacy-notes',
      body: 'Legacy: [$ARGUMENTS]',
      description: 'Local docs',
    }),
    package: {
      digest: 'f'.repeat(64),
      files: [{ path: 'SKILL.md', data: Buffer.from('Legacy: [$ARGUMENTS]').toString('base64') }],
    },
  };
  app.store.put('extensions', legacy);
  const { agent } = z.object({ agent: z.object({ revisionId: z.uuid() }) }).parse(
    await api(
      `/projects/${a}/agents`,
      'POST',
      {
        name: 'Legacy fixture Agent',
        description: 'Tests published allowlist',
        instructions: 'Legacy agent.',
        mode: 'readonly',
        capabilities: ['read'],
        skills: [{ id: legacy.id, version: legacy.version, activation: 'manual' }],
        mcp: [],
      },
      201,
    ),
  );
  const bound = await createSession(a, agent.revisionId);
  assert.equal(
    error.parse(
      await api(endpoint, 'POST', { kind: 'skill', name: 'new-project-skill', body: 'No' }, 409),
    ).error.code,
    'EXTENSION_KIND',
  );
  await api(`/projects/${encodeURIComponent(weather.projectId)}/extensions`, 'GET', undefined, 404);
  await api(
    `${endpoint}/${weather.id}`,
    'PATCH',
    { version: weather.version, enabled: false },
    404,
  );
  await api(`${endpoint}/${weather.id}/tool-bindings`, 'PUT', { bindings: [] }, 404);
  assert.deepEqual(
    await api(`/skills/${legacy.id}?version=1`, 'DELETE', undefined, 404),
    await api(`/skills/${randomUUID()}?version=1`, 'DELETE', undefined, 404),
  );
  assert.deepEqual(z.object({ items: z.array(ident) }).parse(await api(endpoint)).items, [
    { id: legacy.id },
  ]);

  const copyPayload = { projectId: a, id: legacy.id, version: legacy.version };
  await api(
    '/skills/copy-from-project',
    'POST',
    { ...copyPayload, version: legacy.version + 1 },
    409,
  );
  assert.deepEqual(
    await api('/skills/copy-from-project', 'POST', { ...copyPayload, projectId: b }, 404),
    await api('/skills/copy-from-project', 'POST', { ...copyPayload, id: randomUUID() }, 404),
  );
  const copy = response.parse(
    await api('/skills/copy-from-project', 'POST', copyPayload, 201),
  ).item;
  assert.notEqual(copy.id, legacy.id);
  assert.equal(copy.autoInvoke, false);
  assert.deepEqual(copy.copiedFrom, { id: legacy.id, version: legacy.version });
  assert.equal(
    response.parse(await api('/skills/copy-from-project', 'POST', copyPayload)).item.id,
    copy.id,
  );
  assert.deepEqual(app.store.get('extensions', legacy.id), legacy);
  const conflict = seedLegacySkill(app.store, b, {
    name: legacy.name,
    body: 'Other local row',
    enabled: false,
  });
  await api(
    '/skills/copy-from-project',
    'POST',
    { projectId: b, id: conflict.id, version: conflict.version },
    409,
  );

  await send(one, '/legacy-notes old');
  assert.match(seen.at(-1)?.prompt ?? '', /Legacy: \[old\]/u);
  assert.equal(seen.at(-1)?.run.extensions?.[0]?.id, legacy.id);
  await send(one, '/legacy-notes explicit global', copy);
  assert.deepEqual(
    seen.at(-1)?.run.extensions?.map(({ id }) => id),
    [copy.id],
  );
  assert.deepEqual(
    seen
      .at(-1)
      ?.skills.filter((skill) => skill.local?.source !== 'builtin')
      .map(({ id, manual }) => ({ id, manual })),
    [{ id: copy.id, manual: true }],
  );
  await send(two, '/legacy-notes', undefined, 409);
  await send(two, '/legacy-notes', copy);
  assert.match(seen.at(-1)?.prompt ?? '', /Legacy: \[\]/u);
  assert.equal(seen.at(-1)?.run.prompt, '/legacy-notes');
  assert.equal(seen.at(-1)?.run.extensions?.[0]?.id, copy.id);
  await send(two, '/weather', undefined, 400);
  await send(two, '/weather Paris', weather);
  assert.match(seen.at(-1)?.prompt ?? '', /Only text: \[Paris\]/u);
  assert.deepEqual(
    seen.at(-1)?.skills.filter((skill) => skill.local?.source !== 'builtin'),
    [],
  );
  const command = z.object({ item: ident.extend({ version: z.int() }) }).parse(
    await api(
      `/projects/${b}/extensions`,
      'POST',
      {
        kind: 'command',
        name: 'weather',
        body: 'Command: [$ARGUMENTS]',
        enabled: true,
      },
      201,
    ),
  ).item;
  const sameName = [weather, command];
  await send(two, '/weather London', sameName, 409);
  await send(two, '/weather London', sameName, 202, command.id);
  assert.match(seen.at(-1)?.prompt ?? '', /Command: \[London\]/u);
  assert.match(seen.at(-1)?.prompt ?? '', /Only text: \[\/weather London\]/u);
  await send(two, '/weather Rome', sameName, 202, weather.id);
  assert.match(seen.at(-1)?.prompt ?? '', /Command: \[\/weather Rome\]/u);
  assert.match(seen.at(-1)?.prompt ?? '', /Only text: \[Rome\]/u);
  await send(two, '/weather London', weather, 400, command.id);
  await send(two, '/another London', sameName, 400, command.id);
  await send(
    two,
    '/weather London',
    [weather, { ...command, version: command.version + 1 }],
    409,
    command.id,
  );
  await send(one, 'ordinary unselected turn');
  assert.deepEqual(
    seen
      .at(-1)
      ?.skills.filter((skill) => skill.local?.source !== 'builtin')
      .map(({ id }) => id),
    [legacy.id],
  );
  assert.doesNotMatch(seen.at(-1)?.prompt ?? '', /Only text/u);

  const scope = `/skill-inheritance?sessionId=${two}`;
  const available = skillInheritanceViewSchema.parse(await api(scope));
  assert.equal(available.items.find(({ id }) => id === weather.id)?.effective, 'manual');
  await api(scope, 'PATCH', { type: 'session', id: weather.id, mode: 'off' });
  await send(two, '/weather Paris', weather, 409);
  await send(bound, '/legacy-notes', copy, 403, copy.id);
  await send(bound, '/legacy-notes', legacy, 202, legacy.id);
  assert.equal(seen.at(-1)?.run.agent?.revisionId, agent.revisionId);
  assert.equal(seen.at(-1)?.run.extensions?.[0]?.id, legacy.id);
  await send(two, 'hold queue');
  const running = seen.at(-1)?.run;
  assert.ok(running);
  const { queuedMessage } = z
    .object({ queuedMessage: ident })
    .parse(await send(two, '/legacy-notes queued', copy, 202, copy.id));
  const updated = response.parse(
    await api(`/skills/${copy.id}`, 'PATCH', { version: copy.version, autoInvoke: true }),
  ).item;
  app.store.update('runs', running.id, { status: 'completed' });
  app.store.event(running.id, running.sessionId, 'run.finished', { status: 'completed' });
  const queueSchema = z.object({
    messageQueue: z.object({
      items: z.array(
        ident.extend({ error: z.string().nullable(), scopeChanged: z.boolean().optional() }),
      ),
    }),
  });
  const readQueue = async () => queueSchema.parse(await api(`/sessions/${two}`)).messageQueue.items;
  for (let attempt = 0; attempt < 100 && !(await readQueue())[0]?.error; attempt++) await delay(10);
  const queue = (await readQueue())[0];
  assert.equal(queue?.id, queuedMessage.id);
  assert.match(queue?.error ?? '', /请撤回/u);
  assert.equal(queue?.scopeChanged, undefined);
  assert.equal(
    error.parse(await api(`/sessions/${two}/message-queue/resume`, 'POST', {}, 409)).error.code,
    'QUEUE_EXTENSION_STALE',
  );
  assert.equal(seen.at(-1)?.run.id, running.id);
  await api(`/sessions/${two}/message-queue/${queuedMessage.id}`, 'DELETE');
  assert.deepEqual(await readQueue(), []);
  assert.equal(updated.autoInvoke, false);
  assert.equal(updated.version, copy.version + 1);
  assert.equal(
    error.parse(await api('/skills/copy-from-project', 'POST', copyPayload, 409)).error.code,
    'EXTENSION_CHANGED',
  );
  assert.equal(app.store.get('extensions', copy.id).version, updated.version);
  await send(two, '/legacy-notes', copy, 409);
  await api(`/skills/${copy.id}?version=${copy.version}`, 'DELETE', undefined, 409);
  await api(`/skills/${weather.id}?version=${weather.version}`, 'DELETE');
  const persisted = app.store.get('extensions', copy.id);
  await app.close();
  closed = true;
  const reopened = new Store(state);
  try {
    const registry = new ProjectExtensions(reopened);
    assert.deepEqual(registry.listGlobalSkills(), [persisted]);
    assert.deepEqual(registry.get(a, legacy.id), legacy);
  } finally {
    reopened.close();
  }
});
