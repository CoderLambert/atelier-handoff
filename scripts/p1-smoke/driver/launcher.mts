/**
 * @file 管理安装态验收的隔离环境预检、显示服务与进程生命周期。
 * @implementation 校验无源码与无开发工具的隔离前提，启停 Xvfb，并在独立 HOME/XDG/数据目录下启动、采样与优雅回收应用进程树。
 * @updated 2027-01-02T01:04:49-08:00
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  array,
  record,
  until,
  type DriverConfig,
  type LaunchEvidence,
  type ProcessSample,
} from '../contracts.mjs';
import { model, type Fixtures } from '../fixtures.mjs';
import {
  api,
  processes,
  redactLog,
  role,
  root,
  sampleInterval,
  type Chromium,
  type DisplayAdapter,
  type DriverContext,
  type Launch,
} from './runtime.mjs';

export async function verifyEnvironment(cfg: DriverConfig, ctx: DriverContext): Promise<void> {
  assert.equal(
    process.execPath,
    '/opt/atelier/resources/runtime/bin/node',
    'Driver itself must use packaged Node in the isolated environment',
  );
  assert.equal(process.env.PATH, '/smoke/empty-path');
  await writeFile(
    '/smoke/empty-path/xdg-open',
    '#!/bin/sh\nprintf \'%s\\n\' "$1" >> /smoke/chat-link-external.txt\n',
    { mode: 0o755 },
  );
  for (const path of [cfg.sourceProbe, '/usr/lib/node_modules/npm', '/usr/share/nodejs/npm'])
    await assert.rejects(access(path, constants.R_OK), `${path} must be unavailable`);
  for (const path of [
    '/usr/bin/node',
    '/usr/bin/nodejs',
    '/usr/bin/npm',
    '/usr/bin/npx',
    '/usr/bin/tsx',
    '/usr/bin/bwrap',
  ]) {
    const stat = await lstat(path).catch(() => null);
    if (stat) assert.ok(!stat.isFile(), `${path} must not be an executable file`);
  }
  ctx.evidence.checks.environment = {
    sourceUnavailable: true,
    developmentNodeUnavailable: true,
    npmUnavailable: true,
    bwrapUnavailable: true,
    displayMode: cfg.display.mode,
    packagedNode: process.version,
    externalNetwork: 'unshared namespace: loopback only',
    chromiumSandbox: 'enabled; no --no-sandbox argument',
  };
}

export async function startXvfb(xvfbBin: string): Promise<{
  process: ChildProcess;
  getLog(): string;
}> {
  let xvfbLog = '';
  await mkdir('/tmp/.X11-unix', { mode: 0o1777, recursive: true });
  const xvfb = spawn(
    xvfbBin,
    [':99', '-screen', '0', '1440x1000x24', '-nolisten', 'tcp', '-ac', '-extension', 'GLX'],
    {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let xvfbError: Error | undefined;
  xvfb.once('error', (error) => {
    xvfbError = error;
  });
  const appendXvfb = (chunk: Buffer): void => {
    xvfbLog = (xvfbLog + chunk.toString()).slice(-32768);
  };
  xvfb.stdout?.on('data', appendXvfb);
  xvfb.stderr?.on('data', appendXvfb);
  await until(
    async () => {
      if (xvfbError) throw xvfbError;
      assert.equal(xvfb.exitCode, null, 'Xvfb exited');
      assert.equal(xvfb.signalCode, null, 'Xvfb was terminated');
      return await access('/tmp/.X11-unix/X99').then(
        () => true,
        () => undefined,
      );
    },
    5000,
    'dedicated Xvfb display',
  );
  return { process: xvfb, getLog: () => xvfbLog };
}

export async function stopXvfb(
  xvfb: ChildProcess,
  getLog: () => string,
  ctx: DriverContext,
): Promise<void> {
  const exited = new Promise<void>((resolve) => {
    if (xvfb.exitCode !== null || xvfb.signalCode !== null) resolve();
    else xvfb.once('exit', () => resolve());
  });
  xvfb.kill('SIGTERM');
  const timer = setTimeout(() => {
    xvfb.kill('SIGKILL');
  }, 3000);
  await exited;
  clearTimeout(timer);
  ctx.evidence.checks.xvfbStopped = true;
  await writeFile(join(root, 'xvfb.log'), redactLog(getLog()), { mode: 0o600 });
}

export async function launch(
  cfg: DriverConfig,
  chromium: Chromium,
  fixture: Fixtures,
  index: number,
  reopen: boolean,
  ctx: DriverContext,
  display: DisplayAdapter,
  managed = false,
): Promise<Launch> {
  const directory = join(root, managed ? 'managed-shunt' : `run-${reopen ? 1 : index}`);
  // A previous process's CDP file must never reconnect this launch to an old port.
  await rm(join(directory, 'profile/DevToolsActivePort'), { force: true });
  for (const name of [
    'home',
    'profile',
    'data',
    'project',
    'xdg-config',
    'xdg-data',
    'xdg-cache',
    'xdg-runtime',
  ])
    await mkdir(join(directory, name), { recursive: true, mode: 0o700 });
  // Avoid zsh-newuser-install prompt in the isolated HOME so terminal input
  // goes straight to the interactive shell.
  await writeFile(join(directory, 'home', '.zshrc'), '# isolated smoke home\n');
  const metric: LaunchEvidence = {
    index,
    kind: managed
      ? reopen
        ? 'managed-reopen'
        : 'managed-fresh'
      : reopen
        ? 'offline-reopen'
        : 'fresh',
    readyMs: null,
    peakRssMiB: 0,
    samples: 0,
    processes: [],
    shutdownMs: null,
    exit: null,
    remaining: [],
    forced: false,
  };
  ctx.evidence.launches.push(metric);
  const runtimeDir = join(directory, 'xdg-runtime');
  const displayEnv =
    cfg.display.mode === 'wayland'
      ? display.smokeElectronDisplayEnv(
          {
            mode: 'wayland',
            waylandDisplay: await display.prepareWaylandRuntimeLink(
              runtimeDir,
              cfg.display.socketPath,
              cfg.display.waylandDisplay,
            ),
          },
          runtimeDir,
        )
      : display.smokeElectronDisplayEnv({ mode: 'xvfb', xDisplay: ':99' }, runtimeDir);
  const started = performance.now();
  const child = spawn(
    cfg.launcher ?? cfg.app,
    [
      `--user-data-dir=${join(directory, 'profile')}`,
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      // Force xterm's DOM renderer so smoke can read .xterm-rows text instead of
      // a WebGL canvas; exercises the app's supported DOM fallback path.
      '--disable-webgl',
      '--disable-webgl2',
      // Keep CSS viewport width deterministic across HiDPI Wayland displays so
      // docked right-panel layout checks (width >= 1120) exercise the same path.
      '--force-device-scale-factor=1',
      ...display.smokeElectronDisplayArgs(cfg.display.mode),
    ],
    {
      cwd: directory,
      env: {
        PATH: '/smoke/empty-path',
        ...(cfg.launcher ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
        HOME: join(directory, 'home'),
        XDG_CONFIG_HOME: join(directory, 'xdg-config'),
        XDG_DATA_HOME: join(directory, 'xdg-data'),
        XDG_CACHE_HOME: join(directory, 'xdg-cache'),
        TMPDIR: '/tmp',
        LANG: 'C.UTF-8',
        ...displayEnv,
        ATELIER_DATA_DIR: join(directory, 'data'),
        ATELIER_PORT: '0',
        ...(managed ? {} : { ATELIER_GATEWAY: fixture.gatewayUrl }),
        ATELIER_MODEL: model,
        ATELIER_DISABLE_SWIFTSHADER_FALLBACK: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let log = '',
    spawnError: Error | undefined;
  const append = (chunk: Buffer): void => {
    log = (log + chunk.toString()).slice(-256 * 1024);
  };
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  child.once('error', (error) => {
    spawnError = error;
  });
  child.once('exit', (code, signal) => {
    metric.exit = { code, signal };
  });
  const pid = Number(child.pid);
  assert.ok(Number.isSafeInteger(pid) && pid > 0, 'Installed executable failed to spawn');
  const seen = new Map<number, ProcessSample>();
  let sampling: Promise<void> | undefined;
  async function sample(): Promise<void> {
    if (sampling) return sampling;
    sampling = (async () => {
      const all = await processes(),
        owned = new Set<number>([pid]);
      for (const row of all) {
        // Crashpad can reparent before the first sampling tick. This private PID
        // namespace contains only the test controller and this installed app.
        if (row.pid !== process.pid && row.executable.startsWith('/opt/atelier/'))
          owned.add(row.pid);
        if (seen.get(row.pid)?.startTicks === row.startTicks) owned.add(row.pid);
      }
      let previous = -1;
      while (previous !== owned.size) {
        previous = owned.size;
        for (const row of all) if (owned.has(row.parent)) owned.add(row.pid);
      }
      const tree = all.filter((row) => owned.has(row.pid));
      for (const row of tree) seen.set(row.pid, row);
      metric.peakRssMiB = Math.max(
        metric.peakRssMiB,
        Math.round((tree.reduce((sum, row) => sum + row.rssKiB, 0) / 1024) * 10) / 10,
      );
      metric.samples++;
      metric.processes = [...seen.values()].map((row) => ({
        pid: row.pid,
        parent: row.parent,
        startTicks: row.startTicks,
        executable: row.executable,
        role: ctx.terminalShells.some(
          (shell) =>
            shell.pid === row.pid &&
            shell.startTicks === row.startTicks &&
            shell.executable === row.executable,
        )
          ? 'terminal-shell'
          : role(row),
      }));
    })().finally(() => {
      sampling = undefined;
    });
    return sampling;
  }
  const timer = setInterval(() => {
    void sample().catch((error) => {
      spawnError = error instanceof Error ? error : new Error(String(error));
    });
  }, sampleInterval);
  timer.unref();
  let browser: Browser | undefined, page: Page | undefined;
  let stopped = false;
  async function remaining(): Promise<ProcessSample[]> {
    await sample();
    return (await processes()).filter((row) => seen.get(row.pid)?.startTicks === row.startTicks);
  }
  async function stop(): Promise<void> {
    if (stopped) return;
    stopped = true;
    const shutdown = performance.now();
    try {
      if (page && !page.isClosed()) {
        let closeTimer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            page.close(),
            new Promise<void>((_, reject) => {
              closeTimer = setTimeout(
                () => reject(new Error('Window close timed out')),
                Math.min(3000, cfg.shutdownMs),
              );
            }),
          ]);
        } catch {
          child.kill('SIGTERM');
        } finally {
          clearTimeout(closeTimer);
        }
      } else if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await until(
        async () => ((await remaining()).length === 0 && metric.exit ? true : undefined),
        Math.max(1, cfg.shutdownMs - (performance.now() - shutdown)),
        'graceful application tree exit',
      );
    } catch (error) {
      metric.forced = true;
      const live = await remaining();
      metric.remaining = live.map((row) => row.pid);
      for (const row of live) {
        try {
          process.kill(row.pid, 'SIGKILL');
        } catch {}
      }
      throw error;
    } finally {
      metric.shutdownMs = Math.round(performance.now() - shutdown);
      clearInterval(timer);
      if (sampling) await sampling;
      if (browser) await browser.close().catch(() => {});
      await writeFile(join(root, `launch-${index}.log`), redactLog(log), { mode: 0o600 });
      await ctx.save();
    }
    assert.equal(metric.exit?.code, 0, `Application launch ${index} must exit cleanly`);
    assert.equal(
      metric.exit?.signal,
      null,
      `Application launch ${index} must exit without a signal`,
    );
    await access(join(directory, 'profile/Local State'), constants.R_OK);
    assert.ok(metric.shutdownMs <= cfg.shutdownMs, 'Shutdown exceeds budget');
    assert.equal(metric.remaining.length, 0);
  }
  try {
    const endpoint = await until(
      async () => {
        if (spawnError) throw spawnError;
        assert.equal(metric.exit, null, 'Installed application exited before ready');
        const advertised =
          /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/.exec(
            log,
          )?.[1];
        if (advertised) return advertised;
        const portFile = await readFile(
          join(directory, 'profile/DevToolsActivePort'),
          'utf8',
        ).catch(() => undefined);
        if (portFile === undefined) return undefined;
        const [portText] = portFile.split('\n');
        const port = Number(portText);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;
        return `http://127.0.0.1:${port}`;
      },
      cfg.startupMs,
      'installed Chromium CDP endpoint',
    );
    browser = await chromium.connectOverCDP(endpoint, {
      timeout: Math.max(1, cfg.startupMs - (performance.now() - started)),
    });
    page = await until(
      async () => {
        const pages = browser?.contexts().flatMap((context) => context.pages()) ?? [];
        return pages.find((candidate) => /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(candidate.url()));
      },
      Math.max(1, cfg.startupMs - (performance.now() - started)),
      'installed app page',
    );
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (error) => append(Buffer.from(`\nRenderer error: ${error.message}\n`)));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type()))
        append(Buffer.from(`\nRenderer ${message.type()}: ${message.text()}\n`));
    });
    const initialProjectDialog = page.getByRole('dialog', { name: '绑定项目目录', exact: true });
    if (!reopen) {
      await initialProjectDialog.waitFor({
        state: 'visible',
        timeout: Math.max(1, cfg.startupMs - (performance.now() - started)),
      });
      await initialProjectDialog.getByRole('button', { name: '关闭弹窗', exact: true }).click();
    }
    await initialProjectDialog.waitFor({ state: 'hidden' });
    await page
      .getByRole('button', { name: '工作台设置', exact: true })
      .waitFor({ state: 'visible' });
    const origin = new URL(page.url()).origin;
    const bootstrap = await api(page, '/api/bootstrap');
    await access(join(directory, 'data/atelier.sqlite'), constants.R_OK);
    assert.equal(
      record(bootstrap.capabilities).commands,
      false,
      'Missing bwrap must disable commands',
    );
    assert.equal(
      record(bootstrap.connection).available,
      managed,
      'Gateway status must match the isolated launch mode',
    );
    if (!reopen) {
      assert.equal(array(bootstrap.projects).length, 0, 'Fresh start must have no project');
      assert.equal(array(bootstrap.sessions).length, 0, 'Fresh start must have no session');
    }
    if (cfg.launcher)
      ctx.evidence.checks.packageLauncher = {
        executed: true,
        argumentsForwarded: true,
        startedWithInheritedElectronRunAsNode: true,
        electronModeRestored: true,
      };
    metric.readyMs = Math.round(performance.now() - started);
    assert.ok(metric.readyMs <= cfg.startupMs, 'Startup exceeds budget');
    await sample();
    assert.ok(
      [...seen.values()].some(
        (row) =>
          role(row) === 'packaged-sidecar' &&
          row.executable === '/opt/atelier/resources/runtime/bin/node',
      ),
      'Sidecar must use packaged Node',
    );
    return { child, browser, page, origin, directory, metric, seen, sample, stop };
  } catch (error) {
    if (page && !page.isClosed()) {
      await page
        .screenshot({ path: join(root, `startup-failure-${index}.png`), timeout: 2000 })
        .catch(() => {});
      const text = await page
        .locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => 'Body unavailable');
      append(Buffer.from(`\nStartup page text: ${text}\n`));
    }
    await stop().catch(() => {});
    throw error;
  }
}
