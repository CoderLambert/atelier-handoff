/**
 * @file 提供内置 Markdown 编辑体验增强 Monaco 扩展（列表续写、缩进、格式快捷键、任务切换与智能粘贴 URL）。
 * @implementation 通过 MonacoExtensionHost 热启停，严格遵守 Vim 仅 Insert 模式放行策略与原子 executeEdits 撤销栈保护，代码块与 Frontmatter 内自动退避。
 * @updated 2026-12-30T09:28:00-08:00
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
const PROGRAMMATIC_PASTE_WINDOW_MS = 1000;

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

  const syncDomMarkdownAttr = () => {
    const domNode = typeof editor.getDomNode === 'function' ? editor.getDomNode() : null;
    if (!domNode) return;
    if (isMarkdownModel(editor.getModel())) {
      domNode.setAttribute('data-atelier-markdown-editing', 'true');
    } else {
      domNode.removeAttribute('data-atelier-markdown-editing');
    }
  };
  syncDomMarkdownAttr();
  if (typeof editor.onDidChangeModel === 'function') {
    disposables.push(editor.onDidChangeModel(syncDomMarkdownAttr));
  }
  if (typeof editor.onDidChangeModelLanguage === 'function') {
    disposables.push(editor.onDidChangeModelLanguage(syncDomMarkdownAttr));
  }
  disposables.push({
    dispose: () => {
      const domNode = typeof editor.getDomNode === 'function' ? editor.getDomNode() : null;
      domNode?.removeAttribute('data-atelier-markdown-editing');
    },
  });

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

  // Track the most recent non-empty single-line selection WITHOUT wiping it on the
  // paste-induced cursor collapse, so Monaco programmatic pastes (right-click context menu
  // or clipboardPasteAction via navigator.clipboard.readText) also convert selected text + URL.
  let lastNonEmptySelection: {
    readonly text: string;
    readonly lineNumber: number;
    readonly startColumn: number;
    readonly updatedAt: number;
  } | null = null;

  if (typeof editor.onDidChangeCursorSelection === 'function') {
    disposables.push(
      editor.onDidChangeCursorSelection((event) => {
        const model = editor.getModel();
        if (!isMarkdownModel(model)) {
          lastNonEmptySelection = null;
          return;
        }
        const sel = event.selection;
        if (!sel.isEmpty() && sel.startLineNumber === sel.endLineNumber) {
          lastNonEmptySelection = {
            text: model.getValueInRange(sel),
            lineNumber: sel.startLineNumber,
            startColumn: sel.startColumn,
            updatedAt: Date.now(),
          };
        } else if (
          lastNonEmptySelection &&
          event.reason !== monaco.editor.CursorChangeReason.NotSet
        ) {
          // Only clear on explicit user cursor moves (click/arrow), NOT on programmatic paste edit (NotSet).
          lastNonEmptySelection = null;
        }
      }),
    );
  }

  // Path 1: Intercept native DOM paste in capture phase BEFORE Monaco overwrites the selection.
  const editorDomNode = typeof editor.getDomNode === 'function' ? editor.getDomNode() : null;
  if (editorDomNode && typeof editorDomNode.addEventListener === 'function') {
    const onDomPasteCapture = (domEvent: ClipboardEvent) => {
      const model = editor.getModel();
      if (!isMarkdownModel(model)) return;
      if (isEditorVimBlockingShortcuts(editor)) return;
      if (getSettings()['smartPasteUrl'] === false) return;

      const selection = editor.getSelection();
      if (!selection || selection.isEmpty()) return;
      if (selection.startLineNumber !== selection.endLineNumber) return;

      const pastedText = domEvent.clipboardData?.getData('text/plain') ?? '';
      if (!pastedText) return;

      const lines = getModelLinesUpTo(model, selection.startLineNumber);
      if (isInsideMarkdownCodeOrFrontmatter(lines, selection.startLineNumber)) return;

      const selectedText = model.getValueInRange(selection);
      const linked = computeSmartUrlPaste(selectedText, pastedText);
      if (!linked) return;

      domEvent.preventDefault();
      domEvent.stopPropagation();
      lastNonEmptySelection = null;

      const endCol = selection.startColumn + linked.length;
      editor.pushUndoStop();
      editor.executeEdits(
        EDIT_SOURCE,
        [
          {
            range: new monaco.Range(
              selection.startLineNumber,
              selection.startColumn,
              selection.endLineNumber,
              selection.endColumn,
            ),
            text: linked,
            forceMoveMarkers: true,
          },
        ],
        [
          new monaco.Selection(
            selection.startLineNumber,
            endCol,
            selection.startLineNumber,
            endCol,
          ),
        ],
      );
      editor.pushUndoStop();
    };

    editorDomNode.addEventListener('paste', onDomPasteCapture, true);
    disposables.push({
      dispose: () => {
        editorDomNode.removeEventListener('paste', onDomPasteCapture, true);
      },
    });
  }

  // Path 2: Fallback for Monaco programmatic paste (context-menu Paste / clipboardPasteAction).
  if (typeof editor.onDidPaste === 'function') {
    disposables.push(
      editor.onDidPaste((event) => {
        const snapshot = lastNonEmptySelection;
        lastNonEmptySelection = null;
        if (!snapshot) return;
        if (Date.now() - snapshot.updatedAt > PROGRAMMATIC_PASTE_WINDOW_MS) return;

        const model = editor.getModel();
        if (!isMarkdownModel(model)) return;
        if (isEditorVimBlockingShortcuts(editor)) return;
        if (getSettings()['smartPasteUrl'] === false) return;

        const pastedRange = event.range;
        if (
          pastedRange.startLineNumber !== snapshot.lineNumber ||
          pastedRange.endLineNumber !== snapshot.lineNumber ||
          pastedRange.startColumn !== snapshot.startColumn
        ) {
          return;
        }

        const lines = getModelLinesUpTo(model, pastedRange.startLineNumber);
        if (isInsideMarkdownCodeOrFrontmatter(lines, pastedRange.startLineNumber)) return;

        const pastedText = model.getValueInRange(pastedRange);
        const linked = computeSmartUrlPaste(snapshot.text, pastedText);
        if (!linked) return;

        const endCol = pastedRange.startColumn + linked.length;
        editor.executeEdits(
          EDIT_SOURCE,
          [
            {
              range: pastedRange,
              text: linked,
              forceMoveMarkers: true,
            },
          ],
          [
            new monaco.Selection(
              pastedRange.startLineNumber,
              endCol,
              pastedRange.startLineNumber,
              endCol,
            ),
          ],
        );
        editor.pushUndoStop();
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
