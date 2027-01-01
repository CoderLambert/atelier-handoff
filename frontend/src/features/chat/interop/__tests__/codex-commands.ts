/**
 * @file 检查 Codex 原生命令及工作台分支。
 * @implementation 使用选择器夹具验证模式、键盘、失败后重试、部分用量、回读原子草稿、返回原会话和不自动提交。
 * @updated 2027-01-01T20:12:10+08:00
 */
import { expect, type Page, type Locator } from '@playwright/test';
export async function checkCodexCommands(
  page: Page,
  editor: Locator,
  screenshot: (name: string) => Promise<void>,
  posts: Record<string, unknown>[],
  codexActions: string[],
) {
  await editor.fill('/');
  await expect(page.getByRole('option', { name: /\/usage/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Review changes/ })).toBeVisible();
  await screenshot('codex-commands');
  await editor.press('ArrowDown');
  await editor.press('Tab');
  await expect(editor).toHaveText('/btw');
  await editor.fill('$rev');
  await editor.press('Enter');
  await expect(editor).toHaveText('$review');
  await editor.fill('/plan');
  await editor.press('Enter');
  await expect(editor).toHaveText('');
  await expect(page.getByText('Plan mode', { exact: true })).toBeVisible();
  await editor.fill('/default');
  await editor.press('Enter');
  await expect(page.getByText('Default mode', { exact: true })).toBeVisible();
  await editor.fill('/plan $rev');
  await editor.press('Tab');
  await expect(editor).toHaveText('/plan $review');
  await editor.fill('/nonsense');
  await editor.press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: 'No matching command or skill.' }),
  ).toBeVisible();
  for (const message of ['/plan write tests', '$review changes']) {
    await editor.fill(message);
    await editor.press('Enter');
    await expect.poll(() => posts.at(-1)?.text).toBe(message);
    expect(posts.at(-1)).toMatchObject({
      mode: 'readonly',
      codexMode: 'plan',
      codexAccess: 'read-only',
      codexEffort: 'high',
      executionPreference: 'project-v1',
    });
    expect(posts.at(-1)).not.toHaveProperty('approvalMode');
    await expect(editor).toHaveText('');
  }
  await editor.fill('/usage');
  await editor.press('Enter');
  await expect(page.getByText(/Could not confirm the action/)).toBeVisible();
  await expect(editor).toHaveText('/usage');
  await editor.press('Enter');
  await expect(page.getByText('Rate limits · 5h · 67%')).toBeVisible();
  await expect(page.getByText('Lifetime tokens · 0')).toBeVisible();
  await expect(page.getByText('Active days in reported period · Not reported')).toBeVisible();
  await expect(editor).toHaveText('');
  await editor.fill('/usage');
  await editor.press('Enter');
  await expect(page.getByText('Rate limits · Not reported')).toBeVisible();
  await expect(page.getByText('Active days in reported period · 12')).toBeVisible();
  await screenshot('codex-usage');
  await editor.fill('/side another question');
  await editor.press('Enter');
  await expect(page.getByText(/Could not confirm the fork/)).toBeVisible();
  await expect(editor).toHaveText('/side another question');
  await editor.press('Enter');
  await expect(editor).toHaveText('another question');
  await expect(page.getByText(/Side branch · Saved separately/)).toBeVisible();
  await expect(page.locator('.chat-composer button[type=submit]')).toBeEnabled();
  await screenshot('codex-side');
  const back = page.getByRole('button', { name: 'Back to original' });
  await back.click();
  await expect(back).toHaveCount(0);
  await expect(editor).toHaveText('');
  await expect(page.getByText('Plan mode', { exact: true })).toBeVisible();
  await editor.fill('/btw');
  await editor.press('Enter');
  await expect(page.getByText(/Side branch · Saved separately/)).toBeVisible();
  await back.click();
  await expect(back).toHaveCount(0);
  await editor.fill('/fork');
  await editor.press('Enter');
  await expect(page.getByText('Forked session', { exact: true })).toBeVisible();
  await back.click();
  await expect(back).toHaveCount(0);
  expect(codexActions).toEqual(['usage', 'usage', 'usage', 'fork', 'fork', 'fork', 'fork']);
  expect(posts).toHaveLength(6);
}

export async function checkChineseMode(
  page: Page,
  editor: Locator,
  screenshot: (name: string) => Promise<void>,
) {
  await editor.fill('/');
  await expect(page.getByRole('option', { name: /切换到规划模式/ })).toBeVisible();
  await screenshot('codex-commands-zh');
  await page.getByRole('option', { name: /切换到规划模式/ }).click();
  await expect(page.getByText('规划模式', { exact: true })).toBeVisible();
  await editor.fill('reviewed');
  await page.getByRole('button', { name: '切回默认模式' }).click();
  await expect(editor).toHaveText('reviewed');
  await expect(page.getByText('默认模式', { exact: true })).toBeVisible();
}
