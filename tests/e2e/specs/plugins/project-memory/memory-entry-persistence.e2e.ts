/**
 * @file 验证 community.project-memory 插件条目新建、Worker 持久化落盘与重载恢复全链路。
 * @implementation 安装真实插件，验证会话间召回、触发词与置顶独立、页面重载和规则复核。
 * @updated 2027-01-01T00:32:00+08:00
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';

test('installed worker: review a suggestion and recall the approved preference after reload', async ({
  seedProject,
  seedPlugin,
  hostShell,
  projectMemory,
  appPage,
  captureThemes,
}) => {
  const workspace = await seedProject();
  const response = await seedPlugin('project-memory');
  expect(response.installed.id).toBe('community.project-memory');
  if (!workspace.sessionId) throw new Error('Missing seed session');
  await hostShell.openSession(workspace.sessionId);
  const pill = appPage.locator('button.pm-pill-main').first();
  await expect(pill).toBeVisible();
  async function prompt(sessionId: string, inputText: string) {
    const response = await pageApiRequest<{ result: { context: string } }>(
      appPage,
      '/api/plugins/community.project-memory/worker/call',
      {
        method: 'POST',
        csrfToken: await readBootstrapCsrfToken(appPage),
        body: {
          projectId: workspace.id,
          method: 'hooks.beforePromptAssemble',
          params: { sessionId, inputText, mode: 'edit' },
        },
      },
    );
    expect(response.ok, response.text).toBeTruthy();
    return response.json?.result.context;
  }
  expect(await prompt(workspace.sessionId, '以后请用中文回答')).toBe('');
  await expect(pill).toContainText(/待确认|Review/);
  await projectMemory.openFromComposerToolbar();
  const card = projectMemory.surfaceRoot.locator('.pm-suggestion');
  await expect(card).toContainText('默认用中文回答');
  await captureThemes('project-memory-confirm');
  await card.getByRole('button', { name: /保存偏好|Save preference/ }).click();
  await expect(card).toHaveCount(0);
  await projectMemory.expectEntryVisible('回答语言', '默认用中文回答');
  await hostShell.reloadAndWait();
  expect(await prompt('another-session', '解释这段代码')).toContain('默认用中文回答');
  await projectMemory.openFromComposerToolbar();
  const uniqueTitle = `E2E Rule ${Date.now()}`;
  const entryContent = 'Always validate ephemeral server ports via ATELIER_PORT=0 in E2E.';
  await test.step('create and save a new memory entry', async () => {
    await projectMemory.createEntry({
      title: uniqueTitle,
      content: entryContent,
      tags: 'e2e, persistence',
    });
    await projectMemory.expectEntryVisible(uniqueTitle, entryContent);
  });

  await test.step('reload session and verify worker-persisted memory entry survives', async () => {
    await hostShell.reloadAndWait();
    await projectMemory.openFromComposerToolbar();
    await projectMemory.expectEntryVisible(uniqueTitle, entryContent);
  });

  await captureThemes('project-memory-studio');
  await test.step('an explicit trigger survives a reload and pin changes', async () => {
    const panel = projectMemory.surfaceRoot;
    const entry = panel.getByRole('article').filter({ hasText: uniqueTitle });
    await entry.getByRole('button', { name: 'Edit memory' }).click();
    await panel.getByRole('button', { name: /指定触发词|Trigger words/ }).click();
    await expect(panel.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    await panel.getByLabel(/触发词列表|Trigger list/).fill('进度同步，Plane');
    await panel.getByRole('button', { name: 'Save Changes' }).click();
    await expect(entry).toContainText(/指定触发词|Trigger words/);
    await entry.getByRole('button', { name: 'Pin memory', exact: true }).click();
    await expect(entry.getByRole('button', { name: 'Unpin memory', exact: true })).toBeVisible();
    await hostShell.reloadAndWait();
    expect(await prompt('later', '解释 ATELIER_PORT')).not.toContain(entryContent);
    expect(await prompt('later', '进度同步')).toContain(entryContent);
    await projectMemory.openFromComposerToolbar();
  });
  await test.step('installed rule advisor checks changes again before saving', async () => {
    const file = join(workspace.path, 'AGENTS.md');
    await writeFile(file, 'Use npm.\n', { flag: 'wx' });
    const panel = projectMemory.surfaceRoot;
    await panel.getByRole('button', { name: 'Add Memory' }).first().click();
    await panel.getByLabel('Memory title').fill('Package manager');
    await panel.getByLabel('Memory content').fill('Use npm.');
    await panel.getByRole('button', { name: 'Save Memory' }).click();
    const evidence = panel.locator('.pm-rule-advisor');
    await expect(evidence).toContainText('AGENTS.md:1');
    const keep = panel.getByRole('button', { name: /保留原文并保存|Save as written/ });
    await expect(keep).toBeVisible();
    await writeFile(file, 'Use npm.\nNever use npm.\n');
    await keep.click();
    await expect(evidence).toContainText('AGENTS.md:2');
    await expect(evidence).toContainText(/重新审阅|Review it again/);
    await captureThemes('project-memory-advisor');
    await evidence.getByRole('button', { name: /AI 复核|AI review/ }).click();
    await expect(evidence).toContainText(/尚未发送|not sent/);
    await expect(appPage.locator('.composer-editor').first()).toContainText('Never use npm.');
    await expect(panel.getByLabel('Memory content')).toHaveValue('Use npm.');
    await keep.click();
    await expect(evidence).toHaveCount(0);
    await projectMemory.expectEntryVisible('Package manager');
  });
});
