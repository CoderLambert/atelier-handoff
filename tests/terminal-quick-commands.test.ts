/**
 * @file 验证终端快捷命令（Quick Commands）的输入校验、默认与自定义合并以及搜索过滤逻辑。
 * @implementation 覆盖多行/空串/超长拒绝、自定义命令优先去重、不区分大小写标签与命令过滤。
 * @updated 2026-12-24T15:52:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_QUICK_COMMANDS,
  filterQuickCommands,
  mergeQuickCommands,
  sanitizeQuickCommand,
  terminalQuickCommandSchema,
} from '../shared/terminal-quick-commands.js';

test('sanitizeQuickCommand accepts single-line commands and rejects unsafe inputs', () => {
  assert.equal(sanitizeQuickCommand('  git status  '), 'git status');
  assert.throws(() => sanitizeQuickCommand(''));
  assert.throws(() => sanitizeQuickCommand('   '));
  assert.throws(() => sanitizeQuickCommand('echo a\necho b'));
  assert.throws(() => sanitizeQuickCommand('echo a\recho b'));
  assert.throws(() => sanitizeQuickCommand('echo a\0b'));
  assert.throws(() => sanitizeQuickCommand('a'.repeat(513)));
});

test('mergeQuickCommands puts custom commands first and deduplicates by id', () => {
  const custom = [
    {
      id: 'builtin:git-status',
      label: 'Status Short',
      command: 'git status -sb',
      scope: 'custom' as const,
    },
    {
      id: 'custom:1',
      label: 'Dev Server',
      command: 'npm run dev',
      scope: 'custom' as const,
    },
  ];
  const merged = mergeQuickCommands(DEFAULT_QUICK_COMMANDS, custom);
  assert.equal(merged[0]?.id, 'builtin:git-status');
  assert.equal(merged[0]?.command, 'git status -sb');
  assert.equal(merged[1]?.id, 'custom:1');
  assert.equal(merged.filter((item) => item.id === 'builtin:git-status').length, 1);
  assert.equal(merged.length, DEFAULT_QUICK_COMMANDS.length + 1);
});

test('filterQuickCommands matches label or command case-insensitively', () => {
  const all = [...DEFAULT_QUICK_COMMANDS];
  assert.equal(filterQuickCommands(all, '').length, all.length);
  assert.deepEqual(
    filterQuickCommands(all, 'LAZY').map((item) => item.id),
    ['builtin:lazygit'],
  );
  assert.deepEqual(
    filterQuickCommands(all, 'oneline').map((item) => item.id),
    ['builtin:git-log'],
  );
  assert.equal(filterQuickCommands(all, 'nonexistent-cmd').length, 0);
});

test('terminalQuickCommandSchema rejects multiline command payloads', () => {
  const parsed = terminalQuickCommandSchema.safeParse({
    id: 'custom:bad',
    label: 'Bad',
    command: 'echo hi\nrm -rf /',
    scope: 'custom',
  });
  assert.equal(parsed.success, false);
});
