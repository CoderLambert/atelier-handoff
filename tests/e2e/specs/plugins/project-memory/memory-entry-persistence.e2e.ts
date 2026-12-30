/**
 * @file 验证 community.project-memory 插件条目新建、Worker 持久化落盘与重载恢复全链路。
 * @implementation 通过同源预览/安装 API 装载本地 project-memory 插件，打开 memory-studio 创建条目并在页面刷新后确认数据真实持久保存。
 * @updated 2026-12-30T15:32:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test.describe('Project Memory plugin persistence', () => {
  test('creates a memory entry and preserves it across page reload via worker storage', async ({
    seedProject,
    seedPlugin,
    hostShell,
    projectMemory,
    step,
    captureThemes,
  }) => {
    const uniqueTitle = `E2E Rule ${Date.now()}`;
    const entryContent = 'Always validate ephemeral server ports via ATELIER_PORT=0 in E2E.';

    const workspace = await step(
      'seed isolated project and install project-memory plugin',
      async () => {
        const seeded = await seedProject();
        const response = await seedPlugin('project-memory');
        expect(response.installed.id).toBe('community.project-memory');
        return seeded;
      },
    );

    await step('open session and launch Memory Studio surface', async () => {
      if (!workspace.sessionId) {
        throw new Error('Expected seedProject() to create an initial sessionId.');
      }
      await hostShell.openSession(workspace.sessionId);
      await projectMemory.openFromComposerToolbar();
    });

    await step('create and save a new memory entry', async () => {
      await projectMemory.createEntry({
        title: uniqueTitle,
        content: entryContent,
        tags: 'e2e, persistence',
      });
      await projectMemory.expectEntryVisible(uniqueTitle, entryContent);
    });

    await step('reload session and verify worker-persisted memory entry survives', async () => {
      await hostShell.reloadAndWait();
      await projectMemory.openFromComposerToolbar();
      await projectMemory.expectEntryVisible(uniqueTitle, entryContent);
    });

    await captureThemes('project-memory-studio');
  });
});
