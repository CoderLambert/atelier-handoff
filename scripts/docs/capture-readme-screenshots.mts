/**
 * @file 可复用的 Playwright 文档高清截图流水线（工坊经典主题 + 真实仓库数据）。
 * @implementation 通过 createApp 在隔离临时数据目录内启动真实 Atelier 运行时（开启 nativeExecution、desktopPairing 与本地插件），绑定当前 atelier-handoff 仓库并安装全部 8 个示例插件，逐场景采集核心模块真实交互态截图并经 Pillow 压缩至 docs/assets/showcase/（单张 < 300KB）。
 * @updated 2026-12-30T22:05:00-08:00
 */
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { chromium } from '@playwright/test';
import {
  createIsolatedRuntimeEnv,
  REPO_ROOT,
  resolveChromiumExecutable,
} from '#e2e/drivers/env.js';
import { startMockGateway } from '#e2e/drivers/mock-gateway.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { seedLocalPlugin } from '#e2e/seeding/plugin-seed.js';
import { createApp } from '#server/app.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import { parseScreenshotCliArgs, SHOWCASE_SHOTS } from './screenshot-cli.mjs';
import {
  captureShowcase,
  ensureClassicTheme,
  ensureRightPanelClosed,
  OUTPUT_DIR,
  seedRealisticConversation,
  seedSchedules,
  setIdeBottomPanelOpen,
  UI_THEME_STORAGE_KEY,
  waitForAppReady,
} from './screenshot-helpers.mjs';

const ALL_EXAMPLE_PLUGINS = [
  'code-explorer-ide',
  'api-studio',
  'git-release-pilot',
  'task-runner',
  'project-memory',
  'agent-guard',
  'notify-hub',
  'todo-kanban',
] as const;

process.on('unhandledRejection', (reason) => {
  console.warn('  [bg-rejection]', reason instanceof Error ? reason.message : String(reason));
});

