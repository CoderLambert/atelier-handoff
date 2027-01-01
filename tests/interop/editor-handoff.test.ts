/**
 * @file 验证诊断投递和队列的会话边界。
 * @implementation 用隔离 HTTP 运行时、SQLite、临时文件和运行器替身核对草稿、事务接收竞态、路径及幂等回执。
 * @updated 2027-01-01T09:43:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { createApp } from '#server/app.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { interopCreatedSchema, interopEnginesSchema } from '#shared/sessions/interop/http.js';
import { emptyDraft, now } from '#shared/types.js';
import { diagnosticHandoffSchema } from '#shared/sessions/interop/diagnostic-handoff.js';
import { createDiagnosticHandoff } from '#server/modules/message-queue/index.js';
import { Store } from '#server/store.js';

const path = 'sample.txt';
const disk = 'private context\nconst broken = true;';
const diagnostic = {
  path,
  line: 2,
  column: 7,
  endLine: 2,
  endColumn: 13,
  message: 'Invalid type',
  severity: 'error',
  source: 'typescript',
  code: '2322',
};
const endpoint = '/api/interop/diagnostic-handoff';

test('diagnostic target follows the IA13 session contract', async () => {
  const sample = z
    .object({ created: interopCreatedSchema, inspect: interopEnginesSchema })
    .parse(
      JSON.parse(
        await readFile(new URL('../../scripts/linux/interop/http.json', import.meta.url), 'utf8'),
      ),
    );
  assert.deepEqual(sample.inspect.target, { ...sample.created.target, generation: 1 });
});

test('preview, direct delivery and queue preserve drafts, pin the target and reject stale files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-handoff-'));
  const project = join(root, 'source');
  await mkdir(project);
  await writeFile(join(project, path), disk);
  await symlink(path, join(project, 'alias.txt'));
  const started: string[] = [];
  const app = await createApp({
    root,
    data: join(root, 'data'),
    runnerFactory: (store) => ({
      start(run, input) {
        started.push(input);
        store.update('runs', run.id, { status: 'running' });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  t.after(async () => {
    try {
      await app.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const addr = app.server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = 'http://127.0.0.1:' + addr.port;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: base };
  async function request(url: string, status: number, body?: object) {
    const res = await fetch(base + url, {
      headers,
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    });
    const data: unknown = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  }
  headers['x-atelier-token'] = z
    .object({ csrfToken: z.string() })
    .parse(await request('/api/bootstrap', 200)).csrfToken;
  const projectId = z
    .object({ project: z.object({ id: z.string() }) })
    .parse(await request('/api/projects', 201, { path: project })).project.id;
  const target = interopCreatedSchema.parse(
    await request('/api/interop/sessions', 201, { engine: 'claude', projectId }),
  ).target;
  const { sessionId } = target;
  const draft = {
    ...emptyDraft(),
    attachmentIds: [randomUUID()],
    contextPaths: ['never-attach.txt'],
  };
  app.store.update('sessions', sessionId, { draft });
  const check = endpoint + '?' + new URLSearchParams({ projectId, path });
  const preview = await request(check, 200);
  assert.deepEqual(preview, { path, projectId, contentVersion: fingerprint(disk) });
  const input = {
    eventId: randomUUID(),
    target,
    diagnostic,
    origin: 'marker',
    locale: 'en',
    documentVersion: 8,
    editorVersion: fingerprint('unsaved'),
    contentVersion: fingerprint(disk),
  };
  await request(endpoint, 400, { ...input, contextPaths: [path] });
  await request(endpoint, 400, { ...input, diagnostic: { ...diagnostic, path: '../other' } });
  await request(endpoint, 403, { ...input, diagnostic: { ...diagnostic, path: 'alias.txt' } });
  await request(endpoint, 409, { ...input, target: { ...target, generation: 1 } });
  await request(endpoint, 409, {
    ...input,
    target: { ...target, scope: { ...target.scope, worktreeId: 'detached' } },
  });
  await request(endpoint, 409, { ...input, target: { ...target, engine: 'codex' } });
  await request(endpoint, 409, { ...input, contentVersion: fingerprint('earlier') });
  assert.equal(started.length, 0);
  const runResult = z.object({
    run: z.object({ id: z.string(), sessionId: z.string(), contextPaths: z.array(z.string()) }),
  });
  const accepted = runResult.parse(await request(endpoint, 202, input));
  assert.equal(accepted.run.sessionId, sessionId);
  assert.deepEqual(accepted.run.contextPaths, []);
  assert.deepEqual(runResult.parse(await request(endpoint, 202, input)), accepted);
  assert.equal(started.length, 1);
  assert.match(started[0] ?? '', /sample.txt:2:7/);
  assert.match(started[0] ?? '', /unsaved/i);
  assert.doesNotMatch(started[0] ?? '', /private context|broken|never-attach/);
  assert.deepEqual(app.store.get('sessions', sessionId).draft, draft);
  const edited = { ...draft, text: 'keep this' };
  app.store.update('sessions', sessionId, { draft: edited });
  const queuedInput = { ...input, eventId: randomUUID(), snippet: 'approved line' };
  const queued = z.object({ queuedMessage: z.object({ id: z.string(), text: z.string() }) });
  const item = queued.parse(await request(endpoint, 202, queuedInput));
  assert.match(item.queuedMessage.text, /approved line/);
  assert.deepEqual(queued.parse(await request(endpoint, 202, queuedInput)), item);
  await request(endpoint, 409, { ...queuedInput, snippet: 'different' });
  assert.equal(started.length, 1);
  assert.deepEqual(app.store.get('sessions', sessionId).draft, edited);
  await writeFile(join(project, path), 'changed');
  await request(endpoint, 409, { ...input, eventId: randomUUID() });
  await request(endpoint, 404, { ...input, target: { ...target, sessionId: randomUUID() } });
  assert.equal(app.store.list('messages').length, 1);
});

test('acceptance rechecks the disk and generation after async preparation, and stale evidence never proves resolution', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-accept-'));
  const project = join(root, 'source');
  await mkdir(project);
  const file = join(project, path);
  await writeFile(file, disk);
  const store = new Store(join(root, 'data'));
  t.after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const sessionId = randomUUID(),
    projectId = randomUUID();
  store.put('projects', {
    id: projectId,
    path: project,
    name: 'demo',
    available: true,
    branch: '',
    createdAt: now(),
  });
  store.put('sessions', {
    id: sessionId,
    projectId,
    title: 'target',
    status: 'active',
    sdkSessionId: null,
    createdAt: now(),
    updatedAt: now(),
    draft: emptyDraft(),
  });
  const target = {
    sessionId,
    scope: { kind: 'workspace', projectId },
    engine: 'codex',
    generation: 0,
  };
  store.projectSessionRefs.attach(projectId, sessionId, now());
  assert.ok(store.interop.createBinding({ ...target, nativeSessionId: null }));
  const signal = new AbortController().signal;
  const contentVersion = fingerprint(disk);
  const input = diagnosticHandoffSchema.parse({
    eventId: randomUUID(),
    target,
    diagnostic,
    origin: 'lsp',
    locale: 'en',
    documentVersion: 1,
    editorVersion: contentVersion,
    contentVersion,
  });
  let race: 'file' | 'target' = 'file';
  let attempts = 0;
  let reported = contentVersion;
  const service = createDiagnosticHandoff({
    store,
    isShuttingDown: () => false,
    async createRun(id, _raw, _retry, _pending, options) {
      assert.equal(id, sessionId);
      const validate = options?.validateDiagnostic;
      assert.ok(validate);
      attempts++;
      if (race === 'file') await writeFile(file, 'replaced');
      else assert.ok(store.interop.advanceBinding(id, 0));
      store.transaction(validate);
      assert.fail('stale diagnostic was accepted');
    },
    lsp: {
      async getDiagnostics(id, query) {
        assert.equal(id, projectId);
        assert.equal(query?.path, path);
        assert.equal(query?.includeFreshness, true);
        assert.equal(query?.expectedContentVersion, contentVersion);
        return {
          path,
          projectId,
          total: 0,
          truncated: false,
          diagnostics: [],
          freshness: 'fresh',
          contentVersion: reported,
        };
      },
    },
  });
  await assert.rejects(service.submit(input, signal), { code: 'DIAGNOSTIC_CHANGED' });
  await writeFile(file, disk);
  race = 'target';
  await assert.rejects(service.submit(input, signal), { code: 'DIAGNOSTIC_CHANGED' });
  assert.equal(attempts, 2);
  assert.equal(store.list('messages').length, 0);
  const check = () => service.inspect(projectId, path, true, signal);
  assert.deepEqual(await check(), {
    path,
    projectId,
    total: 0,
    contentVersion,
    freshness: 'fresh',
  });
  reported = fingerprint('old');
  assert.deepEqual(await check(), { path, projectId, contentVersion, freshness: 'stale' });
});
