/**
 * @file 验收项目学习的显式授权、跨会话候选与后续使用边界。
 * @implementation 在隔离工作台通过真实 SDK 发出不同会话的输入，用本机网关区分提炼与聊天，验证采用、停用、跨项目隔离和忘记。
 * @updated 2027-01-01T01:46:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { learningExamples } from '#e2e/drivers/mock-gateway.js';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import {
  learningActionSchema,
  learningViewSchema,
  type LearningAction,
} from '#shared/memory/learning.js';

test('two corrections become one project preference only after confirmation', async ({
  appPage,
  seedProject,
  seedPlugin,
  hostShell,
  runtime,
  captureThemes,
}) => {
  const source = await seedProject({ name: 'learning' });
  const other = await seedProject({ name: 'isolated', createSession: false });
  if (!source.sessionId) throw new Error('Missing seed session');
  await seedPlugin('project-memory');
  await hostShell.openSession(source.sessionId);
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const api = async (path: string, method: 'GET' | 'POST' | 'PUT', body?: unknown) => {
    const response = await pageApiRequest(appPage, path, { method, body, csrfToken });
    expect(response.ok, method + ' ' + path + ' returned ' + String(response.status)).toBe(true);
    return response.json;
  };
  const pathFor = (projectId: string) => '/api/projects/' + projectId + '/memory-learning';
  const read = async (projectId = source.id) =>
    learningViewSchema.parse(await api(pathFor(projectId), 'GET'));
  const change = async (action: LearningAction) =>
    learningViewSchema.parse(
      await api(pathFor(source.id), 'PUT', learningActionSchema.parse(action)),
    );

  const start = runtime.mockGateway.requests.length;
  const messages = () =>
    runtime.mockGateway.requests
      .slice(start)
      .filter(
        (request) => request.method === 'POST' && request.url.split('?')[0] === '/v1/messages',
      );
  const marker = 'Atelier preference learning v1.';
  const signals = () =>
    messages()
      .filter(({ body }) => body.includes(marker))
      .map(({ body }) => {
        const request = z
          .object({ messages: z.tuple([z.object({ content: z.string() })]) })
          .parse(JSON.parse(body));
        return request.messages[0].content;
      });
  // Chat generation returns 404. Only outbound SDK requests and the separate classifier response matter.
  const send = async (projectId: string, text: string, paused = false) => {
    const { session } = z
      .object({ session: z.object({ id: z.string() }) })
      .parse(await api('/api/sessions', 'POST', { projectId }));
    const before = messages().length;
    await api('/api/sessions/' + session.id + '/messages', 'POST', {
      text,
      mode: 'readonly',
      idempotencyKey: randomUUID(),
      ...(paused ? { memoryDisabled: true } : {}),
    });
    const request = () =>
      messages()
        .slice(before)
        .find(({ body }) => !body.includes(marker) && body.includes(text));
    await expect.poll(() => Boolean(request())).toBe(true);
    const record = request();
    if (!record) throw new Error('Missing outbound SDK request');
    return record.body;
  };
  const expectPreference = (body: string, present: boolean) => {
    expect(body.includes('[Project Preferences]')).toBe(present);
    expect(body.match(/先给结论，再解释原因。|Start with the conclusion\./gu)?.length ?? 0).toBe(
      present ? 1 : 0,
    );
  };
  const probe = (projectId: string, paused = false) =>
    send(projectId, '描述这个模块的边界。', paused);
  const dialog = appPage.getByRole('dialog', { name: /项目学习|Project learning/ });
  const open = async () => {
    await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
    await appPage.getByRole('menuitem', { name: /项目学习|Project learning/ }).click();
    await expect(dialog).toBeVisible();
  };
  const button = (name: RegExp) => dialog.getByRole('button', { name });
  const close = async () => {
    await appPage.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  };

  const initial = await read();
  expect(initial).toMatchObject({ enabled: false, remaining: 4, choices: [], candidates: [] });
  if (!initial.model || !initial.route) throw new Error('Mock model route unavailable');
  const [first, second] = learningExamples;
  expectPreference(await send(source.id, first), false);
  await open();
  await button(/^开启学习$|^Enable learning$/).click();
  await expect(dialog).toContainText(initial.model);
  await expect(dialog).toContainText('160');
  await captureThemes('project-learning-consent');
  expect(await read()).toEqual(initial);
  expect(signals()).toEqual([]);
  await button(/^确认开启$|^Confirm and enable$/).click();
  await expect(button(/^关闭学习$|^Disable learning$/)).toBeVisible();
  await close();
  const enabled = await read();
  expect(enabled).toMatchObject({ enabled: true, route: initial.route, remaining: 4 });

  expectPreference(await send(source.id, first, true), false);
  expect(signals()).toEqual([]);
  expectPreference(await send(source.id, first), false);
  // One revision reserves quota and the next commits the first session's evidence.
  await expect
    .poll(() => read())
    .toMatchObject({
      revision: enabled.revision + 2,
      remaining: 3,
      candidates: [],
      choices: [],
    });
  expect(signals()).toEqual([JSON.stringify({ text: first })]);
  expectPreference(await send(source.id, second), false);
  await expect
    .poll(() => read())
    .toMatchObject({
      remaining: 2,
      choices: [],
      candidates: [{ choice: 'conclusion', signal: 'correction', sessions: 2, explicit: false }],
    });
  expectPreference(await probe(source.id), false);
  await expect(dialog).toBeHidden();
  await hostShell.reloadAndWait();
  await open();
  await button(/^采用$|^Accept$/).click();
  await captureThemes('project-learning-accept');
  expect((await read()).choices).toEqual([]);
  await button(/^确认采用$|^Confirm and accept$/).click();
  await expect(button(/^忘记$|^Forget$/)).toBeVisible();
  await close();
  const accepted = await read();
  expect(accepted).toMatchObject({ choices: ['conclusion'], candidates: [], remaining: 2 });
  expectPreference(await probe(source.id), true);
  expectPreference(await probe(source.id, true), false);
  expectPreference(await probe(other.id), false);
  expect(await read(other.id)).toMatchObject({
    enabled: false,
    choices: [],
    candidates: [],
    remaining: 4,
  });

  const disabled = await change({
    action: 'disable',
    revision: accepted.revision,
    confirmed: true,
  });
  expect(disabled).toMatchObject({ enabled: false, choices: ['conclusion'] });
  expectPreference(await probe(source.id), true);
  const forgotten = await change({
    action: 'forget',
    choice: 'conclusion',
    revision: disabled.revision,
    confirmed: true,
  });
  expect(forgotten).toMatchObject({ choices: [], candidates: [], remaining: 2 });
  expectPreference(await send(source.id, second), false);
  expectPreference(await probe(source.id), false);
  expect(signals()).toEqual(learningExamples.map((text) => JSON.stringify({ text })));
});
