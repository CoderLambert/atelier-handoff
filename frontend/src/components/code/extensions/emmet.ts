/**
 * @file 基于官方 emmet（emmetio/emmet，与 VS Code 内置 Emmet 同源）的 Monaco 扩展适配器（builtin.emmet）。
 * @implementation 复用官方 extract/expand/resolveConfig 处理 HTML、JSX/TSX（className、自定义组件、分组、^ 爬升、隐式标签、$ 编号）与完整 CSS/SCSS/LESS 缩写展开；支持补全弹窗与无冲突 Tab 键展开（保留行首缩进与 Snippet 占位符），停用时完整 dispose。
 * @updated 2026-12-21T04:24:00-08:00
 */
import expandAbbreviation, { extract, resolveConfig } from 'emmet';
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension } from './types';

const MARKUP_LANGUAGES = ['html', 'typescript', 'javascript'] as const;
const STYLE_LANGUAGES = ['css', 'scss', 'less'] as const;
const MARKUP_TRIGGERS = ['>', '.', '#', '*', '+', '}', ']', ':', '^', ')'] as const;
const STYLE_TRIGGERS = [':', '-'] as const;

const KNOWN_MARKUP_TAGS = new Set([
  'a',
  'article',
  'aside',
  'audio',
  'b',
  'blockquote',
  'body',
  'br',
  'button',
  'canvas',
  'code',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'em',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'i',
  'iframe',
  'img',
  'input',
  'label',
  'legend',
  'li',
  'link',
  'main',
  'mark',
  'menu',
  'meta',
  'nav',
  'ol',
  'option',
  'p',
  'picture',
  'pre',
  'progress',
  'section',
  'select',
  'small',
  'source',
  'span',
  'strong',
  'style',
  'summary',
  'svg',
  'table',
  'tbody',
  'td',
  'template',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'time',
  'title',
  'tr',
  'ul',
  'video',
]);

function snippetField(index: number, placeholder: string): string {
  return placeholder ? `\${${index}:${placeholder}}` : `\${${index}}`;
}

function buildMarkupConfig(isJsx: boolean) {
  return resolveConfig({
    type: 'markup',
    syntax: isJsx ? 'jsx' : 'html',
    options: {
      'output.indent': '  ',
      'output.field': snippetField,
      'output.selfClosingStyle': isJsx ? 'xhtml' : 'html',
    },
  });
}

function buildStyleConfig(lang: string) {
  const syntax = lang === 'scss' ? 'scss' : lang === 'less' ? 'less' : 'css';
  return resolveConfig({
    type: 'stylesheet',
    syntax,
    options: {
      'output.field': snippetField,
    },
  });
}

