/**
 * @file 验证会话编辑器的纯文本坐标、原子引用与草稿同步合同。
 * @implementation 使用真实 Lexical 状态与命令测试，不依赖 React 或持久化系统。
 * @updated 2026-11-30T02:10:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REDO_COMMAND, UNDO_COMMAND } from 'lexical';
import { createComposerEditorRuntime } from '../runtime';
import type { ComposerEditorReference, ComposerEditorSnapshot } from '../types';

function runtime(text: string, references?: readonly ComposerEditorReference[], limit = 32_000) {
  const changes: ComposerEditorSnapshot[] = [];
  const editor = createComposerEditorRuntime({
    text,
    references,
    maxLength: () => limit,
    onChange: (snapshot) => changes.push(snapshot),
  });
  return { editor, changes };
}

test('projects line endings and UTF-16 selection without emitting an external write', () => {
  const { editor, changes } = runtime('你\r\n😀\r\n尾\n');
  assert.deepEqual(editor.getSnapshot(), { text: '你\n😀\n尾\n', start: 7, end: 7 });
  editor.setText(editor.getSnapshot().text, { start: 2, end: 4 });
  assert.deepEqual(editor.getSnapshot(), { text: '你\n😀\n尾\n', start: 2, end: 4 });
  assert.deepEqual(changes, []);
  assert.equal(editor.replaceSpan(2, 4, '新\r\r文'), true);
  assert.deepEqual(changes, [{ text: '你\n新\n\n文\n尾\n', start: 6, end: 6 }]);
});

test('reference-only change emits, same-text external echo does not replace node or clear history', () => {
  const { editor, changes } = runtime('/skill 参数');
  const reference = { kind: 'skill', text: '/skill', id: 'local:uuid', version: 7 } as const;
  assert.equal(editor.replaceSpan(0, 6, '/skill', reference), true);
  assert.equal(changes.length, 1);
  assert.deepEqual(editor.getReferences(), [{ ...reference, start: 0, end: 6 }]);
  const state = editor.editor.getEditorState();
  editor.setText('/skill 参数');
  editor.setText('/skill 参数', undefined, [{ ...reference, start: 0, end: 6 }]);
  assert.equal(editor.editor.getEditorState(), state);
  assert.equal(editor.replaceSpan(1, 4, 'oops'), false);
  editor.editor.dispatchCommand(UNDO_COMMAND, undefined);
  editor.editor.read(() => {});
  assert.deepEqual(editor.getReferences(), []);
  assert.equal(editor.getSnapshot().text, '/skill 参数');
  editor.editor.dispatchCommand(REDO_COMMAND, undefined);
  editor.editor.read(() => {});
  assert.deepEqual(editor.getReferences(), [{ ...reference, start: 0, end: 6 }]);
  assert.equal(changes.length, 3);
  editor.setText('/skill 参数', undefined, []);
  assert.deepEqual(editor.getReferences(), []);
  editor.editor.dispatchCommand(UNDO_COMMAND, undefined);
  editor.editor.read(() => {});
  assert.deepEqual(editor.getReferences(), []);
  assert.equal(changes.length, 3);
});

test('restores matching references, reprojects offsets, ignores malformed ranges and resets undo on new text', () => {
  const { editor, changes } = runtime('a\n@file x', [
    { kind: 'file', start: 2, end: 7, text: '@wrong' },
    { kind: 'file', start: 2, end: 7, text: '@file' },
    { kind: 'quote', start: 8, end: 9, text: 'x', id: 'quote-id' },
  ]);
  assert.deepEqual(editor.getReferences(), [
    { kind: 'file', start: 2, end: 7, text: '@file' },
    { kind: 'quote', start: 8, end: 9, text: 'x', id: 'quote-id' },
  ]);
  assert.equal(editor.replaceSpan(0, 1, '😀'), true);
  assert.deepEqual(editor.getReferences(), [
    { kind: 'file', start: 3, end: 8, text: '@file' },
    { kind: 'quote', start: 9, end: 10, text: 'x', id: 'quote-id' },
  ]);
  editor.setText('sent');
  editor.editor.dispatchCommand(UNDO_COMMAND, undefined);
  editor.editor.read(() => {});
  assert.deepEqual(editor.getSnapshot(), { text: 'sent', start: 4, end: 4 });
  assert.equal(changes.length, 1);
});

test('refuses mutation through the middle of a reference and when insertion crosses the budget', () => {
  const { editor } = runtime('@file x', [{ kind: 'file', start: 0, end: 5, text: '@file' }], 8);
  assert.equal(editor.replaceSpan(2, 2, 'X'), false);
  assert.equal(editor.replaceSpan(7, 7, '😀'), false);
  assert.equal(editor.replaceSpan(0, 5, ''), true);
  assert.equal(editor.getSnapshot().text, ' x');
  assert.deepEqual(editor.getReferences(), []);
});
