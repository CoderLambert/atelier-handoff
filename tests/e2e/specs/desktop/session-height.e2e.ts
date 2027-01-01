/**
 * @file 验收会话页在短窗口和 Git 并排时的消息空间与输入体验。
 * @implementation 在隔离项目按 CSS 像素读取实际滚动视口，检查输入增长、收起及恢复。
 * @updated 2027-01-01T19:22:00+08:00
 */
import { execFileSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Page } from '@playwright/test';
import { pageApiRequest } from '#e2e/seeding/page-api.js';
import { expect, test } from '#e2e/fixtures.js';

// Electron 在多个测试之间保留窗口。收起只隐藏 Git，测试项目释放前需还原仓库选择并卸载面板。
async function preserveRepository(page: Page) {
  const previous = await page.evaluate(() => localStorage.getItem('atelier.git.repository'));
  return () =>
    page.evaluate((saved) => {
      if (saved === null) localStorage.removeItem('atelier.git.repository');
      else localStorage.setItem('atelier.git.repository', saved);
    }, previous);
}

// SG05 默认在宽屏桌面端自动展开 Git；本用例显式测试收起/展开两种布局，需先将目标项目分屏 Git 状态置为关闭。
async function seedClosedGit(page: Page, projectId: string, sessionId: string) {
  await page.evaluate(
    ({ projectId: pid, sessionId: sid }) => {
      localStorage.setItem(
        `atelier.sessionGrid.v1:${pid}`,
        JSON.stringify({
          version: 1,
          projectId: pid,
          root: { kind: 'pane', id: 'p1', tabs: [sid], active: sid },
          focus: 'p1',
          git: { open: false, target: null },
        }),
      );
    },
    { projectId, sessionId },
  );
}

const sizes = [
  [1280, 640, 490],
  [1280, 720, 570],
  [1366, 768, 618],
  [1440, 900, 690],
  [1920, 1080, 866],
] as const;

