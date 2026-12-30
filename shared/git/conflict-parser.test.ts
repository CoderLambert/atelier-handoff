/**
 * @file 测试纯函数 Git 冲突标记解析器与块级解决器。
 * @implementation 覆盖 2-way、diff3 3-way、空段、CRLF 行尾保留、多冲突块局部解决和异常输入兜底。
 * @updated 2026-12-29T20:25:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseConflictDocument, resolveConflictBlock } from './conflict-parser.js';

describe('parseConflictDocument', () => {
  it('returns empty blocks when content has no conflicts', () => {
    const result = parseConflictDocument('const a = 1;\nconst b = 2;\n');
    assert.equal(result.hasConflicts, false);
    assert.deepEqual(result.blocks, []);
  });

  it('parses a standard 2-way conflict block with 1-based line numbers', () => {
    const doc = [
      'before',
      '<<<<<<< HEAD',
      'const value = 1;',
      '=======',
      'const value = 2;',
      '>>>>>>> feature/x',
      'after',
      '',
    ].join('\n');

    const result = parseConflictDocument(doc);
    assert.equal(result.hasConflicts, true);
    assert.equal(result.blocks.length, 1);
    assert.deepEqual(result.blocks[0], {
      index: 0,
      startLine: 2,
      separatorLine: 4,
      endLine: 6,
      currentLabel: 'HEAD',
      incomingLabel: 'feature/x',
      currentText: 'const value = 1;',
      incomingText: 'const value = 2;',
    });
  });

  it('parses a diff3 3-way conflict block including baseLine and baseText', () => {
    const doc = [
      '<<<<<<< HEAD',
      'line ours',
      '||||||| merged common ancestors',
      'line base',
      '=======',
      'line theirs',
      '>>>>>>> incoming-branch',
    ].join('\n');

    const result = parseConflictDocument(doc);
    assert.equal(result.hasConflicts, true);
    assert.equal(result.blocks.length, 1);
    assert.deepEqual(result.blocks[0], {
      index: 0,
      startLine: 1,
      baseLine: 3,
      separatorLine: 5,
      endLine: 7,
      currentLabel: 'HEAD',
      incomingLabel: 'incoming-branch',
      currentText: 'line ours',
      baseText: 'line base',
      incomingText: 'line theirs',
    });
  });

  it('parses multiple conflict blocks and empty sections', () => {
    const doc = [
      '<<<<<<< HEAD',
      '=======',
      'added line',
      '>>>>>>> other',
      'middle',
      '<<<<<<< HEAD',
      'removed line',
      '=======',
      '>>>>>>> other',
      '',
    ].join('\n');

    const result = parseConflictDocument(doc);
    assert.equal(result.hasConflicts, true);
    assert.equal(result.blocks.length, 2);
    assert.equal(result.blocks[0]?.index, 0);
    assert.equal(result.blocks[0]?.currentText, '');
    assert.equal(result.blocks[0]?.incomingText, 'added line');
    assert.equal(result.blocks[1]?.index, 1);
    assert.equal(result.blocks[1]?.currentText, 'removed line');
    assert.equal(result.blocks[1]?.incomingText, '');
  });

  it('ignores unclosed conflict markers safely', () => {
    const doc = ['<<<<<<< HEAD', 'incomplete', '=======', 'no closing marker'].join('\n');
    const result = parseConflictDocument(doc);
    assert.equal(result.hasConflicts, false);
    assert.deepEqual(result.blocks, []);
  });

  it('treats nested <<<<<<< markers inside a conflict body as content without resetting state', () => {
    const content = [
      '<<<<<<< HEAD',
      'const doc = "<<<<<<< example";',
      '=======',
      'const doc = "updated";',
      '>>>>>>> main',
    ].join('\n');
    const parsed = parseConflictDocument(content);
    assert.equal(parsed.blocks.length, 1);
    assert.equal(parsed.blocks[0]?.startLine, 1);
    assert.equal(parsed.blocks[0]?.endLine, 5);
    assert.equal(parsed.blocks[0]?.currentText, 'const doc = "<<<<<<< example";');
  });
});

describe('resolveConflictBlock', () => {
  const twoWay = [
    'start',
    '<<<<<<< HEAD',
    'ours 1',
    'ours 2',
    '=======',
    'theirs 1',
    '>>>>>>> topic',
    'end',
    '',
  ].join('\n');

  it('resolves current, incoming, and both choices cleanly', () => {
    assert.equal(
      resolveConflictBlock(twoWay, 0, 'current'),
      ['start', 'ours 1', 'ours 2', 'end', ''].join('\n'),
    );
    assert.equal(
      resolveConflictBlock(twoWay, 0, 'incoming'),
      ['start', 'theirs 1', 'end', ''].join('\n'),
    );
    assert.equal(
      resolveConflictBlock(twoWay, 0, 'both'),
      ['start', 'ours 1', 'ours 2', 'theirs 1', 'end', ''].join('\n'),
    );
  });

  it('preserves CRLF line endings and untouched surrounding content', () => {
    const crlf = [
      'header',
      '<<<<<<< HEAD',
      'alpha',
      '||||||| base',
      'orig',
      '=======',
      'beta',
      '>>>>>>> feat',
      'footer',
      '',
    ].join('\r\n');

    assert.equal(
      resolveConflictBlock(crlf, 0, 'incoming'),
      ['header', 'beta', 'footer', ''].join('\r\n'),
    );
    assert.equal(
      resolveConflictBlock(crlf, 0, 'both'),
      ['header', 'alpha', 'beta', 'footer', ''].join('\r\n'),
    );
  });

  it('handles empty chosen section without leaving blank lines', () => {
    const doc = ['top', '<<<<<<< HEAD', '=======', 'added', '>>>>>>> feat', 'bottom', ''].join(
      '\n',
    );
    assert.equal(resolveConflictBlock(doc, 0, 'current'), ['top', 'bottom', ''].join('\n'));
  });

  it('only resolves the targeted block when multiple conflicts exist', () => {
    const doc = [
      '<<<<<<< HEAD',
      'a1',
      '=======',
      'a2',
      '>>>>>>> other',
      'mid',
      '<<<<<<< HEAD',
      'b1',
      '=======',
      'b2',
      '>>>>>>> other',
      '',
    ].join('\n');

    const afterFirst = resolveConflictBlock(doc, 0, 'current');
    assert.equal(
      afterFirst,
      ['a1', 'mid', '<<<<<<< HEAD', 'b1', '=======', 'b2', '>>>>>>> other', ''].join('\n'),
    );
    const parsed = parseConflictDocument(afterFirst);
    assert.equal(parsed.blocks.length, 1);
    assert.equal(parsed.blocks[0]?.currentText, 'b1');
  });

  it('returns original content for out-of-range blockIndex', () => {
    assert.equal(resolveConflictBlock(twoWay, -1, 'current'), twoWay);
    assert.equal(resolveConflictBlock(twoWay, 5, 'incoming'), twoWay);
  });
});
