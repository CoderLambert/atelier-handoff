/**
 * @file 运行可选的 Atelier 会话性能基线和受控并发场景。
 * @implementation 为完整快照基线显式模拟旧端能力，复用并发编译和 Git 负载，启动隔离宿主、回环回放与 Chromium/Electron，由 CLI 处理 Web 中断并在回收进程后保存证据。
 * @updated 2027-01-01T16:49:00+08:00
 */
import assert from 'node:assert/strict';
import { compileDuringStream, refreshGitPanel } from './pressure.js';
import { createHash } from 'node:crypto';

import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { z } from 'zod';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { REPO_ROOT, resolveChromiumExecutable } from '#e2e/drivers/env.js';
import { startWebRuntime } from '#e2e/drivers/web-runtime.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';
import { HostShellSurface } from '#e2e/surfaces/host-shell.js';
import { emptyDraft } from '#shared/sessions/types.js';
import {
  collectBrowserTiming,
  configureProbe,
  interactionBudgetMs,
  measureActiveScroll,
  measureInput,
  trySlowInteraction,
} from './browser-probe.js';
import { SESSION_FIXTURE_SEED, sessionFixtureSizes } from './fixture.js';
import {
  enterEmptySession,
  measureSwitches,
  openFixture,
  startHeapMonitor,
  verifyLiveUpdates,
} from './measure-session.js';
import { replayCadences, startSessionReplay } from './replay.js';
import { startProcessSampling } from './process-sampling.js';

const optionsSchema = z.object({
  profile: z.enum(['legacy', 'large', 'tiny']).default('legacy'),
  activity: z.enum(['1', '2', '6', '10']).default('1').transform(Number),
  visible: z.enum(['1', '2', '6']).default('1').transform(Number),
  mode: z.enum(['single', 'independent']).default('single'),
  cadence: z.enum(['regular', 'burst']).default('regular'),
  engine: z.enum(['web', 'electron']).default('web'),
  output: z.string().optional(),
  stress: z.boolean().optional(),
  'git-project': z.string().optional(),
  compile: z.boolean().optional(),
});
type Options = z.infer<typeof optionsSchema>;

type PageProgress = {
  stage: string;
  completed: string[];
  samples: Record<string, number>;
};
type RunProgress = {
  interrupted?: boolean;
  cleanupErrors?: string[];
  stage: string;
  views: PageProgress[];
  failure?: { view: number; stage: string };
};

function publicOptions({ output: _output, 'git-project': gitProject, ...options }: Options) {
  return { ...options, 'git-project': Boolean(gitProject) };
}

function publicError(error: unknown, options: Options) {
  let message = error instanceof Error ? error.message : String(error);
  const gitProject = options['git-project'];
  if (gitProject) message = message.replaceAll(gitProject, '[temporary-git-project]');
  return message
    .replaceAll(REPO_ROOT, '[repository]/')
    .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:[port]')
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '[fixture-id]')
    .slice(0, 2_000);
}

async function measureStage<T>(
  progress: RunProgress,
  view: PageProgress,
  stage: string,
  action: (updateCount: (count: number) => void) => Promise<T>,
) {
  view.stage = stage;
  try {
    const value = await action((count) => {
      view.samples[stage] = count;
    });
    view.completed.push(stage);
    return value;
  } catch (error) {
    progress.failure ??= { view: progress.views.indexOf(view) + 1, stage };
    throw error;
  }
}

const sessionResponse = z.object({
  session: z.object({ id: z.string(), projectId: z.string().nullable() }),
});
const projectResponse = z.object({
  project: z.object({
    id: z.string(),
    name: z.string(),
    path: z.string(),
    branch: z.string(),
    available: z.boolean(),
    createdAt: z.string(),
  }),
});

async function safeGitProject(path: string) {
  const root = await realpath(tmpdir());
  const dir = await realpath(path);
  const location = relative(root, dir);
  if (!location || location.startsWith('..') || isAbsolute(location)) {
    throw new Error(
      'The Git refresh scenario requires an isolated repository under the system temp directory.',
    );
  }
  if (!(await stat(join(dir, '.git'))).isDirectory())
    throw new Error('Expected a temporary repository.');
  return dir;
}

