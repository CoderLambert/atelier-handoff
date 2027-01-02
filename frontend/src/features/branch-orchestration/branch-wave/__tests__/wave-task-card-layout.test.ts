/**
 * @file 验证并行分支任务卡片的路径折叠截断与任务内容单行摘要提取逻辑。
 * @implementation 覆盖默认最多展示 3 条独占路径、展开全量路径、跳过空行与 Markdown 标题符号提取任务内容首行预览等边界场景。
 * @updated 2027-01-02T12:40:00+08:00
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DEFAULT_VISIBLE_EXCLUSIVE_PATHS,
  extractTaskPromptPreview,
  sliceVisiblePaths,
} from '../task-card-helpers';

describe('task-card-helpers', () => {
  test('sliceVisiblePaths caps collapsed paths at DEFAULT_VISIBLE_EXCLUSIVE_PATHS and exposes hidden count', () => {
    const paths = [
      'tests/agent/**',
      'tests/advisor-schema.test.ts',
      'tests/advisors.test.ts',
      'tests/agent-profiles.test.ts',
      'tests/agent-runtime.test.ts',
    ];
    const collapsed = sliceVisiblePaths(paths, false);
    assert.equal(collapsed.visible.length, DEFAULT_VISIBLE_EXCLUSIVE_PATHS);
    assert.deepEqual(collapsed.visible, paths.slice(0, 3));
    assert.equal(collapsed.hiddenCount, 2);

    const expanded = sliceVisiblePaths(paths, true);
    assert.deepEqual(expanded.visible, paths);
    assert.equal(expanded.hiddenCount, 0);
  });

  test('sliceVisiblePaths returns zero hiddenCount when path count is within limit', () => {
    const paths = ['tests/a.test.ts', 'tests/b.test.ts'];
    const result = sliceVisiblePaths(paths, false);
    assert.deepEqual(result.visible, paths);
    assert.equal(result.hiddenCount, 0);
  });

  test('extractTaskPromptPreview skips blank lines and strips markdown heading prefix', () => {
    const prompt =
      '\n  \n### 任务 T07：迁移 tests/providers-gateway/ 与 tests/terminal/\n第二行详细说明';
    assert.equal(
      extractTaskPromptPreview(prompt),
      '任务 T07：迁移 tests/providers-gateway/ 与 tests/terminal/',
    );
    assert.equal(extractTaskPromptPreview('   \n\t '), '');
  });
});
