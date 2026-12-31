/**
 * @file 验证 Git 历史列表在窄栏与宽栏的布局、提示和独立行操作。
 * @implementation 在 Chromium 挂载含合并、长主题和多引用的真实提交列表，用实际元素边界检查截断与交互稳定性。
 * @updated 2027-01-01T00:53:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';

const styles = [
  'styles/tokens.css',
  'styles/themes.css',
  'styles/base.css',
  'features/git/styles/board.css',
  'features/git/styles/worktrees.css',
  'features/git/styles/history.css',
  'features/git/styles/overlays.css',
]
  .map((file) => readFileSync(path.join(FRONTEND_ROOT, 'src', file), 'utf8'))
  .join('\n');

const entryCode = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { GitCommitList } from '@features/git/history/commit-list';
  const oid = index => 'abc' + String(index).padStart(5, '0') + 'f'.repeat(32);
  const commits = Array.from({ length: 26 }, (_, i) => ({
    oid: oid(i), parents: (i === 0 ? [1, 2] : i === 1 ? [3] : [i + 1]).map(oid),
    subject: i === 1 ? 'Fix' : i % 2 === 0 ? '修复 Git 历史中长分支名称覆盖提交主题的问题，保留完整分支名称与标签的提示' : 'Fix history layout for branches with many references and long subjects',
    refs: i === 0 ? [
      { kind: 'head', name: 'workbench/git-history/feat/compact-long-name' },
      { kind: 'tag', name: 'v1.0.0-long-release-tag' },
      { kind: 'local', name: 'feature/另一条长分支' },
      { kind: 'remote', name: 'upstream/feature/long-branch' },
    ] : i === 2 ? [{ kind: 'tag', name: 'v0.5.0' }] : i === 3 ? [{ kind: 'local', name: 'workbench/very-long-local-branch-for-testing' }] : [],
    author: i === 0 ? 'A developer with a very long name' : 'Lambert',
    date: i === 0 ? new Date().toISOString() : '2024-10-16T10:27:12.000Z',
  }));
  Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async value => { document.body.dataset.copied = value; }
  }});
  function App() {
    const [selected, select] = useState(oid(0));
    const [phase, setPhase] = useState('done');
    const filtered = phase === 'empty';
    const fetchNextPage = () => {
      const attempts = Number(document.body.dataset.attempts ?? 0) + 1;
      document.body.dataset.attempts = attempts;
      setPhase(attempts === 1 ? 'loading' : 'done');
    };
    return <TooltipProvider>
      <div className="git-history-commits-pane">
      <GitCommitList commits={filtered ? [] : phase === 'done' ? commits : commits.slice(0, 4)} selectedCommitOid={selected}
        dateFormat={new Intl.DateTimeFormat('en', { month:'2-digit', day:'2-digit' })}
        searchHighlightQuery="Fix" hasActiveFilters={filtered}
        isFetchingNextPage={phase === 'loading'} isFetchNextPageError={phase === 'error'} hasNextPage={phase !== 'done'}
        onFetchNextPage={fetchNextPage} onSelectCommit={select}
        onContextMenuCommit={commit => { document.body.dataset.menu = commit.oid; }} />
      </div>
      <button type="button" onClick={() => setPhase('empty')}>Filter</button>
      <button type="button" onClick={() => setPhase('more')}>Clear</button>
      <button type="button" onClick={() => setPhase('error')}>Fail</button>
    </TooltipProvider>
  }
  createRoot(document.getElementById('app')).render(<App />);
`;

for (const width of [340, 460]) {
  test(`Git history keeps refs, titles and hash separate at ${width}px`, async ({
    page,
    mountBundle,
  }, testInfo) => {
    await page.setViewportSize(
      width === 340 ? { width: 1280, height: 800 } : { width: 1440, height: 900 },
    );
    await mountBundle({
      entryCode,
      headHtml: `<style>${styles} #app{width:${width}px;height:480px}</style>`,
    });
    if (width === 460)
      await page.evaluate(() => (document.documentElement.dataset.theme = 'midnight'));
    const list = page.locator('.git-history-list');
    const row = list.locator('.git-commit-row').first();
    const title = row.locator('.git-commit-title');
    const hash = row.locator('.git-commit-hash-btn');
    await expect(title).toBeVisible();
    await list.screenshot({ path: testInfo.outputPath('history.png') });
    const fullRows = await list.evaluate(
      (el) =>
        Array.from(el.querySelectorAll('.git-commit-row')).filter(
          (row) => row.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom,
        ).length,
    );
    expect(fullRows).toBe(13);
    await expect(row.locator('.git-commit-author')).toBeHidden();
    const branch = list.locator('.git-commit-ref-badge--local');
    const branchTitle = list.locator('.git-commit-title').nth(3);
    const branchBox = await branch.boundingBox();
    if (!branchBox) throw new Error('Missing long branch');
    expect(branchBox.x + branchBox.width).toBeLessThan((await branchTitle.boundingBox())?.x ?? 0);
    const bounds = await title.boundingBox();
    if (!bounds) throw new Error('Missing title');
    const right = await row
      .locator('.git-commit-ref-badge')
      .evaluateAll((badges) =>
        Math.max(...badges.map((badge) => badge.getBoundingClientRect().right)),
      );
    expect(right).toBeLessThan(bounds.x);
    expect(bounds.width).toBeGreaterThan(40);
    expect(bounds.x + bounds.width).toBeLessThan((await hash.boundingBox())?.x ?? 0);
    await title.hover();
    const tip = page.getByRole('tooltip');
    await expect(tip).toHaveCount(1);
    await page.waitForTimeout(450);
    await expect(tip).toHaveCount(1);
    await expect(tip).toHaveText(await title.innerText());
    await page.keyboard.press('Escape');
    await expect(tip).toHaveCount(0);
    await row.locator('.git-commit-ref-badges').hover();
    await expect(tip).toHaveCount(1);
    await expect(tip).toContainText('workbench/git-history/feat/compact-long-name');
    await expect(tip).toContainText('upstream/feature/long-branch');
    await branch.hover();
    await expect(tip).toHaveCount(1);
    await expect(tip).toContainText('workbench/very-long-local-branch-for-testing');
    await hash.hover();
    await page.waitForTimeout(450);
    await expect(tip).toHaveCount(0);
    expect(await title.boundingBox()).toEqual(bounds);
    await list.locator('.git-commit-title').nth(1).hover();
    await page.waitForTimeout(450);
    await expect(tip).toHaveCount(0);
    await title.hover();
    await expect(tip).toHaveCount(1);
    await list.evaluate((element) => {
      element.scrollTop = 120;
    });
    await expect(tip).toHaveCount(0);
  });
}

test('Hash copy never selects the row, keyboard and context menu remain usable', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({
    entryCode,
    headHtml: `<style>${styles} #app{width:460px;height:480px}</style>`,
  });
  const row = page.locator('.git-commit-row').nth(1);
  const hash = row.locator('.git-commit-hash-btn');
  const select = row.locator('[aria-pressed]');
  const oid = 'abc00001' + 'f'.repeat(32);
  const title = row.locator('.git-commit-title');
  const beforeCopy = await title.boundingBox();
  await hash.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied', oid);
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  expect(await title.boundingBox()).toEqual(beforeCopy);
  await select.press('Shift+F10');
  await expect(page.locator('body')).toHaveAttribute('data-menu', oid);
  await select.press('Space');
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.git-commit-title').first().click({ button: 'right' });
  await expect(page.locator('body')).toHaveAttribute('data-menu', /^abc00000/);
});

test('Graph lanes join across compact rows, dates and authors align with search hits', async ({
  page,
  mountBundle,
}, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mountBundle({
    entryCode,
    headHtml: `<style>${styles} #app{width:760px;height:480px}</style>`,
  });
  const rows = page.locator('.git-commit-row');
  await expect(rows).toHaveCount(26);
  await expect(rows.first().locator('.git-commit-author')).toBeVisible();
  await expect(rows.first().locator('time')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(rows.nth(1).locator('time')).toHaveText('10/16');
  await expect(rows.nth(1).locator('mark')).toHaveText('Fix');
  const graph = rows.locator('.git-commit-graph');
  const cells = await graph.evaluateAll((elements) =>
    elements.map((el) => {
      const { height, left, top, bottom } = el.getBoundingClientRect();
      return { height, left, top, bottom };
    }),
  );
  if (!cells[0]) throw new Error('Missing graph');
  expect(cells[0].height).toBeGreaterThanOrEqual(36);
  expect(cells[0].height).toBeLessThanOrEqual(40);
  for (let i = 1; i < cells.length; i++) {
    expect(cells[i]?.top).toBe(cells[i - 1]?.bottom);
    expect(cells[i]?.left).toBe(cells[0].left);
  }
  await expect(graph.first().locator('circle')).toHaveCount(2);
  await expect(graph.nth(1).locator('line')).toHaveCount(1);
  for (const selector of ['.git-commit-author', 'time', '.git-commit-hash-btn']) {
    const positions = await rows
      .locator(selector)
      .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().left));
    expect(new Set(positions).size).toBe(1);
  }
  await page.locator('.git-history-list').screenshot({ path: testInfo.outputPath('wide.png') });
});

test('Empty filters, automatic pagination and manual retry keep current commits', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({
    entryCode,
    headHtml: `<style>${styles} #app{width:460px;height:480px}</style>`,
  });
  const rows = page.locator('.git-commit-row');
  await page.getByText('Filter', { exact: true }).click();
  await expect(page.locator('.git-empty-desc')).toBeVisible();
  await expect(rows).toHaveCount(0);
  await page.getByText('Clear', { exact: true }).click();
  await expect(page.locator('.git-loading-more')).toBeVisible();
  await page.getByText('Fail', { exact: true }).click();
  await expect(page.locator('.git-retry-button')).toBeVisible();
  await expect(rows).toHaveCount(4);
  await expect(page.locator('body')).toHaveAttribute('data-attempts', '1');
  await page.locator('.git-retry-button').click();
  await expect(rows).toHaveCount(26);
  await expect(page.locator('.git-end-of-list')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-attempts', '2');
});
