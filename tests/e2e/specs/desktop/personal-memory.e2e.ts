/**
 * @file 验证宿主个人偏好在真实窗口中的确认、撤销与重载。
 * @implementation 使用隔离项目，不依赖插件或上游模型，从输入区进入，核对全局设置和项目开关的不同作用域。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test('personal preferences can be confirmed and undone without a plugin', async ({
  appPage,
  seedProject,
  hostShell,
  captureThemes,
}) => {
  const first = await seedProject();
  const second = await seedProject();
  if (!first.sessionId || !second.sessionId) throw Error('missing seed session');
  const open = async () => {
    const more = appPage.getByRole('button', { name: /更多输入操作|More composer actions/ });
    await expect(more).toBeVisible();
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    await appPage.getByRole('button', { name: /^自动记忆$|^Automatic memory$/ }).click();
    await appPage.getByRole('menuitem', { name: /个人偏好|Personal preferences/ }).click();
  };
  const dialog = appPage.getByRole('dialog', { name: /个人偏好|Personal preferences/ });
  const option = dialog.getByRole('checkbox', { name: /先给结论|Lead with the conclusion/ });
  const active = dialog.getByRole('switch');
  const review = dialog.getByRole('button', { name: /查看更改|Review changes/ });
  const confirm = dialog.getByRole('button', { name: /确认保存|Confirm and save/ });
  const undo = dialog.getByRole('button', { name: /撤销|Undo/ });
  await hostShell.openSession(first.sessionId);
  await open();
  await expect(option).not.toBeChecked();
  await option.check();
  await active.click();
  await captureThemes('personal-preferences');
  await review.click();
  await expect(dialog).toContainText(/跨项目记住|Remember across projects/);
  await captureThemes('personal-confirm');
  await confirm.click();
  await undo.click();
  await expect(option).not.toBeChecked();
  await expect(active).toBeChecked();
  await option.check();
  await active.click();
  await review.click();
  await confirm.click();
  await expect(undo).toBeVisible();
  await appPage.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await hostShell.reloadAndWait();
  await hostShell.openSession(first.sessionId);
  await open();
  await expect(option).toBeChecked();
  await expect(active).not.toBeChecked();
  await appPage.keyboard.press('Escape');
  await hostShell.openSession(second.sessionId);
  await open();
  await expect(option).toBeChecked();
  await expect(active).toBeChecked();
  await option.uncheck();
  await review.click();
  await expect(dialog).toContainText(/跨项目忘记|Forget across projects/);
  await confirm.click();
  await expect(undo).toBeVisible();
  await appPage.keyboard.press('Escape');
});
