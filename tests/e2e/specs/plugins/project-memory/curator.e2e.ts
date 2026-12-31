/**
 * @file 验收知识整理的真实插件诊断和项目范围。
 * @implementation 隔离安装后写入对照记忆，检查双主题只读诊断、跨项目过滤和伪造操作。
 * @updated 2027-01-01T02:17:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { curatorViewSchema } from '#shared/memory/curator.js';
test('review flags duplicates and conflicts without changing memory, calling a model or leaking between projects', async ({
  appPage,
  seedProject,
  hostShell,
  seedPlugin,
  runtime,
  captureThemes,
}) => {
  const a = await seedProject();
  const b = await seedProject({ name: 'separate', createSession: false });
  if (!a.sessionId) throw Error('session');
  await seedPlugin('project-memory');
  const csrfToken = await readBootstrapCsrfToken(appPage);
  const path = (id: string) => '/api/projects/' + id + '/memory-curator';
  const read = async (id: string) =>
    curatorViewSchema.parse(
      (await pageApiRequest(appPage, path(id), { method: 'GET', csrfToken })).json,
    );
  const start = runtime.mockGateway.requests.length;
  for (const [i, content] of [
    '默认用中文回答。',
    'Reply in Chinese by default.',
    'Reply in English by default.',
  ].entries()) {
    const response = await pageApiRequest(
      appPage,
      '/api/plugins/community.project-memory/worker/call',
      {
        method: 'POST',
        csrfToken,
        body: {
          projectId: a.id,
          method: 'memory.upsert',
          params: {
            category: 'rule',
            title: 'Project policy ' + i,
            content,
            pinned: i === 0,
            recall: { mode: 'always' },
          },
        },
      },
    );
    expect(response.ok).toBe(true);
  }
  const before = await read(a.id);
  expect(before.available).toBe(true);
  expect(before.findings.map((f) => f.kind)).toContain('merge');
  expect(before.findings.map((f) => f.kind)).toContain('conflict');
  expect((await read(b.id)).findings).toEqual([]);
  await hostShell.openSession(a.sessionId);
  await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
  await appPage.getByRole('menuitem', { name: /知识整理|Knowledge review/ }).click();
  await expect(appPage.getByRole('dialog')).toContainText('Project policy 0');
  await captureThemes('curator');
  const result = await pageApiRequest(appPage, path(a.id), {
    method: 'PUT',
    csrfToken,
    body: {
      action: 'archive',
      snapshot: before.snapshot,
      revision: before.revision,
      id: 'unknown',
      confirmed: true,
    },
  });
  expect(result.status).toBe(400);
  expect(await read(a.id)).toEqual(before);
  expect(
    runtime.mockGateway.requests
      .slice(start)
      .filter((r) => r.method === 'POST' && r.url.startsWith('/v1/')),
  ).toEqual([]);
});
