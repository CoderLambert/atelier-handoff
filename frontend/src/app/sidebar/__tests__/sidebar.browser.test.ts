/**
 * @file 在 Chromium 中验证会话侧栏的紧凑布局、日期分组及主要交互。
 * @implementation 隔离挂载真实 Sidebar，注入本地项目、会话及运行夹具，覆盖 205/224/278px 与明暗双语。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { Provider } from 'react-redux';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { LazyMotion, domAnimation } from 'motion/react';
  import { Sidebar } from '@/app/sidebar/sidebar';
  import { createWorkspaceStore, actions } from '@/app/store';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { pinSidebarSession } from '@features/sidebar';
  import { uiI18n } from '@/i18n';
  import { runKeys } from '@/use-query/runs/keys';
  import { activeStatuses } from '@shared/types';

  const locale = document.documentElement.lang;
  await uiI18n.changeLanguage(locale);
  const now = new Date();
  const dayAt = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12).toISOString();
  const session = (id, zh, en, days, projectId = 'a') => ({
    id, title: locale === 'en' ? en : zh, projectId, status: 'active', sdkSessionId: null,
    createdAt: dayAt(days), updatedAt: dayAt(days),
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
  });
  const projects = [
    { id: 'a', name: 'atelier-long-project-name', path: '/tmp/project-a', available: true, createdAt: dayAt(8) },
    { id: 'b', name: 'archive-project', path: '/tmp/project-b', available: true, createdAt: dayAt(9) },
  ];
  const sessions = [
    session('pinned', '置顶测试', 'Pinned fixture', 3),
    session('today', '今天检查带有很长标题的会话能否适配狭窄侧栏', 'Today we verify a very long title when the sidebar is narrow', 0),
    session('yesterday', '昨天的未读会话', 'Yesterday unread', 1),
    session('old', '旧会话', 'Earlier conversation', 3),
    { ...session('archive', '以前的归档', 'Previous archive', 4, 'b'), status: 'archived' },
    session('standalone', '独立备用会话', 'Standalone sample', 3, null),
  ];
  pinSidebarSession('pinned');
  const store = createWorkspaceStore();
  store.dispatch(actions.markRunOutcome({ sessionId: 'yesterday', status: 'completed' }));
  document.addEventListener('fixture-failed', () => {
    store.dispatch(actions.markRunOutcome({ sessionId: 'old', status: 'failed' }));
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false } } });
  for (const status of activeStatuses) {
    const items = status === 'running' ? [{ sessionId: 'today', status }] : [];
    queryClient.setQueryData(runKeys.list({ projectId: '', sessionId: '', status, limit: 500, offset: 0 }), { items });
  }

  function Fixture() {
    const [current, setCurrent] = useState('pinned');
    const [result, setResult] = useState('');
    const [open, setOpen] = useState(true);
    const project = current === 'archive' ? projects[1] : projects[0];
    return <>
      <div data-testid="container" style={{height: 720}}>
        {open ? <Sidebar project={project} projects={projects} sessions={sessions} sessionsFailed={false}
          view="chat" current={current} onSession={setCurrent} onSessionAction={(kind) => setResult(kind)}
          onNew={() => setResult('new')} onNewStandalone={() => setResult('standalone')}
          onNewProject={() => setResult('new-project')} onProjects={() => setResult('projects')}
          onRetrySessions={() => setResult('retry')} onToggleCollapsed={() => setOpen(false)} /> : null}
      </div>
      <button type="button" data-testid="open" onClick={() => setOpen(true)}>Open fixture sidebar</button>
      <output data-testid="result">{result}</output>
    </>;
  }
  createRoot(document.getElementById('app')).render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <LazyMotion features={domAnimation}>
          <TooltipProvider><Fixture /></TooltipProvider>
        </LazyMotion>
      </QueryClientProvider>
    </Provider>,
  );
`;

test('sidebar keeps project actions, dates and pinned sessions usable at all supported widths', async ({
  page,
  mountBundle,
}, testInfo) => {
  const root = path.join(FRONTEND_ROOT, 'src');
  const styles = await compile(
    [
      readResolvedCss(path.join(root, 'styles.css')),
      readResolvedCss(path.join(root, 'app', 'sidebar', 'sidebar.css')),
    ].join('\n'),
    { base: root, onDependency() {} },
  );
  const sources = [
    'app/sidebar/sidebar.tsx',
    'app/sidebar/session-list.tsx',
    'app/sidebar/session-row.tsx',
    'app/sidebar/toolbar.tsx',
    'app/sidebar/search-bar.tsx',
    'components/ui/button.tsx',
    'components/ui/dropdown-menu.tsx',
    'components/ui/tooltip.tsx',
  ];
  const candidates = sources.flatMap((file) =>
    Array.from(
      readFileSync(path.join(root, file), 'utf8').matchAll(/['"]([^'"\n]+)['"]/g),
      (match) => match[1] ?? '',
    ).flatMap((value) => value.split(/\s+/)),
  );
  const css = styles.build(candidates);
  await page.setViewportSize({ width: 1280, height: 768 });

  for (const [locale, theme] of [
    ['en', 'classic'],
    ['zh-CN', 'midnight'],
  ] as const) {
    await mountBundle({
      entryCode: ENTRY_CODE,
      htmlLang: locale,
      headHtml: `<style>${css}</style><script>document.documentElement.dataset.theme = '${theme}'</script>`,
    });
    const container = page.getByTestId('container');
    const sidebar = page.locator('.atelier-sidebar');
    const pinned = sidebar.locator('[data-session-node="pinned"]');
    const today = sidebar.locator('[data-session-node="today"]');
    const yesterday = sidebar.locator('[data-session-node="yesterday"]');
    const current = today.getByRole('button').first();
    await expect(pinned).toHaveCount(1);
    await expect(sidebar.locator('.sidebar-date-heading')).toHaveText(
      locale === 'en' ? ['Today1', 'Yesterday1', 'Earlier1'] : ['今天1', '昨天1', '更早1'],
    );
    await expect(today.locator('[data-status="running"]')).toBeVisible();
    await expect(yesterday.locator('[data-unread]')).toBeVisible();

    for (const width of [205, 224, 278]) {
      await container.evaluate((element, value) => {
        element.style.width = `${value}px`;
      }, width);
      await expect(sidebar).toHaveCSS('width', `${width}px`);
      expect(await sidebar.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await expect(sidebar.locator('.sidebar-project-bar')).toHaveCSS('height', '44px');
      expect(
        await sidebar.locator('.history-wrap').evaluate((element) => element.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await expect(today.locator('time')).toHaveCSS('display', width === 205 ? 'none' : 'block');
      await sidebar.screenshot({ path: testInfo.outputPath(`${theme}-${width}.png`) });
    }

    const fullTitle = (await today.locator('.history-title').textContent()) ?? '';
    expect(
      await today
        .locator('.history-title')
        .evaluate((element) => element.scrollWidth > element.clientWidth),
    ).toBe(true);
    await current.focus();
    await expect(page.getByRole('tooltip')).toContainText(fullTitle);
    await page.keyboard.press('Enter');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await page.evaluate(() => document.dispatchEvent(new Event('fixture-failed')));
    await expect(sidebar.locator('[data-status="failed"][data-unread]')).toBeVisible();
    await expect(current).toBeFocused();

    await sidebar.getByRole('button', { name: /Switch project|切换项目/ }).click();
    await expect(page.getByTestId('result')).toHaveText('projects');
    await sidebar.getByRole('button', { name: /^(New session|新建会话)$/ }).click();
    await expect(page.getByTestId('result')).toHaveText('new');

    const menu = pinned.getByRole('button', { name: /Manage session|管理会话/ });
    await menu.press('Enter');
    await page.getByRole('menuitem', { name: /^(Unpin( conversation)?|取消置顶)$/ }).click();
    await expect(sidebar.locator('[data-pinned-group]')).toHaveCount(0);
    await expect(pinned).toHaveCount(1);
    await expect(pinned.locator('.history-item')).toBeFocused();
    await pinned.getByRole('button', { name: /Manage session|管理会话/ }).press('Enter');
    await page.getByRole('menuitem', { name: /^(Pin( conversation)?|置顶(会话)?)$/ }).click();
    await expect(sidebar.locator('[data-pinned-group] [data-session-node="pinned"]')).toHaveCount(
      1,
    );
    await expect(pinned).toHaveCount(1);

    await expect(pinned.locator('.history-item')).toBeFocused();
    await today.locator('.history-node-row').dragTo(yesterday.locator('.history-node-row'), {
      targetPosition: { x: 30, y: 28 },
    });
    await expect(sidebar.locator('.sidebar-date-heading')).toHaveCount(0);
    await expect(current).toHaveAttribute('aria-current', 'page');

    const search = sidebar.getByRole('button', {
      name: /Search projects or sessions|搜索项目或会话/,
    });
    await search.click();
    const field = sidebar.getByRole('searchbox');
    await expect(field).toBeFocused();
    await field.fill(locale === 'en' ? 'previous archive' : '以前的归档');
    await expect(sidebar.locator('[data-session-node="archive"]')).toHaveCount(1);
    await expect(today).toHaveCount(0);
    await field.press('Escape');
    await expect(search).toBeFocused();
    await expect(sidebar.locator('[data-session-node="standalone"]')).toBeVisible();

    await sidebar.getByRole('button', { name: /Collapse sidebar|收起侧栏/ }).click();
    await expect(sidebar).toHaveCount(0);
    await page.getByTestId('open').click();
    await expect(current).toHaveAttribute('aria-current', 'page');
  }
});
