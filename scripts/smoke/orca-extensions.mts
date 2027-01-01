/**
 * @file 验证三个已构建 Orca 扩展在隔离 Electron 桌面的安装、使用及卸载。
 * @implementation 使用临时 HOME、数据目录、Electron profile 和 Git 项目，经真实设置页确认权限并验收白板保存重开、脚本执行及停止、Git 差异和提交详情。
 * @updated 2027-01-01T02:30:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { exerciseDrawing, exerciseGit, exerciseScripts } from './orca-surfaces.mjs';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';

const checkout = resolve(import.meta.dirname, '../..');
const bundles = join(checkout, '.local/orca-plugins');
const main = join(checkout, 'dist/desktop/main.mjs');
await Promise.all(
  [
    main,
    join(checkout, 'dist/client/index.html'),
    ...orcaPackages.map(({ directory }) => join(bundles, directory, 'atelier-plugin.json')),
  ].map((path) => access(path)),
);
const root = await mkdtemp(join(tmpdir(), 'atelier-orca-electron-'));
const project = join(root, 'project');
const profile = join(root, 'profile');
const logs: string[] = [];
let stage = 'initialize fixture';
let app: ElectronApplication | undefined;
let page: Page | undefined;
let passed = false;
try {
  await mkdir(project);
  await mkdir(join(root, 'home'));
  // Linux PTYs prefer the account login shell. The fixture starts a clean system Bash
  // even on zsh accounts, without sourcing the user's startup files.
  await writeFile(join(root, 'home', '.zshrc'), 'exec /bin/bash --noprofile --norc -i\n');
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: project,
      env: { PATH: process.env.PATH, HOME: join(root, 'home'), GIT_CONFIG_NOSYSTEM: '1' },
      stdio: 'pipe',
    });
  await writeFile(join(project, 'orca-note.txt'), 'before change\n');
  await writeFile(
    join(project, 'verify.cjs'),
    "require('node:fs').appendFileSync('verify-runs.txt', 'one\\n');console.log(179 * 181 + 240);",
  );
  await writeFile(
    join(project, 'watch.cjs'),
    "require('node:fs').writeFileSync('watch.pid', String(process.pid));console.log('WATCH_READY');setInterval(()=>{}, 1000);",
  );
  await writeFile(
    join(project, 'package.json'),
    JSON.stringify({
      name: 'orca-smoke',
      scripts: { verify: 'node verify.cjs', watch: 'node watch.cjs' },
    }),
  );
  git('init', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Orca fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-m',
    'Orca fixture initial commit',
  );
  await writeFile(join(project, 'orca-note.txt'), 'orca changed line\n');
  stage = 'launch Electron';
  app = await _electron.launch({
    executablePath: join(checkout, 'node_modules/electron/dist/electron'),
    args: [
      main,
      `--user-data-dir=${profile}`,
      '--disable-gpu',
      '--ozone-platform=headless',
      '--ozone-override-screen-size=1600,1000',
    ],
    cwd: checkout,
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      ...Object.fromEntries(
        [
          'DISPLAY',
          'WAYLAND_DISPLAY',
          'XDG_RUNTIME_DIR',
          'DBUS_SESSION_BUS_ADDRESS',
          'XAUTHORITY',
        ].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
      ),
      HOME: join(root, 'home'),
      SHELL: '/bin/bash',
      LANG: 'zh_CN.UTF-8',
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_CACHE_HOME: join(root, 'cache'),
      XDG_DATA_HOME: join(root, 'xdg-data'),
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_MAGPIE_URL: '',
      ATELIER_ORCA_PLUGINS_DIR: bundles,
    },
  });
  app.process().stderr?.on('data', (chunk: Buffer) => logs.push(chunk.toString()));
  page = await app.firstWindow();
  const ui = page;
  ui.setDefaultTimeout(15000);
  ui.on('pageerror', (error) => logs.push('pageerror ' + error.message));
  ui.on('console', (message) => {
    if (message.type() === 'error') logs.push(message.text());
  });
  stage = 'bind project';
  const binder = ui.getByRole('dialog', { name: '绑定项目目录' });
  await binder.getByLabel('本机目录').fill(project);
  await binder.getByRole('button', { name: '绑定项目', exact: true }).click();
  await binder.waitFor({ state: 'hidden' });
  await openPersistedSessionFixture(ui);
  async function settings() {
    await ui.getByRole('button', { name: '工作台设置', exact: true }).click();
    await ui.getByRole('button', { name: '工作台插件', exact: true }).click();
  }
  await settings();
  await ui.locator('[data-trusted-host-policy-card] [role=switch]').click();
  for (const { id } of orcaPackages) {
    stage = 'install ' + id;
    await ui.locator(`[data-install-orca-plugin="${id}"]`).click();
    const dialog = ui.getByRole('dialog');
    const confirm = dialog.locator('[data-single-confirm-install]');
    await dialog.locator('[data-single-plugin-preview]').waitFor();
    assert.equal(await confirm.isDisabled(), true);
    await dialog.getByRole('switch').click();
    await confirm.click();
    await dialog.waitFor({ state: 'hidden' });
    await ui.locator(`[data-plugin-card="${id}"]`).waitFor();
  }
  await ui.getByRole('button', { name: '返回工作台' }).click();
  for (const { id, directory } of orcaPackages) {
    stage = 'open ' + id;
    await ui.locator(`button[data-plugin-id="${id}"]`).click();
    const view = ui.frameLocator(`iframe[src*="/plugin-assets/${id}/"]`);
    if (directory === 'draw') await exerciseDrawing(ui, view);
    else if (directory === 'scripts') await exerciseScripts(ui, view, project);
    else await exerciseGit(view);
  }
  stage = 'close plugin tabs';
  await ui.getByRole('button', { name: '全部关闭', exact: true }).click();
  await settings();
  for (const { id } of orcaPackages) {
    stage = 'uninstall ' + id;
    await ui
      .locator(`[data-plugin-card="${id}"]`)
      .getByRole('button', { name: '卸载', exact: true })
      .click();
    await ui.getByRole('dialog').getByRole('button', { name: '确认卸载', exact: true }).click();
    await ui.locator(`[data-install-orca-plugin="${id}"]`).waitFor();
  }
  passed = true;
  console.log(
    'Three Orca packages installed with explicit trust, opened and uninstalled in isolated Electron.',
  );
} catch (error) {
  console.error(`Failed at ${stage}; retained isolated evidence in ${root}`);
  await page?.screenshot({ path: join(root, 'failed.png'), timeout: 3000 }).catch(() => undefined);
  await writeFile(join(root, 'failure.log'), [stage, String(error), ...logs].join('\n'));
  if (page)
    await writeFile(
      join(root, 'renderer.txt'),
      await page
        .locator('body')
        .innerText({ timeout: 3000 })
        .catch(() => ''),
    );
  throw error;
} finally {
  await app?.close();
  if (passed) await rm(root, { recursive: true, force: true });
}
