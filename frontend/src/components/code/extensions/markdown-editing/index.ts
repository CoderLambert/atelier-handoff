/**
 * @file 提供内置 Markdown 编辑体验增强 Monaco 扩展（列表续写、缩进、格式快捷键、任务切换与智能粘贴 URL）。
 * @implementation 通过 MonacoExtensionHost 热启停，严格遵守 Vim 仅 Insert 模式放行策略与原子 executeEdits 撤销栈保护，代码块与 Frontmatter 内自动退避。
 * @updated 2026-12-30T08:10:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import { isEditorVimBlockingShortcuts } from '@components/code/monaco-vim-mode';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from '../types';
import { isInsideMarkdownCodeOrFrontmatter } from './context';
import {
  computeInsertLinkEdit,
  computeMarkdownInlineFormat,
  computeTaskListToggle,
  type MarkdownInlineMarker,
} from './inline-format';
import { computeMarkdownEnterContinuation, computeMarkdownListIndent } from './list-continuation';
import { computeSmartUrlPaste } from './paste-link';

export const MARKDOWN_EDITING_EXTENSION_ID = 'builtin.markdown-editing';
const MARKDOWN_ACTION_PRECONDITION = '(editorLangId == markdown || editorLangId == mdx)';
export const MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT =
  'editorTextFocus && (editorLangId == markdown || editorLangId == mdx) && (!atelierVimActive || atelierVimInsertMode)';
const PENDING_PASTE_TTL_MS = 1000;

const EDIT_SOURCE = 'atelier.markdown-editing';

function isMarkdownModel(
  model: Monaco.editor.ITextModel | null,
): model is Monaco.editor.ITextModel {
  if (!model) return false;
  const langId = model.getLanguageId?.() ?? '';
  return langId === 'markdown' || langId === 'mdx';
}

function getModelLinesUpTo(model: Monaco.editor.ITextModel, maxLine: number): readonly string[] {
  const count = Math.min(maxLine, model.getLineCount());
  const lines: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    lines.push(model.getLineContent(i));
  }
  return lines;
}

function applyInlineFormatAction(
  monaco: PrunedMonaco,
  editor: Monaco.editor.IStandaloneCodeEditor,
  marker: MarkdownInlineMarker,
): void {
  const model = editor.getModel();
  if (!isMarkdownModel(model)) return;
  const selection = editor.getSelection();
  if (!selection) return;
  if (selection.startLineNumber !== selection.endLineNumber) return;

  const lineNumber = selection.startLineNumber;
  const lineText = model.getLineContent(lineNumber);
  const result = computeMarkdownInlineFormat({
    lineText,
    startColumn: selection.startColumn,
    endColumn: selection.endColumn,
    marker,
  });

  editor.pushUndoStop();
  editor.executeEdits(
    EDIT_SOURCE,
    [
      {
        range: new monaco.Range(
          lineNumber,
          result.replaceStartColumn,
          lineNumber,
          result.replaceEndColumn,
        ),
        text: result.replaceText,
        forceMoveMarkers: true,
      },
    ],
    [new monaco.Selection(lineNumber, result.nextStartColumn, lineNumber, result.nextEndColumn)],
  );
  editor.pushUndoStop();
}

function applyInsertLinkAction(
  monaco: PrunedMonaco,
  editor: Monaco.editor.IStandaloneCodeEditor,
): void {
  const model = editor.getModel();
  if (!isMarkdownModel(model)) return;
  const selection = editor.getSelection();
  if (!selection) return;
  if (selection.startLineNumber !== selection.endLineNumber) return;

  const lineNumber = selection.startLineNumber;
  const lineText = model.getLineContent(lineNumber);
  const result = computeInsertLinkEdit(lineText, selection.startColumn, selection.endColumn);

  editor.pushUndoStop();
  editor.executeEdits(
    EDIT_SOURCE,
    [
      {
        range: new monaco.Range(
          lineNumber,
          result.replaceStartColumn,
          lineNumber,
          result.replaceEndColumn,
        ),
        text: result.replaceText,
        forceMoveMarkers: true,
      },
    ],
    [new monaco.Selection(lineNumber, result.nextStartColumn, lineNumber, result.nextEndColumn)],
  );
  editor.pushUndoStop();
}

function applyTaskToggleAction(
  monaco: PrunedMonaco,
  editor: Monaco.editor.IStandaloneCodeEditor,
): void {
  const model = editor.getModel();
  if (!isMarkdownModel(model)) return;
  const selection = editor.getSelection();
  if (!selection) return;

  const edits: Monaco.editor.IIdentifiedSingleEditOperation[] = [];
  for (let line = selection.startLineNumber; line <= selection.endLineNumber; line += 1) {
    const current = model.getLineContent(line);
    const next = computeTaskListToggle(current);
    if (next !== current) {
      edits.push({
        range: new monaco.Range(line, 1, line, current.length + 1),
        text: next,
        forceMoveMarkers: true,
      });
    }
  }
  if (edits.length === 0) return;

  editor.pushUndoStop();
  editor.executeEdits(EDIT_SOURCE, edits);
  editor.pushUndoStop();
}

function registerMarkdownEditorInstance(
  monaco: PrunedMonaco,
  editor: Monaco.editor.IStandaloneCodeEditor,
  getSettings: () => Readonly<Record<string, unknown>>,
): Monaco.IDisposable {
  const disposables: Monaco.IDisposable[] = [];

  const registerFormat = (
    id: string,
    label: string,
    keybinding: number,
    marker: MarkdownInlineMarker,
  ) => {
    disposables.push(
      editor.addAction({
        id,
        label,
        keybindings: [keybinding],
        precondition: MARKDOWN_ACTION_PRECONDITION,
        keybindingContext: MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT,
        run: () => applyInlineFormatAction(monaco, editor, marker),
      }),
    );
  };

  registerFormat(
    'atelier.markdown.toggleBold',
    'Markdown: Toggle Bold',
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB,
    '**',
  );
  registerFormat(
    'atelier.markdown.toggleItalic',
    'Markdown: Toggle Italic',
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI,
    '*',
  );
  registerFormat(
    'atelier.markdown.toggleInlineCode',
    'Markdown: Toggle Inline Code',
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE,
    '`',
  );
  registerFormat(
    'atelier.markdown.toggleStrikethrough',
    'Markdown: Toggle Strikethrough',
    monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyX,
    '~~',
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.markdown.insertLink',
      label: 'Markdown: Insert Link',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK],
      precondition: MARKDOWN_ACTION_PRECONDITION,
      keybindingContext: MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT,
      run: () => applyInsertLinkAction(monaco, editor),
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.markdown.toggleTaskList',
      label: 'Markdown: Toggle Task List',
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
        monaco.KeyMod.Alt | monaco.KeyCode.KeyC,
      ],
      precondition: MARKDOWN_ACTION_PRECONDITION,
      keybindingContext: MARKDOWN_SHORTCUT_KEYBINDING_CONTEXT,
      run: () => applyTaskToggleAction(monaco, editor),
    }),
  );

  // Track non-empty single-line selection right before paste for smart URL auto-linking.
  let pendingSelectedText = '';
  let pendingSelectionRange: {
    readonly lineNumber: number;
    readonly startColumn: number;
    readonly endColumn: number;
  } | null = null;
  let pendingPasteCapturedAt = 0;

  const clearPendingPaste = () => {
    pendingSelectedText = '';
    pendingSelectionRange = null;
    pendingPasteCapturedAt = 0;
  };

  if (typeof editor.onDidChangeCursorSelection === 'function') {
    disposables.push(
      editor.onDidChangeCursorSelection((event) => {
        if (!pendingSelectionRange) return;
        const sel = event.selection;
        if (
          sel.startLineNumber !== pendingSelectionRange.lineNumber ||
          sel.endLineNumber !== pendingSelectionRange.lineNumber ||
          sel.startColumn !== pendingSelectionRange.startColumn ||
          sel.endColumn !== pendingSelectionRange.endColumn
        ) {
          clearPendingPaste();
        }
      }),
    );
  }

  disposables.push(
    editor.onKeyDown((event) => {
      const model = editor.getModel();
      if (!isMarkdownModel(model)) return;
      if (isEditorVimBlockingShortcuts(editor)) return;

      const settings = getSettings();
      const selection = editor.getSelection();
      if (!selection) return;

      // Capture selection before Ctrl/Cmd+V paste triggers.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyV') {
        if (
          !selection.isEmpty() &&
          selection.startLineNumber === selection.endLineNumber &&
          settings['smartPasteUrl'] !== false
        ) {
          pendingSelectedText = model.getValueInRange(selection);
          pendingSelectionRange = {
            lineNumber: selection.startLineNumber,
            startColumn: selection.startColumn,
            endColumn: selection.endColumn,
          };
          pendingPasteCapturedAt = Date.now();
        } else {
          clearPendingPaste();
        }
        return;
      }

      // Smart list / blockquote continuation on plain Enter.
      if (
        event.keyCode === monaco.KeyCode.Enter &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        selection.isEmpty() &&
        settings['autoContinueLists'] !== false
      ) {
        const lineNumber = selection.positionLineNumber;
        const lines = getModelLinesUpTo(model, lineNumber);
        if (isInsideMarkdownCodeOrFrontmatter(lines, lineNumber)) return;

        const lineText = model.getLineContent(lineNumber);
        const continuation = computeMarkdownEnterContinuation(lineText, selection.positionColumn);
        if (!continuation) return;

        event.preventDefault();
        event.stopPropagation();
        editor.pushUndoStop();
        if (continuation.kind === 'continue') {
          const col = selection.positionColumn;
          editor.executeEdits(EDIT_SOURCE, [
            {
              range: new monaco.Range(lineNumber, col, lineNumber, col),
              text: continuation.insertText,
              forceMoveMarkers: true,
            },
          ]);
        } else {
          editor.executeEdits(EDIT_SOURCE, [
            {
              range: new monaco.Range(
                lineNumber,
                continuation.replaceStartColumn,
                lineNumber,
                continuation.replaceEndColumn,
              ),
              text: continuation.replaceText,
              forceMoveMarkers: true,
            },
          ]);
        }
        editor.pushUndoStop();
        return;
      }

      // Smart list indent / outdent on Tab / Shift+Tab.
      if (
        event.keyCode === monaco.KeyCode.Tab &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        selection.isEmpty() &&
        settings['autoContinueLists'] !== false
      ) {
        const lineNumber = selection.positionLineNumber;
        const lines = getModelLinesUpTo(model, lineNumber);
        if (isInsideMarkdownCodeOrFrontmatter(lines, lineNumber)) return;

        const lineText = model.getLineContent(lineNumber);
        const indentResult = computeMarkdownListIndent(
          lineText,
          selection.positionColumn,
          event.shiftKey ? 'outdent' : 'indent',
        );
        if (!indentResult) return;

        event.preventDefault();
        event.stopPropagation();
        const nextCol = Math.max(1, selection.positionColumn + indentResult.columnDelta);
        editor.pushUndoStop();
        editor.executeEdits(
          EDIT_SOURCE,
          [
            {
              range: new monaco.Range(
                lineNumber,
                indentResult.replaceStartColumn,
                lineNumber,
                indentResult.replaceEndColumn,
              ),
              text: indentResult.replaceText,
              forceMoveMarkers: true,
            },
          ],
          [new monaco.Selection(lineNumber, nextCol, lineNumber, nextCol)],
        );
        editor.pushUndoStop();
      }
    }),
  );

  if (typeof editor.onDidPaste === 'function') {
    disposables.push(
      editor.onDidPaste((event) => {
        const capturedText = pendingSelectedText;
        const capturedRange = pendingSelectionRange;
        const capturedAt = pendingPasteCapturedAt;
        clearPendingPaste();

        if (!capturedText || !capturedRange) return;
        if (Date.now() - capturedAt > PENDING_PASTE_TTL_MS) return;
        const model = editor.getModel();
        if (!isMarkdownModel(model)) return;
        if (isEditorVimBlockingShortcuts(editor)) return;

        const pastedRange = event.range;
        if (
          pastedRange.startLineNumber !== capturedRange.lineNumber ||
          pastedRange.endLineNumber !== capturedRange.lineNumber
        ) {
          return;
        }
        const lines = getModelLinesUpTo(model, pastedRange.startLineNumber);
        if (isInsideMarkdownCodeOrFrontmatter(lines, pastedRange.startLineNumber)) return;

        const pastedText = model.getValueInRange(pastedRange);
        const linked = computeSmartUrlPaste(capturedText, pastedText);
        if (!linked) return;

        editor.pushUndoStop();
        editor.executeEdits(EDIT_SOURCE, [
          {
            range: pastedRange,
            text: linked,
            forceMoveMarkers: true,
          },
        ]);
        editor.pushUndoStop();
      }),
    );
  }

  return {
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

export const markdownEditingExtension: MonacoClientExtension = {
  id: MARKDOWN_EDITING_EXTENSION_ID,
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
    return ctx.onDidMountEditor((editor) =>
      registerMarkdownEditorInstance(ctx.monaco, editor, ctx.getSettings),
    );
  },
};
