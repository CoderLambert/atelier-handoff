/**
 * @file 验证浏览器与终端面板的工作区交互。
 * @implementation 通过 Playwright component project 与原生桥替身检查共享宽度、全屏、收起后的路由与焦点，以及原生槽位的坐标去重、无关变化过滤和弹窗遮挡。
 * @updated 2027-01-02T01:24:50-08:00
 */
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import type { GitOverview } from '@shared/git/git-workbench';
import { defaultShortcutPreferences } from '@shared/shortcuts';
import { initialWorkspaceLayout, type WorkspaceLayout } from '@shared/workspace/workspace-layout';
import type { Bootstrap, Snapshot } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  FRONTEND_ROOT,
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const projectId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const runId = '33333333-3333-4333-8333-333333333333';
const at = '2026-11-22T10:00:00.000Z';
const sessionPath = `/sessions/${sessionId}`;
const tracePath = `${sessionPath}/trace/${runId}`;

const project = {
  id: projectId,
  name: '布局测试项目',
  path: '/fixture/project',
  branch: 'fixture',
  available: true,
  createdAt: at,
};

const runConfig = {
  gateway: 'http://fixture.test',
  model: 'fixture',
  maxTurns: 1,
  timeoutMs: 1000,
};

const value: Snapshot = {
  session: {
    id: sessionId,
    projectId,
    title: '布局测试会话',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
  },
  project,
  runs: [
    {
      id: runId,
      sessionId,
      projectId,
      prompt: '合成任务',
      status: 'completed',
      mode: 'readonly',
      createdAt: at,
      startedAt: at,
      endedAt: at,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: runConfig,
    },
  ],
  messages: [],
  tools: [],
  permissions: [],
  artifacts: [],
  attachments: [],
  events: [],
  cursor: 0,
};

const ready: Bootstrap = {
  csrfToken: 'fixture',
  cursor: 0,
  projects: [project],
  sessions: [value.session],
  runs: value.runs,
  artifacts: [],
  config: runConfig,
  capabilities: { commands: false, nativeExecution: true },
  connection: { available: true, message: 'fixture' },
};

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Provider } from 'react-redux';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { RouterProvider } from '@tanstack/react-router';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { workspaceRouter } from '@/app/workspace/router';
  import { saveGrid } from '@/app/workspace/session-grid/model';
  import { store } from '@/app/store';
  saveGrid({
    version: 1,
    projectId: ${JSON.stringify(projectId)},
    root: {
      kind: 'pane',
      id: 'main',
      tabs: [${JSON.stringify(sessionId)}],
      active: ${JSON.stringify(sessionId)},
    },
    focus: 'main',
    git: { open: false, target: null },
  });
  window.fixtureRouter = workspaceRouter;
  window.nativeLayouts = [];
  if (!new URLSearchParams(location.search).has('web')) {
    let listener;
    window.atelierDesktop = {
      subscribe(fn) { listener = fn; return () => { listener = undefined; }; },
      async command(projectId) { listener?.({ projectId, tabs: [], activeTabId: null, agentTabId: null, url: '', title: '', control: false, busy: false, transferring: false }); },
      layout(projectId, bounds) { window.nativeLayouts.push({ projectId, bounds }); },
    };
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  createRoot(document.getElementById('root')).render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={workspaceRouter} />
        </TooltipProvider>
      </QueryClientProvider>
    </Provider>,
  );
