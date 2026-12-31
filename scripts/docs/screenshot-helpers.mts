/**
 * @file 文档截图流水线的浏览器交互辅助函数、Pillow 压缩器与真实数据种子。
 * @implementation 封装工坊经典主题校验、右侧/底部面板隔离、多阶段 <= 290KB 压缩以及真实工程对话/定时任务写入逻辑，供 capture-readme-screenshots.mts 调用。
 * @updated 2026-12-30T22:05:00-08:00
 */
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Page } from '@playwright/test';
import { REPO_ROOT } from '#e2e/drivers/env.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import type { createApp } from '#server/app.js';

export const OUTPUT_DIR = join(REPO_ROOT, 'docs', 'assets', 'showcase');
export const DEBUG_OUTPUT_DIR = join(REPO_ROOT, '.cache', 'docs-screenshots-debug');
export const UI_THEME_STORAGE_KEY = 'atelier.ui-theme.v1';
const CLASSIC_BG_RGB = 'rgb(243, 246, 240)';

export async function waitForAppReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const root = document.getElementById('root');
      return Boolean(root && root.childElementCount > 0 && document.documentElement.dataset.theme);
    },
    undefined,
    { timeout: 25_000 },
  );
}

export async function ensureRightPanelClosed(page: Page): Promise<void> {
  await page.waitForTimeout(250);
  const rightPanel = page.locator('[data-right-panel]').first();
  if (!(await rightPanel.isVisible().catch(() => false))) {
    return;
  }
  // Exit fullscreen first if expanded
  const isExpanded = await rightPanel.getAttribute('data-expanded').catch(() => null);
  if (isExpanded !== null) {
    await page.keyboard.press('Control+Shift+Backslash');
    await page.waitForTimeout(300);
  }
  // Try dedicated close/collapse button inside the right panel header first
  const headerCloseBtn = rightPanel
    .locator(
      'button[aria-label*="关闭"], button[aria-label*="收起"], button[aria-label*="Close"], button[aria-label*="Hide"]',
    )
    .first();
  if (await headerCloseBtn.isVisible().catch(() => false)) {
    await headerCloseBtn.click();
    await page.waitForTimeout(400);
  }
  if (await rightPanel.isVisible().catch(() => false)) {
    const gitRailBtn = page.locator('button[data-rail-id="atelier.git"]').first();
    if (await gitRailBtn.isVisible().catch(() => false)) {
      await gitRailBtn.click();
      await page.waitForTimeout(400);
    }
  }
  if (await rightPanel.isVisible().catch(() => false)) {
    await page.keyboard.press('Alt+Shift+W');
    await page.waitForTimeout(400);
  }
}

export async function setIdeBottomPanelOpen(page: Page, open: boolean): Promise<void> {
  const isCurrentlyOpen = await page
    .locator('button:has-text("全仓扫描"), button:has-text("Tasks")')
    .first()
    .isVisible()
    .catch(() => false);
  if (isCurrentlyOpen === open) {
    return;
  }
  const toggleBtn = page.locator('button:has-text("工作台底部面板")').first();
  if (await toggleBtn.isVisible().catch(() => false)) {
    await toggleBtn.click();
    await page.waitForTimeout(400);
  }
}

export async function ensureClassicTheme(page: Page): Promise<void> {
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

export function compressPngToShowcaseJpg(rawPngPath: string, outJpgPath: string): number {
  const pyCode = [
    'import os, sys',
    'from PIL import Image',
    'src, dst = sys.argv[1], sys.argv[2]',
    'orig = Image.open(src).convert("RGB")',
    'stages = (',
    '    (2160, 0, (88, 84, 80, 76, 72, 68)),',
    '    (1920, 0, (84, 80, 76, 72, 68)),',
    '    (1920, 1, (82, 78, 74, 70)),',
    ')',
    'done = False',
    'for max_w, subsampling, qualities in stages:',
    '    im = orig if orig.width <= max_w else orig.resize((max_w, int(orig.height * max_w / orig.width)), Image.Resampling.LANCZOS)',
    '    for q in qualities:',
    '        im.save(dst, "JPEG", quality=q, optimize=True, progressive=True, subsampling=subsampling)',
    '        if os.path.getsize(dst) <= 290 * 1024:',
    '            done = True',
    '            break',
    '    if done:',
    '        break',
  ].join('\n');
  execFileSync('python3', ['-c', pyCode, rawPngPath, outJpgPath], { stdio: 'inherit' });
  return statSync(outJpgPath).size;
}

export async function captureShowcase(
  page: Page,
  tmpPngDir: string,
  filename: string,
  waitMs = 500,
  skipCompress = false,
): Promise<void> {
  const shotStart = performance.now();
  await ensureClassicTheme(page);
  await page.mouse.move(720, 4).catch(() => {});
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

export function seedRealisticConversation(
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

export async function seedSchedules(page: Page, projectId: string): Promise<void> {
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
