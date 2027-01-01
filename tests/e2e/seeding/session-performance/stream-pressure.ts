/**
 * @file 在临时项目中并发测量工作台输入、历史滚动、Git 请求与编译。
 * @implementation 只在空临时目录创建隔离仓库，按实际渲染阶段验证内容和网络进展。
 * @updated 2027-01-01T16:32:00+08:00
 */
import { ok, equal } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { compileDuringStream, refreshGitPanel } from '#e2e/session-performance/pressure.js';
import { measureActiveScroll, measureInput } from '#e2e/session-performance/browser-probe.js';

export async function seedStressProject(path: string) {
  equal((await readdir(path)).length, 0);
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: path,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      timeout: 10000,
    });
  git('init', '--quiet', '-b', 'main');
  await writeFile(join(path, 'sample.txt'), 'initial\n');
  git('add', 'sample.txt');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '--quiet',
    '-m',
    'initial',
  );
  await writeFile(join(path, 'sample.txt'), 'updated\n');
}
export async function measureStreamPhases(page: Page, stress: boolean, requests: () => number) {
  const cleanups: Array<() => Promise<void>> = [];
  const abort = new AbortController();
  const cdp = await page.context().newCDPSession(page);
  try {
    const start = Date.now();
    const compile = stress ? compileDuringStream(cleanups) : undefined;
    const git = stress ? refreshGitPanel(page, abort.signal) : undefined;
    const workload = async () => {
      const input = await measureInput(page, () => {});
      const updates = await page.evaluate(
        ({ phaseStart, phaseEnd }) =>
          window.__atelierSessionPerformance.updates.filter(
            (row) => row.at >= phaseStart && row.at <= phaseEnd,
          ),
        { phaseStart: input.phaseStart, phaseEnd: input.phaseEnd },
      );
      ok(
        updates.length >= 2 && updates.at(-1)?.tick !== updates[0]?.tick,
        'No visible stream progress during input',
      );
      if (!stress) return { input, updates };
      const before = requests();
      const scroll = await measureActiveScroll(page, cdp, () => {});
      const scrollRequests = requests() - before;
      ok(scrollRequests > 0, 'No changes requested during scroll');
      return { input, updates, scroll, scrollRequests };
    };
    const [{ input, updates, scroll, scrollRequests }, compiler, refreshes] = await Promise.all([
      workload().finally(() => abort.abort()),
      compile?.result,
      git,
    ]);
    if (stress) {
      ok(compiler && compiler.code === 0, 'Concurrent compiler failed');
      ok(refreshes?.length, 'No Git refresh');
    }
    return {
      input: input.summary,
      longTasks: input.longTasks,
      inputFrames: input.frames,
      updates,
      scroll,
      scrollRequests,
      compilerMs: compiler?.elapsedMs,
      refreshes,
      elapsedMs: Date.now() - start,
    };
  } finally {
    abort.abort();
    await Promise.all(cleanups.map((done) => done()));
    await cdp.detach();
  }
}
