/**
 * @file 验证内置 Markdown 编辑体验扩展（列表续写、缩进、行内格式、任务切换、智能粘贴 URL 与 Vim 仅 Insert 放行）。
 * @implementation 按 TDD 覆盖围栏/Frontmatter 退避、列表与引用续写及退出、格式包裹与反向剥离、安全 URL 成链及 MonacoExtension 生命周期与 Vim 门控。
 * @updated 2026-12-30T08:05:00-08:00
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../../../monaco/monaco-runtime';
import { isEditorVimBlockingShortcuts, mountMonacoVimMode } from '../../../monaco-vim-mode';
import { isInsideMarkdownCodeOrFrontmatter } from '../context';
import {
  computeInsertLinkEdit,
  computeMarkdownInlineFormat,
  computeTaskListToggle,
} from '../inline-format';
import { computeMarkdownEnterContinuation, computeMarkdownListIndent } from '../list-continuation';
import { computeSmartUrlPaste } from '../paste-link';
import {
  MARKDOWN_EDITING_EXTENSION_ID,
  MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT,
  markdownEditingExtension,
} from '../index';

describe('markdown-editing context detection', () => {
  test('detects fenced code blocks with backticks and tildes', () => {
    const lines = [
      '# Title',
      '```ts',
      '- not a list',
      '```',
      '- real list',
      '~~~bash',
      '> not a quote',
      '~~~',
      '> real quote',
    ];
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 1), false);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 3), true);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 5), false);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 7), true);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 9), false);
  });

  test('detects YAML frontmatter only when starting at line 1', () => {
    const lines = ['---', 'title: Demo', '# comment', '---', '# Real Heading', '---', 'text'];
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 2), true);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 3), true);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 5), false);
    assert.equal(isInsideMarkdownCodeOrFrontmatter(lines, 7), false);
  });
});

describe('markdown-editing list and blockquote continuation', () => {
  test('continues unordered, ordered, task, and blockquote lines on Enter', () => {
    assert.deepEqual(computeMarkdownEnterContinuation('  - hello', 10), {
      kind: 'continue',
      insertText: '\n  - ',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('9. ninth item', 14), {
      kind: 'continue',
      insertText: '\n10. ',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('- [x] done task', 16), {
      kind: 'continue',
      insertText: '\n- [ ] ',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('> > nested quote', 17), {
      kind: 'continue',
      insertText: '\n> > ',
    });
  });

  test('exits list cleanly when pressing Enter on an empty list or quote item', () => {
    assert.deepEqual(computeMarkdownEnterContinuation('  - ', 5), {
      kind: 'exit',
      replaceStartColumn: 1,
      replaceEndColumn: 5,
      replaceText: '',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('- [ ] ', 7), {
      kind: 'exit',
      replaceStartColumn: 1,
      replaceEndColumn: 7,
      replaceText: '',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('1. ', 4), {
      kind: 'exit',
      replaceStartColumn: 1,
      replaceEndColumn: 4,
      replaceText: '',
    });
    assert.deepEqual(computeMarkdownEnterContinuation('> ', 3), {
      kind: 'exit',
      replaceStartColumn: 1,
      replaceEndColumn: 3,
      replaceText: '',
    });
  });

  test('returns null for plain text or cursor before list prefix', () => {
    assert.equal(computeMarkdownEnterContinuation('plain paragraph', 16), null);
    assert.equal(computeMarkdownEnterContinuation('  - item', 3), null);
  });

  test('indents and outdents markdown list items on Tab / Shift+Tab', () => {
    assert.deepEqual(computeMarkdownListIndent('- item', 7, 'indent'), {
      replaceStartColumn: 1,
      replaceEndColumn: 1,
      replaceText: '  ',
      columnDelta: 2,
    });
    assert.deepEqual(computeMarkdownListIndent('  - item', 5, 'outdent'), {
      replaceStartColumn: 1,
      replaceEndColumn: 3,
      replaceText: '',
      columnDelta: -2,
    });
    assert.equal(computeMarkdownListIndent('normal code line', 5, 'indent'), null);
  });
});

describe('markdown-editing inline format and task toggle', () => {
  test('wraps and unwraps bold, italic, code, and strikethrough selections', () => {
    const wrapped = computeMarkdownInlineFormat({
      lineText: 'hello world',
      startColumn: 7,
      endColumn: 12,
      marker: '**',
    });
    assert.deepEqual(wrapped, {
      replaceStartColumn: 7,
      replaceEndColumn: 12,
      replaceText: '**world**',
      nextStartColumn: 9,
      nextEndColumn: 14,
    });

    const unwrappedOuter = computeMarkdownInlineFormat({
      lineText: 'hello **world**',
      startColumn: 9,
      endColumn: 14,
      marker: '**',
    });
    assert.deepEqual(unwrappedOuter, {
      replaceStartColumn: 7,
      replaceEndColumn: 16,
      replaceText: 'world',
      nextStartColumn: 7,
      nextEndColumn: 12,
    });

    const unwrappedInner = computeMarkdownInlineFormat({
      lineText: 'hello `code`',
      startColumn: 7,
      endColumn: 13,
      marker: '`',
    });
    assert.deepEqual(unwrappedInner, {
      replaceStartColumn: 7,
      replaceEndColumn: 13,
      replaceText: 'code',
      nextStartColumn: 7,
      nextEndColumn: 11,
    });
  });

  test('inserts empty markers with centered cursor when selection is empty', () => {
    const res = computeMarkdownInlineFormat({
      lineText: 'hello ',
      startColumn: 7,
      endColumn: 7,
      marker: '**',
    });
    assert.deepEqual(res, {
      replaceStartColumn: 7,
      replaceEndColumn: 7,
      replaceText: '****',
      nextStartColumn: 9,
      nextEndColumn: 9,
    });
  });

  test('toggles task list checkboxes across lines cleanly', () => {
    assert.equal(computeTaskListToggle('- [ ] todo'), '- [x] todo');
    assert.equal(computeTaskListToggle('  - [x] done'), '  - [ ] done');
    assert.equal(computeTaskListToggle('- plain bullet'), '- [ ] plain bullet');
    assert.equal(computeTaskListToggle('  plain text'), '  - [ ] plain text');
  });

  test('inserts Markdown link template for selected text, URL, or empty cursor', () => {
    const selectedText = computeInsertLinkEdit('see docs here', 5, 9);
    assert.equal(selectedText.replaceText, '[docs](url)');
    assert.equal(selectedText.nextStartColumn, 12);
    assert.equal(selectedText.nextEndColumn, 15);

    const selectedUrl = computeInsertLinkEdit('https://example.com', 1, 20);
    assert.equal(selectedUrl.replaceText, '[](https://example.com)');
    assert.equal(selectedUrl.nextStartColumn, 2);
    assert.equal(selectedUrl.nextEndColumn, 2);

    const empty = computeInsertLinkEdit('hello ', 7, 7);
    assert.equal(empty.replaceText, '[](url)');
    assert.equal(empty.nextStartColumn, 8);
    assert.equal(empty.nextEndColumn, 8);
  });
});

describe('markdown-editing smart URL paste', () => {
  test('wraps selected text with pasted http/https URL', () => {
    assert.equal(
      computeSmartUrlPaste('Atelier Docs', 'https://example.com/docs?a=1'),
      '[Atelier Docs](https://example.com/docs?a=1)',
    );
    assert.equal(
      computeSmartUrlPaste('Example', 'http://localhost:3000/path'),
      '[Example](http://localhost:3000/path)',
    );
  });

  test('rejects unsafe schemes, empty selection, existing links, or URL selections', () => {
    assert.equal(computeSmartUrlPaste('', 'https://example.com'), null);
    assert.equal(computeSmartUrlPaste('click', 'javascript:alert(1)'), null);
    assert.equal(computeSmartUrlPaste('click', 'not a url'), null);
    assert.equal(computeSmartUrlPaste('https://a.com', 'https://b.com'), null);
    assert.equal(computeSmartUrlPaste('[already](https://a.com)', 'https://b.com'), null);
  });
});

describe('markdown-editing MonacoExtension registration', () => {
  test('exposes strict Insert-only Vim keybinding context and registers actions cleanly', () => {
    assert.equal(MARKDOWN_EDITING_EXTENSION_ID, 'builtin.markdown-editing');
    assert.equal(
      MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT,
      'editorTextFocus && (editorLangId == markdown || editorLangId == mdx) && (!atelierVimActive || atelierVimInsertMode)',
    );

    const registeredActions: Array<{
      id: string;
      keybindings?: number[];
      precondition?: string;
      keybindingContext?: string;
    }> = [];
    let disposedCount = 0;
    const fakeEditor = {
      addAction(descriptor: {
        id: string;
        keybindings?: number[];
        precondition?: string;
        keybindingContext?: string;
      }) {
        registeredActions.push(descriptor);
        return {
          dispose() {
            disposedCount += 1;
          },
        };
      },
      onKeyDown() {
        return {
          dispose() {
            disposedCount += 1;
          },
        };
      },
      onDidPaste() {
        return {
          dispose() {
            disposedCount += 1;
          },
        };
      },
    };

    const mountCallbacks: Array<(editor: unknown) => { dispose(): void }> = [];
    const fakeMonaco = {
      KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512 },
      KeyCode: { KeyB: 32, KeyI: 39, KeyE: 35, KeyX: 54, KeyK: 41, KeyC: 33, Enter: 3, Tab: 2 },
      Range: class {
        constructor(
          public startLineNumber: number,
          public startColumn: number,
          public endLineNumber: number,
          public endColumn: number,
        ) {}
      },
      Selection: class {
        constructor(
          public selectionStartLineNumber: number,
          public selectionStartColumn: number,
          public positionLineNumber: number,
          public positionColumn: number,
        ) {}
      },
    };

    const disposable = markdownEditingExtension.activate({
      monaco: fakeMonaco as Partial<PrunedMonaco> as PrunedMonaco,
      getActiveModelContext: () => undefined,
      getSettings: () => ({}),
      onDidChangeSettings: () => ({ dispose() {} }),
      onDidMountEditor: (cb) => {
        mountCallbacks.push((ed) => cb(ed as Monaco.editor.IStandaloneCodeEditor));
        return { dispose() {} };
      },
    });

    assert.equal(mountCallbacks.length, 1);
    const editorDisp = mountCallbacks[0]?.(fakeEditor);
    assert.equal(registeredActions.length, 6);
    const byId = new Map(registeredActions.map((a) => [a.id, a]));
    assert.deepEqual(byId.get('atelier.markdown.toggleBold')?.keybindings, [2048 | 32]);
    assert.deepEqual(byId.get('atelier.markdown.toggleItalic')?.keybindings, [2048 | 39]);
    assert.deepEqual(byId.get('atelier.markdown.toggleInlineCode')?.keybindings, [2048 | 35]);
    assert.deepEqual(byId.get('atelier.markdown.toggleStrikethrough')?.keybindings, [
      2048 | 1024 | 54,
    ]);
    assert.deepEqual(byId.get('atelier.markdown.insertLink')?.keybindings, [2048 | 41]);
    assert.deepEqual(byId.get('atelier.markdown.toggleTaskList')?.keybindings, [
      2048 | 3,
      512 | 33,
    ]);
    for (const action of registeredActions) {
      assert.equal(action.precondition, '(editorLangId == markdown || editorLangId == mdx)');
      assert.equal(action.keybindingContext, MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT);
    }
    editorDisp?.dispose();
    disposable.dispose();
    assert.ok(disposedCount >= 7);
  });

  test('Vim mode strictly allows shortcuts only in Insert mode and resets on dispose', async () => {
    const ctxValues = new Map<string, boolean>();
    const modeListeners: Array<(event: unknown) => void> = [];
    const fakeEditor = {
      focus() {},
      getAction() {
        return null;
      },
      trigger() {},
      createContextKey(key: string, defaultValue: boolean) {
        ctxValues.set(key, Boolean(defaultValue));
        return {
          set(val: boolean) {
            ctxValues.set(key, val);
          },
          reset() {
            ctxValues.delete(key);
          },
          get() {
            return ctxValues.get(key);
          },
        };
      },
    };

    assert.equal(isEditorVimBlockingShortcuts(fakeEditor), false);

    const handle = mountMonacoVimMode({
      editor: fakeEditor,
      statusBarNode: null,
      getCallbacks: () => ({}),
      loadModule: async () => ({
        initVimMode: () => ({
          on(eventName: string, handler: (event: unknown) => void) {
            if (eventName === 'vim-mode-change') modeListeners.push(handler);
          },
          off() {
            modeListeners.length = 0;
          },
          dispose() {},
        }),
      }),
    });

    await handle.ready;
    assert.equal(ctxValues.get('atelierVimActive'), true);
    assert.equal(ctxValues.get('atelierVimInsertMode'), false);
    assert.equal(isEditorVimBlockingShortcuts(fakeEditor), true);

    for (const fn of modeListeners) fn({ mode: 'insert' });
    assert.equal(ctxValues.get('atelierVimInsertMode'), true);
    assert.equal(isEditorVimBlockingShortcuts(fakeEditor), false);

    for (const fn of modeListeners) fn({ mode: 'visual' });
    assert.equal(ctxValues.get('atelierVimInsertMode'), false);
    assert.equal(isEditorVimBlockingShortcuts(fakeEditor), true);

    handle.dispose();
    assert.equal(ctxValues.get('atelierVimActive'), false);
    assert.equal(ctxValues.get('atelierVimInsertMode'), false);
    assert.equal(isEditorVimBlockingShortcuts(fakeEditor), false);
  });
});