function shouldAllowJsxAbbreviation(abbr: string): boolean {
  if (!abbr) return false;
  // Require at least one Emmet operator (., #, >, +, *, [, {, ^, () in JSX/TSX
  if (!/[.#>+*[{^()]/u.test(abbr)) return false;
  // Avoid hijacking relative import paths like ./utils or ../foo
  if (/^\.\.?\//u.test(abbr) || /[.#]\//u.test(abbr)) return false;
  // Avoid expanding plain JS property access like `obj.bar` unless it is a selector (`.cls`),
  // contains structural Emmet operators (`>`, `+`, `*`, `^`, `(`, `[`, `{`, `#`),
  // starts with an uppercase React component (`Card.p-4`), or targets a known HTML tag (`div.hero`).
  if (!/^[.#]/u.test(abbr) && !/[>+*[{^()#]/u.test(abbr)) {
    const head = abbr.split('.')[0] ?? '';
    const isUpperComponent = /^[A-Z][A-Za-z0-9]*$/u.test(head);
    if (!isUpperComponent && !KNOWN_MARKUP_TAGS.has(head)) {
      return false;
    }
  }
  return true;
}

export function expandEmmetAbbreviation(
  abbr: string,
  options: { readonly isJsx: boolean; readonly isStyle: boolean; readonly language?: string },
): string | null {
  const trimmed = abbr.trim();
  if (!trimmed || trimmed.length > 160) return null;

  if (options.isStyle) {
    try {
      const expanded = expandAbbreviation(trimmed, buildStyleConfig(options.language ?? 'css'));
      if (!expanded || expanded === trimmed) return null;
      return expanded;
    } catch {
      return null;
    }
  }

  if (options.isJsx && !shouldAllowJsxAbbreviation(trimmed)) {
    return null;
  }

  try {
    const expanded = expandAbbreviation(trimmed, buildMarkupConfig(options.isJsx));
    if (!expanded || expanded === trimmed) return null;
    return expanded;
  } catch {
    return null;
  }
}

function isJsxCapableModel(model: Monaco.editor.ITextModel): boolean {
  const path = model.uri.path.toLowerCase();
  if (path.endsWith('.tsx') || path.endsWith('.jsx')) return true;
  if (
    path.endsWith('.ts') ||
    path.endsWith('.js') ||
    path.endsWith('.mts') ||
    path.endsWith('.cts')
  ) {
    return false;
  }
  const lang = model.getLanguageId();
  return lang === 'typescript' || lang === 'javascript';
}

function extractEmmet(
  lineText: string,
  column: number,
  isStyle: boolean,
): { readonly token: string; readonly startColumn: number; readonly endColumn: number } | null {
  const extracted = extract(lineText, column - 1, {
    type: isStyle ? 'stylesheet' : 'markup',
  });
  if (!extracted || !extracted.abbreviation) return null;
  return {
    token: extracted.abbreviation,
    startColumn: extracted.start + 1,
    endColumn: extracted.end + 1,
  };
}

function indentMultilineText(text: string, leadingIndent: string): string {
  if (!leadingIndent) return text;
  const lines = text.split('\n');
  return lines.map((line, idx) => (idx === 0 ? line : `${leadingIndent}${line}`)).join('\n');
}

function stripSnippetPlaceholders(text: string): string {
  return text.replace(/\$\{\d+:([^}]*)\}/gu, '$1').replace(/\$\{\d+\}|\$\d+/gu, '');
}

interface SnippetControllerLike {
  insert?: (template: string, opts?: { overwriteBefore?: number; overwriteAfter?: number }) => void;
}

function getSnippetController(editor: Monaco.editor.ICodeEditor): SnippetControllerLike | null {
  const contrib = editor.getContribution('snippetController2');
  if (!contrib || typeof contrib !== 'object') return null;
  return contrib as SnippetControllerLike;
}

export const emmetExtension: MonacoClientExtension = {
  id: 'builtin.emmet',
  activate({ monaco, onDidMountEditor }) {
    const disposables: Monaco.IDisposable[] = [];

    for (const lang of MARKUP_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          triggerCharacters: [...MARKUP_TRIGGERS],
          provideCompletionItems(model, position) {
            const isJsx = lang !== 'html';
            if (isJsx && !isJsxCapableModel(model)) return null;
            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, false);
            if (!extracted) return null;
            const expanded = expandEmmetAbbreviation(extracted.token, { isJsx, isStyle: false });
            if (!expanded) return null;
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: 'Emmet Abbreviation',
                  documentation: {
                    value: `\`\`\`html\n${stripSnippetPlaceholders(expanded)}\n\`\`\``,
                  },
                  filterText: extracted.token,
                  preselect: true,
                  insertText: expanded,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: extracted.endColumn,
                  },
                },
              ],
            };
          },
        }),
      );
    }

    for (const lang of STYLE_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          triggerCharacters: [...STYLE_TRIGGERS],
          provideCompletionItems(model, position) {
            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, true);
            if (!extracted) return null;
            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: false,
              isStyle: true,
              language: lang,
            });
            if (!expanded) return null;
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: `Emmet: ${stripSnippetPlaceholders(expanded)}`,
                  filterText: extracted.token,
                  preselect: true,
                  insertText: expanded,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: extracted.endColumn,
                  },
                },
              ],
            };
          },
        }),
      );
    }

    const mountSub = onDidMountEditor((editor) => {
      return editor.addAction({
        id: 'atelier.emmet.expandAbbreviation',
        label: 'Emmet: Expand Abbreviation',
        keybindings: [monaco.KeyCode.Tab],
        precondition:
          'editorTextFocus && !editorTabMovesFocus && !inSnippetMode && !suggestWidgetVisible',
        run(ed) {
          const model = ed.getModel();
          const position = ed.getPosition();
          if (!model || !position) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const lang = model.getLanguageId();
          const isStyle = lang === 'css' || lang === 'scss' || lang === 'less';
          const isMarkup = lang === 'html' || isJsxCapableModel(model);
          if (!isStyle && !isMarkup) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const lineText = model.getLineContent(position.lineNumber);
          const extracted = extractEmmet(lineText, position.column, isStyle);
          const expanded = extracted
            ? expandEmmetAbbreviation(extracted.token, {
                isJsx: isMarkup && lang !== 'html',
                isStyle,
                language: lang,
              })
            : null;
          if (!extracted || !expanded) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const leadingIndent = /^\s*/u.exec(lineText)?.[0] ?? '';
          const indented = indentMultilineText(expanded, leadingIndent);
          const snippetController = getSnippetController(ed);
          if (snippetController?.insert) {
            const overwriteBefore = position.column - extracted.startColumn;
            const overwriteAfter = Math.max(0, extracted.endColumn - position.column);
            snippetController.insert(indented, { overwriteBefore, overwriteAfter });
            return;
          }
          const range = new monaco.Range(
            position.lineNumber,
            extracted.startColumn,
            position.lineNumber,
            extracted.endColumn,
          );
          ed.executeEdits('atelier.emmet', [
            { range, text: stripSnippetPlaceholders(indented), forceMoveMarkers: true },
          ]);
        },
      });
    });
    disposables.push(mountSub);

    return {
      dispose() {
        for (const d of disposables) d.dispose();
        disposables.length = 0;
      },
    };
  },
};
