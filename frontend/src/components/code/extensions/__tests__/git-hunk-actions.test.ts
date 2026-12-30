/**
 * @file 验证统一 Monaco Git Hunk 操作扩展的补丁生成与 CodeLens 放置逻辑。
 * @implementation 覆盖新增、删除、替换、多 Hunk 行变更转统一补丁，以及每个 Hunk 首行仅渲染一行 CodeLens 操作栏的断言。
 * @updated 2026-12-29T20:39:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCodeLensesForHunks, buildHunkDescriptorsFromLineChanges } from '../git-hunk-actions';

describe('buildHunkDescriptorsFromLineChanges', () => {
  it('generates unified patch for pure addition', () => {
    const hunks = buildHunkDescriptorsFromLineChanges('a\nb\n', 'a\ninserted\nb\n', 'file.ts', [
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 2,
      },
    ]);
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0]?.anchorLine, 2);
    assert.equal(hunks[0]?.oldStart, 1);
    assert.equal(hunks[0]?.oldLines, 0);
    assert.equal(hunks[0]?.newStart, 2);
    assert.equal(hunks[0]?.newLines, 1);
    assert.equal(hunks[0]?.patch, '--- a/file.ts\n+++ b/file.ts\n@@ -1,0 +2,1 @@\n+inserted\n');
  });

  it('generates unified patch for pure deletion', () => {
    const hunks = buildHunkDescriptorsFromLineChanges('a\nremoved\nb\n', 'a\nb\n', 'file.ts', [
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 2,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 0,
      },
    ]);
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0]?.anchorLine, 1);
    assert.equal(hunks[0]?.oldStart, 2);
    assert.equal(hunks[0]?.oldLines, 1);
    assert.equal(hunks[0]?.newStart, 1);
    assert.equal(hunks[0]?.newLines, 0);
    assert.equal(hunks[0]?.patch, '--- a/file.ts\n+++ b/file.ts\n@@ -2,1 +1,0 @@\n-removed\n');
  });

  it('generates unified patches for replacement and multiple hunks', () => {
    const original = ['1', '2-old', '3', '4', '5-old', '6'].join('\n') + '\n';
    const modified = ['1', '2-new', '3', '4', '5-new', '6'].join('\n') + '\n';
    const hunks = buildHunkDescriptorsFromLineChanges(original, modified, 'multi.ts', [
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 2,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 2,
      },
      {
        originalStartLineNumber: 5,
        originalEndLineNumber: 5,
        modifiedStartLineNumber: 5,
        modifiedEndLineNumber: 5,
      },
    ]);
    assert.equal(hunks.length, 2);
    assert.equal(hunks[0]?.anchorLine, 2);
    assert.equal(
      hunks[0]?.patch,
      '--- a/multi.ts\n+++ b/multi.ts\n@@ -2,1 +2,1 @@\n-2-old\n+2-new\n',
    );
    assert.equal(hunks[1]?.anchorLine, 5);
    assert.equal(
      hunks[1]?.patch,
      '--- a/multi.ts\n+++ b/multi.ts\n@@ -5,1 +5,1 @@\n-5-old\n+5-new\n',
    );
  });
});

describe('buildCodeLensesForHunks', () => {
  it('places one action bar row per hunk head for unstaged and staged modes', () => {
    const hunks = buildHunkDescriptorsFromLineChanges(
      '1\n2-old\n3\n4-old\n',
      '1\n2-new\n3\n4-new\n',
      'a.ts',
      [
        {
          originalStartLineNumber: 2,
          originalEndLineNumber: 2,
          modifiedStartLineNumber: 2,
          modifiedEndLineNumber: 2,
        },
        {
          originalStartLineNumber: 4,
          originalEndLineNumber: 4,
          modifiedStartLineNumber: 4,
          modifiedEndLineNumber: 4,
        },
      ],
    );

    const unstagedLenses = buildCodeLensesForHunks(hunks, 'unstaged', {
      stageId: 'cmd.stage',
      discardId: 'cmd.discard',
    });
    assert.equal(unstagedLenses.length, 4);
    assert.deepEqual(
      unstagedLenses.map((l) => [l.range.startLineNumber, l.command?.title]),
      [
        [2, 'Stage Hunk'],
        [2, 'Discard Hunk'],
        [4, 'Stage Hunk'],
        [4, 'Discard Hunk'],
      ],
    );

    const stagedLenses = buildCodeLensesForHunks(hunks, 'staged', {
      unstageId: 'cmd.unstage',
      discardId: 'cmd.discard',
    });
    assert.equal(stagedLenses.length, 4);
    assert.deepEqual(
      stagedLenses.map((l) => [l.range.startLineNumber, l.command?.title]),
      [
        [2, 'Unstage Hunk'],
        [2, 'Discard Hunk'],
        [4, 'Unstage Hunk'],
        [4, 'Discard Hunk'],
      ],
    );
  });

  it('emits No newline at end of file sentinel when hunk touches EOF without trailing newline', () => {
    const hunks = buildHunkDescriptorsFromLineChanges(
      'line1\nline2',
      'line1\nline2-edited',
      'a.ts',
      [
        {
          originalStartLineNumber: 2,
          originalEndLineNumber: 2,
          modifiedStartLineNumber: 2,
          modifiedEndLineNumber: 2,
        },
      ],
    );
    assert.equal(hunks.length, 1);
    assert.match(
      hunks[0]!.patch,
      /-line2\n\\ No newline at end of file\n\+line2-edited\n\\ No newline at end of file/,
    );
  });
});
