/**
 * @file 验收个人偏好在不同项目、模型和全新会话之间的生效边界。
 * @implementation 验证本轮例外同时压住项目与个人默认值。隔离安装项目记忆，通过同源 API 预览、确认、停用和忘记，逐轮检查真实 SDK 发往回环替身网关的模型和正文。
 * @updated 2027-01-01T02:40:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { personalMemorySchema, type PersonalMemory } from '#shared/memory/personal.js';
import { memoryTraceSchema } from '#shared/run/memory.js';

test('only confirmed personal preferences cross project and model boundaries', async ({
  appPage,
  seedProject,
  seedPlugin,
  runtime,
}) => {
  const source = await seedProject({ name: 'source', createSession: false });
  const other = await seedProject({ name: 'other', createSession: false });
  await seedPlugin('project-memory');
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const api = async (path: string, method: 'GET' | 'POST' | 'PUT', body?: unknown) => {
    const response = await pageApiRequest(appPage, path, { method, body, csrfToken });
    expect(response.ok, method + ' ' + path + ' returned ' + String(response.status)).toBe(true);
    return response.json;
  };
  const pathFor = (projectId: string) => '/api/projects/' + projectId + '/personal-memory';
  const read = async (projectId: string) =>
    personalMemorySchema.parse(await api(pathFor(projectId), 'GET'));
  const save = async (projectId: string, state: PersonalMemory) => {
    await api(pathFor(projectId), 'PUT', { ...state, confirmed: true });
  };

  const preference = '默认用中文回答。';
  const marker = 'project-private-' + randomUUID();
  for (const content of [preference, marker]) {
    await api('/api/plugins/community.project-memory/worker/call', 'POST', {
      projectId: source.id,
      method: 'memory.upsert',
      params: {
        category: 'note',
        title: 'Policy ' + randomUUID(),
        content,
        recall: { mode: 'always' },
      },
    });
  }

  // The mock returns 404 for generation. Only the outgoing request is under test.
  const send = async (
    projectId: string,
    model: string,
    options: {
      paused?: boolean;
      direction?: string;
      reason?: 'default' | 'covered' | 'exception';
    } = {},
  ) => {
    const { session } = z
      .object({ session: z.object({ id: z.string() }) })
      .parse(await api('/api/sessions', 'POST', { projectId }));
    const text = (options.direction ?? '') + 'review-' + randomUUID();
    await api('/api/sessions/' + session.id + '/messages', 'POST', {
      text,
      mode: 'readonly',
      model,
      idempotencyKey: randomUUID(),
      ...(options.paused ? { memoryDisabled: true } : {}),
    });
    const request = () =>
      runtime.mockGateway.requests.find(
        (item) =>
          item.method === 'POST' &&
          item.url.split('?')[0] === '/v1/messages' &&
          item.body.includes(text),
      );
    await expect.poll(() => Boolean(request())).toBe(true);
    const record = request();
    if (!record) throw new Error('SDK request missing');
    const observed = z.object({ model: z.string() }).parse(JSON.parse(record.body));
    expect(observed.model).toBe(model);
    if (projectId === other.id) expect(record.body.includes(marker)).toBe(false);
    if (options.reason) {
      const snapshot = await api('/api/sessions/' + session.id, 'GET');
      const { runs } = z
        .object({ runs: z.array(z.object({ memoryTrace: memoryTraceSchema })).length(1) })
        .parse(snapshot);
      // Source has project memory even when its personal preference is covered.
      expect(runs[0]?.memoryTrace.sdkRead).toBe(options.reason !== 'exception');
      expect(runs[0]?.memoryTrace.personal?.entries).toEqual([{ reason: options.reason }]);
    }
    return record.body;
  };
  const expectAbsent = (body: string) => {
    expect(body.includes('[Personal Memory]')).toBe(false);
    expect(body.includes(preference)).toBe(false);
  };
  const sourceModel = 'claude-sonnet-4-5';
  const otherModel = 'claude-haiku-4-5';
  const original = await send(source.id, sourceModel);
  expect(original.includes(marker)).toBe(true);
  expect(original.includes(preference)).toBe(true);
  expectAbsent(await send(other.id, otherModel));

  const initial = { choices: [], enabled: true, revision: 0, projectRevision: 0 };
  expect(await read(source.id)).toEqual(initial);
  expect(await api(pathFor(source.id) + '/preview', 'POST', {})).toEqual({
    available: true,
    choices: ['chinese'],
  });
  expect(await read(source.id)).toEqual(initial);
  const unconfirmed = await pageApiRequest(appPage, pathFor(source.id), {
    method: 'PUT',
    csrfToken,
    body: { ...initial, choices: ['chinese'] },
  });
  expect(unconfirmed.status).toBe(400);
  expect(await read(source.id)).toEqual(initial);
  await save(source.id, { ...initial, choices: ['chinese'] });

  const promoted = await send(other.id, otherModel, { reason: 'default' });
  expect(promoted.includes('[Personal Memory]')).toBe(true);
  expect(promoted.split(preference).length - 1).toBe(1);
  expect((await send(other.id, sourceModel, { reason: 'default' })).includes(preference)).toBe(
    true,
  );
  const exception = await send(source.id, sourceModel, {
    direction: '这次请用英文回答，给出例子。',
  });
  expectAbsent(exception);
  expect(exception).toContain(marker);

  const deduplicated = await send(source.id, sourceModel, { reason: 'covered' });
  expect(deduplicated.includes(marker)).toBe(true);
  expect(deduplicated.split(preference).length - 1).toBe(1);
  expect(deduplicated.includes('[Personal Memory]')).toBe(false);

  expectAbsent(
    await send(other.id, otherModel, { direction: 'Reply in English. ', reason: 'exception' }),
  );
  expectAbsent(await send(other.id, otherModel, { paused: true }));
  const current = await read(other.id);
  expect(current.choices).toEqual(['chinese']);
  await save(other.id, { ...current, enabled: false });
  expectAbsent(await send(other.id, otherModel));
  expect((await read(source.id)).enabled).toBe(true);
  await save(other.id, { ...(await read(other.id)), enabled: true });
  expect((await send(other.id, otherModel)).includes(preference)).toBe(true);

  await save(source.id, { ...(await read(source.id)), choices: [] });
  expectAbsent(await send(other.id, otherModel));
});
