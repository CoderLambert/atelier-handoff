/**
 * @file 宿主工作台壳层（HostShell）的语义化页面对象封装。
 * @implementation 封装工作台路由跳转、输入区记忆菜单、布局设置页主题切换、插件活动栏入口与持久化状态读取，避免在用例中散落原始选择器。
 * @updated 2027-01-01T18:52:00+08:00
 */
import { expect, type Page } from '@playwright/test';
import type { UiTheme } from '#shared/desktop/ui/theme.js';

const UI_THEME_STORAGE_KEY = 'atelier.ui-theme.v1';

export class HostShellSurface {
  constructor(
    private readonly page: Page,
    private readonly baseUrl: string,
  ) {}

  async openHome(): Promise<void> {
    await this.page.goto(this.baseUrl, { waitUntil: 'domcontentloaded' });
    await this.waitForAppReady();
  }

  async openSession(sessionId: string): Promise<void> {
    await this.page.goto(`${this.baseUrl}/#/sessions/${encodeURIComponent(sessionId)}`, {
      waitUntil: 'domcontentloaded',
    });
    await this.waitForAppReady();
    await this.page
      .locator(`.message-thread[data-session-id="${sessionId}"]`)
      .waitFor({ state: 'attached', timeout: 20_000 });
  }

  async openMemoryMenu(): Promise<void> {
    const more = this.page.getByRole('button', { name: /更多输入操作|More composer actions/ });
    await expect(more).toBeVisible();
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    await this.page.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
  }

  async openLayoutSettings(): Promise<void> {
    await this.page.goto(`${this.baseUrl}/#/settings/layout`, {
      waitUntil: 'domcontentloaded',
    });
    await this.waitForAppReady();
    await expect(this.page.locator('button.theme-picker-trigger')).toBeVisible({
      timeout: 15_000,
    });
  }

  async openPluginRoute(pluginId: string): Promise<void> {
    await this.waitForAppReady();
    const railButton = this.page.locator(`button[data-plugin-id="${pluginId}"]`).first();
    if (!(await railButton.isVisible())) {
      await this.reloadAndWait();
    }
    await expect(railButton).toBeVisible({ timeout: 15_000 });
    await railButton.click();
  }

  async selectThemeFromPicker(theme: UiTheme): Promise<void> {
    const trigger = this.page.locator('button.theme-picker-trigger');
    await expect(trigger).toBeVisible({ timeout: 15_000 });
    await trigger.click();

    const option = this.page
      .locator('.theme-picker-item[role="option"]')
      .filter({ has: this.page.locator(`[data-theme="${theme}"]`) })
      .first();
    await expect(option).toBeVisible({ timeout: 5_000 });
    await option.click();

    await expect.poll(() => this.getCurrentTheme(), { timeout: 5_000 }).toBe(theme);
  }

  async getCurrentTheme(): Promise<string> {
    return this.page.evaluate(() => document.documentElement.dataset.theme ?? '');
  }

  async getPersistedTheme(): Promise<string | null> {
    return this.page.evaluate((storageKey: string) => {
      return window.localStorage.getItem(storageKey);
    }, UI_THEME_STORAGE_KEY);
  }

  async reloadAndWait(): Promise<void> {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.waitForAppReady();
  }

  async waitForAppReady(): Promise<void> {
    await this.page.waitForFunction(
      () => {
        const root = document.getElementById('root');
        return Boolean(
          root && root.childElementCount > 0 && document.documentElement.dataset.theme,
        );
      },
      undefined,
      { timeout: 20_000 },
    );
  }
}
