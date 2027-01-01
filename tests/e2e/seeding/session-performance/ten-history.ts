/**
 * @file 验收单视口内十个独立大档升级、切换和压力淘汰后的真实打开。
 * @implementation 用生产 Electron 和隔离 SQLite 执行可信鼠标点击，结合实际窗口读取、逐档尾标记与无强制 GC 的进程采样输出脱敏证据。
 * @updated 2027-01-01T17:20:00+08:00
 */
import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import type { ElectronApplication, Page, Request } from '@playwright/test';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { SESSION_FIXTURE_SEED } from '#e2e/session-performance/fixture.js';
import { transcriptPageSchema } from '#shared/sessions/performance/reads.js';
import { clickToTail, historyRow } from './ten-click.js';
import { makeTenHistoryFixture } from './ten-fixture.js';

const timeout = 15_000;
const viewport = { width: 1366, height: 768 };
const idleMs = 5000;
type Session = ReturnType<typeof makeTenHistoryFixture>['sessions'][number];
type Read = { slot: number; method: string; path: string; status?: number };

function percentiles(values: number[]) {
  const sorted = values.toSorted((left, right) => left - right);
  ok(sorted.length);
  return {
    samples: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    p99: sorted[Math.ceil(sorted.length * 0.99) - 1],
    max: sorted.at(-1),
  };
}

function observeReads(page: Page, sessions: Session[]) {
  const slots = new Map(sessions.map(({ id, slot }) => [id, slot]));
  const requests = new WeakMap<Request, Read>();
  const reads: Read[] = [];
  page.on('request', (request) => {
    const match = /^\/api\/sessions\/([^/]+)(.*)$/.exec(new URL(request.url()).pathname);
    const slot = match?.[1] && slots.get(match[1]);
    if (!slot) return;
    const suffix = match?.[2] ?? '';
    const path = suffix.replace(/^(\/transcript\/(?:tool-calls|content)\/).+$/, '$1:detail');
    const read = { slot, method: request.method(), path };
    requests.set(request, read);
    reads.push(read);
  });
  page.on('response', (response) => {
    const read = requests.get(response.request());
    if (read) read.status = response.status();
  });
  return reads;
}