`;

test('right tools share collapse, expansion and dock width while preserving the browser slot', async ({
  page,
}) => {
  const css = await compile(
    `@import "./app/sidebar/sidebar.css";\n${readFileSync(path.join(FRONTEND_ROOT, 'src/styles.css'), 'utf8')}`,
    {
      base: path.join(FRONTEND_ROOT, 'src'),
      onDependency() {},
    },
  );
  const styles = css.build(
    [
      'app/workspace/workspace.tsx',
      'app/workspace/panels.tsx',
      'features/inspector/index.tsx',
      'features/inspector/run-trace.tsx',
      'components/ui/button.tsx',
      'components/ui/dialog.tsx',
    ].flatMap((rel) =>
      readFileSync(path.join(FRONTEND_ROOT, 'src', rel), 'utf8').split(/[\s"'`{}<>]/),
    ),
  );

  let layout: WorkspaceLayout = structuredClone(initialWorkspaceLayout);
  let previewRequests = 0;
  const layoutWrites: WorkspaceLayout[] = [];
  const unexpected: string[] = [];
  const streams = new Set<ServerResponse>();

  await page.setViewportSize({ width: 1440, height: 900 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    headHtml: `<style>${styles}</style>`,
    bodyHtml: '<div id="root"></div>',
    initialPath: `/#${tracePath}`,
    entryCode: ENTRY_CODE,
    esbuildPlugins: [
      {
        name: 'isolate-session-chat',
        setup(builder) {
          builder.onLoad({ filter: /\/app\/session\/chat\.tsx$/ }, () => ({
            loader: 'tsx',
            contents: `import React from 'react'; export default function SessionChat(){return <div aria-label="模拟会话">合成聊天内容</div>;}`,
          }));
        },
      },
    ],
    onRequest: async (req, res, url) => {
      const reqPath = `${url.pathname}${url.search}`;
      if (url.pathname.startsWith('/api/events')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(': fixture\n\n');
        streams.add(res);
        res.on('close', () => streams.delete(res));
        return;
      }
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, ready);
        return;
      }
      if (url.pathname === `/api/projects/${projectId}/git`) {
        sendJsonResponse(res, 200, {
          branches: [],
          worktrees: [
            {
              id: projectId,
              path: project.path,
              branch: 'live-checkout',
              head: null,
              scope: 'project',
              state: 'ready',
              locked: false,
            },
          ],
        } satisfies GitOverview);
        return;
      }
      if (url.pathname === '/api/terminals') {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname === '/api/terminals/capabilities') {
        sendJsonResponse(res, 200, {
          supported: true,
          reason: null,
          runtimeId: '44444444-4444-4444-8444-444444444444',
          shellName: 'zsh',
          protocolVersion: 1,
          limits: { perRuntime: 8, perSession: 4 },
        });
        return;
      }
      if (url.pathname === `/api/sessions/${sessionId}`) {
        sendJsonResponse(res, 200, value);
        return;
      }
      if (url.pathname === `/api/runs/${runId}/trace`) {
        sendJsonResponse(res, 200, { events: [], eventCount: 0 });
        return;
      }
      if (url.pathname === '/api/runs') {
        sendJsonResponse(res, 200, { items: [], total: 0, nextOffset: null });
        return;
      }
      if (url.pathname === `/api/projects/${projectId}/desktop-browser`) {
        sendJsonResponse(res, 200, { enabled: false, available: true, revision: null });
        return;
      }
      if (url.pathname.startsWith(`/api/projects/${projectId}/browser-preview`)) {
        previewRequests++;
        sendJsonResponse(res, 200, { frame: null });
        return;
      }
      if (url.pathname === '/api/settings/workspace-layout') {
        if (req.method === 'PATCH') {
          layout = (await readJsonBody(req)) as unknown as WorkspaceLayout;
          layoutWrites.push(layout);
        }
        sendJsonResponse(res, 200, layout);
        return;
      }
      if (url.pathname === '/api/settings/workspace-location') {
        sendJsonResponse(res, 200, {});
        return;
      }
      if (url.pathname === '/api/settings/shortcuts' && req.method === 'GET') {
        sendJsonResponse(res, 200, defaultShortcutPreferences);
        return;
      }
      if (url.pathname === '/api/settings/quick-actions' && req.method === 'GET') {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname === '/api/settings/plugins' && req.method === 'GET') {
        sendJsonResponse(res, 200, {
          preferences: { version: 1, global: {}, byProject: {} },
          installed: [],
        });
        return;
      }
      if (url.pathname === '/api/config' && req.method === 'GET') {
        sendJsonResponse(res, 200, runConfig);
        return;
      }
      if (url.pathname === '/api/branch-orchestration/active-summary' && req.method === 'GET') {
        sendJsonResponse(res, 200, { activeWave: null });
        return;
      }
      if (url.pathname === '/api/schedules' && req.method === 'GET') {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname === '/api/cloud-sessions/turns/status' && req.method === 'POST') {
        sendJsonResponse(res, 200, { turns: [] });
        return;
      }
      unexpected.push(`${req.method ?? 'GET'} ${reqPath}`);
      sendJsonResponse(res, 404, { error: { message: `Unexpected fixture ${reqPath}` } });
    },
    onBeforeClose: () => {
      for (const stream of streams) {
        stream.end();
      }
    },
  });

  try {
    await page.getByRole('region', { name: '运行执行轨迹', exact: true }).waitFor();
    const branch = page.getByRole('button', { name: '当前分支：live-checkout', exact: true });
    await branch.waitFor();
    expect(
      await branch.evaluate((element) => element.parentElement?.matches('.topbar .breadcrumbs')),
    ).toBe(true);
    expect(await page.locator('.conversation-screen > .session-header').count()).toBe(0);

    const browserButton = page.getByRole('button', { name: '内置浏览器', exact: true });
    const splitter = page.getByRole('separator', { name: '调整右侧工具宽度', exact: true });
    const panel = page.locator('.workspace-browser-panel');
    const collapse = panel.getByRole('button', { name: '收起浏览器面板', exact: true });

    async function fullCenter() {
      await splitter.waitFor({ state: 'detached' });
      await panel.waitFor({ state: 'hidden' });
      expect(await splitter.count()).toBe(0);
      await page.waitForFunction(
        () => {
          const group = document.querySelector('.workspace-resizable');
          const center = document.querySelector('.main');
          if (!group || !center) return false;
          const navigation = group.querySelector('nav[aria-label="工作空间导航"]');
          const separator = group.querySelector('[data-separator]');
          const usable =
            group.getBoundingClientRect().width -
            (navigation?.getBoundingClientRect().width ?? 0) -
            (separator?.getBoundingClientRect().width ?? 0);
          return Math.abs(center.getBoundingClientRect().width - usable) < 1;
        },
        undefined,
        { timeout: 3000 },
      );
    }

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(viewport);
      await fullCenter();
    }
    expect(await page.getByRole('button', { name: '任务详情', exact: true }).count()).toBe(0);
    expect(await page.getByRole('heading', { name: '工作详情', exact: true }).count()).toBe(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    await browserButton.click();
    await splitter.waitFor();
    await page.getByRole('region', { name: '桌面浏览器', exact: true }).waitFor();
    expect(new URL(page.url()).hash).toBe(`#${sessionPath}/browser`);
    expect(await page.getByRole('tab', { name: /^执行轨迹/ }).getAttribute('aria-selected')).toBe(
      'true',
    );
    await page.waitForFunction(
      () => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds?.width > 0,
    );
    await page.waitForFunction(
      () => {
        const width =
          document.querySelector('.workspace-right-tool')?.getBoundingClientRect().width ?? 0;
        return Math.abs(width - 640) < 1;
      },
      undefined,
      { timeout: 3000 },
    );

    const topbar = await page.locator('.topbar').boundingBox();
    const tabs = await panel.locator('.desktop-browser-tabbar').boundingBox();
    expect(topbar).not.toBeNull();
    expect(tabs).not.toBeNull();
    if (topbar && tabs) {
      expect(topbar.height).toBeGreaterThan(0);
      expect(tabs.height).toBe(topbar.height);
      expect(tabs.y + tabs.height).toBe(topbar.y + topbar.height);
    }
    expect(await panel.locator('.workspace-browser-heading').count()).toBe(0);

    const resized = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/settings/workspace-layout') &&
        response.request().method() === 'PATCH',
    );
    await splitter.press('ArrowLeft');
    await resized;
    await page.waitForFunction(
      () => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds?.width > 645,
    );
    expect(layout.recent.right).toBeGreaterThan(640);
    const savedRight = layout.recent.right;
    const writesAfterResize = layoutWrites.length;

    await page.getByRole('button', { name: '终端', exact: true }).click();
    await page.waitForURL((url) => url.hash === `#${sessionPath}/terminal`);
    await page.waitForFunction(() => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds === null);
    await browserButton.click();
    await panel.waitFor();
    await collapse.click();
    await fullCenter();
    expect(new URL(page.url()).hash).toBe(`#${sessionPath}/browser`);
    await expect(browserButton).toBeFocused();
    await page.waitForFunction(() => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds === null);

    await browserButton.press('Enter');
    await splitter.waitFor();
    await page.waitForFunction(
      (width) =>
        Math.abs(
          (document.querySelector('.workspace-right-tool')?.getBoundingClientRect().width ?? 0) -
            width,
        ) < 2,
      savedRight,
    );

    await panel.getByRole('button', { name: '全屏查看浏览器', exact: true }).click();
    await splitter.waitFor({ state: 'detached' });
    await page.waitForFunction(() => {
      const bounds = Reflect.get(window, 'nativeLayouts').at(-1)?.bounds;
      return bounds?.x === 0 && Math.abs(bounds.width - innerWidth) < 2;
    });
    await collapse.click();
    await fullCenter();
    await browserButton.click();
    await panel.getByRole('button', { name: '恢复浏览器侧栏', exact: true }).click();
    await splitter.waitFor();
    expect(layoutWrites.length).toBe(writesAfterResize);

    const changeButton = { name: '变更记录', exact: true };
    expect(await page.locator('.topbar').getByRole('button', changeButton).count()).toBe(0);
    const changes = page
      .getByRole('tabpanel', { name: /^执行轨迹/ })
      .getByRole('button', changeButton);
    const sessionTabs = await page.locator('.session-tabs').boundingBox();
    const changesBounds = await changes.boundingBox();
    expect(sessionTabs).not.toBeNull();
    expect(changesBounds).not.toBeNull();
    if (sessionTabs && changesBounds) {
      expect(changesBounds.y).toBeGreaterThanOrEqual(sessionTabs.y + sessionTabs.height);
    }

    await changes.click();
    const dialog = page.getByRole('dialog', { name: '变更记录', exact: true });
    await dialog.getByText('暂无操作记录。', { exact: true }).waitFor();
    const drawer = await dialog.boundingBox();
    expect(drawer).not.toBeNull();
    if (drawer) {
      expect(drawer.y).toBe(0);
      expect(drawer.height).toBe(900);
      expect(drawer.width).toBe(480);
      expect(drawer.x + drawer.width).toBe(1440);
    }
    await page.waitForFunction(() => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds === null);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(
      () => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds?.width > 0,
    );
    expect(await changes.evaluate((element) => element === document.activeElement)).toBe(true);

    const idleLayout = await page.evaluate(async () => {
      const slot = document.querySelector('.desktop-browser-slot');
      const panelEl = document.querySelector('.workspace-browser-panel');
      if (!slot || !panelEl) throw new Error('missing browser slot');
      const layouts: unknown[] = Reflect.get(window, 'nativeLayouts');
      for (let frame = 0; frame < 3; frame++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      const start = layouts.length;
      let reads = 0;
      const bounds = slot.getBoundingClientRect;
      slot.getBoundingClientRect = () => {
        reads++;
        return bounds.call(slot);
      };
      const chat = document.createElement('div');
      chat.hidden = true;
      try {
        document.body.append(chat);
        for (let index = 0; index < 4; index++) {
          chat.append('Stream chunk', document.createElement('span'));
          chat.dispatchEvent(new Event('scroll'));
          for (let frame = 0; frame < 3; frame++) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        }
        const unrelatedReads = reads;
        const unrelatedLayouts = layouts.length - start;
        window.dispatchEvent(new Event('atelier-workspace-layout'));
        panelEl.dispatchEvent(new Event('scroll'));
        for (let frame = 0; frame < 3; frame++) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        return {
          unrelatedReads,
          unrelatedLayouts,
          relatedReads: reads - unrelatedReads,
          layouts: layouts.length - start,
        };
      } finally {
        slot.getBoundingClientRect = bounds;
        chat.remove();
      }
    });
    expect(idleLayout).toEqual({
      unrelatedReads: 0,
      unrelatedLayouts: 0,
      relatedReads: 1,
      layouts: 0,
    });

    await page.evaluate(() => {
      const wrapper = document.createElement('div');
      wrapper.id = 'fixture-dialog-wrapper';
      const dialogEl = document.createElement('div');
      dialogEl.setAttribute('role', 'dialog');
      dialogEl.style.cssText = 'position:fixed;inset:0;';
      dialogEl.hidden = true;
      wrapper.append(dialogEl);
      document.body.append(wrapper);
    });
    const fixtureDialog = page.locator('#fixture-dialog-wrapper > div');
    await fixtureDialog.evaluate((element) => element.removeAttribute('hidden'));
    await page.waitForFunction(() => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds === null);
    await fixtureDialog.evaluate((element) => element.setAttribute('hidden', ''));
    await page.waitForFunction(
      () => Reflect.get(window, 'nativeLayouts').at(-1)?.bounds?.width > 0,
    );
    await fixtureDialog.evaluate((element) => element.parentElement?.remove());

    for (const viewport of [
      { width: 1000, height: 800 },
      { width: 900, height: 800 },
      { width: 800, height: 800 },
      { width: 700, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      await splitter.waitFor({ state: viewport.width < 1120 ? 'detached' : 'visible' });
      await panel.waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const sent = Reflect.get(window, 'nativeLayouts').at(-1)?.bounds;
        const slot = document.querySelector('.desktop-browser-slot')?.getBoundingClientRect();
        return (
          sent &&
          slot &&
          slot.height > 0 &&
          Math.abs(sent.width - slot.width) < 2 &&
          Math.abs(sent.x - slot.x) < 2
        );
      });
      expect(await panel.count()).toBe(1);
      expect(await panel.getAttribute('aria-modal')).toBe('true');
      const expanded = await panel.boundingBox();
      expect(expanded).not.toBeNull();
      if (expanded) {
        expect(Math.abs(expanded.width - viewport.width)).toBeLessThan(2);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(
        await page
          .locator('.topbar')
          .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      ).toBe(true);
    }

    await collapse.click();
    await fullCenter();
    expect(new URL(page.url()).hash).toBe(`#${sessionPath}/browser`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${mounted.origin ?? ''}/?web#${sessionPath}`);
    await browserButton.waitFor();
    expect(previewRequests).toBe(0);
    const previewResponse = page.waitForResponse((response) =>
      response.url().includes('/browser-preview'),
    );
    await browserButton.click();
    await previewResponse;
    await page.getByRole('region', { name: '浏览器实时预览', exact: true }).waitFor();
    expect(previewRequests).toBeGreaterThan(0);
    await collapse.click();
    await page
      .getByRole('region', { name: '浏览器实时预览', exact: true })
      .waitFor({ state: 'hidden' });

    const terminalButton = page.getByRole('button', { name: '终端', exact: true });
    await expect(terminalButton).toBeDisabled();

    await page.goto(`${mounted.origin ?? ''}/#${sessionPath}`);
    await terminalButton.waitFor();
    await expect(terminalButton).toBeEnabled();
    await terminalButton.click();
    await page.waitForURL((url) => url.hash === `#${sessionPath}/terminal`);
    const terminal = page.locator('.terminal-panel');
    await terminal.waitFor();
    await page.waitForFunction(
      (width) =>
        Math.abs(
          (document.querySelector('.workspace-right-tool')?.getBoundingClientRect().width ?? 0) -
            width,
        ) < 2,
      savedRight,
    );
    expect(layout.recent.right).toBe(savedRight);

    await page.reload();
    await terminal.waitFor();
    await terminal.getByRole('button', { name: '收起终端面板', exact: true }).click();
    await terminal.waitFor({ state: 'hidden' });
    expect(new URL(page.url()).hash).toBe(`#${sessionPath}/terminal`);
    await expect(terminalButton).toBeFocused();
    expect(unexpected).toEqual([]);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
