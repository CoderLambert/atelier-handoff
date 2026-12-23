/**
 * @file 验证跨平台文件管理器定位命令构造（macOS Finder / Windows Explorer / Linux xdg-open）。
 * @implementation 纯函数单元测试，确保文件高亮选中、目录直接打开且零 shell 拼接风险。
 * @updated 2026-12-22T19:48:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFileManagerRevealCommand } from '#server/runtime/plugin-host-services.js';

test('buildFileManagerRevealCommand builds platform-specific file and folder reveal commands', () => {
  assert.deepEqual(buildFileManagerRevealCommand('darwin', '/repo/src/app.ts', false), {
    command: 'open',
    args: ['-R', '/repo/src/app.ts'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('darwin', '/repo/src', true), {
    command: 'open',
    args: ['/repo/src'],
  });

  assert.deepEqual(buildFileManagerRevealCommand('win32', 'C:\\repo\\src\\app.ts', false), {
    command: 'explorer.exe',
    args: ['/select,C:\\repo\\src\\app.ts'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('win32', 'C:\\repo\\src', true), {
    command: 'explorer.exe',
    args: ['C:\\repo\\src'],
  });

  assert.deepEqual(buildFileManagerRevealCommand('linux', '/repo/src/app.ts', false), {
    command: 'xdg-open',
    args: ['/repo/src'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('linux', '/repo/src', true), {
    command: 'xdg-open',
    args: ['/repo/src'],
  });
});
