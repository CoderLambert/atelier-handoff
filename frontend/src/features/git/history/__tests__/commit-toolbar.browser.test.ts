/**
 * @file 验证窄栏历史搜索、组合筛选和对比入口。
 * @implementation 使用 Playwright 挂载受控筛选器，覆盖中英文条件显示、清空、弹层焦点及分支选择器插槽。
 * @updated 2027-01-01T00:48:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';

const entryCode = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {GitCommitToolbar} from '@features/git/history/commit-toolbar';
  import {useGitCommitFilters} from '@features/git/history/use-commit-filters';
  import {uiI18n} from '@/i18n';

  function Fixture() {
    const f = useGitCommitFilters();
    const [compare,setCompare] = React.useState(false);
    return <TooltipProvider>
      <div style={{width:340}}>
        <GitCommitToolbar
          branchPicker={<button type="button" style={{width:32}}>B</button>}
          authors={['Sam','Ruth']} totalCount={55} currentBranchName="main"
          searchInput={f.searchInput} onSearchInputChange={f.setSearchInput}
          authorFilter={f.authorFilter} onAuthorFilterChange={f.setAuthorFilter}
          timeFilter={f.timeFilter} onTimeFilterChange={f.setTimeFilter}
          hasActiveFilters={f.hasActiveFilters} onResetFilters={f.resetFilters}
          onOpenCompare={()=>setCompare(true)}
        />
      </div>
      <output>{JSON.stringify([f.searchInput,f.authorFilter,f.timeFilter,compare])}</output>
    </TooltipProvider>
  }
  uiI18n.changeLanguage(document.documentElement.lang).then(() => createRoot(document.getElementById('app')).render(<Fixture/>));
`;
for (const locale of ['zh-CN', 'en']) {
  test(`GitCommitToolbar supports search, filters and comparison at 340px in ${locale}`, async ({
    page,
    mountBundle,
  }) => {
    const styles = readFileSync(
      path.join(FRONTEND_ROOT, 'src/features/git/styles/history.css'),
      'utf8',
    );
    const mounted = await mountBundle({
      entryCode,
      htmlLang: locale,
      headHtml: `<style>*{box-sizing:border-box} svg{width:16px;height:16px} :root{--ui-size-sm:32px} ${styles}</style>`,
    });
    const toolbar = page.locator('.git-commit-toolbar');
    const search = toolbar.getByRole('searchbox');
    const filter = toolbar.getByRole('button', { name: /筛选|Filter/ });
    await expect(search).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'B', exact: true })).toBeVisible();
    await search.fill('patch');
    await filter.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Sam' }).click();
    await dialog.getByRole('combobox').last().click();
    await page.getByRole('option', { name: /7/ }).click();
    await page.keyboard.press('Escape');
    await expect(filter).toBeFocused();
    await expect(filter).toContainText('2');
    await expect(page.locator('output')).toHaveText('["patch","Sam","7d",false]');
    expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await toolbar.getByRole('button', { name: /重置|Reset/ }).click();
    await expect(search).toHaveValue('');
    await toolbar.getByRole('button', { name: /对比|Compare/ }).click();
    await expect(page.locator('output')).toHaveText('["","all","all",true]');
    expect(mounted.pageErrors).toEqual([]);
  });
}
