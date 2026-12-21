/**
 * @file 内置 JSX / HTML 自动闭合标签扩展（builtin.jsx-auto-close）。
 * @implementation 监听编辑器输入 '>' 时自动识别非自闭合、非空标签的开标签名，原地插入闭合标签并保持光标位于标签体内部，跳过箭头函数与 TypeScript 泛型表达式，停用时完整 dispose。
 * @updated 2026-12-21T04:00:00-08:00
 */
import type { MonacoClientExtension } from './types';

const HTML_VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const SUPPORTED_EXTENSIONS = /\.(?:tsx|jsx|html|htm)$/iu;

/**
 * Extracts the unclosed opening tag name right before a newly typed `>` character,
 * or returns null for self-closing (`/>`), closing (`</tag>`), arrows (`=>`), or void tags.
 */
export function detectOpeningTagForAutoClose(textBeforeCloseBracket: string): string | null {
  if (!textBeforeCloseBracket.endsWith('>')) return null;
  if (textBeforeCloseBracket.endsWith('/>') || textBeforeCloseBracket.endsWith('=>')) return null;

  const lastOpenIdx = textBeforeCloseBracket.lastIndexOf('<');
  if (lastOpenIdx === -1) return null;

  // Reject if there is another `>` between `<` and the end
  const segment = textBeforeCloseBracket.slice(lastOpenIdx + 1, -1);
  if (segment.includes('>')) return null;
  if (segment.startsWith('/') || segment.startsWith('!') || segment.startsWith('?')) return null;

  // Reject TypeScript generic calls like `useState<string>` or `Array<number>`
  const charBeforeOpen = lastOpenIdx > 0 ? textBeforeCloseBracket[lastOpenIdx - 1] : '';
  if (charBeforeOpen && /[a-zA-Z0-9_$)\]]/u.test(charBeforeOpen)) return null;

  const tagMatch = /^([A-Za-z][A-Za-z0-9._-]*)(?:[\s]|$)/u.exec(segment);
  if (!tagMatch || !tagMatch[1]) return null;
  const tagName = tagMatch[1];
  if (HTML_VOID_TAGS.has(tagName.toLowerCase())) return null;
  return tagName;
}

export const jsxAutoCloseExtension: MonacoClientExtension = {
  id: 'builtin.jsx-auto-close',
  activate({ monaco, onDidMountEditor }) {
    return onDidMountEditor((editor) => {
      let applying = false;
      const sub = editor.onDidChangeModelContent((event) => {
        if (applying || event.isUndoing || event.isRedoing) return;
        const model = editor.getModel();
        if (!model || model.isDisposed()) return;
        const lang = model.getLanguageId();
        const path = model.uri.path;
        if (lang !== 'html' && !SUPPORTED_EXTENSIONS.test(path)) return;
        if (event.changes.length !== 1) return;
        const change = event.changes[0];
        if (!change || change.text !== '>') return;

        const lineNumber = change.range.startLineNumber;
        const insertCol = change.range.startColumn + 1;
        const lineContent = model.getLineContent(lineNumber);
        const before = lineContent.slice(0, insertCol - 1);
        const after = lineContent.slice(insertCol - 1);

        const tagName = detectOpeningTagForAutoClose(before);
        if (!tagName) return;
        if (after.startsWith(`</${tagName}>`)) return;

        applying = true;
        try {
          const insertRange = new monaco.Range(lineNumber, insertCol, lineNumber, insertCol);
          editor.executeEdits('atelier.jsxAutoClose', [
            { range: insertRange, text: `</${tagName}>`, forceMoveMarkers: true },
          ]);
          editor.setPosition({ lineNumber, column: insertCol });
        } finally {
          applying = false;
        }
      });

      return {
        dispose() {
          sub.dispose();
        },
      };
    });
  },
};
