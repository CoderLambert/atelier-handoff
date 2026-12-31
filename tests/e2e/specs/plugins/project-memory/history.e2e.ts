/**
 * @file 验证真实工作台的项目历史检索和来源跳转。
 * @implementation 使用本地网关和独立会话保存原始用户请求，从新会话显式搜索，核验请求范围、无额外模型访问和原任务路由。
 * @updated 2027-01-01T02:26:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { historyViewSchema } from '#shared/memory/history.js';

test('recall reads only explicitly searched project history and verifies a source before opening it', async ({
  appPage,
  seedProject,
  hostShell,
  captureThemes,
  runtime,
}) => {
  const a = await seedProject();
  const b = await seedProject({ name: 'other', createSession: false });
  if (!a.sessionId) throw Error('missing session');
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const text = '我们最终决定采用 SQLite，因为它支持本地事务。';
  const query = '之前为什么选择 SQLite？';
  const path = (project: string) => '/api/projects/' + project + '/memory-history';
  const post = (url: string, body: unknown) =>
    pageApiRequest(appPage, url, { method: 'POST', csrfToken, body });
  const snapshot = '/api/sessions/' + a.sessionId;
  const sent = await post(snapshot + '/messages', {
    text,
    idempotencyKey: randomUUID(),
    mode: 'readonly',
  });
  expect(sent.ok).toBe(true);
  const { run } = z.object({ run: z.object({ id: z.string() }) }).parse(sent.json);
  // Only the persisted user message is evidence. The SDK talks to the local 404 gateway.
  await expect
    .poll(
      async () => {
        const state = await pageApiRequest(appPage, snapshot, { csrfToken });
        return z.object({ runs: z.array(z.object({ status: z.string() })) }).parse(state.json)
          .runs[0]?.status;
      },
      { timeout: 20000 },
    )
    .toBe('failed');
  const other = await post('/api/sessions', { projectId: a.id });
  const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(other.json);
  await hostShell.openSession(session.id);
  const start = runtime.mockGateway.requests.length;
  const calls: string[] = [];
  appPage.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith(path(a.id))) calls.push(request.url());
  });
  await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
  await appPage.getByRole('menuitem', { name: /历史回忆|Recall history/ }).click();
  const dialog = appPage.getByRole('dialog');
  await dialog.getByRole('textbox').fill(query);
  expect(calls).toHaveLength(0);
  await dialog.getByRole('button', { name: /^搜索$|^Search$/ }).click();
  await expect(dialog).toContainText(text);
  await expect(dialog).toContainText(/用户决定|User decision/);
  await captureThemes('history-recall');
  await dialog.getByRole('button', { name: /查看来源|Open source/ }).click();
  await expect(appPage).toHaveURL(new RegExp('/sessions/' + a.sessionId + '/trace/' + run.id));
  expect(calls).toHaveLength(2);
  const request = { query, confirmed: true };
  expect(historyViewSchema.parse((await post(path(b.id), request)).json).hits).toEqual([]);
  expect((await post(path(a.id), { query })).status).toBe(400);
  expect(
    (await pageApiRequest(appPage, path(a.id), { method: 'POST', body: request })).status,
  ).toBe(403);
  expect(
    runtime.mockGateway.requests
      .slice(start)
      .filter((r) => r.method === 'POST' && r.url.startsWith('/v1/')),
  ).toEqual([]);
});
