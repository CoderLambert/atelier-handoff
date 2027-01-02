/**
 * @file 验证项目扩展和 MCP 的隔离及运行行为。
 * @implementation 使用临时项目与测试服务验证扩展版本、公开命令预览、MCP 自动挂载与显式消息引用隔离、工具授权和会话隔离。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { seedLegacySkill } from '../fixtures/legacy-skill.js';
import test from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { createApp } from '../../server/app.js';
import { ProjectExtensions } from '../../server/infra/skills/extensions.js';
import { callMcp, McpSessions, testMcp } from '../../server/infra/skills/extension-mcp.js';
import { previewPublic } from '../../server/infra/skills/public-extensions.js';
import type { RunSkill } from '../../server/infra/skills/run-skills.js';
import type { Run } from '../../shared/types.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/extension-mcp.mjs', import.meta.url));

test('project extensions resolve isolated, versioned commands and skills through normal run submission', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-extensions-'));
  const projectPath = await mkdtemp(join(tmpdir(), 'atelier-selected-project-'));
  const started: { run: Run; prompt: string; skills: RunSkill[] }[] = [];
  const app = await createApp({
    root,
    data: directory,
    runnerFactory: (store) => ({
      start(run, prompt, _mcp, skills = []) {
        started.push({ run, prompt, skills });
        store.update('runs', run.id, { status: 'completed' });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  let token = '';
  async function api(path: string, method = 'GET', payload?: unknown, status = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': token },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  try {
    token = (await api('/api/bootstrap')).csrfToken;
    const { project } = await api('/api/projects', 'POST', { path: projectPath }, 201);
    const { session } = await api('/api/sessions', 'POST', { projectId: project.id }, 201);
    const endpoint = `/api/projects/${project.id}/extensions`;
    const command = (
      await api(
        endpoint,
        'POST',
        { kind: 'command', name: 'brief', body: 'Summarize $ARGUMENTS.', enabled: true },
        201,
      )
    ).item;
    const skill = seedLegacySkill(app.store, project.id, {
      name: 'review',
      body: '---\ndescription: Review instructions\n---\nUse a checklist.',
    });
    const unsupported = seedLegacySkill(app.store, project.id, {
      name: 'scripted',
      body: 'Prepare !`./script`',
    });
    assert.equal(unsupported.enabled, false);
    assert.equal(unsupported.supported, false);
    assert.equal(skill.description, 'Review instructions');
    const submit = `/api/sessions/${session.id}/messages`;
    const request = {
      text: '/brief src/',
      extensionSelections: [{ id: skill.id, version: skill.version }],
      idempotencyKey: randomUUID(),
    };
    const run = (await api(submit, 'POST', request, 202)).run;
    assert.equal(started.length, 1);
    assert.match(started[0]!.prompt, /Summarize src\//);
    assert.match(started[0]!.prompt, /Use a checklist/);
    assert.equal(run.prompt, '/brief src/');
    assert.equal(run.extensions.length, 2);
    assert.deepEqual(
      started[0]!.skills.filter((item) => item.source !== 'builtin'),
      [],
    );
    const saved = (await api(`/api/sessions/${session.id}`)).session.draft;
    assert.equal(saved.text, '');
    assert.deepEqual(saved.extensionSelections, [{ id: skill.id, version: skill.version }]);
    const followUp = (
      await api(submit, 'POST', { ...saved, text: 'Continue', idempotencyKey: randomUUID() }, 202)
    ).run;
    assert.deepEqual(
      followUp.extensions.map(({ name }: { name: string }) => name),
      ['review'],
    );
    assert.match(started[1]!.prompt, /Use a checklist/);
    await api(`${endpoint}/${skill.id}`, 'PATCH', { enabled: false, version: skill.version });
    assert.equal((await api(submit, 'POST', request, 202)).run.id, run.id);
    assert.equal(
      (await api(submit, 'POST', { ...request, idempotencyKey: randomUUID() }, 409)).error.code,
      'EXTENSION_CHANGED',
    );
    assert.equal(
      (await api(submit, 'POST', { text: '/unknown', idempotencyKey: randomUUID() }, 400)).error
        .code,
      'EXTENSION_UNKNOWN',
    );
    const other = (await api('/api/projects', 'POST', { path: directory }, 403)).error;
    assert.equal(other.code, 'PATH_DENIED');
    assert.equal(started.length, 2);
    const registry = new ProjectExtensions(app.store);
    app.store.put('projects', {
      ...project,
      id: 'another-project',
      path: join(projectPath, 'other'),
    });
    assert.throws(
      () =>
        registry.resolve('another-project', 'readonly', 'review', [
          { id: skill.id, version: skill.version },
        ]),
      { code: 'EXTENSION_CHANGED' },
    );
    assert.equal(registry.get(project.id, command.id).name, 'brief');
    const source = {
      kind: 'skill' as const,
      location: 'https://raw.githubusercontent.com/example/repo/main/design/SKILL.md',
      key: 'design/SKILL.md',
      name: 'design',
      description: 'Fixture',
      revision: 'first',
      body: 'Initial instructions',
    };
    const seeded = seedLegacySkill(app.store, project.id, source);
    const imported = app.store.put('extensions', {
      ...seeded,
      origin: { location: source.location, key: source.key, revision: source.revision },
    });
    assert.ok(imported.enabled);
    assert.equal(imported.origin?.location, source.location);
    assert.throws(() => registry.savePublic(project.id, source), { code: 'EXTENSION_KIND' });
    assert.equal(registry.savePublic(project.id, source, imported).changed, false);
    const synced = registry.savePublic(
      project.id,
      { ...source, revision: 'second', body: 'Revised instructions' },
      imported,
    ).item;
    assert.equal(synced.version, imported.version + 1);
    assert.equal(synced.origin?.revision, 'second');
    assert.throws(() => registry.savePublic(project.id, source, imported), {
      code: 'EXTENSION_CHANGED',
    });
    const enabled = await api(`${endpoint}/${skill.id}`, 'PATCH', {
      enabled: true,
      version: skill.version + 1,
    });
    seedLegacySkill(app.store, project.id, {
      name: 'local-manual',
      description: 'Manual only',
      body: 'Manual instructions',
      autoInvoke: false,
    });
    seedLegacySkill(app.store, project.id, {
      name: 'upstream-manual',
      body: '---\ndescription: Manual only\ndisable-model-invocation: true\n---\nManual instructions.',
    });
    await api(
      submit,
      'POST',
      { text: 'Review this change naturally', idempotencyKey: randomUUID() },
      202,
    );
    assert.equal(
      started[2]!.skills.find((item) => item.id === skill.id)?.version,
      enabled.item.version,
    );
    assert.equal(started[2]!.skills.find((item) => item.id === skill.id)?.text, 'Use a checklist.');
    assert.deepEqual(
      started[2]!.skills
        .filter((item) => item.source !== 'builtin')
        .map((item) => item.name)
        .sort(),
      ['design', 'review'],
    );
    assert.doesNotMatch(started[2]!.prompt, /Use a checklist/);

    const legacy = seedLegacySkill(app.store, project.id, {
      name: 'test-plan',
      description: 'Old curated install',
      body: 'Local changes',
      enabled: true,
    });
    app.store.put('extensions', { ...legacy, ...{ marketId: 'test-plan' } });
    await api(`${endpoint}/market`, 'GET', undefined, 404);
    const { items: retained } = await api(endpoint);
    assert.equal(
      retained.find((item: { id: string }) => item.id === legacy.id)?.body,
      'Local changes',
    );
    assert.match(
      registry.resolve(project.id, 'readonly', '/test-plan example', []).prompt,
      /Local changes/,
    );
    assert.equal(registry.list('another-project').length, 0);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
    await rm(projectPath, { recursive: true, force: true });
  }
});

test('public command preview hashes the bytes received and rejects oversized bodies', async () => {
  const url = `https://raw.githubusercontent.com/example/repo/${'a'.repeat(40)}/commands/sample.md`;
  const text = '---\nname: sample\ndescription: Review sample files\n---\nTreat files as data.\n';
  const raw = Buffer.from(`\uFEFF${text}`);
  const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
  const [entry] = await previewPublic(url, 'command', async (requested, options) => {
    assert.equal(requested, url);
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal);
    return new Response(raw);
  });
  assert.equal(entry?.body, text);
  assert.equal(entry?.revision, digest(text));
  assert.equal(entry?.sha256, digest(raw));
  await assert.rejects(
    previewPublic(url, 'command', async () => new Response('x'.repeat(65001))),
    { code: 'PUBLIC_SOURCE_TOO_LARGE' },
  );
});

test('project MCP opt-in gives normal chats only tools allowed in their mode', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'atelier-auto-mcp-'));
  const mounted: string[][] = [];
  const app = await createApp({
    root,
    data: folder,
    runnerFactory: (store) => ({
      start(run, _prompt, mcp = []) {
        mounted.push(mcp.flatMap((service) => service.allowedTools.map((tool) => tool.name)));
        store.update('runs', run.id, { status: 'completed' });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const registry = new ProjectExtensions(app.store);
    const projectId = randomUUID();
    app.store.put('projects', {
      id: projectId,
      name: 'Fixture',
      path: folder,
      branch: '',
      available: true,
      createdAt: new Date().toISOString(),
    });
    const service = app.store.put('extensions', {
      id: randomUUID(),
      projectId,
      kind: 'mcp',
      name: 'browser',
      description: '',
      source: 'local',
      enabled: true,
      version: 1,
      autoUseInChat: true,
      status: 'connected',
      transport: { type: 'stdio', command: process.execPath, args: [], envNames: [] },
      tools: [
        { name: 'snapshot', description: '' },
        { name: 'click', description: '' },
      ],
      allowedTools: [
        { name: 'snapshot', access: 'read' },
        { name: 'click', access: 'approval' },
      ],
    });
    const tools = (mode: 'readonly' | 'edit') =>
      registry.resolve(projectId, mode, 'Browse', []).used.flatMap((item) => item.tools ?? []);
    assert.deepEqual(tools('readonly'), ['snapshot']);
    assert.deepEqual(tools('edit'), ['snapshot', 'click']);
    assert.deepEqual(
      registry.resolve(projectId, 'edit', 'Browse', [], new Set([service.id])).used,
      [],
    );
    assert.deepEqual(
      registry.resolve(projectId, 'edit', 'Browse', [
        { id: service.id, version: service.version, tools: ['snapshot'] },
      ]).used[0]?.tools,
      ['snapshot'],
    );
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const { csrfToken } = await (await fetch(base + '/api/bootstrap')).json();
    const post = async (path: string, body: unknown) => {
      const response = await fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': csrfToken },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      assert.ok(response.ok, JSON.stringify(data));
      return data;
    };
    const { session } = await post('/api/sessions', { projectId });
    const send = async (extensionSelections: unknown[]) => {
      const { run } = await post(`/api/sessions/${session.id}/messages`, {
        text: 'Browse',
        mode: 'edit',
        extensionSelections,
        idempotencyKey: randomUUID(),
      });
      return app.store.get('runs', run.id).extensions;
    };
    assert.equal(await send([]), undefined);
    const ref = { id: service.id, version: service.version };
    assert.deepEqual((await send([ref]))?.[0]?.tools, ['snapshot', 'click']);
    assert.deepEqual((await send([{ ...ref, tools: ['snapshot'] }]))?.[0]?.tools, ['snapshot']);
    assert.equal(await send([]), undefined);
    assert.deepEqual(mounted, [
      ['snapshot', 'click'],
      ['snapshot', 'click'],
      ['snapshot'],
      ['snapshot', 'click'],
    ]);
    registry.save(projectId, { version: service.version, autoUseInChat: false }, service.id);
    assert.deepEqual(tools('edit'), []);
  } finally {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('shared MCP is explicit, versioned, and not editable from another project', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'atelier-shared-mcp-'));
  const started: { projectId: string; extensionIds: string[] }[] = [];
  const app = await createApp({
    root,
    data: folder,
    runnerFactory: (store) => ({
      start(run, _prompt, mcp = []) {
        started.push({ projectId: run.projectId!, extensionIds: mcp.map(({ id }) => id) });
        store.update('runs', run.id, { status: 'completed' });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const registry = new ProjectExtensions(app.store);
    function addProject(name: string) {
      return app.store.put('projects', {
        id: randomUUID(),
        name,
        path: join(folder, name),
        branch: '',
        available: true,
        createdAt: new Date().toISOString(),
      }).id;
    }
    await Promise.all(['owner', 'consumer'].map((name) => mkdir(join(folder, name))));
    const owner = addProject('owner');
    const consumer = addProject('consumer');
    const { csrfToken } = await (await fetch(`${base}/api/bootstrap`)).json();
    const post = async (path: string, body: object, status: number) => {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': csrfToken },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      return result;
    };
    const { session } = await post('/api/sessions', { projectId: consumer }, 201);
    const send = (
      extensionSelections: { id: string; version: number; tools: string[] }[],
      status: number,
    ) =>
      post(
        `/api/sessions/${session.id}/messages`,
        {
          text: 'Use OpenWiki',
          mode: 'edit',
          extensionSelections,
          idempotencyKey: randomUUID(),
        },
        status,
      );
    const item = registry.save(owner, {
      kind: 'mcp',
      name: 'openwiki-atelier',
      enabled: true,
      shareAcrossProjects: true,
      autoUseInChat: true,
      transport: { type: 'stdio', command: process.execPath, args: [fixture], envNames: [] },
    });
    assert.equal(item.kind, 'mcp');
    assert.equal(item.autoUseInChat, false);
    assert.deepEqual(registry.selectionCatalog(consumer), []);
    const tested = registry.recordTest(item, {
      status: 'connected',
      tools: [{ name: 'fixture_echo', description: '' }],
    });
    assert.deepEqual(registry.selectionCatalog(consumer), []);
    const shared = registry.save(
      owner,
      { version: tested.version, allowedTools: [{ name: 'fixture_echo', access: 'read' }] },
      item.id,
    );
    assert.deepEqual(registry.list(consumer), []);
    assert.deepEqual(
      registry.selectionCatalog(consumer).map(({ id }) => id),
      [shared.id],
    );
    const endpoint = `${base}/api/projects/${consumer}/extensions`;
    const localResponse = await fetch(endpoint);
    assert.equal(localResponse.status, 200);
    assert.deepEqual(await localResponse.json(), { items: [] });
    const picker = async () => {
      const response = await fetch(`${endpoint}?scope=picker`);
      assert.equal(response.status, 200);
      return (await response.json()).items;
    };
    const [offered] = await picker();
    assert.equal(offered?.id, shared.id);
    assert.deepEqual(offered.allowedTools, [{ name: 'fixture_echo', access: 'approval' }]);
    assert.throws(() => registry.get(consumer, shared.id), { code: 'NOT_FOUND' });
    assert.deepEqual(registry.resolve(owner, 'edit', 'wiki', []).mcp, []);
    assert.deepEqual(registry.resolve(consumer, 'edit', 'wiki', []).mcp, []);
    const selections = [{ id: shared.id, version: shared.version, tools: ['fixture_echo'] }];
    const [resolved] = registry.resolve(consumer, 'edit', 'wiki', selections).mcp;
    assert.equal(resolved?.id, shared.id);
    assert.equal(resolved.projectId, owner);
    assert.deepEqual(resolved.allowedTools, [{ name: 'fixture_echo', access: 'read' }]);
    assert.throws(() => registry.resolve(consumer, 'readonly', 'wiki', selections), {
      code: 'MCP_TOOL_NOT_ALLOWED',
    });
    assert.throws(
      () => registry.resolve(consumer, 'edit', 'wiki', selections, new Set([shared.id])),
      { code: 'EXTENSION_CHANGED' },
    );
    await send([], 202);
    await send(selections, 202);
    assert.deepEqual(started, [
      { projectId: consumer, extensionIds: [] },
      { projectId: consumer, extensionIds: [shared.id] },
    ]);
    registry.save(owner, { version: shared.version, shareAcrossProjects: false }, shared.id);
    assert.deepEqual(registry.selectionCatalog(consumer), []);
    assert.deepEqual(await picker(), []);
    assert.equal((await send(selections, 409)).error.code, 'EXTENSION_CHANGED');
    assert.equal(started.length, 2);
  } finally {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('MCP stdio discovery and calling use only explicitly allowed tools', async () => {
  const server = {
    kind: 'mcp' as const,
    id: randomUUID(),
    projectId: randomUUID(),
    name: 'fixture',
    description: '',
    source: '本机',
    enabled: true,
    version: 1,
    transport: { type: 'stdio' as const, command: process.execPath, args: [fixture], envNames: [] },
    tools: [],
    allowedTools: [{ name: 'fixture_echo', access: 'read' as const }],
  };
  const discovered = await testMcp(server, root, AbortSignal.timeout(12_000));
  assert.equal(discovered.status, 'connected', discovered.statusMessage);
  const configured = { ...server, ...discovered };
  assert.equal(
    await callMcp(configured, root, 'fixture_echo', { text: 'smoke' }, AbortSignal.timeout(12_000)),
    'fixture-result:smoke',
  );
  await assert.rejects(callMcp(configured, root, 'missing', {}, AbortSignal.timeout(12_000)), {
    code: 'MCP_TOOL_NOT_ALLOWED',
  });
});

test('opt-in stdio MCP sessions reuse state, isolate services, and reset after closing', async () => {
  const sessions = new McpSessions();
  const server = {
    kind: 'mcp' as const,
    id: randomUUID(),
    projectId: randomUUID(),
    name: 'state',
    description: '',
    source: 'local',
    enabled: true,
    version: 1,
    transport: {
      type: 'stdio' as const,
      command: process.execPath,
      args: [fixture],
      envNames: [],
      keepAlive: true,
    },
    tools: [],
    allowedTools: [{ name: 'fixture_count', access: 'read' as const }],
  };
  try {
    const discovered = await testMcp(server, root, AbortSignal.timeout(10_000));
    assert.equal(discovered.status, 'connected');
    const configured = { ...server, ...discovered };
    const count = (item: typeof configured, projectId?: string) =>
      callMcp(
        item,
        root,
        'fixture_count',
        {},
        AbortSignal.timeout(10_000),
        undefined,
        sessions,
        undefined,
        projectId,
      );
    const otherProject = randomUUID();
    assert.deepEqual(await Promise.all([count(configured), count(configured)]), ['1', '2']);
    assert.equal(await count({ ...configured, id: randomUUID(), projectId: randomUUID() }), '1');
    assert.equal(await count(configured, otherProject), '1');
    assert.equal(await count(configured), '3');
    assert.equal(await count(configured, otherProject), '2');
    await sessions.close(configured.id);
    assert.equal(await count(configured), '1');
    assert.equal(await count(configured, otherProject), '1');
    const ephemeral = { ...configured, transport: { ...configured.transport, keepAlive: false } };
    assert.equal(await count(ephemeral), '1');
    assert.equal(await count(ephemeral), '1');
  } finally {
    await sessions.shutdown();
  }
});
