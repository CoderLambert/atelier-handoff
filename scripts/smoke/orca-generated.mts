/**
 * @file 以真实 Linux Electron 验收已生成的 Orca 离线适配器。
 * @implementation 独立 HOME、项目和 profile 启动已构建的桌面，验证独立本机安装预览、无宿主桥沙箱、配方的实际点击结果与卸载。
 * @updated 2027-01-01T03:15:15+08:00
 */
import { z } from 'zod';
import { orcaAnalysisSchema } from '#shared/plugins/orca-analysis.js';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';
const repo = resolve(import.meta.dirname, '../..');
const root = await mkdtemp(join(tmpdir(), 'atelier-orca-generated-'));
const evidence = resolve(
  process.env.ATELIER_ORCA_GENERATED_EVIDENCE_DIR ?? join(repo, '.cache/orca-p6/desktop'),
);
const args = parseArgs({
  options: { offline: { type: 'boolean', default: false } },
  allowPositionals: true,
});
const [input] = args.positionals;
if (!input || args.positionals.length !== 1)
  throw new Error(
    'Usage: node --import tsx scripts/smoke/orca-generated.mts <generated output directory> [--offline]',
  );
const generated = resolve(input);
const report = z
  .object({
    id: z.string().regex(/^orca-generated\.[a-z0-9-]+$/u),
    status: z.literal('generated'),
    provenance: z.object({ url: z.url(), commit: z.string().regex(/^[a-f0-9]{40}$/u) }),
    analysis: orcaAnalysisSchema,
    actions: z
      .array(
        z.object({
          click: z.string().regex(/^[A-Za-z][\w-]*$/u),
          target: z.string().regex(/^[A-Za-z][\w-]*$/u),
          text: z.string(),
        }),
      )
      .min(1),
  })
  .parse(JSON.parse(await readFile(join(generated, 'report.json'), 'utf8')));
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
      ATELIER_ENABLE_LOCAL_PLUGINS: '1',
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
  const draft = page.locator('#prompt-input');
  await draft.fill('Preserve the existing draft.');
  await page.getByRole('button', { name: '工作台设置', exact: true }).click();
  await page.getByRole('button', { name: '工作台插件', exact: true }).click();
  const submitted: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/(?:messages|runs)(?:[/?]|$)/u.test(new URL(request.url()).pathname)
    )
      submitted.push(request.url());
  });
  if (args.values.offline) {
    await page.route('**/api/plugins/orca/catalog*', (route) =>
      route.fulfill({
        json: {
          entries: [],
          sources: ['official', 'community'].map((source) => ({
            source,
            updatedAt: null,
            stale: false,
            error: null,
          })),
        },
      }),
    );
    await page.route('**/api/plugins/orca/analyze', (route) =>
      route.fulfill({
        json: {
          url: report.provenance.url,
          commit: report.provenance.commit,
          analysis: report.analysis,
          warnings: [],
          conversion: { kind: 'unsupported', reason: 'unsupported_panel' },
        },
      }),
    );
  }
  {
    await page.getByRole('button', { name: '浏览市场' }).click();
    const market = page.getByRole('dialog', { name: 'Orca 扩展市场' });
    await market.getByRole('tab', { name: '源码分析' }).click();
    const address = report.provenance.url;
    const input = market.getByRole('textbox', { name: 'GitHub 仓库或插件目录' });
    await input.fill(address);
    await input.press('Enter');
    await market.getByRole('button', { name: '让智能体适配' }).click({ timeout: 90000 });
    await market.getByRole('button', { name: '追加到当前会话草稿' }).click();
    await market.getByText('已追加到草稿，等待发送。').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '返回工作台' }).click();
    assert.match(await draft.innerText(), /^Preserve the existing draft\./u);
    assert.ok((await draft.innerText()).includes(address));
    assert.deepEqual(submitted, []);
    await writeFile(
      join(evidence, 'draft-result.json'),
      JSON.stringify(
        {
          marketSource: args.values.offline ? 'pinned-fixture' : 'network',
          source: address,
          draft: await draft.innerText(),
          submitted,
        },
        null,
        2,
      ),
    );
    await page.screenshot({ path: join(evidence, 'adapt-task-draft.png') });
    await page.getByRole('button', { name: '工作台设置', exact: true }).click();
    await page.getByRole('button', { name: '工作台插件', exact: true }).click();
  }
  await page.getByRole('button', { name: '安装外部插件', exact: true }).click();
  const review = page.getByRole('dialog');
  await review.locator('#external-plugin-source').fill('local:' + join(generated, 'package'));
  await review.locator('#external-plugin-source').press('Enter');
  const record = page.locator('[data-plugin-card="' + report.id + '"]');
  await review.locator('[data-single-plugin-preview]').waitFor();
  assert.equal(await record.count(), 0);
  await page.screenshot({ path: join(evidence, 'generated-preview.png') });
  await review.locator('[data-single-confirm-install]').click();
  await record.waitFor();
  await page.getByRole('button', { name: '返回工作台' }).click();
  await page.locator('button[data-plugin-id="' + report.id + '"]').click();
  const frame = page.locator('iframe[src*="/plugin-assets/' + report.id + '/"]');
  await frame.waitFor();
  assert.equal(await frame.getAttribute('sandbox'), 'allow-scripts');
  const view = frame.contentFrame();
  for (const action of report.actions) {
    const target = view.locator('#' + action.target);
    assert.notEqual(await target.textContent(), action.text);
    await view.locator('#' + action.click).click();
    assert.equal(await target.textContent(), action.text);
  }
  await page.screenshot({ path: join(evidence, 'generated-interaction.png') });
  await page.getByRole('button', { name: '工作台设置', exact: true }).click();
  await page.getByRole('button', { name: '工作台插件', exact: true }).click();
  await record.getByRole('button', { name: '卸载', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '确认卸载', exact: true }).click();
  await record.waitFor({ state: 'detached' });
  assert.deepEqual(log, []);
  passed = true;
  console.log('Isolated Electron installed, exercised and removed ' + report.id + '; ' + evidence);
} catch (error) {
  await page?.screenshot({ path: join(evidence, 'failure.png'), timeout: 3000 }).catch(() => {});
  await writeFile(join(evidence, 'failure.log'), [String(error), ...log].join('\n'));
  console.error('Isolated fixture retained at ' + root);
  throw error;
} finally {
  await desktop?.close();
  if (passed) await rm(root, { recursive: true, force: true });
}
