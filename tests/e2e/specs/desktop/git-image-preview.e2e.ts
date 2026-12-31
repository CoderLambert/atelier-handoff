/**
 * @file 验收 Git 变动面板中的图片预览。
 * @implementation 在隔离项目用真实 Git 和浏览器验证图片来源、超限反馈与文本切换。
 * @updated 2026-12-31T22:31:00+08:00
 */
import { execFileSync } from 'node:child_process';
import { copyFile, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '#e2e/fixtures.js';

test('Git previews a large untracked image and distinguishes staged and working versions', async ({
  appPage,
  hostShell,
  seedProject,
  captureThemes,
}) => {
  const project = await seedProject({ name: 'git-image' });
  if (!project.sessionId) throw new Error('Missing session');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project.path });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  const file = join(project.path, 'day.png');
  const sample = process.env.ATELIER_TEST_GIT_IMAGE ?? 'docs/assets/design-reference.png';
  await copyFile(sample, file);
  await writeFile(join(project.path, 'large.png'), '');
  await truncate(join(project.path, 'large.png'), 20 * 1024 * 1024 + 1);
  await hostShell.openSession(project.sessionId);
  await hostShell.openPluginRoute('atelier.git');
  const detail = appPage.locator('.git-files-view .git-files-split > .git-detail');
  const row = (name: string) => appPage.locator('.git-file-row').filter({ hasText: name });
  await row('day.png').click();
  const images = detail.locator('img');
  await expect(images).toHaveCount(1);
  await expect.poll(() => images.first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const width = await images.first().evaluate((img) => img.naturalWidth);
  await expect(detail.getByText(/Monaco Diff|Blame/)).toHaveCount(0);
  await captureThemes('git-image-untracked');
  const fits = () =>
    images.evaluateAll((items) =>
      items.every((img) => {
        const canvas = img.closest('.atelier-pro-image__stage');
        return (
          canvas &&
          canvas.scrollWidth <= canvas.clientWidth + 1 &&
          canvas.scrollHeight <= canvas.clientHeight + 1
        );
      }),
    );
  await expect.poll(fits).toBe(true);
  await appPage.setViewportSize({ width: 1280, height: 800 });
  await appPage.getByRole('button', { name: /全屏查看 Git|Expand Git/ }).click();
  await expect(appPage.locator('.git-board')).toHaveAttribute('data-expanded', 'true');
  const zoom = detail.locator('.atelier-pro-image__zoom-readout');
  const before = await zoom.textContent();
  await detail.getByRole('button', { name: /放大|Zoom in/ }).click();
  await expect(zoom).not.toHaveText(before ?? '');
  await detail.getByRole('button', { name: /适应|Fit/ }).click();
  await row('large.png').click();
  await expect(detail.getByRole('alert')).toContainText('20 MiB');
  await expect(detail.getByRole('alert').getByRole('button', { name: /重试|Retry/ })).toHaveCount(
    0,
  );
  await row('README.md').click();
  await expect(detail).toContainText('git-image');
  await row('day.png').click();
  git('add', 'day.png');
  git('commit', '-m', 'baseline');
  const makePng = (width: number) =>
    appPage.evaluate((width) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = 60;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Missing canvas');
      ctx.fillStyle = width === 120 ? '#005f73' : '#bb3e03';
      ctx.fillRect(0, 0, width, 60);
      return canvas.toDataURL().split(',')[1];
    }, width);
  await writeFile(file, Buffer.from(await makePng(120), 'base64'));
  git('add', 'day.png');
  await writeFile(file, Buffer.from(await makePng(180), 'base64'));
  await expect(row('day.png')).toHaveCount(2);
  const widths = () => images.evaluateAll((items) => items.map((img) => img.naturalWidth));
  await row('day.png').first().click();
  await expect.poll(widths).toEqual([width, 120]);
  await row('day.png').last().click();
  await expect.poll(widths).toEqual([120, 180]);
  await captureThemes('git-image-pair');
  await detail.getByRole('button', { name: /同时查看|View both/ }).click();
  await expect.poll(widths).toEqual([width, 120, 180]);
  await appPage.getByRole('button', { name: /恢复 Git 侧栏|Dock Git/ }).click();
  await expect.poll(fits).toBe(true);
  await captureThemes('git-image-narrow');
  git('rm', '-f', '--', 'day.png');
  await expect(row('day.png')).toHaveCount(1);
  await row('day.png').click();
  await expect.poll(widths).toEqual([width]);
  await expect(detail).toContainText(/已删除|Deleted/);
});