async function readRuntimeMemory(browserPid: number) {
  if (process.platform !== 'linux') return null;
  const children = await readFile(`/proc/${browserPid}/task/${browserPid}/children`, 'utf8');
  for (const child of children.trim().split(/\s+/).filter(Boolean)) {
    try {
      const cmdline = await readFile(`/proc/${child}/cmdline`, 'utf8');
      if (!/server\/main\.(ts|js)\0/.test(cmdline)) continue;
      const status = await readFile(`/proc/${child}/status`, 'utf8');
      const rss = /^VmRSS:\s+(\d+) kB/m.exec(status)?.[1];
      const peak = /^VmHWM:\s+(\d+) kB/m.exec(status)?.[1];
      ok(rss && peak, 'Runtime RSS and peak must be available');
      return { rssKiB: Number(rss), peakRssKiB: Number(peak) };
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
  }
  throw new Error('Linux runtime child metrics could not be found');
}

async function measure(
  page: Page,
  electron: ElectronApplication,
  sessions: Session[],
  reads: Read[],
) {
  const pageErrors: string[] = [];
  page.on('pageerror', ({ name }) => pageErrors.push(name));

  async function click(session: Session, expect: 'page' | 'changes' | 'either') {
    const { id, slot, tailMessageId } = session;
    const offset = reads.length;
    const history = `/api/sessions/${id}/transcript`;
    const [response, ms] = await Promise.all([
      page.waitForResponse(
        (response) => {
          if (response.request().method() !== 'GET') return false;
          const path = new URL(response.url()).pathname;
          return (
            (expect !== 'changes' && path === history) ||
            (expect !== 'page' && path === history + '/changes')
          );
        },
        { timeout },
      ),
      clickToTail(page, session),
    ]).catch(async (error: unknown) => {
      console.error(
        JSON.stringify({
          slot,
          expectedRead: expect,
          relatedTraffic: reads.slice(offset),
          targetThreadPresent: await page
            .locator(`#conversation-content [data-session-id="${id}"]`)
            .count(),
          targetMarkerPresent: await page.getByText(session.marker, { exact: true }).count(),
          pageErrors,
        }),
      );
      throw error;
    });
    ok(ms > 0 && ms < timeout);
    equal(response.status(), 200);
    const pageRead = new URL(response.url()).pathname === history;
    let tailPage;
    if (pageRead) {
      const body = await response.body();
      const parsed = transcriptPageSchema.parse(JSON.parse(body.toString()));
      equal(parsed.scope.sessionId, id);
      ok(parsed.nextBefore && parsed.nextAfter === null, 'The tail must be a bounded history page');
      ok(
        parsed.entries.some((entry) => 'messageId' in entry && entry.messageId === tailMessageId),
        'The actual page must contain the target tail message',
      );
      tailPage = { entries: parsed.entries.length, bytes: body.length };
    }
    const ownReads = reads.slice(offset).filter((read) => read.slot === slot);
    if (expect === 'changes') {
      ok(!ownReads.some((read) => read.path === '/transcript'), 'Warm switch reopened the page');
    }
    return { slot, ms, route: pageRead ? 'page' : 'changes', tailPage };
  }

  const cdp = await page.context().newCDPSession(page);
  const started = performance.now();
  const browserPid = electron.process().pid;
  ok(browserPid);
  const memory = [];
  const sampleMemory = async (phase: string) => ({
    phase,
    elapsedMs: performance.now() - started,
    heapBytes: await cdp.send('Runtime.getHeapUsage'),
    dom: await cdp.send('Memory.getDOMCounters'),
    electronKiB: await electron.evaluate(({ app }) =>
      app.getAppMetrics().map(({ type, memory }) => ({ type, memory })),
    ),
    runtimeKiB: await readRuntimeMemory(browserPid),
  });

  try {
    deepStrictEqual(
      reads,
      [],
      'No target session history should be requested before the first click',
    );
    memory.push(await sampleMemory('before-cold'));
    const cold = [];
    for (const session of sessions) {
      ok(!reads.some(({ slot, path }) => slot === session.slot && path === '/transcript'));
      cold.push(await click(session, 'page'));
    }
    console.error('10 independent cold opens verified');
    memory.push(await sampleMemory('after-cold'));

    const switchDuration: Awaited<ReturnType<typeof click>>[] = [];
    const warmPriming = [];
    for (let index = 0; index < sessions.length; index += 2) {
      const left = sessions[index];
      const right = sessions[index + 1];
      ok(left && right);
      warmPriming.push(await click(left, 'either'), await click(right, 'either'));
      for (let count = 0; count < 10; count++) {
        switchDuration.push(await click(left, 'changes'), await click(right, 'changes'));
      }
      memory.push(await sampleMemory(`after-warm-${switchDuration.length}`));
    }
    equal(switchDuration.length, 100);
    for (const { slot } of sessions) {
      equal(switchDuration.filter((sample) => sample.slot === slot).length, 10);
    }
    console.error('100 cached switches verified');

    const pressureStart = performance.now();
    // Visiting ten histories in this order exceeds the six-slot inactive cache.
    const pressureFill = [];
    for (const session of sessions) pressureFill.push(await click(session, 'either'));
    const pressureReopen = [];
    for (const session of sessions) pressureReopen.push(await click(session, 'page'));
    const pressureDurationMs = performance.now() - pressureStart;
    ok(pressureDurationMs < 60_000, 'Access pressure check outlasted the inactive expiry timer');
    memory.push(await sampleMemory('after-access-pressure'));
    await delay(idleMs);
    memory.push(await sampleMemory('after-natural-idle'));
    console.error('All 10 histories reopened through bounded pages after access pressure');

    const fullSnapshotRequests = reads.filter(({ method, path }) => method === 'GET' && !path);
    equal(fullSnapshotRequests.length, 0, 'Opening history must not request a full snapshot');
    deepStrictEqual(pageErrors, [], 'Electron renderer errors');
    return {
      viewport,
      singleViewport: true,
      memory,
      idleMs,
      pressureDurationMs,
      fullSnapshotRequests: fullSnapshotRequests.length,
      pageErrors,
      traffic: reads,
      timingMs: {
        cold: percentiles(cold.map(({ ms }) => ms)),
        warmSwitch: percentiles(switchDuration.map(({ ms }) => ms)),
        pressureReopen: percentiles(pressureReopen.map(({ ms }) => ms)),
      },
      samples: { cold, warmPriming, switchDuration, pressureFill, pressureReopen },
    };
  } finally {
    await cdp.detach();
  }
}

const fixture = makeTenHistoryFixture();
let launchStarted = 0;
const desktop = await startElectronRuntime(async (paths) => {
  await fixture.seed(paths);
  launchStarted = performance.now();
});
try {
  const { electronApp, initialPage, mockGateway, dataDir } = desktop;
  ok(electronApp && initialPage);
  const reads = observeReads(initialPage, fixture.sessions);
  await initialPage.setViewportSize(viewport);
  await historyRow(initialPage, fixture.emptyId).click({ timeout });
  await initialPage
    .locator(`#conversation-content [data-session-id="${fixture.emptyId}"]`)
    .waitFor({ state: 'visible', timeout });
  const launchToEmptyConversationMs = performance.now() - launchStarted;
  if (!(await historyRow(initialPage, fixture.sessions[0]?.id ?? '').count())) {
    await initialPage.locator('.sidebar-see-all').click({ timeout });
  }
  for (const { id } of fixture.sessions) {
    await historyRow(initialPage, id).waitFor({ state: 'visible', timeout });
  }
  const prefetchedHistory = await initialPage.evaluate(
    (ids) => {
      const paths = new Set(
        ids.flatMap((id) => [`/api/sessions/${id}`, `/api/sessions/${id}/transcript`]),
      );
      return performance
        .getEntriesByType('resource')
        .filter(({ name }) => paths.has(new URL(name).pathname)).length;
    },
    fixture.sessions.map(({ id }) => id),
  );
  equal(prefetchedHistory, 0, 'Navigation must not have previously fetched any target history');
  const result = await measure(initialPage, electronApp, fixture.sessions, reads);
  const database = await fixture.audit(dataDir);
  const gatewayWrites = mockGateway.requests.filter(
    ({ method }) => method !== 'GET' && method !== 'HEAD',
  );
  equal(gatewayWrites.length, 0, 'Opening fixture history must not invoke a model');
  const versions = await electronApp.evaluate(() => ({
    electron: process.versions.electron,
    chromium: process.versions.chrome,
  }));
  console.log(
    JSON.stringify(
      {
        seed: SESSION_FIXTURE_SEED,
        environment: {
          ...versions,
          node: process.versions.node,
          platform: process.platform,
          arch: process.arch,
          availableParallelism: availableParallelism(),
        },
        launchToEmptyConversationMs,
        database,
        gatewayWrites: gatewayWrites.length,
        ...result,
      },
      null,
      2,
    ),
  );
} finally {
  await desktop.close();
}
