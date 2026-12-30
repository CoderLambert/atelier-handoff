/**
 * @file 执行 Linux 安装态验收的薄入口编排器。
 * @implementation 注入显示适配依赖，按阶段驱动隔离环境预检、10 次冷启动、离线重开、PDF 预览、托管网关验证及进程与资源清理。
 * @updated 2026-12-29T21:13:00-06:00
 */
// External acceptance controller, compiled from TS into a temporary test resource.
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  prepareWaylandRuntimeLink,
  smokeElectronDisplayArgs,
  smokeElectronDisplayEnv,
} from '../linux/smoke-display.mjs';
import { array, config, errorText, record, string } from './contracts.mjs';
import { functional, previewPdf, reopen, seedPdf } from './driver/functional.mjs';
import { launch, startXvfb, stopXvfb, verifyEnvironment } from './driver/launcher.mjs';
import {
  api,
  appFetch,
  createDriverContext,
  freshStarts,
  processes,
  redactLog,
  role,
  root,
  sampleInterval,
  type Chromium,
  type DisplayAdapter,
  type Launch,
} from './driver/runtime.mjs';
import { fixtures, type Fixtures } from './fixtures.mjs';
import { allowTerminalShell, installedOrTerminalProcess, runTerminalSmoke } from './terminal.mjs';

const display: DisplayAdapter = {
  prepareWaylandRuntimeLink,
  smokeElectronDisplayArgs,
  smokeElectronDisplayEnv,
};

async function verifyManagedGateway(run: Launch) {
  const { config, managedGateway } = await api(run.page, '/api/config');
  const origin = string(record(config).gateway);
  const catalog = await api(run.page, '/api/models');
  const metadata = record(managedGateway);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
  assert.equal(record(config).managedGateway, true);
  assert.equal(metadata.accountPresent, false);
  assert.equal(metadata.externalGateway, 'http://127.0.0.1:3001');
  assert.equal(catalog.routesAvailable, true);
  assert.ok(array(catalog.models).some((entry) => record(entry).provider === 'chatgpt-plan'));
  assert.equal((await fetch(origin + '/v1/models')).status, 401);
  await run.sample();
  assert.ok(
    run.metric.processes.some((proc) => proc.executable === '/opt/atelier/resources/shunt/shunt'),
  );
  return { config, origin, configPath: string(metadata.configPath) };
}

