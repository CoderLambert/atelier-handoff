/**
 * @file 分阶段采集隔离 Electron 的内存与 DOM 计数。
 * @implementation 通过只读 CDP 和主进程指标取样，压测结束后保留窗口按固定间隔观察工作集自然变化。
 * @updated 2027-01-01T16:32:00+08:00
 */
import { setTimeout } from 'node:timers/promises';
import type { ElectronApplication, Page } from '@playwright/test';

export function collectAppMetrics(electron: ElectronApplication) {
  return electron.evaluate(({ app }) => ({
    versions: {
      electron: process.versions.electron,
      chromium: process.versions.chrome,
    },
    processes: app.getAppMetrics().map(({ type, memory }) => ({ type, memory })),
  }));
}

export async function createMemoryObserver(electron: ElectronApplication, page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const start = performance.now();
  const intervalSeconds = 5;
  async function measure(
    phase: 'empty' | 'reload-empty' | 'cold-open' | 'switch' | 'scroll' | 'idle',
    completed?: number,
    idleSeconds?: number,
  ) {
    const elapsedMs = performance.now() - start;
    const [dom, heap, app] = await Promise.all([
      cdp.send('Memory.getDOMCounters'),
      cdp.send('Runtime.getHeapUsage'),
      collectAppMetrics(electron),
    ]);
    return { phase, completed, idleSeconds, elapsedMs, dom, heap, processes: app.processes };
  }

  const samples: Awaited<ReturnType<typeof measure>>[] = [];
  return {
    async sample(
      phase: 'empty' | 'reload-empty' | 'cold-open' | 'switch' | 'scroll',
      completed?: number,
    ) {
      samples.push(await measure(phase, completed));
    },
    async observeIdle(durationSeconds: number) {
      const idleStart = performance.now();
      for (
        let next = Math.min(1, durationSeconds);
        ;
        next = Math.min(next + intervalSeconds, durationSeconds)
      ) {
        await setTimeout(idleStart + next * 1000 - performance.now());
        samples.push(await measure('idle', undefined, (performance.now() - idleStart) / 1000));
        if (next === durationSeconds) break;
      }
      return { durationSeconds, intervalSeconds, samples };
    },
    close: () => cdp.detach(),
  };
}