async function main(): Promise<void> {
  const cli = parseScreenshotCliArgs(process.argv.slice(2));
  if (cli.listOnly) {
    console.log('Available showcase shot IDs:');
    for (const shot of SHOWCASE_SHOTS) {
      console.log(`  - ${shot.id} (${shot.filename}) — ${shot.label}`);
    }
    return;
  }

  const totalStart = performance.now();
  const shouldRun = (id: string): boolean => cli.selectedIds.has(id);
  const needIdeGroup =
    shouldRun('code-workbench-markdown') ||
    shouldRun('code-workbench-problems') ||
    shouldRun('terminal-workbench');

  console.log(
    `Showcase capture plan: ${cli.selectedIds.size}/${SHOWCASE_SHOTS.length} shot(s)` +
      `${cli.skipCompress ? ' [skip-compress]' : ''}`,
  );
  let tmpRoot: string | undefined;
  let mockGateway: Awaited<ReturnType<typeof startMockGateway>> | undefined;
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let cleanupPromise: Promise<void> | undefined;

  const cleanup = (): Promise<void> => {
    if (!cleanupPromise) {
      cleanupPromise = (async () => {
        await browser?.close().catch(() => {});
        await app?.close().catch(() => {});
        await mockGateway?.close().catch(() => {});
        if (tmpRoot) {
          await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
        }
      })();
    }
    return cleanupPromise;
  };

  const onSignal = (code: number) => {
    void cleanup().finally(() => process.exit(code));
  };
  const onSigInt = () => onSignal(130);
  const onSigTerm = () => onSignal(143);
  process.once('SIGINT', onSigInt);
  process.once('SIGTERM', onSigTerm);

  try {
    await mkdir(OUTPUT_DIR, { recursive: true });
    tmpRoot = await mkdtemp(join(tmpdir(), 'atelier-docs-showcase-'));
    const tmpPngDir = join(tmpRoot, 'raw-png');
    await mkdir(tmpPngDir, { recursive: true });

    mockGateway = await startMockGateway();
    const { dataDir } = await createIsolatedRuntimeEnv(tmpRoot, mockGateway.origin);
    process.env.ATELIER_ENABLE_LOCAL_PLUGINS = '1';
    process.env.ATELIER_MODELS_DEV_DISABLED = '1';
    process.env.ATELIER_GATEWAY = mockGateway.origin;
    process.env.ATELIER_GATEWAY_TOKEN = 'e2e-fixture';
    process.env.ATELIER_DATA_DIR = dataDir;

    const desktopPairing = randomBytes(24).toString('hex');
    app = await createApp({
      root: REPO_ROOT,
      data: dataDir,
      automationToken: randomBytes(32).toString('hex'),
      desktopPairing,
      nativeExecution: true,
      magpie: 'http://127.0.0.1:3425',
    });

    await new Promise<void>((resolve, reject) => {
      app!.server.once('error', reject);
      app!.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = app.server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${addr.port}`;
    console.log(`Atelier in-process showcase runtime ready at ${origin}`);

    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-webgl'],
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      locale: 'zh-CN',
      extraHTTPHeaders: { [desktopPairingHeader]: desktopPairing },
    });
    const page = await context.newPage();

    await page.addInitScript((storageKey: string) => {
      window.localStorage.setItem(storageKey, 'classic');
      window.localStorage.setItem('atelier.locale.v1', 'zh-CN');
    }, UI_THEME_STORAGE_KEY);

    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);
    await ensureClassicTheme(page);

    // 1. Bind real atelier-handoff repo & create session
    const csrfToken = await readBootstrapCsrfToken(page);
    const bindRes = await pageApiRequest<{ project?: { id?: string } }>(page, '/api/projects', {
      method: 'POST',
      csrfToken,
      body: { path: REPO_ROOT, requireGit: true },
    });
    const projectId = bindRes.json?.project?.id;
    if (!bindRes.ok || !projectId) {
      throw new Error(`Failed to bind REPO_ROOT: ${bindRes.text}`);
    }

    const sessionRes = await pageApiRequest<{ session?: { id?: string } }>(page, '/api/sessions', {
      method: 'POST',
      csrfToken,
      body: { projectId },
    });
    const sessionId = sessionRes.json?.session?.id;
    if (!sessionRes.ok || !sessionId) {
      throw new Error(`Failed to create session: ${sessionRes.text}`);
    }

    // 2. Install all 8 example plugins
    console.log('Installing all 8 example plugins...');
    for (const pluginDir of ALL_EXAMPLE_PLUGINS) {
      await seedLocalPlugin(page, pluginDir);
    }

    // 3. Seed realistic conversation & schedules
    seedRealisticConversation(app, sessionId, projectId, mockGateway.origin);
    await seedSchedules(page, projectId);

    // Open session & hard reload so TanStack Query fetches seeded runs/messages immediately
    await page.goto(`${origin}/#/sessions/${encodeURIComponent(sessionId)}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);
    await page
      .getByText('权限模型与插件生态巡检')
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .catch(() => {});
    await page.waitForTimeout(900);

    const gitRailBtn = page.locator('button[data-rail-id="atelier.git"]').first();
    let capturedCount = 0;

    // --- SHOT 1: Hero Workbench (Real Chat + Git Panel open) ---
    if (shouldRun('hero-workbench')) {
      console.log('Capturing Shot 1: Hero Workbench...');
      await gitRailBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await gitRailBtn.click();
      await page.waitForTimeout(900);
      const tsChangeItem = page
        .locator('button, [role="button"], li')
        .filter({ hasText: 'capture-readme-screenshots.mts' })
        .first();
      if (await tsChangeItem.isVisible().catch(() => false)) {
        await tsChangeItem.click();
        await page.waitForTimeout(500);
      } else {
        const firstChangeItem = page.locator('[data-git-change-path], .git-change-row').first();
        if (await firstChangeItem.isVisible().catch(() => false)) {
          await firstChangeItem.click();
          await page.waitForTimeout(500);
        }
      }
      await captureShowcase(page, tmpPngDir, 'hero-workbench.jpg', 700, cli.skipCompress);
      capturedCount += 1;
      await gitRailBtn.click();
      await page.waitForTimeout(450);
    }

    // --- SHOT 2: Agent Chat + 4-Tier Permission Selector Open ---
    if (shouldRun('agent-chat-permissions')) {
      console.log('Capturing Shot 2: Agent Chat & 4-Tier Permissions...');
      const modeBtn = page
        .locator(
          'button:has-text("只读"), button:has-text("受控修改"), button:has-text("自动改代码"), button:has-text("本机信任")',
        )
        .first();
      await modeBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await modeBtn.click();
      await page.waitForTimeout(450);
      await captureShowcase(page, tmpPngDir, 'agent-chat-permissions.jpg', 400, cli.skipCompress);
      capturedCount += 1;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }

    // --- SHOTS 3, 4, 6: Code Workbench (IDE group) ---
    if (needIdeGroup) {
      const openWbBtn = page.locator('button.wb-topbar-capsule').first();
      await openWbBtn.waitFor({ state: 'visible', timeout: 15_000 });
      await openWbBtn.click();
      await page.waitForTimeout(900);

      const closeIdeChatBtn = page.locator('button:has-text("Agent 对话")').last();
      if (await closeIdeChatBtn.isVisible().catch(() => false)) {
        await closeIdeChatBtn.click();
        await page.waitForTimeout(400);
      }

      if (shouldRun('code-workbench-markdown')) {
        console.log('Capturing Shot 3: Code Workbench Markdown Split + Floating TOC...');
        await setIdeBottomPanelOpen(page, false);
        const readmeNode = page
          .locator('.ce-tree-row, [role="treeitem"]')
          .filter({ hasText: /^README\.md$/ })
          .first();
        await readmeNode.waitFor({ state: 'visible', timeout: 15_000 });
        await readmeNode.click();
        await page.locator('.ce-toolbar--editor').waitFor({ state: 'visible', timeout: 15_000 });

        const modeButtons = page.locator(
          '.ce-toolbar--editor .ce-segmented-toggle button.ce-segmented-btn',
        );
        if ((await modeButtons.count()) >= 2) {
          await modeButtons.nth(1).click();
          await page.locator('.ce-md-split-preview .atelier-markdown').waitFor({
            state: 'visible',
            timeout: 15_000,
          });
        }
        const tocBtn = page
          .locator(
            '.ce-md-split-preview button[aria-label*="目录"], .ce-md-split-preview button[aria-label*="TOC"], .md-floating-toc-trigger',
          )
          .first();
        if (await tocBtn.isVisible().catch(() => false)) {
          await tocBtn.click();
          await page.waitForTimeout(350);
        }
        await captureShowcase(
          page,
          tmpPngDir,
          'code-workbench-markdown.jpg',
          650,
          cli.skipCompress,
        );
        capturedCount += 1;
      }

      if (shouldRun('code-workbench-problems')) {
        console.log('Capturing Shot 4: Code Workbench TypeScript + Problems Panel...');
        await setIdeBottomPanelOpen(page, true);
        const quickOpenBtn = page.locator('button:has-text("快速打开")').first();
        await quickOpenBtn.waitFor({ state: 'visible', timeout: 10_000 });
        await quickOpenBtn.click();
        await page.waitForTimeout(450);
        const quickOpenInput = page
          .locator('[role="dialog"] input, .ce-quick-open input, input[placeholder*="快速打开"]')
          .first();
        if (await quickOpenInput.isVisible().catch(() => false)) {
          await quickOpenInput.fill('permission-tier.ts');
          await page.waitForTimeout(500);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(800);
        }
        const problemsTab = page.locator('button:has-text("问题")').first();
        if (await problemsTab.isVisible().catch(() => false)) {
          await problemsTab.click();
          await page.waitForTimeout(300);
        }
        const scanBtn = page.locator('button:has-text("全仓扫描")').first();
        if (await scanBtn.isVisible().catch(() => false)) {
          await scanBtn.click();
          await page
            .locator('button:has-text("扫描中")')
            .first()
            .waitFor({ state: 'hidden', timeout: 25_000 })
            .catch(() => {});
          await page.waitForTimeout(500);
        }
        await captureShowcase(
          page,
          tmpPngDir,
          'code-workbench-problems.jpg',
          500,
          cli.skipCompress,
        );
        capturedCount += 1;
      }

      if (shouldRun('terminal-workbench')) {
        console.log('Capturing Shot 5: Interactive PTY Terminal...');
        await setIdeBottomPanelOpen(page, true);
        const terminalTab = page.locator('button:has-text("终端")').first();
        if (await terminalTab.isVisible().catch(() => false)) {
          await terminalTab.click();
          await page.waitForTimeout(800);
        }
        const maximizeBtn = page
          .locator(
            'button[aria-label*="最大化"], button[title*="最大化"], button[aria-label*="Maximize"], button[title*="Maximize"]',
          )
          .first();
        if (await maximizeBtn.isVisible().catch(() => false)) {
          await maximizeBtn.click();
          await page.waitForTimeout(500);
        }
        // Focus the live bash PTY (DOM-rendered via --disable-webgl) and print clean repo output
        const xterm = page.locator('.xterm-screen, .xterm').first();
        if (await xterm.isVisible({ timeout: 8_000 }).catch(() => false)) {
          await page.waitForTimeout(1000);
          await xterm.click({ position: { x: 160, y: 120 } });
          const helper = page.locator('.xterm-helper-textarea').first();
          if ((await helper.count()) > 0) {
            await helper.focus().catch(() => {});
          }
          await page.waitForTimeout(250);
          // Set a clean repo-relative prompt & clear so no host/container path appears in README
          await page.keyboard.type(
            `cd "${REPO_ROOT}" && export PS1='\\[\\e[1;32m\\]atelier-handoff\\[\\e[0m\\]$ ' && clear`,
            { delay: 4 },
          );
          await page.keyboard.press('Enter');
          await page.waitForTimeout(600);
          await page.keyboard.type(
            'git --no-pager log --color=always --oneline -n 10 && echo "" && git status -sb',
            { delay: 8 },
          );
          await page.keyboard.press('Enter');
          await page.waitForTimeout(1800);
        }
        await captureShowcase(page, tmpPngDir, 'terminal-workbench.jpg', 500, cli.skipCompress);
        capturedCount += 1;
        const restoreBtn = page
          .locator(
            'button[aria-label*="还原"], button[title*="还原"], button[aria-label*="Restore"], button[title*="Restore"]',
          )
          .first();
        if (await restoreBtn.isVisible().catch(() => false)) {
          await restoreBtn.click();
          await page.waitForTimeout(300);
        }
      }

      const backToChatBtn = page.locator('button:has-text("返回对话")').first();
      if (await backToChatBtn.isVisible().catch(() => false)) {
        await backToChatBtn.click();
        await page.waitForTimeout(700);
      }
    }

    // --- SHOT 6: Git Workspace — Fullscreen Branches & Commits + Code Diff ---
    if (shouldRun('git-workspace-history')) {
      console.log('Capturing Shot 6: Git Workspace History & Commit Detail...');
      await gitRailBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await gitRailBtn.click();
      await page.waitForTimeout(700);
      // Fullscreen the Git panel via Ctrl+Shift+\ so unrelated chat is hidden
      await page.keyboard.press('Control+Shift+Backslash');
      await page.waitForTimeout(600);
      const historyTab = page.locator('button:has-text("分支与提交")').first();
      await historyTab.waitFor({ state: 'visible', timeout: 10_000 });
      await historyTab.click();
      await page.waitForTimeout(1000);
      // Prefer a rich code-diff commit (e.g., #272 or #269) over binary-only image commits
      const preferredCommit = page
        .locator('[data-commit-hash], .git-commit-row, tr[role="row"], button')
        .filter({ hasText: /#272|#269|harden pre-push/ })
        .first();
      if (await preferredCommit.isVisible().catch(() => false)) {
        await preferredCommit.click();
        await page.waitForTimeout(900);
      } else {
        const commitRow = page
          .locator('[data-commit-hash], .git-commit-row, tr[role="row"]')
          .first();
        if (await commitRow.isVisible().catch(() => false)) {
          await commitRow.click();
          await page.waitForTimeout(900);
        }
      }
      await captureShowcase(page, tmpPngDir, 'git-workspace-history.jpg', 650, cli.skipCompress);
      capturedCount += 1;
      await page.keyboard.press('Control+Shift+Backslash');
      await page.waitForTimeout(350);
      await ensureRightPanelClosed(page);
    }

    // --- SHOT 7: API Studio Plugin — Real GET /api/bootstrap ---
    if (shouldRun('plugins-api-studio')) {
      console.log('Capturing Shot 7: API Studio Real Request...');
      await ensureRightPanelClosed(page);
      const apiStudioBtn = page.locator('button[data-plugin-id="community.api-studio"]').first();
      await apiStudioBtn.waitFor({ state: 'visible', timeout: 15_000 });
      await apiStudioBtn.click();
      const urlInput = page
        .locator('section[aria-label="Request Editor"]')
        .getByLabel('Request URL');
      await urlInput.waitFor({ state: 'visible', timeout: 20_000 });
      await urlInput.fill(`${origin}/api/bootstrap`);
      const sendBtn = page
        .locator('section[aria-label="Request Editor"] button.as-split-send-main')
        .first();
      await sendBtn.click();
      await page.locator('section[aria-label="Response Viewer"]').waitFor({
        state: 'visible',
        timeout: 15_000,
      });
      await captureShowcase(page, tmpPngDir, 'plugins-api-studio.jpg', 800, cli.skipCompress);
      capturedCount += 1;
    }

    // --- SHOT 8: Plugins Settings (All 8 Plugins Installed, Full Width) ---
    if (shouldRun('plugins-settings-hub')) {
      console.log('Capturing Shot 8: Plugins Settings Hub...');
      await page.goto(`${origin}/#/settings/plugins`, { waitUntil: 'domcontentloaded' });
      await waitForAppReady(page);
      await ensureRightPanelClosed(page);
      await captureShowcase(page, tmpPngDir, 'plugins-settings-hub.jpg', 800, cli.skipCompress);
      capturedCount += 1;
    }

    // --- SHOT 9: Automation Schedules Panel (Full Width) ---
    if (shouldRun('automation-schedules')) {
      console.log('Capturing Shot 9: Scheduled Automation Panel...');
      await page.goto(`${origin}/#/sessions/${encodeURIComponent(sessionId)}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForAppReady(page);
      await ensureRightPanelClosed(page);
      await page.waitForTimeout(400);
      const scheduleRailBtn = page
        .locator('button[data-rail-id="atelier.schedules"], button[aria-label*="定时"]')
        .first();
      if (await scheduleRailBtn.isVisible().catch(() => false)) {
        await scheduleRailBtn.click();
        await page.waitForTimeout(800);
      }
      await ensureRightPanelClosed(page);
      await captureShowcase(page, tmpPngDir, 'automation-schedules.jpg', 600, cli.skipCompress);
      capturedCount += 1;
    }

    // --- SHOT 10: Quick Actions Command Palette (Ctrl+Shift+K, Full Width) ---
    if (shouldRun('quick-actions-palette')) {
      console.log('Capturing Shot 10: Quick Actions Command Palette...');
      await page.goto(`${origin}/#/sessions/${encodeURIComponent(sessionId)}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForAppReady(page);
      await ensureRightPanelClosed(page);
      await page.waitForTimeout(400);
      await page.keyboard.press('Control+Shift+K');
      await page.waitForTimeout(600);
      await captureShowcase(page, tmpPngDir, 'quick-actions-palette.jpg', 500, cli.skipCompress);
      capturedCount += 1;
    }

    const totalSec = ((performance.now() - totalStart) / 1000).toFixed(2);
    console.log(
      `Captured ${capturedCount}/${SHOWCASE_SHOTS.length} showcase shot(s) in ${totalSec}s.`,
    );

    await context.close();
  } finally {
    process.off('SIGINT', onSigInt);
    process.off('SIGTERM', onSigTerm);
    await cleanup();
  }
}

await main();
