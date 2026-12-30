/**
 * @file 验证编译期版本、分支与提交信息工具函数的回退与格式化行为。
 * @implementation 覆盖无注入回退、日期格式化容错及含/不含未提交改动的复制文案拼接。
 * @updated 2026-12-09T11:45:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBuildCopyText, formatBuildTime, getBuildInfo } from '../build-info';

test('getBuildInfo returns a safe fallback when compile-time define is absent', () => {
  const info = getBuildInfo();
  assert.equal(info.version, 'dev');
  assert.equal(info.branch, 'unknown');
  assert.equal(info.commit, 'unknown');
  assert.equal(info.committedAt, '');
  assert.equal(info.dirty, false);
  assert.equal(info.builtAt, '');
});

test('formatBuildTime handles valid ISO timestamps and invalid inputs gracefully', () => {
  assert.equal(formatBuildTime('', 'zh-CN'), '');
  assert.equal(formatBuildTime('not-a-date', 'zh-CN'), '');
  const formatted = formatBuildTime('2026-12-09T03:30:00.000Z', 'en-US');
  assert.ok(formatted.length > 0);
});

test('formatBuildCopyText formats clean, dirty, and timestamped build summaries', () => {
  assert.equal(
    formatBuildCopyText({
      version: '0.2.0',
      branch: 'feat/project-tickets-mvp',
      commit: 'c4fc23c',
      committedAt: '',
      dirty: false,
      builtAt: '',
    }),
    'v0.2.0 (feat/project-tickets-mvp @ c4fc23c)',
  );
  assert.equal(
    formatBuildCopyText(
      {
        version: 'v0.2.0',
        branch: 'main',
        commit: 'a1b2c3d',
        committedAt: '2026-12-09T03:20:00.000Z',
        dirty: true,
        builtAt: '2026-12-09T03:30:00.000Z',
      },
      '12/09 11:30',
      '12/09 11:20',
    ),
    'v0.2.0 (main @ a1b2c3d*, 12/09 11:20) · 12/09 11:30',
  );
});