test('session viewport preserves room for messages and expands drafts', async ({
  appPage: page,
  hostShell,
  seedProject,
  captureThemes,
}) => {
  const restoreRepository = await preserveRepository(page);
  const project = await seedProject({ name: 'session-viewport' });
  if (!project.sessionId) throw new Error('Missing session');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project.path });
  git('init', '-b', 'workbench/session-redesign/feat/a-long-branch-name-to-check-layout');
  git('add', 'README.md');
  git(
    '-c',
    'user.name=Ada',
    '-c',
    'user.email=ada@example.com',
    'commit',
    '-m',
    'Initialize the workspace',
  );
  await seedClosedGit(page, project.id, project.sessionId);
  await hostShell.openSession(project.sessionId);
  const editor = page.locator('#prompt-input');
  const messages = page.locator('.main .chat-conversation');
  await expect(editor).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const mode of ['chat', 'git']) {
    if (mode === 'git') {
      await hostShell.openPluginRoute('atelier.git');
      await expect(page.locator('.git-board')).toBeVisible();
    }
    for (const [width, height, min] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      const dims = await messages.evaluate((el) => ({
        height: el.clientHeight,
        top: el.getBoundingClientRect().top,
        bottom: innerHeight - el.getBoundingClientRect().bottom,
        width: el.clientWidth,
        overflow: el.scrollWidth - el.clientWidth,
      }));
      console.log('session-height', mode, width, height, JSON.stringify(dims));
      expect.soft(dims.height).toBeGreaterThanOrEqual(min);
      expect.soft(dims.overflow).toBeLessThanOrEqual(1);
      if (width === 1366) await captureThemes('session-' + mode, ['classic', 'midnight']);
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await editor.fill('第一行\nsecond line\n第三行\nlast paragraph');
  await expect(editor).toContainText('last paragraph');
  await expect.poll(() => editor.evaluate((el) => el.scrollHeight)).toBeGreaterThan(65);
  await editor.fill('长草稿\n'.repeat(50));
  await expect.poll(() => editor.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(messages).toBeVisible();
  await editor.fill('');
  await page.locator('.session-git-toggle').click();
  await expect(page.locator('.git-board')).toBeHidden();
  await expect.poll(() => messages.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(570);
  const moreActions = page.getByRole('button', { name: /更多输入操作|More composer actions/ });
  if ((await moreActions.getAttribute('aria-expanded')) === 'true') {
    await moreActions.click();
    await expect.poll(() => messages.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(608);
    await moreActions.click();
  }
  await restoreRepository();
  await hostShell.reloadAndWait();
});

test('session header tracks a replayed run, survives resizing and releases focus', async ({
  appPage: page,
  seedProject,
  hostShell,
  captureThemes,
}) => {
  const restoreRepository = await preserveRepository(page);
  const first = await seedProject({ name: 'atelier-workbench' });
  const second = await seedProject({ name: 'second-workspace' });
  const sessionId = first.sessionId;
  if (!sessionId || !second.sessionId) throw Error('Missing sessions');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: first.path });
  git('init', '-b', 'workbench/session-redesign/feat/integration');
  git('add', 'README.md');
  git('-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-m', 'Initialize');
  await appendFile(join(first.path, 'README.md'), '\nSession viewport test\n');
  const title = '会话窗口与 Git 并排时的布局检查 · Review the conversation workspace on a laptop';
  const prompt = '帮我检查一下，打开 Git 后能不能保留更多对话空间？';
  const text = [
    '可以。先把分支和用量放到顶栏，输入框下方就能留给对话。',
    '### 笔记本上的阅读空间',
    '以 **1280 × 720** 的窗口为例，打开 Git 只会改变会话宽度。输入多行时，编辑区从底部向上展开，清空后恢复。',
    '| 窗口 | 消息可读高度 |\n| --- | ---: |\n| 1280 × 720 | 608 px |\n| 1366 × 768 | 656 px |',
    '### 如何复测',
    '1. 在输入框保留一段草稿。\n2. 展开 Git，拖动分隔条，再收起。\n3. 确认输入内容、引用和阅读位置都还在。',
    '可以在项目目录运行以下检查。',
    '```sh\nnpm run test:e2e -- session-height\n```',
  ].join('\n\n');
  const at = new Date().toISOString();
  const sdkSessionId = 'replayed-session';
  const model = 'gpt-6.1-sol';
  const runId = 'replayed-run';
  const identifiers = { sessionId, runId };
  // Only the history response is replayed. Project, Git, details drawer and other sessions are real.
  const endpoint = '/api/sessions/' + sessionId;
  const seed = await pageApiRequest(page, endpoint);
  expect(seed.ok).toBe(true);
  const data = z
    .looseObject({ session: z.looseObject({ id: z.literal(sessionId) }) })
    .parse(seed.json);
  const bootstrapRes = await pageApiRequest<Record<string, unknown>>(page, '/api/bootstrap');
  expect(bootstrapRes.ok).toBe(true);
  const bootstrapData = { ...(bootstrapRes.json ?? {}) };
  delete bootstrapData.sessionTranscriptVersion;
  await page.route('**/api/bootstrap', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({ json: bootstrapData });
  });
  await seedClosedGit(page, first.id, sessionId);
  await page.route('**' + endpoint, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      json: {
        ...data,
        session: { ...data.session, title, sdkSessionId },
        messages: [
          {
            ...identifiers,
            id: 'question',
            role: 'user',
            text: prompt,
            createdAt: at,
            transcriptOrder: 1,
          },
          {
            ...identifiers,
            id: 'answer',
            role: 'assistant',
            text,
            createdAt: at,
            transcriptParts: [{ id: 'part', at, order: 22, start: 0, end: text.length }],
          },
        ],
        runs: [
          {
            id: runId,
            sessionId,
            projectId: first.id,
            prompt,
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
            usage: null,
            plan: ['检查对话区高度', '核对并排布局', '复测窄栏操作'].map((content) => ({
              content,
              status: 'completed',
            })),
            config: { gateway: 'http://fixture.test', model, maxTurns: 1, timeoutMs: 1000 },
            contextUsage: {
              capturedAt: at,
              sdkSessionId,
              model,
              usedTokens: 36000,
              windowTokens: 200000,
              categories: [],
              requestUsage: null,
            },
            transcript: { version: 1, notices: [] },
          },
        ],
        tools: Array.from({ length: 20 }, (_, i) => ({
          ...identifiers,
          id: 'tool-' + i,
          name: i % 4 === 3 ? 'Grep' : 'Read',
          inputSummary:
            i % 4 === 3 ? 'chat-conversation' : 'frontend/src/features/chat/conversation.tsx',
          status: 'succeeded',
          output: 'Result ' + i,
          startedAt: at,
          endedAt: at,
          transcriptOrder: i + 2,
        })),
      },
    });
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(new URL('/#/sessions/' + encodeURIComponent(sessionId), page.url()).href, {
    waitUntil: 'domcontentloaded',
  });
  await hostShell.reloadAndWait();
  await page
    .locator(`.message-thread[data-session-id="${sessionId}"]`)
    .waitFor({ state: 'attached', timeout: 20_000 });
  const messages = page.locator('.main .chat-conversation');
  const activity = page.locator('.topbar .session-execution-trigger');
  const more = page.locator('.workspace-more-trigger');
  await expect(messages).toContainText('笔记本上的阅读空间');
  await expect(activity).toContainText('3/3');
  await expect.poll(() => messages.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(570);
  const shell = page.locator('.session-workspace .main');
  const header = page.locator('.session-workspace .topbar');
  for (const width of [320, 460, 720]) {
    await shell.evaluate((el, w) => {
      el.style.width = w + 'px';
    }, width);
    await expect.poll(() => header.evaluate((el) => el.clientWidth)).toBe(width);
    await expect
      .poll(() => header.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    await expect
      .poll(() => messages.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    await expect.poll(() => messages.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(570);
    await expect
      .poll(() => page.locator('.chat-composer').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    if (width === 320) {
      await activity.press('Enter');
      await expect(page.locator('.session-execution-details[data-layout="popover"]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(activity).toBeFocused();
    }
  }
  await shell.evaluate((el) => el.style.removeProperty('width'));
  await expect.poll(() => header.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(960);
  const codeSurface = await messages
    .locator('[data-streamdown="code-block-body"]')
    .first()
    .evaluate((node) => {
      const root = document.documentElement;
      const original = root.dataset.theme;
      try {
        root.dataset.theme = 'midnight';
        return getComputedStyle(node).backgroundColor;
      } finally {
        if (original) root.dataset.theme = original;
        else delete root.dataset.theme;
      }
    });
  expect(codeSurface).not.toBe('rgb(255, 255, 255)');
  await captureThemes('reading', ['classic', 'midnight']);
  await activity.press('Enter');
  const details = page.locator('.session-execution-details');
  await expect(details).toContainText('检查对话区高度');
  await expect(details).toHaveAttribute('data-layout', 'dock');
  await expect.poll(() => messages.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(570);
  const bodyRect = await messages.boundingBox();
  const detailRect = await details.boundingBox();
  if (!bodyRect || !detailRect) throw Error('Missing dock layout');
  expect(bodyRect.x + bodyRect.width).toBeLessThanOrEqual(detailRect.x + 1);
  for (const [width, height, minimum] of sizes) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => messages.evaluate((el) => el.clientHeight))
      .toBeGreaterThanOrEqual(minimum);
    const dimensions = await messages.evaluate((el) => ({
      height: el.clientHeight,
      width: el.clientWidth,
      overflow: el.scrollWidth - el.clientWidth,
    }));
    console.log('session-height execution', width, height, JSON.stringify(dimensions));
    expect(dimensions.overflow).toBeLessThanOrEqual(1);
    await expect(details).toHaveAttribute('data-layout', 'dock');
    if (width === 1366) await captureThemes('execution', ['classic', 'midnight']);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await details.getByRole('tab').last().click();
  await details.getByRole('button', { name: /README.md/ }).click();
  await expect(details.getByRole('tabpanel')).toContainText('Session viewport test');
  await expect(details).toHaveAttribute('data-layout', 'dock');
  await page.keyboard.press('Escape');
  await expect(activity).toBeFocused();
  await more.press('Enter');
  const menu = page.locator('.session-actions-popover');
  await expect(menu).toContainText(title);
  await menu.locator('.session-changes-button').press('Enter');
  const drawer = page.locator('.workspace-changes-dialog');
  await expect(drawer).toBeVisible();
  await expect(menu).toHaveCount(0);
  await expect(drawer.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(more).toBeFocused();
  const usage = page.locator('.context-usage-trigger');
  await expect(usage).toContainText('18%');
  await usage.press('Enter');
  await expect(usage).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.session-git-toggle').click();
  await expect(page.locator('.git-board')).toBeVisible();
  await expect(page.locator('.topbar .context-usage-trigger')).toHaveCount(0);
  await more.press('Enter');
  await expect(menu.locator('.context-usage-trigger')).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await page.locator('#prompt-input').focus();
  await expect(page.locator('.git-board')).toContainText('README.md');
  await captureThemes('reading-git', ['classic', 'midnight']);
  await page.locator('.session-git-toggle').click();
  await expect(page.locator('.git-board')).toBeHidden();
  await page.unroute('**/api/bootstrap');
  await page.unroute('**' + endpoint);
  await hostShell.reloadAndWait();
  await hostShell.openSession(second.sessionId);
  await expect(page.locator('#prompt-input')).toBeVisible();
  await expect(activity).toHaveCount(0);
  await expect(usage).toHaveCount(0);
  await expect(messages).not.toContainText('笔记本上的阅读空间');
  await restoreRepository();
  await hostShell.reloadAndWait();
});
