/**
 * @file 验证 Git 工具条同步入口与窄栏菜单共用原有确认路径。
 * @implementation 以受控桌面桥替身记录获取、拉取、推送和取消确认，核对不同宽度下的可访问入口。
 * @updated 2027-01-01T00:52:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';

const entryCode = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {GitSyncButton} from '@features/git/sync-button';
  import {uiI18n} from '@/i18n';
  const calls = [];
  const action = name => async (...args) => {
    calls.push([name, ...args]);
    document.querySelector('output').textContent=JSON.stringify(calls);
    return { success:true };
  };
  window.atelierGit={fetch:action('fetch'),pull:action('pull'),push:action('push')};
  uiI18n.changeLanguage('en').then(()=>createRoot(document.getElementById('app')).render(
    <TooltipProvider>
      <div className="git-board" style={{width:1100}}>
        <GitSyncButton cwd="/tmp/repo" status={{upstream:'origin/main',ahead:0,behind:0,currentBranch:'main',isDirty:true}} onRefreshAll={()=>{}} showToast={()=>{}} />
      </div>
      <output />
    </TooltipProvider>));
`;
test('Git sync actions remain available at narrow widths without bypassing confirmation', async ({
  page,
  mountBundle,
}) => {
  const styles = path.join(FRONTEND_ROOT, 'src/features/git/styles');
  const css = ['workspace-shell.css', 'board.css']
    .map((file) => readFileSync(path.join(styles, file), 'utf8'))
    .join('\n');
  const mounted = await mountBundle({ entryCode, headHtml: `<style>${css}</style>` });
  const board = page.locator('.git-board');
  const pull = board.getByRole('button', { name: 'Pull', exact: true });
  await expect(pull).toBeVisible({ timeout: 2500 });
  await board.getByRole('button', { name: 'Fetch', exact: true }).click();
  await pull.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await board.getByRole('button', { name: 'Push', exact: true }).click();
  await board.evaluate((el) => {
    (el as HTMLElement).style.width = '340px';
  });
  await expect(pull).toBeHidden();
  const menu = board.getByRole('button', { name: 'More sync options' });
  await menu.click();
  for (const name of ['Fetch all', 'Pull only', 'Push only'])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  await page.getByRole('menuitem', { name: /Force push/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('output')).toHaveText('[["fetch","/tmp/repo"],["push","/tmp/repo"]]');
  await menu.click();
  await page.getByRole('menuitem', { name: 'Pull (rebase)' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('output')).toHaveText('[["fetch","/tmp/repo"],["push","/tmp/repo"]]');
  await page.getByRole('button', { name: /Auto-stash/i }).click();
  await expect(page.locator('output')).toHaveText(
    '[["fetch","/tmp/repo"],["push","/tmp/repo"],["pull","/tmp/repo",{"rebase":true,"autoStash":true}]]',
    { timeout: 3000 },
  );
  expect(mounted.pageErrors).toEqual([]);
});

test('worktree selector preserves both ends of a long branch in a 640px workspace', async ({
  page,
  mountBundle,
}) => {
  const styles = path.join(FRONTEND_ROOT, 'src/features/git/styles');
  const css = ['workspace-shell.css', 'board.css', 'history.css']
    .map((file) => readFileSync(path.join(styles, file), 'utf8'))
    .join('\n');
  const mounted = await mountBundle({
    headHtml: `<style>${css}.git-tree-select{display:flex;max-width:220px}</style>`,
    entryCode: `
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {GitBoardActionsToolbar} from '@features/git/board/board-chrome';
 const tree={id:'wt',scope:'project',branch:'feat/workspace/commit-history-with-a-long-name-for-review'};
 const managed = {id:'alt',scope:'managed',branch:'feature-worktree'};
 const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
 createRoot(document.getElementById('app')).render(
   <QueryClientProvider client={client}><TooltipProvider>
    <div className="git-board" style={{width:640}}>
      <GitBoardActionsToolbar tree={tree} data={{worktrees:[tree,managed],branches:[]}} selectTree={id=>document.body.dataset.checkout=id} projectId="project" tab="history"/>
    </div>
   </TooltipProvider></QueryClientProvider>);
 `,
  });
  const selector = page.getByRole('combobox');
  await expect(selector).toBeVisible();
  await expect(selector.locator('.git-branch-prefix')).toHaveText(/^feat\/workspace/, {
    timeout: 3000,
  });
  await expect(selector.locator('.git-branch-suffix')).toHaveText(/for-review$/);
  await expect(selector.locator('.git-branch-suffix')).toBeVisible();
  await selector.click();
  await page.getByRole('option', { name: 'feature-worktree' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-checkout', 'alt');
  expect(mounted.pageErrors).toEqual([]);
});

test('an invalid locked worktree requires explicit selection before Git actions appear', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({
    entryCode: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
      import {TooltipProvider} from '@components/ui/tooltip';
      import {GitBoard} from '@features/git/board';
      import {gitKeys} from '@/use-query/git/keys';
      import {uiI18n} from '@/i18n';

      const client = new QueryClient({defaultOptions:{queries:{retry:false, staleTime:Infinity}}});
      client.setQueryData(gitKeys.overview('repo'), {
        isRepository:true, branches: [],
        worktrees:[{
          id:'repo', path:'/tmp/repo', scope:'project', branch:'main',
          head:null, state:'ready', locked:false,
        }],
      });
      uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
        <QueryClientProvider client={client}><TooltipProvider>
          <GitBoard
            projectId="repo"
            initialTree="missing"
            lockTree
            toolbarHost={null}
            onTreeSelection={id => document.body.dataset.checkout = id}
            busy={false}
            onBusy={() => {}}
            onCreated={() => {}}
            chooseRepository={() => {}}
          />
        </TooltipProvider></QueryClientProvider>
      ));
    `,
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: /main/ }).click();
  await expect(page.locator('body')).toHaveAttribute('data-checkout', 'repo');
  await expect(page.getByRole('tab')).toHaveCount(3);
  expect(mounted.pageErrors).toEqual([]);
});
