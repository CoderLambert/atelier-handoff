/**
 * @file 运行时组装项目记忆与本轮停用的浏览器验收。
 * @implementation 隔离安装 Worker，经真实 SDK 向本地替身网关发送两轮，校验实际请求、证据回查与编辑入口。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { randomUUID } from 'node:crypto';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';

test('turn memory is inspectable and opt-out prevents any new injection', async ({
  appPage,
  hostShell,
  seedProject,
  seedPlugin,
  runtime,
  captureThemes,
  projectMemory,
}) => {
  const workspace = await seedProject();
  if (!workspace.sessionId) throw new Error('Missing session');
  await seedPlugin('project-memory');
  await hostShell.openSession(workspace.sessionId);
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const marker = 'memory-evidence-' + randomUUID();
  const saved = await pageApiRequest(appPage, '/api/plugins/community.project-memory/worker/call', {
    method: 'POST',
    csrfToken,
    body: {
      projectId: workspace.id,
      method: 'memory.upsert',
      params: {
        category: 'note',
        title: 'Test policy',
        content: marker,
        recall: { mode: 'always' },
      },
    },
  });
  expect(saved.ok, saved.text).toBe(true);
  const prompt = 'review-' + randomUUID();
  const send = await pageApiRequest(appPage, '/api/sessions/' + workspace.sessionId + '/messages', {
    method: 'POST',
    csrfToken,
    body: { text: prompt, idempotencyKey: randomUUID(), mode: 'readonly' },
  });
  expect(send.ok, send.text).toBe(true);
  const requestFor = (text: string) =>
    runtime.mockGateway.requests.find(
      (request) =>
        request.body.includes(text) &&
        request.method === 'POST' &&
        !request.url.includes('count_tokens'),
    );
  await expect.poll(() => Boolean(requestFor(prompt))).toBe(true);
  expect(requestFor(prompt)?.body).toContain(marker);
  const memory = appPage.getByRole('button', { name: /本轮记忆|Turn memory/ });
  await expect(memory).toBeVisible();
  await memory.click();
  const dialog = appPage.getByRole('dialog');
  await expect(dialog).toContainText(marker);
  await expect(dialog).toContainText(/SDK 已读取|SDK read/);
  await captureThemes('turn-memory-evidence');
  await dialog.getByRole('button', { name: /编辑记忆|Edit memory/ }).click();
  await expect(projectMemory.surfaceRoot.getByLabel('Memory content')).toHaveValue(marker);
  const content = projectMemory.surfaceRoot.getByLabel('Memory content');
  await content.fill('unsaved draft');
  const reopen = async () => {
    await memory.click();
    await dialog.getByRole('button', { name: /编辑记忆|Edit memory/ }).click();
  };
  await reopen();
  await expect(content).toHaveValue('unsaved draft');
  await projectMemory.surfaceRoot.getByRole('button', { name: 'Close form' }).click();
  await expect(content).toHaveCount(0);
  await reopen();
  await expect(content).toHaveValue(marker, { timeout: 2500 });
  const next = await pageApiRequest<{ session: { id: string } }>(appPage, '/api/sessions', {
    method: 'POST',
    csrfToken,
    body: { projectId: workspace.id },
  });
  if (!next.json?.session.id) throw new Error('Missing second session');
  await hostShell.openSession(next.json.session.id);
  const more = appPage.getByRole('button', { name: /更多输入操作|More composer actions/ });
  await expect(more).toBeVisible();
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
  await captureThemes('turn-memory-toggle');
  await appPage.getByRole('menuitemradio', { name: /仅本轮停用|Pause for this turn/ }).click();
  const task = 'garden-' + randomUUID();
  const editor = appPage.locator('.composer-editor').first();
  await editor.click();
  await appPage.keyboard.insertText(task);
  await appPage.keyboard.press('Enter');
  await expect.poll(() => Boolean(requestFor(task))).toBe(true);
  expect(requestFor(task)?.body).not.toContain(marker);
  await memory.click();
  await expect(dialog).toContainText(/本轮已停用|disabled for this turn/);
});
