/**
 * @file 验收项目任务经验的独立开关和无模型读写。
 * @implementation 使用真实工作台与隔离项目，核对刷新、授权、重载、跨项目隔离和伪造写入。
 * @updated 2027-01-01T01:58:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { experienceViewSchema } from '#shared/memory/experience.js';

test('task review is opt-in per project, rejects supplied evidence and sends no model request', async ({
  appPage,
  seedProject,
  hostShell,
  runtime,
  captureThemes,
}) => {
  const a = await seedProject();
  const b = await seedProject({ name: 'independent', createSession: false });
  if (!a.sessionId) throw Error('session');
  await hostShell.openSession(a.sessionId);
  const path = (id: string) => '/api/projects/' + id + '/memory-experience';
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const read = async (id: string) =>
    experienceViewSchema.parse(
      (await pageApiRequest(appPage, path(id), { method: 'GET', csrfToken })).json,
    );
  const start = runtime.mockGateway.requests.length;
  const dialog = appPage.getByRole('dialog');
  const open = async () => {
    await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
    await appPage.getByRole('menuitem', { name: /任务经验|Task experience/ }).click();
    await expect(dialog).toBeVisible();
  };
  const button = (name: RegExp) => dialog.getByRole('button', { name });
  await open();
  await button(/开启复盘|Enable review/).click();
  await captureThemes('verify-project-experience');
  expect((await read(a.id)).enabled).toBe(false);
  await button(/确认开启|Confirm and enable/).click();
  await expect(button(/关闭复盘|Disable review/)).toBeEnabled();
  expect((await read(b.id)).enabled).toBe(false);
  const forged = await pageApiRequest(appPage, path(a.id), {
    method: 'PUT',
    csrfToken,
    body: {
      revision: 1,
      confirmed: true,
      action: 'accept',
      id: 'forged',
      entries: [{ confirmed: true }],
    },
  });
  expect(forged.status).toBe(400);
  await hostShell.reloadAndWait();
  await open();
  await button(/关闭复盘|Disable review/).click();
  await button(/确认关闭|Confirm and disable/).click();
  await expect(button(/开启复盘|Enable review/)).toBeEnabled();
  expect(await read(a.id)).toEqual({ revision: 2, enabled: false, entries: [] });
  expect(
    runtime.mockGateway.requests
      .slice(start)
      .filter((r) => r.method === 'POST' && r.url.startsWith('/v1/')),
  ).toEqual([]);
});
