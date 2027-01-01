/**
 * @file 验证 server/infra/platform 三端底层原语在 Linux、macOS、Windows 语义下的正确性。
 * @implementation 使用 node:test 覆盖能力探测、路径规范化与大小写比对、进程树参数、IPC 端点、安全文件与 Shell 探测。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildWindowsTaskkillArgs,
  createIpcEndpoint,
  getPlatformCapabilities,
  gitNullDevice,
  isPathInside,
  isValidGitBashPath,
  normalizePath,
  pathsEqual,
  readOnlyOpenFlags,
  readRegularFileNoFollow,
  resolveBashExecutable,
  resolveInteractiveShell,
  sanitizeTerminalEnv,
  spawnDetachedOption,
  toPosixRelative,
} from '#server/infra/platform/index.js';

test('getPlatformCapabilities reflects Linux, macOS, and Windows semantics', () => {
  const linux = getPlatformCapabilities({ platform: 'linux', arch: 'x64' });
  assert.equal(linux.os, 'linux');
  assert.equal(linux.caseSensitiveFs, true);
  assert.equal(linux.ipcTransport, 'unix-socket');
  assert.equal(linux.pathProtection, 'proc-self-fd');
  assert.equal(linux.commandSandboxBackend, 'linux-bwrap');
  assert.equal(linux.supportsTerminal, true);

  const macos = getPlatformCapabilities({ platform: 'darwin', arch: 'arm64' });
  assert.equal(macos.os, 'darwin');
  assert.equal(macos.caseSensitiveFs, false);
  assert.equal(macos.ipcTransport, 'unix-socket');
  assert.equal(macos.pathProtection, 'stat-reverify');
  assert.equal(macos.commandSandboxBackend, 'macos-seatbelt');
  assert.equal(macos.supportsTerminal, true);

  const windows = getPlatformCapabilities({ platform: 'win32', arch: 'x64' });
  assert.equal(windows.os, 'win32');
  assert.equal(windows.isPosix, false);
  assert.equal(windows.supportsProcessGroups, false);
  assert.equal(windows.ipcTransport, 'named-pipe');
  assert.equal(windows.commandSandboxBackend, 'unavailable');
  assert.equal(windows.supportsTerminal, true);
});

test('path primitives handle Windows drive casing, UNC prefixes, and case-insensitive comparisons', () => {
  assert.equal(normalizePath('c:/Users/Dev/repo/', 'win32'), 'C:\\Users\\Dev\\repo');
  assert.equal(normalizePath('\\\\?\\C:\\Users\\Dev\\repo\\', 'win32'), 'C:\\Users\\Dev\\repo');
  assert.equal(pathsEqual('c:/repo/src', 'C:\\Repo\\SRC\\', 'win32'), true);
  assert.equal(isPathInside('C:\\Repo', 'c:/repo/sub/file.ts', 'win32'), true);
  assert.equal(isPathInside('C:\\Repo', 'C:\\Repo2\\file.ts', 'win32'), false);
  assert.equal(toPosixRelative('C:\\Repo', 'c:/repo/a/b.ts', 'win32'), 'a/b.ts');

  assert.equal(pathsEqual('/Users/Dev/Repo', '/users/dev/repo', 'darwin'), true);
  assert.equal(pathsEqual('/home/dev/Repo', '/home/dev/repo', 'linux'), false);
  assert.equal(isPathInside('/home/dev/repo', '/home/dev/repo/a/b.ts', 'linux'), true);
  assert.equal(isPathInside('/home/dev/repo', '/home/dev/repo-other/a.ts', 'linux'), false);
});

test('git null device uses NUL on Windows because Git rejects \\\\.\\nul', () => {
  assert.equal(gitNullDevice, process.platform === 'win32' ? 'NUL' : '/dev/null');
});

test('process primitives build platform-correct spawn options and Windows taskkill args', () => {
  assert.deepEqual(spawnDetachedOption('linux'), { detached: true, windowsHide: true });
  assert.deepEqual(spawnDetachedOption('darwin'), { detached: true, windowsHide: true });
  assert.deepEqual(spawnDetachedOption('win32'), { detached: false, windowsHide: true });

  assert.deepEqual(buildWindowsTaskkillArgs(4242, 'SIGTERM'), ['/PID', '4242', '/T']);
  assert.deepEqual(buildWindowsTaskkillArgs(4242, 'SIGKILL'), ['/PID', '4242', '/T', '/F']);
});

test('ipc primitives enforce macOS 104-byte socket limit and generate Windows named pipes', () => {
  const winEndpoint = createIpcEndpoint(
    'C:\\Users\\Dev\\AppData\\Local\\Atelier',
    'update.sock',
    'win32',
  );
  assert.equal(winEndpoint.kind, 'named-pipe');
  assert.match(winEndpoint.path, /^\\\\\.\\pipe\\atelier-[0-9a-f]{24}$/);

  const sameWinEndpoint = createIpcEndpoint(
    'c:/users/dev/appdata/local/atelier/',
    'update.sock',
    'win32',
  );
  assert.equal(sameWinEndpoint.path, winEndpoint.path);

  const macEndpoint = createIpcEndpoint('/tmp/atelier', 'u.sock', 'darwin');
  assert.equal(macEndpoint.kind, 'unix-socket');
  assert.equal(macEndpoint.path, '/tmp/atelier/u.sock');

  const longDir = `/tmp/${'a'.repeat(98)}`;
  assert.throws(() => createIpcEndpoint(longDir, 'update.sock', 'darwin'), /103-byte limit/);
});

test('shell primitives detect macOS login shell, Windows PowerShell/Git Bash, and merge Windows Path', () => {
  const macShell = resolveInteractiveShell({
    platform: 'darwin',
    loginShell: null,
    env: { SHELL: '/bin/zsh' },
    exists: (p) => p === '/bin/zsh',
  });
  assert.deepEqual(macShell, { shell: '/bin/zsh', args: ['-l'], kind: 'posix' });

  const winShell = resolveInteractiveShell({
    platform: 'win32',
    env: { ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\Windows' },
    exists: (p) => p === 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  });
  assert.deepEqual(winShell, {
    shell: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    args: [],
    kind: 'powershell',
  });

  assert.equal(isValidGitBashPath('C:\\Program Files\\Git\\bin\\bash.exe'), true);
  assert.equal(isValidGitBashPath('C:\\Program Files\\Git\\git-bash.exe'), false);

  const rejectedExplicit = resolveBashExecutable({
    platform: 'win32',
    env: {
      CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\git-bash.exe',
      ProgramFiles: 'C:\\Program Files',
    },
    exists: (p) =>
      p === 'C:\\Program Files\\Git\\git-bash.exe' || p === 'C:\\Program Files\\Git\\bin\\bash.exe',
  });
  assert.equal(rejectedExplicit, 'C:\\Program Files\\Git\\bin\\bash.exe');

  const winEnv = sanitizeTerminalEnv(
    {
      Path: 'C:\\Runtime\\bin;C:\\Windows\\System32',
      PATH: 'C:\\Windows\\System32;C:\\Git\\bin',
      ANTHROPIC_API_KEY: 'secret',
      ATELIER_TOKEN: 'secret',
      USERPROFILE: 'C:\\Users\\Dev',
    },
    { platform: 'win32', runtimeBin: 'C:\\runtime\\bin' },
  );
  assert.equal(winEnv.Path, 'C:\\Windows\\System32;C:\\Git\\bin');
  assert.equal(winEnv.PATH, undefined);
  assert.equal(winEnv.ANTHROPIC_API_KEY, undefined);
  assert.equal(winEnv.ATELIER_TOKEN, undefined);
  assert.equal(winEnv.LANG, undefined);
  assert.equal(winEnv.TERM, 'xterm-256color');
});

test('fs-safe primitives omit O_NONBLOCK on Windows and reject symlinks in readRegularFileNoFollow', async () => {
  const winFlags = readOnlyOpenFlags({ platform: 'win32', noFollow: true, nonBlock: true });
  assert.equal(typeof winFlags, 'number');

  const dir = mkdtempSync(join(tmpdir(), 'atelier-fs-safe-'));
  try {
    const regular = join(dir, 'hello.txt');
    const link = join(dir, 'link.txt');
    writeFileSync(regular, 'hello world', 'utf8');
    symlinkSync(regular, link);

    const buf = await readRegularFileNoFollow(regular, { maxBytes: 64 });
    assert.equal(buf.toString('utf8'), 'hello world');

    await assert.rejects(() => readRegularFileNoFollow(link));
    await assert.rejects(() => readRegularFileNoFollow(regular, { maxBytes: 4 }), {
      code: 'EFBIG',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('detectWindowsGitBash and hostEnvironment enforce Claude Code Git Bash rules', async () => {
  const { detectWindowsGitBash, isValidGitBashExecutable } =
    await import('../../desktop/bootstrap/windows-git-bash.mjs');
  const { hostEnvironment } = await import('#server/infra/agent/native-harness.js');
  const { terminalEnvironment } = await import('#server/modules/terminal/process.js');

  assert.equal(isValidGitBashExecutable('C:\\Program Files\\Git\\bin\\bash.exe'), true);
  assert.equal(isValidGitBashExecutable('C:\\Program Files\\Git\\git-bash.exe'), false);

  const detected = detectWindowsGitBash({
    env: {
      CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\git-bash.exe',
      LocalAppData: 'C:\\Users\\Dev\\AppData\\Local',
    },
    exists: (p) => p === 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
    probeWhereGit: false,
  });
  assert.equal(detected, 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe');

  const winHostEnv = hostEnvironment(
    {
      SystemRoot: 'C:\\Windows',
      COMSPEC: 'C:\\Windows\\System32\\cmd.exe',
      USERPROFILE: 'C:\\Users\\Dev',
      APPDATA: 'C:\\Users\\Dev\\AppData\\Roaming',
      CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe',
    },
    'win32',
  );
  assert.equal(winHostEnv.SystemRoot, 'C:\\Windows');
  assert.equal(winHostEnv.COMSPEC, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(winHostEnv.CLAUDE_CODE_GIT_BASH_PATH, 'C:\\Program Files\\Git\\bin\\bash.exe');

  const winTermEnv = terminalEnvironment(
    {
      Path: 'C:\\App\\bin;C:\\Windows\\System32',
      PATH: 'C:\\Windows\\System32;C:\\Tools',
      ATELIER_TOKEN: 'secret',
    },
    'C:\\app\\bin',
    'win32',
  );
  assert.equal(winTermEnv.Path, 'C:\\Windows\\System32;C:\\Tools');
  assert.equal(winTermEnv.PATH, undefined);
  assert.equal(winTermEnv.LANG, undefined);
  assert.equal(winTermEnv.ATELIER_TOKEN, undefined);
});

test('assertCredentialWithinPlatformLimit enforces Windows 2560-byte UTF-16LE cap', async () => {
  const { WINDOWS_CREDENTIAL_MAX_BYTES, assertCredentialWithinPlatformLimit } =
    await import('../../desktop/host/credential-store.mjs');
  assert.equal(WINDOWS_CREDENTIAL_MAX_BYTES, 2560);
  assert.doesNotThrow(() => assertCredentialWithinPlatformLimit('a'.repeat(1280), 'win32'));
  assert.throws(
    () => assertCredentialWithinPlatformLimit('a'.repeat(1281), 'win32'),
    /2560-byte limit/,
  );
  assert.doesNotThrow(() => assertCredentialWithinPlatformLimit('a'.repeat(4000), 'linux'));
  assert.doesNotThrow(() => assertCredentialWithinPlatformLimit('a'.repeat(4000), 'darwin'));
});
