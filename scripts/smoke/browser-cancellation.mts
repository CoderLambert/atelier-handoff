/**
 * @file 在隔离 Electron 中运行浏览器取消、超时和状态恢复回归。
 * @implementation 临时编译真实控制器和故障夹具，优先用独立 Xvfb、缺失时回退至隔离 Wayland 运行有时限回归，退出时清理测试子进程与临时目录。
 * @updated 2026-11-30T22:15:00+08:00
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  parseDisplayRequest,
  prepareWaylandRuntimeLink,
  resolveLinuxSmokeDisplay,
  smokeElectronDisplayArgs,
  smokeElectronDisplayEnv,
  splitOptionValue,
  type SmokeDisplayRequest,
} from '../linux/smoke-display.mjs';

// Run from the checkout; no installed app, SDK, gateway, or real user data is used:
// node --import tsx scripts/smoke/browser-cancellation.mts [--display auto|xvfb|wayland] [--xvfb /path/to/Xvfb]
// This exercises explicit cancellation, the real 30s input deadline, and a slow HTTP navigation.
const args = process.argv.slice(2);
let requestedDisplay: SmokeDisplayRequest = 'auto';
let xvfbOption = '/usr/bin/Xvfb';
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  assert.ok(arg);
  const inlineDisplay = splitOptionValue(arg, '--display');
  if (inlineDisplay !== undefined) {
    requestedDisplay = parseDisplayRequest(inlineDisplay, '--display');
    continue;
  }
  const inlineXvfb = splitOptionValue(arg, '--xvfb');
  if (inlineXvfb !== undefined) {
    assert.ok(inlineXvfb, 'Missing value for --xvfb');
    xvfbOption = inlineXvfb;
    continue;
  }
  if (arg === '--display') {
    const value = args[++index];
    assert.ok(value && !value.startsWith('--'), 'Missing value for --display');
    requestedDisplay = parseDisplayRequest(value, '--display');
  } else if (arg === '--xvfb') {
    const value = args[++index];
    assert.ok(value && !value.startsWith('--'), 'Missing value for --xvfb');
    xvfbOption = value;
  } else {
    throw new Error(
      `Usage: node --import tsx scripts/smoke/browser-cancellation.mts [--display auto|xvfb|wayland] [--xvfb /path/to/Xvfb] (unexpected: ${arg})`,
    );
  }
}
assert.equal(process.platform, 'linux', 'This standalone smoke requires Linux.');
const source = fileURLToPath(new URL('../../', import.meta.url));
const electronPath = join(source, 'node_modules/electron/dist/electron');
const [displayBackend] = await Promise.all([
  resolveLinuxSmokeDisplay({ requested: requestedDisplay, xvfbPath: xvfbOption }),
  access(electronPath, constants.X_OK),
]);
process.stderr.write(
  `[smoke-browser-cancellation] display=${displayBackend.mode} (requested=${displayBackend.requested})\n`,
);
const root = await mkdtemp(join(tmpdir(), 'atelier-browser-cancel-'));
let xvfb: ChildProcess | undefined;
let electron: ChildProcess | undefined;
let diagnostics = '';

function exited(child: ChildProcess): Promise<{ code: number | null; signal: string | null }> {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
}

async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = exited(child);
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
  try {
    await stopped;
  } finally {
    clearTimeout(timer);
  }
}

try {
  await Promise.all(
    ['profile', 'downloads', 'config', 'cache', 'runtime'].map((name) =>
      mkdir(join(root, name), { mode: 0o700 }),
    ),
  );
  const fixture = join(root, 'fixture.mjs');
  await build({
    absWorkingDir: source,
    entryPoints: ['scripts/browser-cancel-smoke/app.mts'],
    outfile: fixture,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    external: ['electron'],
    logLevel: 'silent',
  });
  const runtimeDir = join(root, 'runtime');
  let displayEnv: Record<string, string>;
  if (displayBackend.mode === 'xvfb') {
    // -displayfd allocates a free display, avoiding an existing user's X server.
    xvfb = spawn(
      displayBackend.xvfbPath,
      [
        '-displayfd',
        '1',
        '-screen',
        '0',
        '1280x800x24',
        '-nolisten',
        'tcp',
        '-ac',
        '-extension',
        'GLX',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const display = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Xvfb readiness exceeded 5s.')), 5000);
      const finish = (error?: Error, value?: string) => {
        clearTimeout(timer);
        if (error) reject(error);
        else if (value) resolve(value);
      };
      let text = '';
      xvfb?.once('error', (error) => finish(error));
      xvfb?.once('exit', (code, signal) =>
        finish(new Error(`Xvfb exited before readiness: ${code}/${signal}`)),
      );
      xvfb?.stdout?.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        const match = /^(\d+)\n/u.exec(text);
        if (match?.[1]) finish(undefined, `:${match[1]}`);
      });
      xvfb?.stderr?.on('data', (chunk: Buffer) => {
        diagnostics = (diagnostics + chunk.toString()).slice(-16_384);
      });
    });
    displayEnv = smokeElectronDisplayEnv({ mode: 'xvfb', xDisplay: display }, runtimeDir);
  } else {
    const waylandDisplay = await prepareWaylandRuntimeLink(
      runtimeDir,
      displayBackend.socketPath,
      displayBackend.waylandDisplay,
    );
    displayEnv = smokeElectronDisplayEnv({ mode: 'wayland', waylandDisplay }, runtimeDir);
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_CACHE_HOME: join(root, 'cache'),
    ...displayEnv,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  if (displayBackend.mode === 'wayland') delete env.DISPLAY;
  else delete env.WAYLAND_DISPLAY;
  electron = spawn(
    electronPath,
    [
      fixture,
      root,
      ...smokeElectronDisplayArgs(displayBackend.mode, { explicitX11: true }),
      '--disable-gpu',
      '--disable-dev-shm-usage',
    ],
    { env, cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  electron.stdout?.on('data', (chunk: Buffer) => process.stdout.write(chunk));
  electron.stderr?.on('data', (chunk: Buffer) => {
    diagnostics = (diagnostics + chunk.toString()).slice(-16_384);
  });
  // Even a regressed controller or fixture must terminate with a useful failure.
  const watchdog = setTimeout(() => electron?.kill('SIGKILL'), 50_000);
  try {
    const result = await exited(electron);
    assert.deepEqual(result, { code: 0, signal: null }, diagnostics);
  } finally {
    clearTimeout(watchdog);
  }
} finally {
  await stop(electron);
  await stop(xvfb);
  await rm(root, { recursive: true, force: true });
}
