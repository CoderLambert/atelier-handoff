/**
 * @file 以真实 Linux Electron 验收 Orca 市场目录及固定主题分析。
 * @implementation 独立 HOME、项目和 profile 启动已构建的桌面，核对官方目录、主题报告并保存截图。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { z } from 'zod';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';
const repo = resolve(import.meta.dirname, '../..');
const root = await mkdtemp(join(tmpdir(), 'atelier-orca-market-'));
const evidence = resolve(
  process.env.ATELIER_ORCA_MARKET_EVIDENCE_DIR ?? join(repo, '.cache/orca-p2/desktop'),
);
const theme =
  'https://github.com/stablyai/orca-plugins/tree/3ad7e2c36acf9fabb4148b99359dca95d345ba4c/plugins/one-dark-pro-theme';
let desktop: ElectronApplication | undefined;
let page: Page | undefined;
let passed = false;
const log: string[] = [];
try {
  const project = join(root, 'project');
  await Promise.all([
    mkdir(join(root, 'home')),
    mkdir(project),
    mkdir(evidence, { recursive: true }),
  ]);
  const systemEnv = Object.fromEntries(
    [
      'DISPLAY',
      'WAYLAND_DISPLAY',
      'XDG_RUNTIME_DIR',
      'XAUTHORITY',
      'DBUS_SESSION_BUS_ADDRESS',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY',
    ].flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])),
  );
  desktop = await _electron.launch({
    executablePath: join(repo, 'node_modules/electron/dist/electron'),
    cwd: repo,
    args: [
      join(repo, 'dist/desktop/main.mjs'),
      '--user-data-dir=' + join(root, 'profile'),
      '--disable-gpu',
      '--ozone-platform=headless',
      '--ozone-override-screen-size=1600,1000',
    ],
    env: {
      ...systemEnv,
      HOME: join(root, 'home'),
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      SHELL: '/bin/bash',
      LANG: 'zh_CN.UTF-8',
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_CACHE_HOME: join(root, 'cache'),
      XDG_DATA_HOME: join(root, 'xdg-data'),
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_MAGPIE_URL: '',
    },
  });
  page = await desktop.firstWindow();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => log.push(e.message));
  const binder = page.getByRole('dialog', { name: '绑定项目目录' });
  await binder.getByLabel('本机目录').fill(project);
  await binder.getByRole('button', { name: '绑定项目', exact: true }).click();
  await binder.waitFor({ state: 'hidden' });
  await openPersistedSessionFixture(page);
  await page.getByRole('button', { name: '工作台设置', exact: true }).click();
  await page.getByRole('button', { name: '工作台插件', exact: true }).click();
  await page.getByRole('button', { name: '浏览市场' }).click();
  const market = page.getByRole('dialog', { name: 'Orca 扩展市场' });
  await market.getByRole('searchbox').fill('one-dark-pro-theme');
  await market
    .getByRole('listitem')
    .filter({ hasText: 'stablyai.orca-one-dark-pro-theme' })
    .waitFor({ timeout: 90000 });
  await page.screenshot({ path: join(evidence, 'market-catalog.png') });
  await market.getByRole('tab', { name: '源码分析' }).click();
  const input = market.getByRole('textbox', { name: 'GitHub 仓库或插件目录' });
  await input.fill(theme);
  await input.press('Enter');
  const report = market.getByRole('article', { name: '兼容性报告' });
  await report.waitFor({ timeout: 90000 });
  assert.ok((await report.innerText()).includes(theme));
  await page.screenshot({ path: join(evidence, 'market-analysis.png') });
  const preview = market.getByRole('button', { name: '预览转换包' });
  await preview.click();
  const confirmation = page.getByRole('dialog', { name: '确认 Orca 转换包' });
  await confirmation.locator('[data-single-plugin-preview]').waitFor({ timeout: 90000 });
  assert.ok((await confirmation.innerText()).includes(theme));
  assert.match(await confirmation.innerText(), /[a-f0-9]{64}/u);
  const themeCard = page.locator('[data-plugin-card^="orca-converted."]');
  assert.equal(await themeCard.count(), 0);
  await page.screenshot({ path: join(evidence, 'theme-preview.png') });
  await confirmation.locator('[data-single-confirm-install]').click();
  await themeCard.waitFor({ timeout: 90000 });
  const pluginId = await themeCard.getAttribute('data-plugin-card');
  assert.ok(pluginId);
  const baseline = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--ui-background').trim(),
  }));
  const layout = page.getByRole('button', { name: '工作区布局', exact: true });
  const plugins = page.getByRole('button', { name: '工作台插件', exact: true });
  await layout.click();
  const picker = page.getByRole('button', { name: '选择界面主题' });
  await picker.click();
  const option = page.locator('[data-orca-theme-option]').first();
  await option.click();
  await page.waitForFunction(
    (id) => document.documentElement.dataset.orcaTheme?.startsWith(id + '/'),
    pluginId,
  );
  const colors = await page.evaluate(() => ({
    bg: document.documentElement.style.getPropertyValue('--ui-background'),
    terminal: document.documentElement.style.getPropertyValue('--ui-terminal-bg'),
  }));
  assert.ok(colors.bg && colors.bg !== baseline.bg);
  assert.ok(colors.terminal);
  await page.screenshot({ path: join(evidence, 'theme-applied.png') });
  await picker.click();
  await page.getByRole('option', { name: /黑曜工作室/u }).click();
  assert.equal(await page.locator('html').getAttribute('data-orca-theme'), null);
  await picker.click();
  await option.click();
  await plugins.click();
  await themeCard.getByRole('switch').click();
  await page.waitForFunction(() => !document.documentElement.dataset.orcaTheme);
  assert.deepEqual(
    await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.documentElement).getPropertyValue('--ui-background').trim(),
    })),
    baseline,
  );
  await themeCard.getByRole('switch').click();
  await layout.click();
  await picker.click();
  await option.click();
  await plugins.click();
  await themeCard.getByRole('button', { name: '卸载', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '确认卸载', exact: true }).click();
  await themeCard.waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.documentElement.dataset.orcaTheme);
  assert.equal(
    await page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-terminal-bg')),
    '',
  );
  await page.getByRole('button', { name: '浏览市场' }).click();
  await market.getByRole('tab', { name: '源码分析' }).click();
  const mcp =
    'https://github.com/stablyai/orca-community-mirror/tree/994a4a84c41a9ba6c7c119d53f93fcdc03a846d0';
  await input.fill(mcp);
  await input.press('Enter');
  await market.getByRole('combobox', { name: '目标项目' }).click({ timeout: 90000 });
  await page.getByRole('option').first().click();
  await market.getByRole('button', { name: '打开 MCP 导入预览' }).click();
  const mcpDialog = page.getByRole('dialog', { name: '导入外部 MCP 配置' });
  await mcpDialog.getByRole('button', { name: '解析配置' }).click();
  const save = mcpDialog.getByRole('button', { name: '导入', exact: true });
  await save.waitFor();
  await page.screenshot({ path: join(evidence, 'mcp-preview.png') });
  const persisted = page.waitForResponse(
    (res) =>
      res.url().includes('/extensions') &&
      res.request().method() === 'POST' &&
      res.ok() &&
      !res.url().includes('/parse'),
  );
  await save.click();
  const response = await persisted;
  assert.equal(response.request().postDataJSON().enabled, false);
  await mcpDialog.getByRole('button', { name: '已导入', exact: true }).waitFor();
  const saved = z.object({ kind: z.literal('mcp'), enabled: z.literal(false), name: z.string() });
  const data = z
    .union([
      saved,
      z.object({ item: saved }).transform((result) => result.item),
      z.object({ extension: saved }).transform((result) => result.extension),
    ])
    .parse(await response.json());
  assert.match(data.name, /coderabbit/iu);
  await page.screenshot({ path: join(evidence, 'mcp-imported-disabled.png') });
  assert.deepEqual(log, []);
  passed = true;
  console.log(
    'Orca marketplace synchronized, searched and analyzed a pinned theme in isolated Electron. ' +
      evidence,
  );
} catch (error) {
  await page?.screenshot({ path: join(evidence, 'failure.png'), timeout: 3000 }).catch(() => {});
  await writeFile(join(evidence, 'failure.log'), [String(error), ...log].join('\n'));
  console.error('Isolated fixture retained at ' + root);
  throw error;
} finally {
  await desktop?.close();
  if (passed) await rm(root, { recursive: true, force: true });
}
