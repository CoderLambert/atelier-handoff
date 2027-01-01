/**
 * @file 启动隔离的 Linux 安装件并记录 Electron 进程树。
 * @implementation 对主窗口使用显式环境白名单。采样所属进程 RSS，退出后检查已观察的子进程及独立命名空间。
 * @updated 2027-01-01T09:58:08+08:00
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { _electron, type Page } from 'playwright-core';
import { sleepAbortable } from '#shared/utils/async.js';

function processes() {
  const namespace = readlinkSync('/proc/self/ns/net');
  const rows = [];
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/u.test(pid)) continue;
    try {
      if (readlinkSync('/proc/' + pid + '/ns/net') !== namespace) continue;
      const status = readFileSync('/proc/' + pid + '/status', 'utf8');
      rows.push({
        pid: Number(pid),
        name: status.match(/^Name:\s+(.*)/mu)?.[1],
        rssKiB: Number(status.match(/^VmRSS:\s+(\d+)/mu)?.[1] ?? 0),
      });
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        ['ESRCH', 'ENOENT', 'EACCES', 'EPERM'].includes(String(error.code))
      ))
        throw error;
    }
  }
  return rows;
}
export async function withDesktop<T>(
  executablePath: string,
  root: string,
  artifacts: string,
  task: (page: Page) => Promise<T>,
) {
  const home = join(root, 'home');
  assert.ok(process.env.DISPLAY && process.env.XAUTHORITY, 'requires xvfb-run');
  const baseline = new Set(processes().map((item) => item.pid));
  const current = () => processes().filter((item) => !baseline.has(item.pid));
  const start = performance.now();
  const app = await _electron.launch({
    executablePath,
    args: [
      '--ozone-platform=x11',
      '--ozone-override-screen-size=1440,900',
      '--disable-gpu',
      '--no-sandbox',
      '--user-data-dir=' + join(root, 'profile'),
    ],
    env: {
      DISPLAY: process.env.DISPLAY,
      XAUTHORITY: process.env.XAUTHORITY,
      HOME: home,
      LANG: 'C.UTF-8',
      PATH: '/usr/bin:/bin',
      XDG_CONFIG_HOME: join(home, '.config'),
      XDG_CACHE_HOME: join(home, '.cache'),
      XDG_DATA_HOME: join(home, '.local/share'),
      ATELIER_ENABLE_LOCAL_PLUGINS: '1',
      ATELIER_MODELS_DEV_DISABLED: '1',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_MAGPIE_URL: '',
      ATELIER_CODEX_BIN: '/usr/bin/codex',
      ATELIER_CODEX_HOME: join(home, '.codex'),
    },
  });
  let peakKiB = 0;
  const observed = new Map<number, string | undefined>();
  const sample = () => {
    const rows = current();
    for (const row of rows) observed.set(row.pid, row.name);
    peakKiB = Math.max(
      peakKiB,
      rows.reduce((sum, row) => sum + row.rssKiB, 0),
    );
  };
  const timer = setInterval(sample, 250);
  try {
    const page = await app.firstWindow({ timeout: 25000 });
    await page.waitForURL(/^http:\/\/127\.0\.0\.1:/u, { timeout: 20000 });
    await page.waitForLoadState('domcontentloaded');
    const info = await app.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      version: app.getVersion(),
    }));
    assert.ok(info.packaged);
    console.log({ ...info, readyMs: Math.round(performance.now() - start) });
    page.setDefaultTimeout(18000);
    try {
      return await task(page);
    } catch (error) {
      console.error((await page.locator('body').innerText()).slice(-1300));
      await page.screenshot({ path: join(artifacts, 'failed.png') });
      throw error;
    }
  } finally {
    clearInterval(timer);
    const closing = performance.now();
    await app.close();
    while (current().length && performance.now() - closing < 8000) await sleepAbortable(100);
    const remaining = current();
    console.log({
      peakKiB,
      observed: [...observed],
      remaining,
      closeMs: Math.round(performance.now() - closing),
    });
    assert.deepEqual(remaining, []);
  }
}
export async function api(page: Page, endpoint: string, body?: object): Promise<unknown> {
  return page.evaluate(
    async ({ endpoint, body }) => {
      const bootstrap: unknown = await (await fetch('/api/bootstrap')).json();
      if (
        typeof bootstrap !== 'object' ||
        !bootstrap ||
        !('csrfToken' in bootstrap) ||
        typeof bootstrap.csrfToken !== 'string'
      )
        throw Error('No CSRF token');
      const response = await fetch('/api/' + endpoint, {
        method: endpoint === 'settings/plugins' ? 'PATCH' : body ? 'POST' : 'GET',
        headers: { 'x-atelier-token': bootstrap.csrfToken, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok)
        throw new Error(
          endpoint + ' HTTP ' + response.status + ' ' + (await response.text()).slice(0, 300),
        );
      return response.json();
    },
    { endpoint, body },
  );
}
