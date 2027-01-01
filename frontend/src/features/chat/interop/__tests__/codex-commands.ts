/**
 * @file 检查 Codex 原生命令及工作台分支。
 * @implementation 使用选择器夹具验证模式、键盘、失败后重试、部分用量、回读原子草稿、返回原会话和不自动提交。
 * @updated 2027-01-01T23:22:35+08:00
 */
import { expect, type Page, type Locator } from '@playwright/test';
export async function checkCodexCommands(
  page: Page,
  screenshot: (name: string) => Promise<void>,
  posts: Record<string, unknown>[],
  codexActions: string[],
  sidePosts: Record<string, unknown>[],
) {
  const parent = page.locator('[data-codex-parent]');
  const editor = parent.locator('.chat-composer').getByRole('textbox');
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
  await editor.fill('/');
  await page.getByRole('option', { name: /\/usage/ }).click();
  await expect(page.getByText(/Could not confirm the action/)).toBeVisible();
  await expect(editor).toHaveText('');
  await editor.fill('/usage');
  await editor.press('Enter');
  await expect(page.getByText('Rate limits · 5h · 67%')).toBeVisible();
  await expect(page.getByText('Lifetime tokens · 0')).toBeVisible();
  await expect(page.getByText('Active days in reported period · Not reported')).toBeVisible();
  await expect(editor).toHaveText('');
  await editor.fill('/');
  await page.getByRole('option', { name: /\/usage/ }).click();
  await expect(editor).toHaveText('');
  await expect(page.getByText('Rate limits · Not reported')).toBeVisible();
  await expect(page.getByText('Active days in reported period · 12')).toBeVisible();
  await screenshot('codex-usage');
  await editor.fill('/side another question');
  await editor.press('Enter');
  await expect(page.getByText(/Finish at least one reply/)).toBeVisible();
  await expect(editor).toHaveText('/side another question');
  const original = await parent.boundingBox();
  await editor.press('Enter');
  const side = page.getByRole('region', { name: 'Codex side question' });
  const sideEditor = side.locator('.chat-composer').getByRole('textbox');
  await expect(side).toBeVisible();
  expect((await parent.boundingBox())?.width).toBeLessThan(original?.width ?? 0);
  await expect.poll(() => sidePosts.map(({ text }) => text)).toEqual(['another question']);
  await expect(sideEditor).toHaveText('');
  await expect(editor).toHaveText('');
  await expect(parent.getByText('Plan mode', { exact: true })).toBeVisible();
  await screenshot('codex-side');
  await side.getByRole('button', { name: 'Close side question' }).click();
  await expect(side).toHaveCount(0);
  await expect(editor).toBeFocused();
  expect((await parent.boundingBox())?.width).toEqual(original?.width);
  await editor.fill('/btw');
  await editor.press('Enter');
  await expect(sideEditor).toBeFocused();
  await expect(side.getByText(/keeps the main chat context/)).toBeVisible();
  await expect(side.getByRole('heading', { name: 'What would you like to do?' })).toHaveCount(0);
  await expect(side.locator('.welcome-prompts')).toHaveCount(0);
  await expect(parent.getByRole('heading', { name: 'What would you like to do?' })).toBeVisible();
  expect(sidePosts).toHaveLength(1);
  await side.getByRole('button', { name: 'Close side question' }).click();
  await editor.fill('/btw keep after failed send');
  await editor.press('Enter');
  await expect
    .poll(() => sidePosts.map(({ text }) => text))
    .toEqual(['another question', 'keep after failed send']);
  await expect(sideEditor).toHaveText('keep after failed send');
  await side.getByRole('button', { name: 'Open as a separate session' }).click();
  const back = page.getByRole('button', { name: 'Back to original' });
  await expect(back).toBeVisible();
  await expect(side).toHaveCount(0);
  await back.click();
  await expect(back).toHaveCount(0);
  await editor.fill('/fork');
  await editor.press('Enter');
  await expect(page.getByText('Forked session', { exact: true })).toBeVisible();
  await back.click();
  await expect(back).toHaveCount(0);
  expect(codexActions).toEqual([
    'usage',
    'usage',
    'usage',
    'fork',
    'fork',
    'fork',
    'fork',
    'promote-side',
    'fork',
  ]);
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
  await expect(editor).toHaveText('');
  await editor.fill('reviewed');
  await page.getByRole('button', { name: '切回默认模式' }).click();
  await expect(editor).toHaveText('reviewed');
  await expect(page.getByText('默认模式', { exact: true })).toBeVisible();
}
