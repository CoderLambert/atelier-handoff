/**
 * @file 采集隔离 Electron 工作台的 CPU、长任务、交互和内存剖析。
 * @implementation 用 DevTools CPU 栈及时间线关联长任务，保留原始可导入 profile 和可比较的正文回放指标。
 * @updated 2027-01-01T16:26:00+08:00
 */
import { equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import type { CDPSession, ElectronApplication, Page } from '@playwright/test';
import { z } from 'zod';
import {
  configureProbe,
  measureActiveScroll,
  measureInput,
  percentiles,
  waitForTwoFrames,
} from '#e2e/session-performance/browser-probe.js';
import {
  configureProfileReplay,
  openProfileHistory,
  startProfileElectron,
  streamTicks,
  tickMs,
} from './profile-fixture.js';

const traceEvent = z.object({
  name: z.string(),
  ph: z.string(),
  ts: z.number(),
  dur: z.number().optional(),
  pid: z.number(),
  tid: z.number(),
});
const mark = 'atelier-sp141-profile';
const codeFinalMarker = 'const sample_119 = { sequence: 119, result: 1119 };';
const silent = () => undefined;

async function startCapture(cdp: CDPSession) {
  const events: z.infer<typeof traceEvent>[] = [];
  cdp.on('Tracing.dataCollected', ({ value }) => {
    for (const entry of value) {
      const event = traceEvent.safeParse(entry);
      if (event.success) events.push(event.data);
    }
  });
  await cdp.send('Tracing.start', {
    categories: 'toplevel,devtools.timeline,blink.user_timing',
    transferMode: 'ReportEvents',
  });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  return async () => {
    const { profile } = await cdp.send('Profiler.stop');
    const done = new Promise<void>((resolve) => {
      cdp.once('Tracing.tracingComplete', () => resolve());
    });
    await cdp.send('Tracing.end');
    await done;
    return { profile, events };
  };
}

function redactSource(url: string) {
  if (!url) return '';
  const localAsset = /^http:\/\/127\.0\.0\.1:\d+(\/assets\/[\w.-]+)$/u.exec(url)?.[1];
  if (localAsset) return localAsset;
  if (url.startsWith('wasm:')) return '[wasm]';
  const name = basename(url.replaceAll('\\', '/').split(/[?#]/u, 1)[0] ?? '');
  return /^[\w.-]+\.(?:cjs|mjs|js)$/u.test(name) ? name : '[source]';
}

function labelFrame(url: string, functionName: string) {
  const bundle = url.split('/assets/').at(1) ?? (url.startsWith('wasm:') ? 'Wasm' : '');
  return [bundle, functionName || '(anonymous)'].filter(Boolean).join(' · ');
}

function attribution(
  { profile, events }: Awaited<ReturnType<Awaited<ReturnType<typeof startCapture>>>>,
  phases: { name: string; start: number; end: number }[],
  markAt: number,
  longTasks: { at: number; ms: number }[],
) {
  const origin = events.find((entry) => entry.name === mark);
  ok(origin, 'Chromium trace must contain the renderer synchronization mark');
  const offset = origin.ts - markAt * 1000;
  const index = new Map(profile.nodes.map((node) => [node.id, node.callFrame]));
  let cursor = profile.startTime;
  const samples = (profile.samples ?? []).map((id, i) => {
    const duration = profile.timeDeltas?.[i] ?? 0;
    cursor += duration;
    const frame = index.get(id);
    return {
      at: cursor,
      duration,
      site: labelFrame(frame?.url ?? '', frame?.functionName ?? ''),
      bundle: frame?.url.split('/assets/').at(1) ?? frame?.functionName ?? '',
    };
  });
  const threadEvents = events.filter(
    (event) => event.pid === origin.pid && event.tid === origin.tid && event.ph === 'X',
  );
  const top = (values: typeof samples, key: 'site' | 'bundle') => {
    const totals = new Map<string, number>();
    for (const sample of values) {
      if (sample.site === '(idle)') continue;
      totals.set(sample[key], (totals.get(sample[key]) ?? 0) + sample.duration / 1000);
    }
    return [...totals]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 15)
      .map(([frame, ms]) => ({ frame, ms }));
  };
  return phases.map(({ name, start, end }) => {
    const from = offset + start * 1000;
    const to = offset + end * 1000;
    const tasks = longTasks.filter(({ at }) => at >= start && at <= end);
    return {
      name,
      cpuTopBundles: top(
        samples.filter(({ at }) => at >= from && at <= to),
        'bundle',
      ),
      cpuTopFrames: top(
        samples.filter(({ at }) => at >= from && at <= to),
        'site',
      ),
      longTasks: tasks.map(({ at, ms }) => {
        const ts = offset + at * 1000;
        const end = ts + ms * 1000;
        return {
          startMs: at,
          durationMs: ms,
          trace: threadEvents
            .filter(
              (event) => event.ts + (event.dur ?? 0) > ts && event.ts < end && (event.dur ?? 0) > 0,
            )
            .sort((left, right) => (right.dur ?? 0) - (left.dur ?? 0))
            .slice(0, 8)
            .map((event) => ({ name: event.name, durationMs: (event.dur ?? 0) / 1000 })),
          cpu: top(
            samples.filter(({ at }) => at >= ts && at <= end),
            'site',
          ),
        };
      }),
    };
  });
}

async function memory(electron: ElectronApplication, cdp: CDPSession) {
  const [app, heap, dom] = await Promise.all([
    electron.evaluate(({ app }) => ({
      versions: { electron: process.versions.electron, chromium: process.versions.chrome },
      processes: app.getAppMetrics().map(({ type, memory }) => ({ type, memory })),
    })),
    cdp.send('Runtime.getHeapUsage'),
    cdp.send('Memory.getDOMCounters'),
  ]);
  return { ...app, heap, dom };
}

async function measureWorkerTransport(page: Page) {
  // Same-origin test worker. The body intentionally contains no highlighting algorithm.
  const path = '/assets/profile-echo-worker-12345678.js';
  await page.route('**' + path, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: `onmessage = ({data}) => {
      const started = performance.now();
      const result = Array.from({ length: data.lines }, (_, line) =>
        Array.from({ length: 12 }, (_, token) => ({ content: "value", color: "#125e96", offset: line * 60 + token * 5 })));
      postMessage({ result, compute: performance.now() - started });
    };`,
    }),
  );
  const values = await page.evaluate(async (path) => {
    const worker = new Worker(path);
    try {
      const output = [];
      for (const lines of [10, 100, 300]) {
        const input = {
          lines,
          code: 'const sample = { sequence: 100, result: 1000 };\n'.repeat(lines),
        };
        const samples = [];
        for (let index = 0; index <= 30; index++) {
          const started = performance.now();
          const response = await new Promise<{ compute: number; result: unknown }>(
            (resolve, reject) => {
              const timer = window.setTimeout(
                () => reject(new Error('Probe worker did not respond')),
                3000,
              );
              worker.onmessage = (event) => {
                window.clearTimeout(timer);
                resolve(event.data);
              };
              worker.onerror = (event) => {
                window.clearTimeout(timer);
                reject(new Error(event.message));
              };
              worker.postMessage(input);
            },
          );
          const total = performance.now() - started;
          if (index) samples.push({ total, overhead: Math.max(0, total - response.compute) });
          if (index === 30)
            output.push({
              lines,
              samples,
              inputBytes: new TextEncoder().encode(JSON.stringify(input)).length,
              resultBytes: new TextEncoder().encode(JSON.stringify(response.result)).length,
            });
        }
      }
      return output;
    } finally {
      worker.terminate();
    }
  }, path);
  return values.map(({ samples, ...row }) => ({
    ...row,
    roundTripMs: percentiles(samples.map(({ total }) => total)),
    schedulingCloneMs: percentiles(samples.map(({ overhead }) => overhead)),
  }));
}

async function main() {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string', default: 'code' },
      out: { type: 'string' },
    },
  });
  const mode = z.enum(['code', 'plain']).parse(values.mode);
  const out = z.string().min(1).parse(values.out);
  const fixture = await startProfileElectron();
  const { runtime, tailMessageId } = fixture;
  const { initialPage: page, electronApp } = runtime;
  ok(page && electronApp);
  const abort = new AbortController();
  try {
    await mkdir(out, { recursive: true });
    await page.addInitScript(configureProbe);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const cdp = await page.context().newCDPSession(page);
    const stopCapture = await startCapture(cdp);
    let coldStart = 0;
    let markAt = 0;
    const history = await openProfileHistory(page, fixture, async () => {
      markAt = await page.evaluate((label) => performance.mark(label).startTime, mark);
      coldStart = markAt;
    });
    const coldEnd = await page.evaluate(() => performance.now());
    const before = await memory(electronApp, cdp);
    const replay = await configureProfileReplay(
      page,
      history.endpoint,
      history.initial,
      tailMessageId,
      mode === 'code',
    );
    const streamStart = await page.evaluate(() => performance.now());
    const publish = replay.publish(abort.signal);
    const workload = (async () => {
      const input = await measureInput(page, silent);
      const scroll = await measureActiveScroll(page, cdp, silent);
      return { input, scroll };
    })();
    const [durationMs, { input, scroll }] = await Promise.all([publish, workload]);
    try {
      await page.waitForFunction(
        ({ id, marker }) =>
          document
            .querySelector(`[data-message-id="${CSS.escape(id)}"]`)
            ?.textContent?.includes(marker),
        { id: tailMessageId, marker: codeFinalMarker },
        { timeout: 5000 },
      );
    } catch (error) {
      const replayState = replay.measurements();
      console.error({
        published: replayState.published,
        lastResponses: replayState.responses.slice(-3),
        tail: (await history.tail.allTextContents()).map((text) => text.slice(-600)),
        errors,
      });
      throw error;
    }
    await waitForTwoFrames(page);
    const rendered = await history.tail.evaluate((element) => ({
      highlighted: element.querySelectorAll('span[style*="--shiki-dark"]').length,
      codeBlocks: element.querySelectorAll('[data-streamdown="code-block"]').length,
    }));
    if (mode === 'code') {
      equal(rendered.codeBlocks, streamTicks / 6);
      ok(rendered.highlighted > 0, 'Code fixture must take the syntax highlighting path');
    } else {
      equal(rendered.codeBlocks, 0);
    }
    const streamEnd = await page.evaluate(() => performance.now());
    ok(scroll.phaseEnd < streamEnd && input.phaseStart >= streamStart);
    const { published, expected, responses, disconnects } = replay.measurements();
    equal(published, expected);
    equal(disconnects, 0);
    equal(responses.at(-1)?.through, history.initial.watermark + expected);
    const captured = await stopCapture();
    const hot = await memory(electronApp, cdp);
    await cdp.send('HeapProfiler.collectGarbage');
    const retained = await memory(electronApp, cdp);
    const timing = await page.evaluate(
      ({ endpoint, coldStart, streamEnd }) => ({
        longTasks: window.__atelierSessionPerformance.longTasks.filter(
          ({ at }) => at >= coldStart && at <= streamEnd,
        ),
        realRequests: performance
          .getEntriesByType('resource')
          .filter(
            (entry): entry is PerformanceResourceTiming =>
              entry instanceof PerformanceResourceTiming &&
              new URL(entry.name).pathname === endpoint,
          )
          .map(({ decodedBodySize, transferSize, startTime, responseStart, responseEnd }) => ({
            decodedBodySize,
            transferSize,
            startTime,
            responseStart,
            responseEnd,
          })),
      }),
      { endpoint: history.endpoint, coldStart, streamEnd },
    );
    const worker = await measureWorkerTransport(page);
    equal(
      runtime.mockGateway.requests.filter(({ method }) => method !== 'GET' && method !== 'HEAD')
        .length,
      0,
    );
    equal(errors.length, 0, errors.join('\n'));
    const report = {
      mode,
      sample: { turns: 5000, tools: 50000, streamTicks, tickMs, durationMs, rendered },
      cold: { clickToTailMs: history.clickToTailMs, ...timing },
      input,
      scroll,
      memory: { before, hot, retained },
      worker,
      replay: {
        requests: responses.length,
        published,
        responseBodyBytes: responses.reduce((sum, row) => sum + row.bodyBytes, 0),
      },
      attribution: attribution(
        captured,
        [
          { name: 'cold', start: coldStart, end: coldEnd },
          { name: 'stream', start: streamStart, end: streamEnd },
          { name: 'input', start: input.phaseStart, end: input.phaseEnd },
          { name: 'scroll', start: scroll.phaseStart, end: scroll.phaseEnd },
        ],
        markAt,
        timing.longTasks,
      ),
    };
    const redacted = {
      ...captured.profile,
      nodes: captured.profile.nodes.map((node) => ({
        ...node,
        callFrame: {
          ...node.callFrame,
          url: redactSource(node.callFrame.url),
        },
      })),
    };
    await writeFile(join(out, 'renderer.cpuprofile.gz'), gzipSync(JSON.stringify(redacted)));
    await writeFile(join(out, 'metrics.json'), JSON.stringify(report, null, 2) + '\n');
  } finally {
    abort.abort();
    await runtime.close();
  }
}

await main();
