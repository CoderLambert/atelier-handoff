/**
 * @file 可复用的 Playwright 文档高清截图流水线（工坊经典主题 + 真实仓库数据）。
 * @implementation 通过 createApp 在隔离临时数据目录内启动真实 Atelier 运行时（开启 nativeExecution 与本地插件），绑定当前 atelier-handoff 仓库并安装全部 8 个示例插件，写入真实工程对话与定时任务，在 1440x900@2x 视口下强制切换并校验工坊经典（classic）主题，逐场景采集核心模块真实交互态截图并经 Pillow 4:4:4 压缩至 docs/assets/showcase/（单张 < 300KB）。
 * @updated 2026-12-30T22:00:00-06:00
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import {
  createIsolatedRuntimeEnv,
  REPO_ROOT,
  resolveChromiumExecutable,
} from '#e2e/drivers/env.js';
import { startMockGateway } from '#e2e/drivers/mock-gateway.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { seedLocalPlugin } from '#e2e/seeding/plugin-seed.js';
import { createApp } from '#server/app.js';
import { parseScreenshotCliArgs, SHOWCASE_SHOTS } from './screenshot-cli.mjs';

const OUTPUT_DIR = join(REPO_ROOT, 'docs', 'assets', 'showcase');
const DEBUG_OUTPUT_DIR = join(REPO_ROOT, '.cache', 'docs-screenshots-debug');
const UI_THEME_STORAGE_KEY = 'atelier.ui-theme.v1';
const CLASSIC_BG_RGB = 'rgb(243, 246, 240)';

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

async function waitForAppReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const root = document.getElementById('root');
      return Boolean(root && root.childElementCount > 0 && document.documentElement.dataset.theme);
    },
    undefined,
    { timeout: 25_000 },
  );
}

async function ensureClassicTheme(page: Page): Promise<void> {
  const computedBg = await page.evaluate(async (storageKey: string) => {
    window.localStorage.setItem(storageKey, 'classic');
    window.localStorage.setItem('atelier.locale.v1', 'zh-CN');
    document.documentElement.dataset.theme = 'classic';
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    return {
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.body).backgroundColor,
    };
  }, UI_THEME_STORAGE_KEY);

  if (computedBg.theme !== 'classic' || computedBg.bg !== CLASSIC_BG_RGB) {
    throw new Error(
      `Expected Atelier Classic theme (${CLASSIC_BG_RGB}), got theme="${computedBg.theme}" bg="${computedBg.bg}"`,
    );
  }
}

function compressPngToShowcaseJpg(rawPngPath: string, outJpgPath: string): number {
  const pyCode = [
    'import os, sys',
    'from PIL import Image',
    'src, dst = sys.argv[1], sys.argv[2]',
    'im = Image.open(src).convert("RGB")',
    'if im.width > 2160:',
    '    im = im.resize((2160, int(im.height * 2160 / im.width)), Image.Resampling.LANCZOS)',
    'for q in (88, 84, 80, 76, 72, 68):',
    '    im.save(dst, "JPEG", quality=q, optimize=True, progressive=True, subsampling=0)',
    '    if os.path.getsize(dst) <= 290 * 1024:',
    '        break',
  ].join('\n');
  execFileSync('python3', ['-c', pyCode, rawPngPath, outJpgPath], { stdio: 'inherit' });
  return statSync(outJpgPath).size;
}

async function captureShowcase(
  page: Page,
  tmpPngDir: string,
  filename: string,
  waitMs = 500,
  skipCompress = false,
): Promise<void> {
  const shotStart = performance.now();
  await ensureClassicTheme(page);
  await page.waitForTimeout(waitMs);
  const rawPath = join(tmpPngDir, `${filename}.png`);
  await page.screenshot({ path: rawPath, fullPage: false });
  let outName = filename;
  let bytes: number;
  let outDir = OUTPUT_DIR;
  if (skipCompress) {
    outName = filename.replace(/\.jpg$/, '.png');
    outDir = DEBUG_OUTPUT_DIR;
    await mkdir(outDir, { recursive: true });
    const outPath = join(outDir, outName);
    await copyFile(rawPath, outPath);
    bytes = statSync(outPath).size;
  } else {
    const outPath = join(outDir, filename);
    bytes = compressPngToShowcaseJpg(rawPath, outPath);
    if (bytes > 300 * 1024) {
      console.warn(
        `  [warn] ${outName} is ${(bytes / 1024).toFixed(1)} KB (> 300 KB check:docs limit)`,
      );
    }
  }
  const kb = (bytes / 1024).toFixed(1);
  const elapsed = ((performance.now() - shotStart) / 1000).toFixed(2);
  const targetLabel = skipCompress ? `.cache/docs-screenshots-debug/${outName}` : outName;
  console.log(`  [captured] ${targetLabel} (${kb} KB, ${elapsed}s)`);
}

function seedRealisticConversation(
  app: Awaited<ReturnType<typeof createApp>>,
  sessionId: string,
  projectId: string,
  gatewayOrigin: string,
): void {
  const now = new Date();
  const t1 = new Date(now.getTime() - 180_000).toISOString();
  const t2 = new Date(now.getTime() - 165_000).toISOString();
  const t3 = new Date(now.getTime() - 60_000).toISOString();
  const t4 = new Date(now.getTime() - 40_000).toISOString();
  const run1Id = 'run_showcase_001';
  const run2Id = 'run_showcase_002';

  const sharedConfig = {
    gateway: gatewayOrigin,
    model: 'claude-sonnet-4-5',
    maxTurns: 40,
    timeoutMs: 300_000,
    effort: 'high' as const,
  };
  const sharedUsage = {
    model: 'claude-sonnet-4-5',
    inputTokens: 4820,
    outputTokens: 1120,
    cacheReadTokens: 2400,
    cacheCreationTokens: 0,
    sdkEstimateUsd: null,
    costEstimateUsd: null,
    pricingBasis: 'config' as const,
    complete: true,
  };

  app.store.put('runs', {
    id: run1Id,
    sessionId,
    projectId,
    prompt: '帮我核对当前仓库的四档权限模型实现，并确认运行中实时切换权限档位支持哪些模式。',
    status: 'completed',
    mode: 'edit',
    executor: 'project-v1',
    approvalMode: 'auto_edits',
    createdAt: t1,
    startedAt: t1,
    endedAt: t2,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    config: sharedConfig,
    usage: sharedUsage,
  });

  app.store.put('runs', {
    id: run2Id,
    sessionId,
    projectId,
    prompt: '顺便检查 examples/plugins/ 下已内置哪些官方插件，以及 Oxlint 全仓诊断的入口。',
    status: 'completed',
    mode: 'edit',
    executor: 'project-v1',
    approvalMode: 'auto_edits',
    createdAt: t3,
    startedAt: t3,
    endedAt: t4,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    config: sharedConfig,
    usage: sharedUsage,
  });

  const messages = [
    {
      id: 'msg_showcase_01',
      sessionId,
      runId: run1Id,
      role: 'user' as const,
      text: '帮我核对当前仓库的四档权限模型实现，并确认运行中实时切换权限档位支持哪些模式。',
      createdAt: t1,
      transcriptOrder: 1,
    },
    {
      id: 'msg_showcase_02',
      sessionId,
      runId: run1Id,
      role: 'assistant' as const,
      text: [
        '已核对 `shared/run/permission-tier.ts` 与 `server/modules/runs/permissions/mode.ts`，四档规范权限如下：',
        '',
        '| 权限档位 | 文件写入 / 编辑 | Shell 命令 | 运行中热切换 |',
        '| :--- | :--- | :--- | :---: |',
        '| **只读 (`readonly`)** | 禁止 | 禁止 | 下一轮生效 |',
        '| **受控修改 (`approval`)** | 逐次审批 | 逐次审批 | 支持 |',
        '| **自动改代码 (`auto_edits`)** | 项目内自动放行 | 逐次审批 | 支持 |',
        '| **本机信任 (`trusted`)** | 当前 OS 用户权限 | 当前 OS 用户权限 | 下一轮生效 |',
        '',
        '`changeRunPermissionMode` 会在单一事务内同步更新 `run.approvalMode`、待发送队列并写入 `run.permission_mode_changed` 审计事件。',
      ].join('\n'),
      createdAt: t2,
      transcriptOrder: 2,
    },
    {
      id: 'msg_showcase_03',
      sessionId,
      runId: run2Id,
      role: 'user' as const,
      text: '顺便检查 `examples/plugins/` 下已内置哪些官方插件，以及 Oxlint 全仓诊断的入口在哪里？',
      createdAt: t3,
      transcriptOrder: 3,
    },
    {
      id: 'msg_showcase_04',
      sessionId,
      runId: run2Id,
      role: 'assistant' as const,
      text: [
        '`examples/plugins/` 当前内置 **8 个官方插件**（7 个 Tier 2 `trusted-host` + 1 个 Tier 1 `sandboxed`）：',
        '',
        '- **开发工作台**：`Code Explorer IDE`、`Git Release Pilot`、`Task Runner`',
        '- **接口与知识**：`API Studio`、`Project Memory`、`Todo Kanban`',
        '- **安全与通知**：`Agent Guard`（`beforeToolCall` fail-closed 拦截）、`Notify Hub`',
        '',
        'Oxlint 全仓扫描位于 **Code Explorer IDE → 底部问题面板**，支持按 `Oxlint` / `TS` / `AST` 筛选来源，并支持将问题带上下文一键发给 AI 修复。',
      ].join('\n'),
      createdAt: t4,
      transcriptOrder: 4,
    },
  ];

  for (const msg of messages) {
    app.store.put('messages', msg);
  }

  const session = app.store.get('sessions', sessionId);
  if (session) {
    app.store.put('sessions', {
      ...session,
      title: '权限模型与插件生态巡检',
      updatedAt: t4,
    });
  }
}

async function seedSchedules(page: Page, projectId: string): Promise<void> {
  const csrfToken = await readBootstrapCsrfToken(page);
  const payloads = [
    {
      title: '每日静态门禁与类型巡检',
      executorKind: 'script',
      projectId,
      timing: { kind: 'daily', time: '09:30', everyDays: 1 },
      prompt: 'npm run check:i18n && npm run check:ui && npm run check:architecture',
      notifyPolicy: 'on_error',
    },
    {
      title: '每周依赖与未提交变更审计',
      executorKind: 'agent',
      projectId,
      timing: { kind: 'weekly', time: '10:00', weekdays: [1, 4] },
      prompt: '检查最近一周的提交记录、未清理的 Worktree 与过时文档链接，并输出简洁巡检摘要。',
      targetMode: 'new',
      notifyPolicy: 'on_change',
    },
  ];
  for (const payload of payloads) {
    const res = await pageApiRequest(page, '/api/schedules', {
      method: 'POST',
      csrfToken,
      body: payload,
    });
    if (!res.ok) {
      console.warn(`  [warn] failed to seed schedule "${payload.title}": ${res.text}`);
    }
  }
}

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

    app = await createApp({
      root: REPO_ROOT,
      data: dataDir,
      automationToken: randomBytes(32).toString('hex'),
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
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      locale: 'zh-CN',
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
        const scanBtn = page.locator('button:has-text("全仓扫描")').first();
        if (await scanBtn.isVisible().catch(() => false)) {
          await scanBtn.click();
          await page.waitForTimeout(1200);
        }
        await captureShowcase(
          page,
          tmpPngDir,
          'code-workbench-problems.jpg',
          600,
          cli.skipCompress,
        );
        capturedCount += 1;
      }

      if (shouldRun('terminal-workbench')) {
        console.log('Capturing Shot 5: Task Runner PTY Console...');
        const ideTasksTab = page.locator('button:has-text("Tasks")').first();
        if (await ideTasksTab.isVisible().catch(() => false)) {
          await ideTasksTab.click();
          await page.waitForTimeout(900);
        }
        await captureShowcase(page, tmpPngDir, 'terminal-workbench.jpg', 600, cli.skipCompress);
        capturedCount += 1;
      }

      const backToChatBtn = page.locator('button:has-text("返回对话")').first();
      if (await backToChatBtn.isVisible().catch(() => false)) {
        await backToChatBtn.click();
        await page.waitForTimeout(700);
      }
    }

    // --- SHOT 5: Git Workspace — Branches & Commits + Commit Detail Diff ---
    if (shouldRun('git-workspace-history')) {
      console.log('Capturing Shot 6: Git Workspace History & Commit Detail...');
      await gitRailBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await gitRailBtn.click();
      await page.waitForTimeout(700);
      const expandGitBtn = page
        .locator(
          'button[aria-label*="全屏"], button[aria-label*="最大化"], button[aria-label*="展开"]',
        )
        .first();
      if (await expandGitBtn.isVisible().catch(() => false)) {
        await expandGitBtn.click();
        await page.waitForTimeout(500);
      }
      const historyTab = page.locator('button:has-text("分支与提交")').first();
      await historyTab.waitFor({ state: 'visible', timeout: 10_000 });
      await historyTab.click();
      await page.waitForTimeout(1000);
      const commitRow = page.locator('[data-commit-hash], .git-commit-row, tr[role="row"]').first();
      if (await commitRow.isVisible().catch(() => false)) {
        await commitRow.click();
        await page.waitForTimeout(900);
      }
      await captureShowcase(page, tmpPngDir, 'git-workspace-history.jpg', 650, cli.skipCompress);
      capturedCount += 1;
      if (await expandGitBtn.isVisible().catch(() => false)) {
        await expandGitBtn.click();
        await page.waitForTimeout(350);
      }
      if (await gitRailBtn.isVisible().catch(() => false)) {
        await gitRailBtn.click();
        await page.waitForTimeout(350);
      }
    }

    // --- SHOT 7: API Studio Plugin — Real GET /api/bootstrap ---
    if (shouldRun('plugins-api-studio')) {
      console.log('Capturing Shot 7: API Studio Real Request...');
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

    // --- SHOT 8: Plugins Settings (All 8 Plugins Installed) ---
    if (shouldRun('plugins-settings-hub')) {
      console.log('Capturing Shot 8: Plugins Settings Hub...');
      await page.goto(`${origin}/#/settings/plugins`, { waitUntil: 'domcontentloaded' });
      await waitForAppReady(page);
      await captureShowcase(page, tmpPngDir, 'plugins-settings-hub.jpg', 800, cli.skipCompress);
      capturedCount += 1;
    }

    // --- SHOT 9: Automation Schedules Panel ---
    if (shouldRun('automation-schedules')) {
      console.log('Capturing Shot 9: Scheduled Automation Panel...');
      await page.goto(`${origin}/#/sessions/${encodeURIComponent(sessionId)}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForAppReady(page);
      await page.waitForTimeout(500);
      const scheduleRailBtn = page
        .locator('button[data-rail-id="atelier.schedules"], button[aria-label*="定时"]')
        .first();
      if (await scheduleRailBtn.isVisible().catch(() => false)) {
        await scheduleRailBtn.click();
        await page.waitForTimeout(800);
      }
      await captureShowcase(page, tmpPngDir, 'automation-schedules.jpg', 600, cli.skipCompress);
      capturedCount += 1;
    }

    // --- SHOT 10: Quick Actions Command Palette (Ctrl+Shift+K) ---
    if (shouldRun('quick-actions-palette')) {
      console.log('Capturing Shot 10: Quick Actions Command Palette...');
      await page.goto(`${origin}/#/sessions/${encodeURIComponent(sessionId)}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForAppReady(page);
      await page.waitForTimeout(500);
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
