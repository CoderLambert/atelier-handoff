/**
 * @file 验收独立 Git 工作区切换，不修改当前会话。
 * @implementation 用隔离的真实 Electron 和两个 Git 检出验证绑定、切换、键盘和暂存归属。
 * @updated 2026-11-29T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication } from 'playwright-core';
import type { DesktopUiLanguageBridge } from '../../shared/desktop-ui-language.js';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';

const root = await mkdtemp(join(tmpdir(), 'atelier-git-workspace-'));
const evidence = resolve(
  process.env.ATELIER_GIT_WORKSPACE_EVIDENCE ?? '.local/git-workspace-smoke',
);
const chat = join(root, 'conversation-only');
const first = join(root, 'first-repository');
const second = join(root, 'second-repository');
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
let app: ElectronApplication | undefined;
let passed = false;
try {
  await mkdir(chat);
  await mkdir(evidence, { recursive: true });
  for (const [cwd, file] of [
    [first, 'first.txt'],
    [second, 'second.txt'],
  ] as const) {
    await mkdir(cwd);
    git(cwd, 'init', '-b', 'main');
    await writeFile(join(cwd, 'base.txt'), 'initial\n');
    git(cwd, 'add', 'base.txt');
    git(
      cwd,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-m',
      'Initial fixture',
    );
    await writeFile(join(cwd, file), `${file}\n`);
  }
  const desktop = await _electron.launch({
    executablePath: resolve('node_modules/electron/dist/electron'),
    args: [
      resolve('dist/desktop/main.mjs'),
      `--user-data-dir=${join(root, 'profile')}`,
      '--disable-gpu',
      ...(process.env.WAYLAND_DISPLAY
        ? ['--ozone-platform=wayland']
        : ['--ozone-platform=headless', '--ozone-override-screen-size=2400,1100']),
    ],
    env: {
      ...process.env,
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_MAGPIE_URL: '',
    },
  });
  app = desktop;
  const page = await desktop.firstWindow();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (error) => console.error(error));
  const cdp = await page.context().newCDPSession(page);
  async function size(width: number, height: number) {
    // A tiling compositor controls window bounds. Set only the renderer viewport for layout checks.
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.waitForFunction(
      ({ width, height }) => innerWidth === width && innerHeight === height,
      { width, height },
    );
  }
  await size(1280, 800);
  const projects = page.getByRole('dialog', { name: '绑定项目目录' });
  await projects.getByLabel('本机目录').fill(chat);
  await projects.getByRole('button', { name: '绑定项目', exact: true }).click();
  await projects.waitFor({ state: 'hidden' });
  await openPersistedSessionFixture(page);
  const sessionUrl = page.url();
  const gitToggle = page.locator('.topbar').getByRole('button', { name: 'Git', exact: true });
  const board = page.locator('.git-board');
  await gitToggle.click();
  await board
    .getByRole('alert')
    .getByText(/不是 Git 仓库/)
    .waitFor();
  assert.equal(await page.locator('.topbar .workspace-branch-trigger').count(), 0);
  await board.getByRole('button', { name: '选择或添加仓库' }).click();
  const picker = page.getByRole('dialog', { name: '选择或添加仓库' });
  const input = picker.getByLabel('Git 检出根目录');
  await input.fill(chat);
  await input.press('Enter');
  await picker
    .getByRole('alert')
    .getByText(/不是 Git 仓库/)
    .waitFor();
  assert.equal(await input.inputValue(), chat);
  await input.fill(first);
  await input.press('Enter');
  await picker.waitFor({ state: 'hidden' });
  await board.getByRole('button', { name: '暂存 first.txt' }).waitFor();
  const firstSelector = board.getByRole('button', { name: '切换仓库：first-repository' });
  assert.equal(await firstSelector.evaluate((el) => el === document.activeElement), true);
  await firstSelector.press('Enter');
  assert.equal(
    await picker.getByRole('button', { name: /first-repository/ }).getAttribute('aria-current'),
    'true',
  );
  await input.fill(second);
  await picker.getByRole('button', { name: '添加并打开仓库' }).click();
  await board.getByRole('button', { name: '暂存 second.txt' }).click();
  await board.getByRole('button', { name: '取消暂存 second.txt' }).waitFor();
  assert.equal(git(first, 'diff', '--cached', '--name-only'), '');
  assert.equal(git(second, 'diff', '--cached', '--name-only'), 'second.txt\n');
  assert.equal(page.url(), sessionUrl);
  await board.getByRole('button', { name: '切换仓库：second-repository' }).click();
  await picker.getByRole('button', { name: /first-repository/ }).click();
  await board.getByRole('button', { name: '暂存 first.txt' }).waitFor();
  assert.equal(await board.getByRole('button', { name: '取消暂存 second.txt' }).count(), 0);
  await gitToggle.click();
  await board.waitFor({ state: 'hidden' });
  await gitToggle.click();
  await board.getByRole('button', { name: '暂存 first.txt' }).waitFor();
  await board.getByRole('button', { name: '切换仓库：first-repository' }).click();
  await page.screenshot({ path: join(evidence, 'repository-picker-zh-1280.png') });
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  await page.evaluate(async () => {
    const win = window as Window & {
      atelierRpc?: { invoke(method: string, input?: unknown): Promise<unknown> };
      atelierUiLanguage?: DesktopUiLanguageBridge;
    };
    if (win.atelierRpc) {
      await win.atelierRpc.invoke('uiLanguage.set', 'en');
    } else if (win.atelierUiLanguage) {
      await win.atelierUiLanguage.set('en');
    } else {
      throw new Error('Missing desktop locale bridge');
    }
  });
  await size(1440, 900);
  await page.reload();
  await gitToggle.click();
  const switcher = board.getByRole('button', { name: 'Switch repository: first-repository' });
  await switcher.press('Enter');
  const english = page.getByRole('dialog', { name: 'Choose or add a repository' });
  await english.getByRole('button', { name: /second-repository/ }).click();
  await board.getByRole('button', { name: 'Unstage second.txt' }).waitFor();
  assert.equal(page.url(), sessionUrl);
  await page.screenshot({ path: join(evidence, 'repository-second-en-1440.png') });
  await board.getByRole('button', { name: 'New development session' }).click();
  const create = page.getByRole('dialog', { name: 'New development session', exact: true });
  await create.getByLabel('New branch name').fill('fixture-linked');
  await create.getByRole('button', { name: 'Preview development session' }).click();
  await create.getByRole('button', { name: 'Create development session', exact: true }).click();
  const chip = page.locator('.topbar').getByRole('button', {
    name: 'Current branch: fixture-linked',
    exact: true,
  });
  await chip.waitFor();
  assert.notEqual(page.url(), sessionUrl);
  assert.equal(git(first, 'branch', '--list', 'fixture-linked'), '');
  assert.ok(git(second, 'branch', '--list', 'fixture-linked').includes('fixture-linked'));
  await gitToggle.click();
  await board.getByRole('button', { name: 'Switch repository: second-repository' }).click();
  await english.getByRole('button', { name: /first-repository/ }).click();
  await chip.click();
  await board.getByRole('button', { name: 'Switch repository: second-repository' }).waitFor();
  assert.equal(
    await board.getByRole('tab', { name: 'Worktrees' }).getAttribute('aria-selected'),
    'true',
  );
  console.log(
    'Git workspace: non-Git recovery, validation, switching, targeted staging, focus, collapse/restore, reload, and linked session entry passed in Electron.',
  );
  passed = true;
} finally {
  if (app) {
    if (!passed)
      await app
        .windows()[0]
        ?.screenshot({ path: join(evidence, 'failed.png') })
        .catch(() => {});
    await app.close();
  }
  if (passed) await rm(root, { recursive: true, force: true });
  else console.error(`Isolated data retained: ${root}`);
}