async function seedNavigation(page: Page, options: Options) {
  const csrfToken = await readBootstrapCsrfToken(page);
  const project = options['git-project']
    ? projectResponse.parse(
        (
          await pageApiRequest(page, '/api/projects', {
            method: 'POST',
            csrfToken,
            body: { path: await safeGitProject(options['git-project']), requireGit: true },
          })
        ).json,
      ).project
    : null;
  async function create() {
    const response = await pageApiRequest(page, '/api/sessions', {
      method: 'POST',
      csrfToken,
      body: { projectId: project?.id ?? null },
    });
    assert.ok(response.ok, response.text);
    return sessionResponse.parse(response.json).session;
  }
  const empty = await create();
  const sessions = [];
  for (let index = 0; index < Math.max(options.activity, options.visible); index++)
    sessions.push(await create());
  return { empty, sessions, project };
}

async function run(options: Options, progress: RunProgress) {
  const finalizers: Array<() => Promise<void>> = [];
  const pages: Page[] = [];
  const controller = new AbortController();
  const monitors = new Map<Page, ReturnType<typeof startHeapMonitor>>();
  let stopPages: Promise<unknown> | undefined;
  function interrupt() {
    if (controller.signal.aborted) return;
    progress.interrupted = true;
    controller.abort(new Error('Performance run interrupted'));
    // Detach CDP before closing the target. Closing the page cancels pending Playwright waits.
    stopPages = Promise.all(
      pages.map(async (page) => {
        try {
          await monitors.get(page)?.stop();
        } catch (error) {
          (progress.cleanupErrors ??= []).push(publicError(error, options));
        }
        await page.close().catch(() => undefined);
      }),
    );
  }
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    const runtime = await (options.engine === 'electron'
      ? startElectronRuntime()
      : startWebRuntime());
    finalizers.push(() => runtime.close());
    controller.signal.throwIfAborted();
    const replay = await startSessionReplay(runtime.origin, options.profile, options.cadence);
    finalizers.push(() => replay.close());
    const origin = options.engine === 'electron' ? runtime.origin : replay.origin;
    const browserCount = options.mode === 'independent' ? options.visible : 1;

    let browserVersion = '';
    for (let index = 0; index < browserCount; index++) {
      if (runtime.initialPage && runtime.electronApp) {
        browserVersion = await runtime.electronApp.evaluate(() => process.versions.electron);
        pages.push(runtime.initialPage);
        break;
      }
      const executablePath = resolveChromiumExecutable();
      const browser = await chromium.launch({
        ...(executablePath ? { executablePath } : {}),
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
        // Keep Playwright from exiting or closing Chromium before CLI cleanup and reporting.
        handleSIGINT: false,
        handleSIGTERM: false,
      });
      finalizers.push(() => browser.close());
      browserVersion = browser.version();
      pages.push(
        await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' }),
      );
    }
    controller.signal.throwIfAborted();
    const first = pages[0];
    assert.ok(first);
    for (const page of pages) {
      await page.setViewportSize({ width: 1366, height: 768 });
      // Replay serves whole snapshots. Windowed measurements use electron-open --stream.
      await page.addInitScript(configureProbe, true);
      page.setDefaultTimeout(20_000);
      if (options.engine === 'electron') {
        await page.route('**/api/events?**', (route) => {
          const url = new URL(route.request().url());
          return route.continue({ url: replay.origin + url.pathname + url.search });
        });
      }
    }
    await new HostShellSurface(first, origin).openHome();
    const { empty, sessions, project } = await seedNavigation(first, options);
    const fixtures = sessions.map(({ id, projectId }, index) => {
      const stamp = new Date(Date.UTC(2026, 11, 1)).toISOString();
      const tailMessageId = replay.add(
        {
          id,
          projectId,
          title: `SP01 replay ${index + 1}`,
          status: 'active',
          sdkSessionId: null,
          createdAt: stamp,
          updatedAt: stamp,
          draft: emptyDraft(),
        },
        index,
        project,
        index < options.activity,
      );
      return { sessionId: id, tailMessageId, active: index < options.activity };
    });
    if (options.engine === 'electron') {
      const ids = new Set(fixtures.map(({ sessionId }) => sessionId));
      await first.route('**/api/sessions/*', (route) => {
        const url = new URL(route.request().url());
        const id = url.pathname.split('/').at(-1) ?? '';
        return ids.has(id) && route.request().method() === 'GET'
          ? route.continue({ url: replay.origin + url.pathname + url.search })
          : route.continue();
      });
    }

    progress.stage = 'open-and-quiet';
    const pageReports = await Promise.all(
      pages.map(async (page, index) => {
        const fixture = fixtures[index];
        const view = progress.views[index];
        assert.ok(fixture && view);
        await enterEmptySession(page, origin, empty.id);
        const cdp = await page.context().newCDPSession(page);
        const heap = startHeapMonitor(cdp);
        monitors.set(page, heap);
        finalizers.push(async () => {
          await heap.stop();
        });
        await heap.forceGcSample();
        const cold = await measureStage(progress, view, 'cold-open', () =>
          openFixture(page, empty.id, fixture),
        );
        await page.evaluate(
          (id) => window.__atelierSessionPerformance.watch(id),
          fixture.tailMessageId,
        );
        const warm = await measureStage(progress, view, 'warm-open', () =>
          openFixture(page, empty.id, fixture),
        );
        await heap.forceGcSample();
        if (options['git-project'] && index === 0) {
          if ((await page.locator('.session-git-toggle').getAttribute('aria-pressed')) !== 'true')
            await page.locator('.session-git-toggle').click({ timeout: 15_000 });
          await page.locator('.git-board').waitFor({ timeout: 15_000 });
        }
        const quiet = await measureStage(progress, view, 'quiet-input', (count) =>
          measureInput(page, count),
        );
        const quietActiveScroll = await measureStage(progress, view, 'quiet-scroll', (count) =>
          measureActiveScroll(page, cdp, count),
        );
        return { page, fixture, cdp, heap, cold, warm, quiet, quietActiveScroll, view };
      }),
    );
    console.error('Loaded all workspaces and measured quiet interactions.');
    assert.ok(
      replay.subscribers >= pages.length,
      'Expected a real SSE connection per browser page',
    );
    progress.stage = 'streaming';
    replay.publish();
    const compiler = options.compile ? compileDuringStream(finalizers) : undefined;
    const gitAbort = new AbortController();
    finalizers.push(async () => gitAbort.abort());
    const gitRefresh = options['git-project']
      ? refreshGitPanel(first, gitAbort.signal).then(
          (samples) => ({ samples, error: null }),
          (error: unknown) => ({ samples: [], error: publicError(error, options) }),
        )
      : undefined;
    const streamed = await Promise.all(
      pageReports.map(
        async ({ page, fixture, cdp, heap, cold, warm, quiet, quietActiveScroll, view }) => {
          if (fixture.active)
            await measureStage(progress, view, 'stream-ready', () => verifyLiveUpdates(page));
          await heap.forceGcSample();
          const streaming = await measureStage(progress, view, 'streaming-input', (count) =>
            measureInput(page, count),
          );
          const streamingActiveScroll = await measureStage(
            progress,
            view,
            'streaming-scroll',
            (count) => measureActiveScroll(page, cdp, count),
          );
          const duringInteractions = await collectBrowserTiming(page, fixture.sessionId);
          assert.ok(
            !fixture.active ||
              duringInteractions.updates.some(
                ({ tick, at }) =>
                  tick > 0 && at >= streaming.phaseStart && at <= streamingActiveScroll.phaseEnd,
              ),
            'No streamed response reached the transcript during the interaction samples',
          );
          await gitRefresh;
          console.error('Measured streamed interactions. Measuring 100 warm session switches.');
          const switching = await measureStage(progress, view, 'streaming-switches', (count) =>
            measureSwitches(page, empty.id, fixture, () => replay.publishing, count),
          );
          assert.ok(replay.publishing, 'Replay ended before the last switch sample completed');
          await heap.forceGcSample();
          await delay(16_000, undefined, { signal: controller.signal });
          await heap.forceGcSample();
          const browser = await collectBrowserTiming(page, fixture.sessionId);
          return {
            page,
            view,
            heap,
            active: fixture.active,
            cold,
            warm,
            quiet,
            quietActiveScroll,
            streaming,
            streamingActiveScroll,
            switching,
            browser,
          };
        },
      ),
    );
    replay.stop();
    gitAbort.abort();
    progress.stage = 'released-memory';
    const measurements = await Promise.all(
      streamed.map(async ({ page, view, heap, ...results }) => {
        await measureStage(progress, view, 'released-memory', () =>
          heap.measureReleased(page, empty.id),
        );
        const slowOperation = await measureStage(progress, view, 'slow-control', () =>
          trySlowInteraction(page),
        );
        return { ...results, slowOperation, heap: await heap.stop() };
      }),
    );
    const compile = await compiler?.result;
    const git = await gitRefresh;
    const stats = replay.measurements();
    const clientIndex = await readFile(join(REPO_ROOT, 'dist/client/index.html'));
    return {
      options: publicOptions(options),
      environment: {
        arch: arch(),
        platform: platform(),
        kernel: release(),
        cpu: cpus()[0]?.model,
        logicalCpus: cpus().length,
        memoryBytes: totalmem(),
        node: process.versions.node,
        browser: browserVersion,
        rendererIndexSha256: createHash('sha256').update(clientIndex).digest('hex'),
        viewport: [1366, 768],
      },
      fixture: { seed: SESSION_FIXTURE_SEED, ...sessionFixtureSizes[options.profile] },
      requestedVisible: options.visible,
      actualBrowserPages: pages.length,
      simultaneousPanesPerPage: 1,
      workload: 'synthetic-sse-message-delta',
      cadence: replayCadences[options.cadence],
      achievedEventsPerSecond: stats.events / (stats.streamDurationMs / 1_000),
      interactionBudgetMs,
      pages: measurements,
      replay: stats,
      compile: compile ? { ...compile, output: publicError(compile.output, options) } : undefined,
      git,
    };
  } finally {
    await stopPages;
    while (finalizers.length) {
      const cleanup = finalizers.pop();
      try {
        await cleanup?.();
      } catch (error) {
        (progress.cleanupErrors ??= []).push(publicError(error, options));
      }
    }
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      profile: { type: 'string' },
      activity: { type: 'string' },
      visible: { type: 'string' },
      mode: { type: 'string' },
      engine: { type: 'string' },
      cadence: { type: 'string' },
      output: { type: 'string' },
      stress: { type: 'boolean' },
      'git-project': { type: 'string' },
      compile: { type: 'boolean' },
    },
  });
  const options = optionsSchema.parse(values);
  assert.ok(
    options.engine !== 'electron' || options.mode === 'single',
    'Electron supports the actual single window',
  );
  if (
    options.profile === 'large' ||
    options.activity > 1 ||
    options.visible > 1 ||
    options.compile ||
    options['git-project']
  ) {
    assert.ok(options.stress, 'Large, concurrent and compile/Git runs require --stress');
  }
  const progress: RunProgress = {
    stage: 'startup',
    views: Array.from(
      { length: options.mode === 'independent' ? options.visible : 1 },
      (): PageProgress => ({ stage: 'startup', completed: [], samples: {} }),
    ),
  };
  const processSampling = startProcessSampling();
  const runResult = await run(options, progress).then(
    (report) => ({
      ...report,
      status:
        progress.interrupted ||
        progress.cleanupErrors?.length ||
        (report.compile && report.compile.code !== 0) ||
        report.git?.error ||
        report.replay.backpressureDisconnects
          ? 'failed'
          : 'completed',
    }),
    (error: unknown) => {
      return {
        status: 'failed',
        options: publicOptions(options),
        failure: {
          stage: progress.failure?.stage ?? progress.stage,
          reason: progress.interrupted
            ? 'Performance run interrupted'
            : publicError(error, options),
        },
      };
    },
  );
  const report = { ...runResult, progress, processUsage: processSampling.stop() };
  const text = JSON.stringify(report, null, 2) + '\n';
  if (options.output) await writeFile(options.output, text, { flag: 'wx' });
  else process.stdout.write(text);
  if (report.status === 'failed') {
    if ('failure' in report) console.error(report.failure.stage + ': ' + report.failure.reason);
    process.exitCode = 1;
  }
}

await main();
