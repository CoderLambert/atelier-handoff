/**
 * @file 封装 community.project-memory 插件工作台（memory-studio）的语义化交互对象。
 * @implementation 负责从会话页的更多导航操作打开 Project Memory 面板、创建并保存记忆条目，以及断言重载后数据仍由 Worker 持久落盘。
 * @updated 2027-01-01T19:16:00+08:00
 */
import { expect, type Locator, type Page } from '@playwright/test';

export interface CreateMemoryEntryInput {
  readonly title: string;
  readonly content: string;
  readonly tags?: string;
}

export class ProjectMemorySurface {
  constructor(private readonly page: Page) {}

  get surfaceRoot(): Locator {
    return this.page
      .locator('[data-plugin-id="community.project-memory"][data-plugin-surface="memory-studio"]')
      .first();
  }

  async showIndicator(): Promise<Locator> {
    await this.page
      .locator('.message-thread')
      .first()
      .waitFor({ state: 'attached', timeout: 20_000 });
    const more = this.page.getByRole('button', { name: /更多导航操作|More navigation actions/ });
    await expect(more).toBeVisible();
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    const trigger = this.page.locator('button.pm-pill-main').first();
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    return trigger;
  }

  async openStudio(): Promise<void> {
    const trigger = await this.showIndicator();
    await trigger.click();
    await expect(this.surfaceRoot).toBeVisible({ timeout: 15_000 });
  }

  async createEntry(input: CreateMemoryEntryInput): Promise<void> {
    const addButton = this.surfaceRoot
      .getByRole('button', { name: /Add Memory|Create First Memory/i })
      .first();
    await expect(addButton).toBeVisible({ timeout: 10_000 });
    await addButton.click();

    const titleInput = this.surfaceRoot.getByLabel('Memory title');
    const contentInput = this.surfaceRoot.getByLabel('Memory content');
    await expect(titleInput).toBeVisible({ timeout: 5_000 });

    await titleInput.fill(input.title);
    await contentInput.fill(input.content);

    if (input.tags) {
      const tagsInput = this.surfaceRoot.getByLabel('Memory tags');
      await tagsInput.fill(input.tags);
    }

    const saveButton = this.surfaceRoot.getByRole('button', { name: /Save Memory/i }).first();
    await expect(saveButton).toBeEnabled({ timeout: 5_000 });
    await saveButton.click();

    await expect(this.surfaceRoot.getByText(input.title)).toBeVisible({ timeout: 15_000 });
  }

  async expectEntryVisible(title: string, contentSnippet?: string): Promise<void> {
    await expect(this.surfaceRoot.getByText(title)).toBeVisible({ timeout: 15_000 });
    if (contentSnippet) {
      await expect(this.surfaceRoot.getByText(contentSnippet)).toBeVisible({ timeout: 10_000 });
    }
  }
}
