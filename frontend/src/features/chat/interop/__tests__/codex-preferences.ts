/**
 * @file 检查 Codex 权限确认、强度切换与运行中选择。
 * @implementation 由会话选择器浏览器用例调用，对比本轮快照与下一次提交的独立选择。
 * @updated 2027-01-01T19:36:41+08:00
 */
import { expect, type Page } from '@playwright/test';
export const codexModels = [
  { model: 'gpt-alt', efforts: ['minimal', 'low'] },
  { model: 'gpt-5.4', efforts: ['high', 'max'], defaultEffort: 'max' },
];
type Screenshot = (name: string) => Promise<void>;
export async function checkCodexPreferences(page: Page, screenshot: Screenshot) {
  const readonly = page.getByRole('radio', { name: '只读' });
  await expect(readonly).toBeChecked();
  await page.getByRole('combobox', { name: '推理强度' }).click();
  await page.getByRole('option', { name: '极低' }).click();
  await page.getByRole('radio', { name: '完全访问' }).click();
  await expect(page.getByText(/关闭 Codex 沙箱和原生审批/)).toBeVisible();
  await screenshot('codex-confirm');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(readonly).toBeChecked();
  await page.getByRole('radio', { name: '自动', exact: true }).click();
  await page.getByRole('button', { name: '确认启用' }).click();
  await expect(page.getByRole('radio', { name: '自动', exact: true })).toBeChecked();
  await screenshot('codex-auto');
}
export async function checkNextCodexSubmission(page: Page, screenshot: Screenshot) {
  const current = page.getByText('Current run · gpt-5.4 · High · Auto');
  await expect(current).toBeVisible();
  await page.getByRole('radio', { name: 'Full access', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Full access', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Read only', exact: true }).click();
  await page.getByRole('combobox', { name: 'Reasoning effort' }).click();
  await page.getByRole('option', { name: 'High', exact: true }).click();
  await expect(current).toBeVisible();
  await screenshot('codex-next');
}
