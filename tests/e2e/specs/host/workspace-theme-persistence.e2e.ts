/**
 * @file 验证宿主工作台主题切换（obsidian <-> midnight）与页面重载持久化行为。
 * @implementation 通过真实布局设置页 ThemePicker 切换主题，断言 document.documentElement.dataset.theme 与 localStorage 同步落盘，并产出双主题视觉证据。
 * @updated 2026-12-30T15:15:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test.describe('Host workspace theme persistence', () => {
  test('switches from obsidian to midnight and persists across reload', async ({
    hostShell,
    step,
    captureThemes,
  }) => {
    await step('open layout settings on default obsidian theme', async () => {
      await hostShell.openLayoutSettings();
      const initialTheme = await hostShell.getCurrentTheme();
      expect(initialTheme).toBe('obsidian');
    });

    await step('switch theme to midnight via ThemePicker', async () => {
      await hostShell.selectThemeFromPicker('midnight');
      expect(await hostShell.getCurrentTheme()).toBe('midnight');
      expect(await hostShell.getPersistedTheme()).toBe('midnight');
    });

    await step('reload page and verify midnight persists', async () => {
      await hostShell.reloadAndWait();
      expect(await hostShell.getCurrentTheme()).toBe('midnight');
      expect(await hostShell.getPersistedTheme()).toBe('midnight');
    });

    await captureThemes('host-layout-settings');
  });
});
