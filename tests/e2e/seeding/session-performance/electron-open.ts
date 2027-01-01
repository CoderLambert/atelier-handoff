/**
 * @file 采集隔离 Electron 从空会话首次切入 SQLite 长历史的耗时。
 * @implementation 启动前播种项目和会话，观察实际历史请求及尾部正文，并记录冷打开、切换时首次布局、进入视口和稳定可编辑的分段耗时、滚动和单轮历史前插。可选十路流式回放，或采集各阶段与静置期间的内存指标。
 * @updated 2027-01-02T01:03:00+08:00
 */
import { equal, ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { percentiles } from '#e2e/session-performance/browser-probe.js';
import { createSessionFixture, SESSION_FIXTURE_SEED } from '#e2e/session-performance/fixture.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { collectAppMetrics, createMemoryObserver } from './memory-observer.js';
import { seedStressProject } from './stream-pressure.js';
import { prepareStream } from './stream-window.js';
import { persistFixture } from './storage-fixture.js';

const timeout = 90_000;
const viewport = { width: 1366, height: 768 };
const tailMarker = 'SP01 transcript ready';

function legacyWriter(directory: string) {
  const db = openWorkbenchDatabase(join(directory, 'atelier.sqlite'));
  db.configurePragmas();
  for (const m of db.migrations) if (m.version <= 40) db.writeTransaction(m.apply);
  return {
    legacyDb: db.db,
    repos: db.repos,
    transaction: db.writeTransaction,
    put: db.repos.documents.put,
    projectSessionRefs: db.repos.projectSessionRefs,
    close: () => db.db.close(),
    assertForeignKeyIntegrity: db.assertForeignKeyIntegrity,
  };
}
async function main() {
  const { values } = parseArgs({
    options: {
      transcript: { type: 'boolean', default: true },
      legacy: { type: 'boolean' },
      single: { type: 'boolean' },
      cold: { type: 'string', default: '1' },
      scroll: { type: 'boolean' },
      stream: { type: 'boolean' },
      stress: { type: 'boolean' },
      memory: { type: 'boolean' },
      'observe-memory': { type: 'string' },
      switches: { type: 'string', default: '0' },
      profile: { type: 'string', default: 'tiny' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(
      'node --import tsx tests/e2e/seeding/session-performance/electron-open.ts ' +
        '[--profile tiny|legacy|large] [--single] [--switches 100] [--cold 20] [--scroll] [--memory | --observe-memory <seconds> | --stream [--stress]] [--legacy (old builds)]',
    );
    return;
  }
  const idleSeconds = z.coerce
    .number()
    .int()
    .min(1)
    .max(1800)
    .optional()
    .parse(values['observe-memory']);
  ok(
    idleSeconds === undefined || (!values.memory && !values.stream),
    '--observe-memory requires an independent run',
  );
  ok(
    !values.stress || (values.stream && !values.memory),
    '--stress requires --stream without --memory',
  );
  if (values.legacy) values.transcript = false;
  const switches = z.coerce.number().int().min(0).max(500).parse(values.switches);
  const profile = z.enum(['tiny', 'legacy', 'large']).parse(values.profile);
  const projectId = randomUUID();
  const sessionId = randomUUID();
  const emptySessionId = randomUUID();
  const fixture = createSessionFixture(profile, 0, {
    projectId,
    sessionId,
    singleTurn: values.single,
  });
  let counts: Awaited<ReturnType<typeof persistFixture>> | undefined;
  const runtime = await startElectronRuntime(async ({ dataDir, tmpRoot }) => {
    const path = join(tmpRoot, 'project');
    await mkdir(path);
    if (values.stress) await seedStressProject(path);
    const store = values.transcript ? legacyWriter(dataDir) : new Store(dataDir);
    try {
      const { session } = fixture;
      store.put('projects', {
        id: projectId,
        name: 'SP01 performance fixture',
        path,
        branch: '',
        available: true,
        createdAt: session.createdAt,
      });
      counts = await persistFixture(store, fixture, new AbortController().signal);
      store.projectSessionRefs.attach(projectId, sessionId, session.createdAt);
      const emptyCreatedAt = new Date(Date.parse(session.updatedAt) + 1000).toISOString();
      store.put('sessions', {
        ...session,
        id: emptySessionId,
        title: 'SP01 empty session',
        createdAt: emptyCreatedAt,
        updatedAt: emptyCreatedAt,
      });
      store.projectSessionRefs.attach(projectId, emptySessionId, emptyCreatedAt);
      store.assertForeignKeyIntegrity();
    } finally {
      store.close();
    }
  });

  let stream: Awaited<ReturnType<typeof prepareStream>> | undefined;
  let memoryObserver: Awaited<ReturnType<typeof createMemoryObserver>> | undefined;
  try {
    const { electronApp, initialPage: page } = runtime;
    ok(electronApp && page && counts);
    await page.setViewportSize(viewport);
    if (values.stream) {
      ok(
        values.transcript &&
          switches % 2 === 0 &&
          !values.single &&
          !values.scroll &&
          values.cold === '1',
      );
      stream = await prepareStream(page, runtime.origin, profile, fixture.session, values.stress);
    }
    const emptyRow = page.locator(`[data-session-node="${emptySessionId}"] .history-item`);
    const targetRow = page.locator(`[data-session-node="${sessionId}"] .history-item`);
    const emptyThread = page.locator(`#conversation-content [data-session-id="${emptySessionId}"]`);
    const tail = page
      .locator(`#conversation-content [data-session-id="${sessionId}"]`)
      .locator(`[data-message-id="${fixture.tailMessageId}"]`)
      .getByText(tailMarker, { exact: true });
    await emptyRow.click({ timeout });
    await emptyThread.waitFor({ state: 'visible', timeout });
    await targetRow.waitFor({ state: 'visible', timeout });
    equal(await tail.count(), 0, 'Target history must be closed before the measured click');
    const legacyPath = `/api/sessions/${sessionId}`;
    const endpoint = legacyPath + (values.transcript ? '/transcript' : '');
    const traffic: string[] = [];
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (path === legacyPath && req.method() !== 'GET') traffic.push(req.method());
      else if (path.startsWith(legacyPath)) traffic.push(path.slice(legacyPath.length));
    });
    page.on('pageerror', (error) => console.error(error.message));
    const before = await collectAppMetrics(electronApp);
    if (idleSeconds !== undefined) {
      memoryObserver = await createMemoryObserver(electronApp, page);
      await memoryObserver.sample('empty');
    }
    const fetchedBeforeClick = await page.evaluate((pathname) => {
      return performance
        .getEntriesByType('resource')
        .some((entry) => new URL(entry.name).pathname === pathname);
    }, endpoint);
    equal(fetchedBeforeClick, false, 'Target history must be cold before the measured click');
    const start = performance.now();
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.request().method() === 'GET' && new URL(candidate.url()).pathname === endpoint,
        { timeout },
      ),
      targetRow.click({ timeout }),
    ]);
    equal(response.status(), 200, 'The genuine session history request must succeed');
    try {
      await tail.waitFor({ state: 'visible', timeout: values.transcript ? 7000 : timeout });
    } catch (error) {
      console.error(traffic.slice(0, 15), (await page.locator('body').innerText()).slice(-550));
      throw error;
    }
    if (values.transcript) equal(traffic.includes(''), false);
    const clickToTailMs = performance.now() - start;
    await memoryObserver?.sample('cold-open', 1);
    const ui = await page.evaluate(() => ({
      elementCount: document.querySelectorAll('*').length,
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    const finishStream = await stream?.measure(await response.json());
    const coldTimes = [clickToTailMs];
    const rounds = z.coerce.number().int().min(1).max(50).parse(values.cold);
    for (let round = 1; round < rounds; round++) {
      await emptyRow.click({ timeout: 5000 });
      await emptyThread.waitFor({ state: 'visible', timeout: 5000 });
      const index = traffic.length;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await emptyThread.waitFor({ state: 'visible', timeout: 8000 });
      await targetRow.waitFor({ state: 'visible', timeout: 5000 });
      equal(traffic.slice(index).includes('/transcript'), false);
      await memoryObserver?.sample('reload-empty', round);
      const begin = performance.now();
      await targetRow.click({ timeout: 5000 });
      await tail.waitFor({ state: 'visible', timeout: 5000 });
      ok(traffic.slice(index).includes('/transcript'));
      coldTimes.push(performance.now() - begin);
      await memoryObserver?.sample('cold-open', round + 1);
    }
    const switchTimes: number[] = [];
    const switchStages: { to: string; layoutMs: number; readyMs: number; stableMs: number }[] = [];
    if (switches) {
      for (let i = 0; i < switches; i++) {
        const row = i % 2 === 0 ? emptyRow : targetRow;
        const marker =
          i % 2 === 0
            ? `#conversation-content [data-session-id="${emptySessionId}"]`
            : `#conversation-content [data-session-id="${sessionId}"] [data-message-id="${fixture.tailMessageId}"]`;
        // Keep both endpoints inside the renderer, excluding locator retry and transport latency.
        const timing = await row.evaluate(
          async (el, { selector, streamed }) => {
            const start = performance.now();
            let readyFrames = 0;
            let layoutMs: number | undefined;
            let readyMs = 0;
            (el as HTMLElement).click();
            while (performance.now() - start < 5000) {
              await new Promise<void>((resolve) => {
                requestAnimationFrame(() => resolve());
              });
              const target = document.querySelector(selector);
              if (!streamed) {
                if (target?.getClientRects().length) return performance.now() - start;
                continue;
              }
              const viewport = document.getElementById('conversation-content');
              const editor = document.getElementById('prompt-input');
              const bounds = target?.getBoundingClientRect();
              const clip = viewport?.getBoundingClientRect();
              const ready =
                bounds &&
                clip &&
                bounds.width > 0 &&
                bounds.height > 0 &&
                bounds.top < Math.min(clip.bottom, window.innerHeight) &&
                bounds.bottom > Math.max(clip.top, 0) &&
                bounds.left < Math.min(clip.right, window.innerWidth) &&
                bounds.right > Math.max(clip.left, 0) &&
                editor?.isContentEditable &&
                editor.getAttribute('aria-disabled') !== 'true';
              if (bounds?.width && bounds.height) layoutMs ??= performance.now() - start;
              if (ready && readyFrames === 0) readyMs = performance.now() - start;
              readyFrames = ready ? readyFrames + 1 : 0;
              // Confirm two further animation frames after the first ready frame.
              if (readyFrames === 3 && layoutMs !== undefined)
                return { layoutMs, readyMs, stableMs: performance.now() - start };
            }
            throw new Error('Switch did not show the target');
          },
          { selector: marker, streamed: Boolean(values.stream) },
        );
        if (typeof timing !== 'number')
          switchStages.push({ to: i % 2 === 0 ? 'empty' : 'history', ...timing });
        switchTimes.push(typeof timing === 'number' ? timing : timing.stableMs);
        if ((i + 1) % 10 === 0 || i + 1 === switches) {
          await memoryObserver?.sample('switch', i + 1);
        }
      }
      if (values.transcript) equal(traffic.includes(''), false);
    }
    const streamResult = await finishStream?.();
    const coldLatency = percentiles(coldTimes);
    const switchLatency = percentiles(switchTimes);
    let motion;
    if (values.scroll) {
      if (switches % 2) await targetRow.click();
      await tail.waitFor({ state: 'visible', timeout: 5000 });
      await page.setViewportSize({ width: 1280, height: 720 });
      if (values.single) {
        const viewport = page.locator('#conversation-content[data-transcript-viewport]');
        await viewport.hover({ timeout: 5000 });
        for (let i = 0; i < 4; i++) {
          const loaded = page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === endpoint &&
              response.request().method() === 'GET',
            { timeout: 5000 },
          );
          await page.mouse.wheel(0, -1600);
          await loaded;
          await viewport.evaluate(async (el) => {
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            });
            el.scrollTop = 0;
          });
        }
        await viewport.evaluate((el) => {
          el.scrollTop = el.scrollHeight / 2;
        });
      }
      motion = await page.locator('#conversation-content[data-transcript-viewport]').evaluate(
        async (el) => {
          const frames: number[] = [];
          let maxElements = 0;
          let previous = 0;
          const start = el.scrollTop;
          for (let i = 0; i <= 120; i++) {
            const time = await new Promise<number>((resolve) => {
              requestAnimationFrame(resolve);
            });
            if (previous) frames.push(time - previous);
            previous = time;
            el.scrollTop -= 24;
            maxElements = Math.max(maxElements, document.querySelectorAll('*').length);
          }
          frames.sort((a, b) => a - b);
          return {
            height: el.clientHeight,
            start,
            end: el.scrollTop,
            maxElements,
            p95: frames[113],
            max: frames.at(-1),
          };
        },
        undefined,
        { timeout: 8000 },
      );
    }
    if (values.transcript) equal(traffic.includes(''), false);
    if (values.scroll) await memoryObserver?.sample('scroll');
    const after = await collectAppMetrics(electronApp);
    const memoryObservation =
      idleSeconds === undefined ? undefined : await memoryObserver?.observeIdle(idleSeconds);
    let heap;
    if (values.memory) {
      const cdp = await page.context().newCDPSession(page);
      const measure = async () => ({
        dom: await cdp.send('Memory.getDOMCounters'),
        heap: await cdp.send('Runtime.getHeapUsage'),
        processes: (await collectAppMetrics(electronApp)).processes,
      });
      try {
        const high = await measure();
        await cdp.send('HeapProfiler.collectGarbage');
        const retained = await measure();
        await cdp.send('Memory.simulatePressureNotification', { level: 'critical' });
        await cdp.send('HeapProfiler.collectGarbage');
        heap = { high, retained, pressure: await measure() };
      } finally {
        await cdp.detach();
      }
    }
    const gateway = runtime.mockGateway.requests;
    const gatewayWriteRequests = gateway.filter(
      ({ method }) => method !== 'GET' && method !== 'HEAD',
    );
    equal(gatewayWriteRequests.length, 0, 'Opening fixture history must not invoke a model');
    console.log(
      JSON.stringify(
        {
          profile,
          streamResult,
          heap,
          memoryObservation,
          singleTurn: values.single,
          traffic,
          switchTimes,
          switchStages: values.stream ? switchStages : undefined,
          coldTimes,
          coldLatency,
          coldP95: coldLatency.p95,
          motion,
          switchLatency,
          switchReadyCondition: values.stream ? 'viewport-editor-two-frames' : 'layout-box',
          switchP95: switchLatency.p95,
          seed: SESSION_FIXTURE_SEED,
          schemaVersion: LATEST_SCHEMA_VERSION,
          versions: after.versions,
          syntheticRecordCounts: counts,
          emptySessionVerified: true,
          targetFetchedBeforeClick: fetchedBeforeClick,
          snapshotStatus: response.status(),
          mockGatewayReads: gateway.length,
          mockGatewayWrites: gatewayWriteRequests.length,
          visibleMarker: tailMarker,
          clickToTailMs,
          ui,
          appMetrics: { before: before.processes, after: after.processes },
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      await memoryObserver?.close();
      await stream?.close();
    } finally {
      await runtime.close();
    }
  }
}

await main();