async function main(): Promise<void> {
  const ctx = createDriverContext();
  const { evidence, terminalShells, save } = ctx;
  let xvfb: ChildProcess | undefined,
    getXvfbLog: (() => string) | undefined,
    fixture: Fixtures | undefined,
    active: Launch | undefined;
  try {
    const path = process.argv[2];
    assert.ok(path, 'Driver config path is required');
    const cfg = config(JSON.parse(await readFile(path, 'utf8')) as unknown);
    await verifyEnvironment(cfg, ctx);
    const loaded = record((await import(pathToFileURL(cfg.playwright).href)) as unknown);
    assert.equal(typeof record(loaded.chromium).connectOverCDP, 'function');
    // Module checked at runtime; the matching real playwright-core declarations
    // define this sole external-controller boundary and all browser calls below.
    const chromium = loaded.chromium as Chromium;
    if (cfg.display.mode === 'xvfb') {
      const started = await startXvfb(cfg.display.xvfb);
      xvfb = started.process;
      getXvfbLog = started.getLog;
    } else {
      await access(cfg.display.socketPath, constants.R_OK | constants.W_OK);
    }
    fixture = await fixtures();
    let ids: Awaited<ReturnType<typeof functional>> | undefined;
    let pdfArtifactId: string | undefined;
    for (let index = 1; index <= freshStarts; index++) {
      evidence.phase = `fresh-start-${index}`;
      await save();
      active = await launch(cfg, chromium, fixture, index, false, ctx, display);
      try {
        if (index === 1) {
          ids = await functional(active, fixture, ctx);
          evidence.phase = 'terminal';
          await save();
          const run = active;
          evidence.checks.terminal = await runTerminalSmoke({
            page: run.page,
            sessionId: ids.sessionId,
            initialCwd: join(run.directory, 'project'),
            screenshotDirectory: root,
            observeShell: async (pid) => {
              await run.sample();
              const sidecar = [...run.seen.values()].find(
                (row) => role(row) === 'packaged-sidecar',
              );
              assert.ok(sidecar, 'Terminal must belong to the observed installed sidecar');
              const shell = allowTerminalShell(pid, sidecar.pid, await processes());
              terminalShells.push(shell);
              await run.sample();
              return shell;
            },
            shellExited: async (shell) =>
              !(await processes()).some(
                (row) => row.pid === shell.pid && row.startTicks === shell.startTicks,
              ),
          });
          await save();
        }
      } catch (error) {
        await active.page
          .screenshot({ path: join(root, 'failure.png'), timeout: 2000 })
          .catch(() => {});
        throw error;
      } finally {
        await active.stop();
        active = undefined;
      }
      if (index === 1 && ids) pdfArtifactId = await seedPdf(join(root, 'run-1'), ids.runId, ctx);
      fixture.evidence.healthMode = 'offline';
    }
    assert.ok(ids);
    assert.ok(pdfArtifactId);
    await fixture.disconnectGateway();
    evidence.phase = 'offline-reopen';
    await save();
    active = await launch(cfg, chromium, fixture, freshStarts + 1, true, ctx, display);
    try {
      await reopen(active, fixture, ids, ctx);
      await previewPdf(active, ids.sessionId, pdfArtifactId, ctx);
    } catch (error) {
      await active.page
        .screenshot({ path: join(root, 'failure.png'), timeout: 2000 })
        .catch(() => {});
      throw error;
    } finally {
      await active.stop();
      active = undefined;
    }
    evidence.phase = 'managed-shunt';
    await save();
    active = await launch(cfg, chromium, fixture, freshStarts + 2, false, ctx, display, true);
    const firstGateway = await verifyManagedGateway(active);
    await active.page.getByRole('button', { name: '工作台设置', exact: true }).click();
    await active.page.waitForURL(/#\/settings\/models$/u);
    const gatewaySettings = active.page.locator('.settings-page');
    await gatewaySettings
      .getByRole('button', { name: '登录 ChatGPT', exact: true })
      .waitFor({ state: 'visible' });
    await gatewaySettings.getByText('尚无账户文件', { exact: false }).waitFor({ state: 'visible' });
    await active.page.screenshot({ path: join(root, 'managed-shunt-settings.png') });
    await active.page.getByRole('button', { name: '更多导航操作', exact: true }).click();
    await active.page.getByRole('menuitem', { name: '工作台后退', exact: true }).click();
    await gatewaySettings.waitFor({ state: 'hidden' });
    const localConfig = await readFile(firstGateway.configPath, 'utf8');
    const marked = localConfig + '\n# installation smoke persistence marker\n';
    await writeFile(firstGateway.configPath, marked);
    const csrf = string((await api(active.page, '/api/bootstrap')).csrfToken);
    const savedModel = 'persistent-gateway-fixture';
    const changed = await appFetch(active.page, '/api/config', {
      method: 'PATCH',
      token: csrf,
      body: { managedGateway: true, gateway: firstGateway.origin, model: savedModel },
    });
    assert.equal(changed.status, 200);
    await active.stop();
    active = await launch(cfg, chromium, fixture, freshStarts + 3, true, ctx, display, true);
    const reopenedGateway = await verifyManagedGateway(active);
    assert.equal(reopenedGateway.configPath, firstGateway.configPath);
    assert.equal(await readFile(reopenedGateway.configPath, 'utf8'), marked);
    assert.equal(record(reopenedGateway.config).model, savedModel);
    await active.stop();
    active = undefined;
    evidence.checks.managedShunt = {
      bundledProcess: true,
      firstStartWithoutAccount: true,
      anonymousInferenceEndpointRejected: true,
      configAndModelPreservedAcrossReopen: true,
      ephemeralLoopbackReadyAfterReopen: true,
      cleanShutdown: true,
    };
    assert.equal(evidence.launches.filter((item) => item.kind === 'fresh').length, freshStarts);
    assert.ok(
      evidence.launches.every(
        (item) =>
          item.readyMs !== null &&
          item.shutdownMs !== null &&
          !item.forced &&
          !item.remaining.length,
      ),
    );
    assert.deepEqual(fixture.evidence.errors, []);
    const allProcesses = evidence.launches.flatMap((item) => item.processes);
    assert.ok(
      allProcesses.every((item) => installedOrTerminalProcess(item, terminalShells)),
      'App processes must use installed binaries or explicitly observed Terminal shells',
    );
    evidence.checks.processOwnership = {
      installedExecutablesOrDeclaredTerminalShells: true,
      terminalShells,
      cleanExitCount: evidence.launches.length,
      remainingProcesses: 0,
    };
    evidence.metrics = {
      freshStarts,
      slowestReadyMs: Math.max(
        ...evidence.launches
          .filter((item) => item.kind === 'fresh')
          .map((item) => item.readyMs ?? 0),
      ),
      peakTreeRssMiB: Math.max(...evidence.launches.map((item) => item.peakRssMiB)),
      slowestShutdownMs: Math.max(...evidence.launches.map((item) => item.shutdownMs ?? 0)),
      rssSamplingIntervalMs: sampleInterval,
      budgets: { startupMs: cfg.startupMs, shutdownMs: cfg.shutdownMs, rssMiB: cfg.rssMiB },
    };
    if (cfg.rssMiB !== null)
      assert.ok(
        evidence.metrics.peakTreeRssMiB <= cfg.rssMiB,
        'Sampled process-tree RSS exceeds budget',
      );
    evidence.phase = 'complete';
    evidence.status = 'passed';
  } catch (error) {
    evidence.error = redactLog(errorText(error));
    process.exitCode = 1;
  } finally {
    if (active)
      await active.stop().catch((error) => {
        evidence.checks.cleanupError = redactLog(errorText(error));
      });
    if (fixture) {
      evidence.checks.fixture = fixture.evidence;
      await fixture.close().catch((error) => {
        evidence.checks.fixtureCleanupError = errorText(error);
        evidence.status = 'failed';
        process.exitCode = 1;
      });
    }
    if (xvfb && getXvfbLog) await stopXvfb(xvfb, getXvfbLog, ctx);
    await save();
    process.stdout.write(
      JSON.stringify({
        status: evidence.status,
        phase: evidence.phase,
        error: evidence.error,
        metrics: evidence.metrics,
      }) + '\n',
    );
  }
}

await main();
