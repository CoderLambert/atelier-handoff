/**
 * @file 验证 Monaco 整文件 Git Blame Gutter 装饰生成、更新与清理逻辑。
 * @implementation 断言纯函数映射块起始行到装饰描述符，以及 attachMonacoGitBlameGutter 使用 createDecorationsCollection 支持 update 和 dispose。
 * @updated 2026-12-29T21:15:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { GitFileBlameBlock } from '@shared/git/git-workbench';
import { attachMonacoGitBlameGutter, buildBlameGutterDecorations } from '../git-blame-gutter';

const SAMPLE_BLOCKS: GitFileBlameBlock[] = [
  {
    startLine: 1,
    endLine: 3,
    oid: 'a'.repeat(40),
    author: 'Alice',
    authorTimeMs: 1_700_000_000_000,
    summary: 'feat: initial commit',
  },
  {
    startLine: 4,
    endLine: 5,
    oid: '0'.repeat(40),
    author: 'Not Committed Yet',
    authorTimeMs: 0,
    summary: '',
  },
];

describe('buildBlameGutterDecorations', () => {
  it('maps each blame block to a decoration anchored at its startLine with metadata and hover', () => {
    const decorations = buildBlameGutterDecorations(SAMPLE_BLOCKS, (ms) =>
      ms > 0 ? '2d ago' : '',
    );

    assert.equal(decorations.length, 2);

    const first = decorations[0];
    assert.ok(first);
    assert.equal(first.range.startLineNumber, 1);
    assert.equal(first.range.endLineNumber, 1);
    assert.equal(first.options.isWholeLine, false);
    const firstContent = first.options.before?.content ?? '';
    assert.match(firstContent, /Alice/u);
    assert.match(firstContent, /aaaaaaa/u);
    assert.match(firstContent, /2d ago/u);
    assert.ok(
      typeof first.options.hoverMessage === 'object' &&
        first.options.hoverMessage !== null &&
        'value' in first.options.hoverMessage &&
        first.options.hoverMessage.value.includes('feat: initial commit'),
    );

    const second = decorations[1];
    assert.ok(second);
    assert.equal(second.range.startLineNumber, 4);
    assert.equal(second.range.endLineNumber, 4);
    assert.match(second.options.before?.content ?? '', /0000000|uncommitted/iu);
  });
});

describe('attachMonacoGitBlameGutter', () => {
  it('uses createDecorationsCollection, replaces decorations on update, and clears on dispose', () => {
    let createCalls = 0;
    let deltaCalls = 0;
    let clearCalls = 0;
    const setHistory: Monaco.editor.IModelDeltaDecoration[][] = [];

    const mockEditor = {
      createDecorationsCollection(initial?: Monaco.editor.IModelDeltaDecoration[]) {
        createCalls += 1;
        if (initial) setHistory.push(initial);
        return {
          set(next: Monaco.editor.IModelDeltaDecoration[]) {
            setHistory.push(next);
          },
          clear() {
            clearCalls += 1;
          },
          getRange: () => null,
          getRanges: () => [],
          has: () => false,
          length: setHistory.at(-1)?.length ?? 0,
        };
      },
      deltaDecorations() {
        deltaCalls += 1;
        return [];
      },
    } as unknown as Monaco.editor.IStandaloneCodeEditor;

    const handle = attachMonacoGitBlameGutter(mockEditor, SAMPLE_BLOCKS, {
      formatTime: () => '1d ago',
    });

    assert.equal(createCalls, 1);
    assert.equal(deltaCalls, 0);
    assert.equal(setHistory.length, 1);
    assert.equal(setHistory[0]?.length, 2);

    handle.update([SAMPLE_BLOCKS[0]!]);
    assert.equal(createCalls, 1);
    assert.equal(deltaCalls, 0);
    assert.equal(setHistory.length, 2);
    assert.equal(setHistory[1]?.length, 1);
    assert.equal(setHistory[1]?.[0]?.range.startLineNumber, 1);

    handle.dispose();
    assert.equal(clearCalls, 1);

    // Calling update after dispose should be a no-op
    handle.update(SAMPLE_BLOCKS);
    assert.equal(setHistory.length, 2);
  });
});
