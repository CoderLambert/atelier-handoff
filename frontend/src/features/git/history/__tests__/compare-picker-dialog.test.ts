/**
 * @file 测试分支/标签对比引用选项构建纯函数。
 * @implementation 覆盖当前分支优先、本地与远端分支标签、标签追加及同名引用去重。
 * @updated 2026-12-29T20:52:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { GitBranch, GitTag } from '@shared/git/git-workbench';
import { buildCompareRefOptions } from '../compare-picker-dialog';

const branches: GitBranch[] = [
  { name: 'main', kind: 'local', oid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  { name: 'origin/main', kind: 'remote', oid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  { name: 'feat/demo', kind: 'local', oid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
];

const tags: GitTag[] = [
  {
    name: 'v0.2.0-git-workbench',
    oid: 'cccccccccccccccccccccccccccccccccccccccc',
    targetOid: 'dddddddddddddddddddddddddddddddddddddddd',
    annotated: true,
    message: 'Git workbench milestone',
  },
  {
    name: 'main',
    oid: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    annotated: false,
  },
];

test('buildCompareRefOptions appends tags with tag label and deduplicates branch collisions', () => {
  const options = buildCompareRefOptions(branches, tags, 'feat/demo', {
    remote: '远端',
    tag: '标签',
  });

  assert.deepEqual(options, [
    { value: 'feat/demo', label: 'feat/demo' },
    { value: 'main', label: 'main' },
    { value: 'origin/main', label: 'origin/main (远端)' },
    { value: 'v0.2.0-git-workbench', label: 'v0.2.0-git-workbench (标签)' },
  ]);
});

test('buildCompareRefOptions falls back to HEAD when detached', () => {
  const options = buildCompareRefOptions([], [tags[0]!], null, {
    remote: 'Remote',
    tag: 'Tags',
  });

  assert.deepEqual(options, [
    { value: 'HEAD', label: 'HEAD' },
    { value: 'v0.2.0-git-workbench', label: 'v0.2.0-git-workbench (Tags)' },
  ]);
});
