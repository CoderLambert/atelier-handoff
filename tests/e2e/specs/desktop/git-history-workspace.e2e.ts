/**
 * @file 在隔离 Git 仓库和真实会话中验收提交历史工作区。
 * @implementation 通过宿主入口串联分支检索、四个容器边界、摘要、完整审查、引用及分支对比，不向模型发送消息。
 * @updated 2027-01-01T19:14:00+08:00
 */
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '#e2e/fixtures.js';

test('Git history preserves selection across dock, review, comparison and draft quote', async ({
  appPage: page,
  hostShell,
  seedProject,
  captureThemes,
}) => {
  const project = await seedProject({ name: 'git-history' });
  if (!project.sessionId) throw new Error('Missing session');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: project.path, encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  git('config', 'user.name', 'Ada Chen');
  git('config', 'user.email', 'ada@example.com');
  git('add', 'README.md');
  git('commit', '-m', 'Initialize the workspace');
  const branch = 'feat/workspace/commit-history-with-a-long-name-for-review';
  git('switch', '-qc', branch);
  for (let i = 1; i <= 32; i++) {
    await writeFile(join(project.path, 'notes.md'), 'revision ' + i + '\n');
    git('add', 'notes.md');
    git('commit', '-m', 'docs(history): revise release notes for preview ' + i);
  }
  const subject = 'feat(history): preserve selected commit across review modes';
  await writeFile(join(project.path, 'notes.md'), 'review selected revision\n');
  await writeFile(join(project.path, 'history.ts'), 'export const version = 1;\n');
  git('add', 'notes.md', 'history.ts');
  git('commit', '-m', subject);
  const oid = git('rev-parse', 'HEAD');
  git('tag', 'preview');
  git('branch', 'review');
  const other = await seedProject({ name: 'alternate-repository' });
  const otherGit = (...args: string[]) => execFileSync('git', args, { cwd: other.path });
  otherGit('init', '-b', 'main');
  otherGit('add', 'README.md');
  otherGit(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'Other repository',
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostShell.openSession(project.sessionId);
  const editor = page.locator('#prompt-input');
  const previousRepository = await page.evaluate(() =>
    localStorage.getItem('atelier.git.repository'),
  );
  await editor.fill('Please explain the change');
  await editor.press('Home');
  await editor.press('ArrowRight');
  await editor.press('ArrowRight');
  const caret = () =>
    editor.evaluate((el) => {
      const sel = el.ownerDocument.getSelection();
      return sel?.anchorNode && el.contains(sel.anchorNode) ? sel.anchorOffset : -1;
    });
  await expect.poll(caret).toBe(2);
  await hostShell.openPluginRoute('atelier.git');
  const board = page.locator('.git-board');
  await board.getByRole('tab', { name: /分支与提交|Branches and commits/ }).click();
  const timeline = board.locator('.git-history-commits-pane');
  const sidebar = board.locator('.git-history-split > .git-branch-sidebar');
  const picker = board.locator('.git-compact-branch-bar button');
  const search = board.locator('.git-history-search input');
  const row = board.locator('.git-commit-main').filter({ hasText: subject });
  const pane = board.locator('.git-commit-pane');
  const close = pane.getByRole('button', { name: /关闭详情|Close detail/ });
  const expand = board.getByRole('button', { name: /全屏查看 Git|Expand Git/ });
  await expect(row).toBeVisible();
  if (await picker.isVisible()) await picker.press('Enter');
  await page.getByRole('button', { name: 'review', exact: true }).press('Enter');
  await search.fill('preserve selected');
  await expect(board.locator('.git-commit-main')).toHaveCount(1);
  await row.press('Enter');
  await expect(pane.locator('.git-commit-file-row')).toHaveCount(2);
  await expect(pane.locator('.git-diff-code')).toHaveCount(0);
  const themes = ['classic', 'midnight'] as const;
  await captureThemes('history-docked', themes);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(() => page.evaluate(() => document.documentElement.clientWidth)).toBe(1920);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  const resize = async (delta: number) => {
    const grip = await page.locator('#resize-inspector').boundingBox();
    if (!grip) throw new Error('Missing Git splitter');
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y, { steps: 15 });
    await page.mouse.up();
  };
  const initialWidth = await board.evaluate((el) => el.clientWidth);
  await resize(initialWidth - 950);
  await expect(timeline).toBeVisible();
  await expect(sidebar).toBeHidden();
  await expect(search).toHaveValue('preserve selected');
  await search.fill('');
  await expect(board.locator('.git-commit-main')).toHaveCount(34);
  await expect(pane.locator('.git-commit-subject')).toHaveText(subject);
  await captureThemes('history-alongside', themes);
  await search.fill('preserve selected');
  await expect(board.locator('.git-commit-main')).toHaveCount(1);
  await resize((await board.evaluate((el) => el.clientWidth)) - initialWidth);
  await expand.click();
  await expect(board).toHaveAttribute('data-expanded', 'true');
  // 只调整 Git 容器，避免将窗口大小误当作面板可用宽度。
  const captured = new Set<number>();
  for (const width of [719, 720, 1099, 1100, 719]) {
    await board.evaluate((el, w) => {
      el.style.width = w + 'px';
    }, width);
    await expect.poll(() => board.evaluate((el) => el.clientWidth)).toBe(width);
    await expect(sidebar).toBeVisible({ visible: width >= 1100 });
    await expect(timeline).toBeVisible({ visible: width >= 720 });
    await expect(pane.locator('.git-commit-subject')).toHaveText(subject);
    await expect(search).toHaveValue('preserve selected');
    await expect
      .poll(() => board.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    if (!captured.has(width)) {
      await board.screenshot({ path: test.info().outputPath('panel-' + width + '.png') });
      captured.add(width);
    }
  }
  await close.press('Enter');
  await expect(row).toBeFocused();
  await board.evaluate((el) => el.style.removeProperty('width'));
  await search.fill('');
  await expect(board.locator('.git-commit-main')).toHaveCount(34);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await row.press('Shift+F10');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await row.click();
  await expect(sidebar).toBeVisible();
  await expect(pane.locator('.git-commit-file-row')).toHaveCount(2);
  await captureThemes('history-expanded', themes);
  const hide = board.getByRole('button', { name: /收起 Git 面板|Hide Git panel/ });
  await hide.click();
  await expect(board).toBeHidden();
  await hostShell.openPluginRoute('atelier.git');
  await expect(pane.locator('.git-commit-subject')).toHaveText(subject);
  if (await expand.isVisible()) await expand.click();
  const file = pane.locator('.git-commit-file-row').filter({ hasText: 'notes.md' });
  await file.press('Enter');
  await expect(pane.locator('.git-diff-code')).toContainText('review selected revision');
  await captureThemes('history-review', themes);
  const whitespace = pane.getByRole('button', { name: /忽略空白|Hide whitespace/ });
  const filtered = page.waitForResponse(
    (res) => res.url().includes('/files/diff?') && res.url().includes('ignoreWhitespace=true'),
  );
  await whitespace.click();
  expect((await filtered).ok()).toBe(true);
  await whitespace.click();
  await pane.locator('.git-commit-viewed-btn').click();
  await expect(pane.locator('.git-commit-viewed-progress')).toContainText('1 / 2');
  await pane.getByRole('button', { name: /返回摘要|Back to summary/ }).press('Enter');
  await expect(file).toBeFocused();
  git('commit', '--allow-empty', '-m', 'Move HEAD without changing review');
  await pane.locator('.git-commit-ask').press('Enter');
  const quote = page.locator('.composer-quote');
  await expect(quote).toHaveCount(1);
  await pane.locator('.git-commit-ask').click();
  await expect(quote).toHaveCount(1);
  await expect(quote).toContainText(oid);
  await expect(quote).toContainText(subject);
  await expect(quote).toContainText('+2');
  await expect(quote).not.toContainText('review selected revision');
  await expect(editor).toContainText('Please explain the change');
  await expect(editor).toBeFocused();
  await expect.poll(caret, { timeout: 2500 }).toBe(2);
  await quote.locator('.composer-quote-remove').click();
  await expect(quote).toHaveCount(0);
  await expect(editor).toContainText('Please explain the change');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expand.click();
  await close.click();
  await board.locator('.git-commit-compare').click();
  await page
    .getByRole('dialog')
    .filter({ hasText: /基线分支|Base ref/ })
    .last()
    .getByRole('button', { name: /^开始对比$|^Compare$/ })
    .click();
  await expect(pane).toHaveAttribute('data-mode', 'compare');
  await pane.getByRole('button', { name: /全屏查看差异|Expand diff fullscreen/ }).click();
  await expect(pane).toContainText('history.ts');
  await expect(pane.locator('.git-commit-ask')).toHaveCount(0);
  await pane.getByRole('button', { name: /关闭分支对比|Close branch compare/ }).click();
  await expect(timeline).toBeVisible();
  await board.getByRole('tab', { name: /工作树|Worktrees/ }).click();
  await expect(board.getByRole('tab', { name: /工作树|Worktrees/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await writeFile(join(project.path, 'notes.md'), 'stage this change\n');
  await board.getByRole('tab', { name: /文件变动|File changes/ }).click();
  await board.getByRole('button', { name: /^(暂存|Stage) notes.md$/ }).click();
  await expect.poll(() => git('diff', '--cached', '--name-only')).toBe('notes.md');
  await board.getByRole('button', { name: /^(取消暂存|Unstage) notes.md$/ }).click();
  await expect.poll(() => git('diff', '--cached', '--name-only')).toBe('');
  expect(git('rev-parse', 'HEAD~1')).toBe(oid);
  await board.locator('.git-board-project').click();
  await page.getByRole('textbox', { name: /Git 检出根目录|Git checkout root/ }).fill(other.path);
  await page.getByRole('button', { name: /添加并打开仓库|Add and open repository/ }).click();
  await expect(board.locator('.git-cross-project-banner')).toBeVisible();
  await board.getByRole('tab', { name: /分支与提交|Branches and commits/ }).click();
  await expect(pane).toHaveCount(0);
  await board.locator('.git-commit-main').filter({ hasText: 'Other repository' }).click();
  await pane.locator('.git-commit-ask').click();
  await expect(
    page.getByText(/请先打开或新建此仓库|Open or start an editable/).first(),
  ).toBeVisible();
  await expect(quote).toHaveCount(0);
  await board.locator('.git-cross-project-banner button').click();
  await board.getByRole('button', { name: /恢复 Git 侧栏|Dock Git sidebar/ }).click();
  await hide.click();
  await expect(board).toBeHidden();
  await expect(editor).toContainText('Please explain the change');
  // 桌面用例共享窗口，收起面板会保留实例。恢复仓库偏好并释放当前会话。
  await page.evaluate((saved) => {
    if (saved === null) localStorage.removeItem('atelier.git.repository');
    else localStorage.setItem('atelier.git.repository', saved);
  }, previousRepository);
  await hostShell.reloadAndWait();
});
