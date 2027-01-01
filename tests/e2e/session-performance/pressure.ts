/**
 * @file 复用会话压力测试的编译和 Git 刷新操作。
 * @implementation 记录进程起止、HTTP 响应与耗时，并由调用方统一回收。
 * @updated 2027-01-01T16:32:00+08:00
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { REPO_ROOT, terminateChildProcess } from '#e2e/drivers/env.js';
export function compileDuringStream(finalizers: Array<() => Promise<void>>) {
  const startedAtEpochMs = Date.now();
  const compiler = spawn(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.desktop.json'],
    { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  finalizers.push(() => terminateChildProcess(compiler));
  let output = '';
  compiler.stdout.on(
    'data',
    (chunk: Buffer) => (output = (output + chunk.toString()).slice(-8_000)),
  );
  compiler.stderr.on(
    'data',
    (chunk: Buffer) => (output = (output + chunk.toString()).slice(-8_000)),
  );
  const result = once(compiler, 'exit').then(([code, signal]) => {
    const endedAtEpochMs = Date.now();
    return {
      code,
      signal,
      startedAtEpochMs,
      endedAtEpochMs,
      elapsedMs: endedAtEpochMs - startedAtEpochMs,
      output: output.slice(-8_000),
    };
  });
  return { result };
}

export async function refreshGitPanel(page: Page, signal: AbortSignal) {
  const refresh = page
    .locator('.git-board')
    .getByRole('button', { name: /^刷新 Git 状态$|^Refresh Git status$/ })
    .and(page.locator('button:enabled'));
  const results = [];
  while (results.length < 10 && !signal.aborted) {
    await refresh.waitFor({ timeout: 15_000 });
    const startedAtEpochMs = Date.now();
    await Promise.all([
      page.waitForResponse(
        (current) =>
          /^\/api\/projects\/[^/]+\/git$/.test(new URL(current.url()).pathname) && current.ok(),
        { timeout: 15_000 },
      ),
      refresh.evaluate((button) => {
        if (!(button instanceof HTMLButtonElement) || button.disabled)
          throw new Error('Disabled Git refresh');
        button.click();
      }),
    ]);
    const endedAtEpochMs = Date.now();
    results.push({
      startedAtEpochMs,
      endedAtEpochMs,
      elapsedMs: endedAtEpochMs - startedAtEpochMs,
      endpoint: '/api/projects/:id/git',
    });
    await delay(1_000, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
  return results;
}
