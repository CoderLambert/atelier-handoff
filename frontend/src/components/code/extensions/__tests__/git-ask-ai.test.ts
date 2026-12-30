/**
 * @file 验证 Monaco 选区 Ask AI 扩展的提示词格式化、截断上限、空选区跳过与资源释放逻辑。
 * @implementation 通过轻量 stub 验证 attachMonacoGitAskAi 注册上下文菜单动作、调用回调与 dispose 清理。
 * @updated 2026-12-29T21:35:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  attachMonacoGitAskAi,
  formatAskAiSelectionPrompt,
  MAX_ASK_AI_SELECTION_CHARS,
  type GitAskAiEditorActionDescriptor,
  type GitAskAiSelectionPayload,
} from '../git-ask-ai';

describe('formatAskAiSelectionPrompt', () => {
  it('formats file path, line range, and fenced code snippet', () => {
    const prompt = formatAskAiSelectionPrompt({
      filePath: 'src/app.ts',
      startLine: 10,
      endLine: 14,
      selectedText: 'export function run() {\n  return 42;\n}',
      languageId: 'typescript',
    });
    assert.ok(prompt.includes('src/app.ts'));
    assert.ok(prompt.includes('L10-L14'));
    assert.ok(prompt.includes('```typescript'));
    assert.ok(prompt.includes('export function run()'));
    assert.ok(prompt.includes('```'));
  });

  it('truncates selections exceeding 8000 characters with a marker', () => {
    const hugeText = 'a'.repeat(MAX_ASK_AI_SELECTION_CHARS + 500);
    const prompt = formatAskAiSelectionPrompt({
      filePath: 'src/huge.ts',
      startLine: 1,
      endLine: 200,
      selectedText: hugeText,
      languageId: 'ts',
    });
    assert.ok(prompt.includes('truncated'));
    assert.ok(prompt.length < hugeText.length);
  });

  it('uses a longer backtick fence when selected text contains triple backticks', () => {
    const prompt = formatAskAiSelectionPrompt({
      filePath: 'README.md',
      startLine: 1,
      endLine: 3,
      selectedText: '```ts\nconst a = 1;\n```',
      languageId: 'markdown',
    });
    assert.ok(prompt.includes('````markdown'));
    assert.ok(prompt.endsWith('````'));
  });

  it('avoids splitting UTF-16 surrogate pairs on truncation boundary', () => {
    const prefix = 'a'.repeat(MAX_ASK_AI_SELECTION_CHARS - 1);
    const prompt = formatAskAiSelectionPrompt({
      filePath: 'emoji.ts',
      startLine: 1,
      endLine: 1,
      selectedText: `${prefix}🚀tail`,
      languageId: 'ts',
    });
    assert.ok(prompt.includes('... [truncated]'));
    assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(prompt), false);
  });
});

describe('attachMonacoGitAskAi', () => {
  function createMockEditor(opts: {
    selectedText: string;
    isEmpty?: boolean;
    startLineNumber?: number;
    endLineNumber?: number;
    languageId?: string;
    hasModel?: boolean;
  }) {
    let registeredAction: GitAskAiEditorActionDescriptor | null = null;
    let actionDisposed = false;

    const editor = {
      addAction(descriptor: GitAskAiEditorActionDescriptor) {
        registeredAction = descriptor;
        return {
          dispose() {
            actionDisposed = true;
          },
        };
      },
      getSelection() {
        if (opts.isEmpty) {
          return {
            startLineNumber: 1,
            endLineNumber: 1,
            isEmpty: () => true,
          };
        }
        return {
          startLineNumber: opts.startLineNumber ?? 5,
          endLineNumber: opts.endLineNumber ?? 8,
          isEmpty: () => false,
        };
      },
      getModel() {
        if (opts.hasModel === false) return null;
        return {
          getLanguageId: () => opts.languageId ?? 'typescript',
          getValueInRange: () => opts.selectedText,
        };
      },
    };

    return {
      editor,
      getAction: () => registeredAction,
      isDisposed: () => actionDisposed,
    };
  }

  it('registers action in navigation context menu and invokes onAskAi with payload', () => {
    const received: GitAskAiSelectionPayload[] = [];
    const mock = createMockEditor({
      selectedText: 'const x = 1;',
      startLineNumber: 12,
      endLineNumber: 12,
      languageId: 'typescript',
    });

    const handle = attachMonacoGitAskAi(mock.editor, {
      filePath: 'frontend/src/example.ts',
      label: 'Ask AI about Selection',
      onAskAi: (payload) => {
        received.push(payload);
      },
    });

    const action = mock.getAction();
    assert.ok(action);
    assert.equal(action.contextMenuGroupId, 'navigation');
    assert.equal(action.precondition, 'editorHasSelection');

    action.run();
    assert.equal(received.length, 1);
    assert.equal(received[0]?.filePath, 'frontend/src/example.ts');
    assert.equal(received[0]?.startLine, 12);
    assert.equal(received[0]?.endLine, 12);
    assert.equal(received[0]?.selectedText, 'const x = 1;');
    assert.equal(received[0]?.languageId, 'typescript');
    assert.ok(received[0]?.promptMarkdown.includes('L12-L12'));

    handle.dispose();
    assert.equal(mock.isDisposed(), true);
  });

  it('is a no-op when selection is empty', () => {
    let called = false;
    const mock = createMockEditor({ selectedText: '', isEmpty: true });
    attachMonacoGitAskAi(mock.editor, {
      filePath: 'a.ts',
      onAskAi: () => {
        called = true;
      },
    });
    mock.getAction()?.run();
    assert.equal(called, false);
  });

  it('does not invoke callback after dispose', () => {
    let called = false;
    const mock = createMockEditor({ selectedText: 'const y = 2;' });
    const handle = attachMonacoGitAskAi(mock.editor, {
      filePath: 'a.ts',
      onAskAi: () => {
        called = true;
      },
    });
    handle.dispose();
    mock.getAction()?.run();
    assert.equal(called, false);
  });
});
