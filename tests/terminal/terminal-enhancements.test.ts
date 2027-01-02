/**
 * @file 验证终端增强纯函数（POSIX 参数安全转义、nvim 打开命令、SSH 连接命令）的边界与注入防护。
 * @implementation 覆盖普通路径、空格、单引号、行号/列号、远程 server socket、危险控制字符拒绝与 SSH 别名校验。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNvimOpenCommand,
  buildSshConnectCommand,
  quotePosixShellArg,
} from '../../shared/terminal/enhancements.js';

test('quotePosixShellArg wraps and escapes single quotes safely', () => {
  assert.equal(quotePosixShellArg('src/index.ts'), "'src/index.ts'");
  assert.equal(quotePosixShellArg("dir with space/it's.ts"), "'dir with space/it'\\''s.ts'");
  assert.equal(quotePosixShellArg('$(rm -rf /)'), "'$(rm -rf /)'");
});

test('buildNvimOpenCommand builds safe commands with optional line and column', () => {
  assert.equal(buildNvimOpenCommand({ path: 'src/app.ts' }), "nvim -- 'src/app.ts'");
  assert.equal(buildNvimOpenCommand({ path: 'src/app.ts', line: 42 }), "nvim +42 -- 'src/app.ts'");
  assert.equal(
    buildNvimOpenCommand({ path: 'src/app.ts', line: 42, column: 7 }),
    "nvim '+call cursor(42,7)' -- 'src/app.ts'",
  );
  assert.equal(
    buildNvimOpenCommand({ path: "docs/a b'c.md", line: 10 }),
    "nvim +10 -- 'docs/a b'\\''c.md'",
  );
});

test('buildNvimOpenCommand rejects empty paths, newlines, NUL bytes, and invalid line numbers', () => {
  assert.throws(() => buildNvimOpenCommand({ path: '' }));
  assert.throws(() => buildNvimOpenCommand({ path: '   ' }));
  assert.throws(() => buildNvimOpenCommand({ path: 'src/a.ts\nrm -rf /' }));
  assert.throws(() => buildNvimOpenCommand({ path: 'src/a.ts\0bad' }));
  assert.throws(() => buildNvimOpenCommand({ path: 'src/a.ts', line: 0 }));
  assert.throws(() => buildNvimOpenCommand({ path: 'src/a.ts', line: 1.5 }));
  assert.throws(() => buildNvimOpenCommand({ path: 'src/a.ts', line: 1, column: 0 }));
});

test('buildNvimOpenCommand supports optional remote server socket', () => {
  assert.equal(
    buildNvimOpenCommand({
      path: 'src/app.ts',
      line: 12,
      serverSocket: '/tmp/atelier-nvim.sock',
    }),
    "nvim --server '/tmp/atelier-nvim.sock' --remote +12 -- 'src/app.ts'",
  );
  assert.throws(() =>
    buildNvimOpenCommand({
      path: 'src/app.ts',
      serverSocket: '/tmp/bad\nsock',
    }),
  );
});

test('buildSshConnectCommand validates alias and prevents option injection', () => {
  assert.equal(buildSshConnectCommand('prod-web'), "ssh -- 'prod-web'");
  assert.equal(buildSshConnectCommand('user@10.0.0.1'), "ssh -- 'user@10.0.0.1'");
  assert.throws(() => buildSshConnectCommand(''));
  assert.throws(() => buildSshConnectCommand('-oProxyCommand=id'));
  assert.throws(() => buildSshConnectCommand('host;whoami'));
  assert.throws(() => buildSshConnectCommand('host\nwhoami'));
});
