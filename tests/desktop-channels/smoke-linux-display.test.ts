/**
 * @file 验证 Linux 烟测显示后端解析、参数校验与 Wayland 运行时隔离链接。
 * @implementation 使用注入式文件系统探针与临时目录验证 auto/xvfb/wayland 回退顺序、缺包提示、非法路径拒绝及 Electron 参数构造。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { lstat, mkdtemp, readlink, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  parseDisplayRequest,
  prepareWaylandRuntimeLink,
  resolveLinuxSmokeDisplay,
  smokeElectronDisplayArgs,
  smokeElectronDisplayEnv,
  splitOptionValue,
  validateWaylandDisplayName,
} from '../../scripts/linux/smoke-display.mjs';
import { config as parseDriverConfig } from '../../scripts/p1-smoke/contracts.mjs';

test('parseDisplayRequest and splitOptionValue accept valid modes and reject invalid ones', () => {
  assert.equal(parseDisplayRequest('auto'), 'auto');
  assert.equal(parseDisplayRequest('xvfb'), 'xvfb');
  assert.equal(parseDisplayRequest('wayland'), 'wayland');
  assert.throws(() => parseDisplayRequest('x11'), /expected auto, xvfb, or wayland/i);
  assert.equal(splitOptionValue('--display=wayland', '--display'), 'wayland');
  assert.equal(splitOptionValue('--display', '--display'), undefined);
});

test('validateWaylandDisplayName rejects empty or traversal names and accepts valid socket names', () => {
  assert.deepEqual(validateWaylandDisplayName('wayland-1'), {
    socketName: 'wayland-1',
    isAbsolutePath: false,
    rawPath: 'wayland-1',
  });
  assert.deepEqual(validateWaylandDisplayName('/run/user/1000/wayland-0'), {
    socketName: 'wayland-0',
    isAbsolutePath: true,
    rawPath: '/run/user/1000/wayland-0',
  });
  for (const bad of [
    '',
    '   ',
    '..',
    '../wayland-0',
    'foo/bar',
    '/run/user/../wayland-0',
    'a\\b',
  ]) {
    assert.throws(() => validateWaylandDisplayName(bad), /Wayland display is unavailable/i, bad);
  }
});

test('auto prefers Xvfb when both Xvfb and Wayland are available', async () => {
  const result = await resolveLinuxSmokeDisplay({
    requested: 'auto',
    xvfbPath: '/usr/bin/Xvfb',
    env: { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/run/user/1000' },
    deps: {
      realpath: async (path) => path,
      access: async () => {},
      lstat: async () => ({ isSocket: () => true }),
      getuid: () => 1000,
    },
  });
  assert.deepEqual(result, { requested: 'auto', mode: 'xvfb', xvfbPath: '/usr/bin/Xvfb' });
});

test('auto falls back to Wayland when Xvfb is missing, including /run/user/<uid> fallback', async () => {
  const result = await resolveLinuxSmokeDisplay({
    requested: 'auto',
    xvfbPath: '/usr/bin/Xvfb',
    env: { WAYLAND_DISPLAY: 'wayland-1' },
    deps: {
      realpath: async (path) => {
        if (path.endsWith('Xvfb')) throw new Error('ENOENT');
        return path;
      },
      access: async (path) => {
        if (path.endsWith('Xvfb')) throw new Error('ENOENT');
      },
      lstat: async () => ({ isSocket: () => true }),
      getuid: () => 1000,
    },
  });
  assert.deepEqual(result, {
    requested: 'auto',
    mode: 'wayland',
    waylandDisplay: 'wayland-1',
    socketPath: '/run/user/1000/wayland-1',
    runtimeDir: '/run/user/1000',
  });
});

test('strict xvfb mode fails with Arch and Debian install instructions when Xvfb is missing', async () => {
  await assert.rejects(
    resolveLinuxSmokeDisplay({
      requested: 'xvfb',
      xvfbPath: '/usr/bin/Xvfb',
      env: { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/run/user/1000' },
      deps: {
        realpath: async () => {
          throw new Error('ENOENT');
        },
        access: async () => {
          throw new Error('ENOENT');
        },
        lstat: async () => ({ isSocket: () => true }),
        getuid: () => 1000,
      },
    }),
    /xorg-server-xvfb.*apt-get install xvfb/i,
  );
});

test('strict wayland mode rejects missing WAYLAND_DISPLAY or non-socket target', async () => {
  await assert.rejects(
    resolveLinuxSmokeDisplay({
      requested: 'wayland',
      env: {},
      deps: {
        realpath: async (path) => path,
        access: async () => {},
        lstat: async () => ({ isSocket: () => true }),
        getuid: () => 1000,
      },
    }),
    /WAYLAND_DISPLAY is not set/i,
  );
  await assert.rejects(
    resolveLinuxSmokeDisplay({
      requested: 'wayland',
      env: { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/run/user/1000' },
      deps: {
        realpath: async (path) => path,
        access: async () => {},
        lstat: async () => ({ isSocket: () => false }),
        getuid: () => 1000,
      },
    }),
    /not a Unix socket/i,
  );
});

test('Electron display args, env and isolated 0o700 Wayland runtime symlink are constructed cleanly', async (t) => {
  assert.deepEqual(smokeElectronDisplayArgs('xvfb'), []);
  assert.deepEqual(smokeElectronDisplayArgs('xvfb', { explicitX11: true }), [
    '--ozone-platform=x11',
  ]);
  assert.deepEqual(smokeElectronDisplayArgs('wayland'), ['--ozone-platform=wayland']);
  assert.deepEqual(smokeElectronDisplayArgs('wayland', { explicitX11: true }), [
    '--ozone-platform=wayland',
  ]);
  assert.deepEqual(smokeElectronDisplayEnv({ mode: 'xvfb', xDisplay: ':99' }, '/tmp/rt'), {
    DISPLAY: ':99',
    XDG_RUNTIME_DIR: '/tmp/rt',
  });
  assert.deepEqual(
    smokeElectronDisplayEnv({ mode: 'wayland', waylandDisplay: 'wayland-1' }, '/tmp/rt'),
    { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/tmp/rt' },
  );

  const root = await mkdtemp(join(tmpdir(), 'atelier-smoke-display-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtimeDir = join(root, 'xdg-runtime');
  const linked = await prepareWaylandRuntimeLink(
    runtimeDir,
    '/smoke/wayland/wayland-1',
    'wayland-1',
  );
  assert.equal(linked, 'wayland-1');
  assert.equal((await stat(runtimeDir)).mode & 0o777, 0o700);
  const linkPath = join(runtimeDir, 'wayland-1');
  assert.equal((await lstat(linkPath)).isSymbolicLink(), true);
  assert.equal(await readlink(linkPath), '/smoke/wayland/wayland-1');
  // Re-running on reopen replaces the symlink cleanly.
  await prepareWaylandRuntimeLink(runtimeDir, '/smoke/wayland/wayland-1', 'wayland-1');
  assert.equal(await readlink(linkPath), '/smoke/wayland/wayland-1');
});

test('driver config validates both xvfb and wayland display unions', () => {
  const base = {
    app: '/opt/atelier/atelier',
    launcher: null,
    playwright: '/test-driver/index.mjs',
    sourceProbe: '/src/server/main.ts',
    startupMs: 30_000,
    shutdownMs: 10_000,
    rssMiB: null,
  };
  assert.deepEqual(
    parseDriverConfig({ ...base, display: { mode: 'xvfb', xvfb: '/opt/smoke-Xvfb' } }).display,
    { mode: 'xvfb', xvfb: '/opt/smoke-Xvfb' },
  );
  assert.deepEqual(
    parseDriverConfig({
      ...base,
      display: {
        mode: 'wayland',
        socketPath: '/smoke/wayland/wayland-1',
        waylandDisplay: 'wayland-1',
      },
    }).display,
    { mode: 'wayland', socketPath: '/smoke/wayland/wayland-1', waylandDisplay: 'wayland-1' },
  );
  assert.throws(
    () => parseDriverConfig({ ...base, display: { mode: 'unknown' } }),
    /Invalid display mode/i,
  );
});
