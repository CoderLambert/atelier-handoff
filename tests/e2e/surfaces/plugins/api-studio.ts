/**
 * @file 封装 community.api-studio 独立路由插件工作台的语义化交互对象。
 * @implementation 封装 Request Editor 的 URL 输入、Bearer 鉴权配置、Send 触发以及 Response Viewer 与 Actual Request 脱敏校验。
 * @updated 2026-12-30T15:10:00+08:00
 */
import { expect, type Locator, type Page } from '@playwright/test';

export class ApiStudioSurface {
  constructor(private readonly page: Page) {}

  get requestEditor(): Locator {
    return this.page.locator('section[aria-label="Request Editor"]').first();
  }

  get responseViewer(): Locator {
    return this.page.locator('section[aria-label="Response Viewer"]').first();
  }

  async waitForReady(): Promise<void> {
    await expect(this.requestEditor).toBeVisible({ timeout: 20_000 });
    await expect(this.requestEditor.getByLabel('Request URL')).toBeVisible({ timeout: 15_000 });
  }

  async setRequestUrl(url: string): Promise<void> {
    const urlInput = this.requestEditor.getByLabel('Request URL');
    await urlInput.fill(url);
  }

  async configureBearerAuth(token: string): Promise<void> {
    const authTab = this.requestEditor.getByRole('tab', { name: /Auth|鉴权|认证/i }).first();
    await expect(authTab).toBeVisible({ timeout: 5_000 });
    await authTab.click();

    const authTypeTrigger = this.requestEditor
      .locator('.as-auth-panel button[aria-haspopup="listbox"], .as-auth-panel [role="combobox"]')
      .first();
    await expect(authTypeTrigger).toBeVisible({ timeout: 5_000 });
    await authTypeTrigger.click();

    const bearerOption = this.page
      .locator('[role="option"]')
      .filter({ hasText: /Bearer/i })
      .first();
    await expect(bearerOption).toBeVisible({ timeout: 5_000 });
    await bearerOption.click();

    const tokenInput = this.requestEditor.locator('.as-auth-panel input.as-mono').first();
    await expect(tokenInput).toBeVisible({ timeout: 5_000 });
    await tokenInput.fill(token);
  }

  async sendRequest(): Promise<void> {
    const sendButton = this.requestEditor.locator('button.as-split-send-main').first();
    await expect(sendButton).toBeEnabled({ timeout: 5_000 });
    await sendButton.click();
    await expect(this.responseViewer).toBeVisible({ timeout: 15_000 });
  }

  async expectResponseStatus(statusCode: number): Promise<void> {
    await expect(
      this.responseViewer.getByText(new RegExp(`\\b${statusCode}\\b`)).first(),
    ).toBeVisible({
      timeout: 15_000,
    });
  }

  async openActualRequestTab(): Promise<void> {
    const actualTab = this.responseViewer
      .getByRole('tab', { name: /Actual Request|实际请求/i })
      .first();
    await expect(actualTab).toBeVisible({ timeout: 10_000 });
    await actualTab.click();
  }

  async getResponseViewerText(): Promise<string> {
    return (await this.responseViewer.textContent()) ?? '';
  }
}
