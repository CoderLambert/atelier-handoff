/**
 * @file 验证 macOS Seatbelt SBPL 策略生成、凭据遮蔽优先级与多平台沙盒路由行为。
 * @implementation 覆盖默认拒绝、网络隔离、-D 参数注入、特殊字符转义、末尾 deny 覆盖工作区 allow 及 Windows fail-closed。
 * @updated 2026-12-04T19:50:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCommandSandboxCapabilities,
  getCommandSandboxProvider,
  runSandboxedCommand,
} from '#server/infra/platform/command-sandbox/index.js';
import {
  buildSeatbeltArgs,
  buildSeatbeltProfile,
  escapeSeatbeltLiteral,
} from '#server/infra/platform/command-sandbox/macos-seatbelt.js';

test('buildSeatbeltProfile enforces deny-default, network deny, and trailing sensitive-path denies', () => {
  const result = buildSeatbeltProfile({
    workspaceRoot: '/private/tmp/work dir',
    tempDir: '/private/var/folders/tmp/atelier-sb-1',
    nodeRootDir: '/Applications/Atelier.app/Contents/Resources/node',
    extraReadDirs: ['/opt/homebrew'],
    maskedPaths: [
      {
        relativePath: '.env',
        absolutePath: '/private/tmp/work dir/.env',
        kind: 'file',
      },
      {
        relativePath: '.git',
        absolutePath: '/private/tmp/work dir/.git',
        kind: 'directory',
      },
    ],
  });

  assert.equal(result.params.WORKSPACE, '/private/tmp/work dir');
  assert.equal(result.params.TMPDIR, '/private/var/folders/tmp/atelier-sb-1');
  assert.equal(result.params.NODE_ROOT, '/Applications/Atelier.app/Contents/Resources/node');

  const lines = result.profile.split('\n');
  assert.equal(lines[0], '(version 1)');
  assert.equal(lines[1], '(deny default)');
  assert.ok(lines.includes('(deny network*)'));
  assert.ok(lines.includes('(allow file-read* (subpath "/opt/homebrew"))'));

  const allowWorkspaceIdx = lines.indexOf(
    '(allow file-read* file-write* (subpath (param "WORKSPACE")))',
  );
  const denyEnvIdx = lines.indexOf(
    '(deny file-read* file-write* (literal "/private/tmp/work dir/.env"))',
  );
  const denyGitIdx = lines.indexOf(
    '(deny file-read* file-write* (subpath "/private/tmp/work dir/.git"))',
  );
  assert.ok(allowWorkspaceIdx > 0);
  assert.ok(denyEnvIdx > allowWorkspaceIdx, 'sensitive file deny must come after workspace allow');
  assert.ok(denyGitIdx > allowWorkspaceIdx, 'sensitive dir deny must come after workspace allow');

  const args = buildSeatbeltArgs(result, 'echo ok');
  assert.equal(args[0], '-p');
  assert.ok(args.includes('WORKSPACE=/private/tmp/work dir'));
  assert.deepEqual(args.slice(-3), ['/bin/sh', '-c', 'echo ok']);
});

test('escapeSeatbeltLiteral escapes quotes and backslashes cleanly', () => {
  assert.equal(escapeSeatbeltLiteral('/tmp/a"b\\c'), '/tmp/a\\"b\\\\c');
});

test('buildSeatbeltProfile allows optional unix-socket broker outbound when configured', () => {
  const result = buildSeatbeltProfile({
    workspaceRoot: '/private/tmp/ws',
    tempDir: '/private/tmp/sb',
    nodeRootDir: '/opt/node',
    maskedPaths: [],
    brokerSocketPath: '/private/tmp/broker/http.sock',
  });
  assert.equal(result.params.BROKER_SOCK, '/private/tmp/broker/http.sock');
  assert.ok(
    result.profile.includes(
      '(allow network-outbound (remote unix-socket (path-literal (param "BROKER_SOCK"))))',
    ),
  );
});

test('command-sandbox routes platforms cleanly and keeps Windows fail-closed', async () => {
  assert.equal(getCommandSandboxProvider('linux').backend, 'linux-bwrap');
  assert.equal(getCommandSandboxProvider('darwin').backend, 'macos-seatbelt');
  assert.equal(getCommandSandboxProvider('win32').backend, 'unavailable');

  const winCaps = getCommandSandboxCapabilities('win32');
  assert.equal(winCaps.available, false);
  assert.equal(winCaps.backend, 'unavailable');

  await assert.rejects(
    () =>
      runSandboxedCommand(
        {
          root: 'C:\\repo',
          command: 'echo hi',
          nodeRootDir: 'C:\\node',
          maskedPaths: [],
          timeoutMs: 5000,
          maxOutputBytes: 1024,
          signal: new AbortController().signal,
        },
        'win32',
      ),
    (error: unknown) => {
      return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: string }).code === 'COMMANDS_UNAVAILABLE'
      );
    },
  );
});
