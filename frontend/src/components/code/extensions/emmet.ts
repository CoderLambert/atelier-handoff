/**
 * @file 基于官方 emmet（emmetio/emmet，与 VS Code 内置 Emmet 同源）的 Monaco 扩展适配器（builtin.emmet）。
 * @implementation 复用官方 extract/expand/resolveConfig 处理 HTML、JSX/TSX（className、自定义组件、分组、^ 爬升、隐式标签、$ 编号）与完整 CSS/SCSS/LESS 缩写展开；内置词法上下文守卫、HTML 内嵌 <style>/<script> 分流、文档缩进自适应、补全预览、无冲突 Tab 键展开及设置项热更新，停用时完整 dispose。
 * @updated 2026-12-21T05:33:00-08:00
 */
import expandAbbreviation, { extract, resolveConfig } from 'emmet';
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension } from './types';

const MARKUP_LANGUAGES = ['html', 'typescript', 'javascript'] as const;
const STYLE_LANGUAGES = ['css', 'scss', 'less'] as const;
const MARKUP_TRIGGERS = [
  '>',
  '.',
  '#',
  '*',
  '+',
  '}',
  ']',
  ':',
  '^',
  ')',
  '$',
  '!',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
] as const;
const STYLE_TRIGGERS = [':', '-', '!', '%', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const CONTEXT_SCAN_LINES = 60;
const MAX_INLINE_DETAIL_PREVIEW_LENGTH = 64;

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

function buildMarkupConfig(isJsx: boolean, indent = '  ') {
  return resolveConfig({
    type: 'markup',
    syntax: isJsx ? 'jsx' : 'html',
    options: {
      'output.indent': indent,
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

const JS_BUILTIN_GLOBALS = new Set([
  'Array',
  'BigInt',
  'Boolean',
  'Date',
  'Error',
  'Function',
  'Intl',
  'JSON',
  'Map',
  'Math',
  'Number',
  'Object',
  'Promise',
  'Proxy',
  'React',
  'Reflect',
  'RegExp',
  'Set',
  'String',
  'Symbol',
  'URL',
  'WeakMap',
  'WeakSet',
]);

function shouldAllowJsxAbbreviation(abbr: string): boolean {
  if (!abbr) return false;
  if (!/[.#>+*[{^()]/u.test(abbr)) return false;
  if (/^\.\.?\//u.test(abbr) || /[.#]\//u.test(abbr)) return false;
  if (!/^[.#]/u.test(abbr) && !/[>+*[{^()#]/u.test(abbr)) {
    const head = abbr.split('.')[0] ?? '';
    if (JS_BUILTIN_GLOBALS.has(head)) return false;
    const isUpperComponent = /^[A-Z][A-Za-z0-9]*$/u.test(head);
    if (!isUpperComponent && !KNOWN_MARKUP_TAGS.has(head)) {
      return false;
    }
  }
  return true;
}

export function resolveModelIndent(model: Monaco.editor.ITextModel): string {
  if (typeof model.getOptions !== 'function') return '  ';
  const opts = model.getOptions();
  if (opts.insertSpaces === false) return '\t';
  const tabSize =
    typeof opts.tabSize === 'number' && Number.isFinite(opts.tabSize) && opts.tabSize > 0
      ? Math.min(8, Math.floor(opts.tabSize))
      : 2;
  return ' '.repeat(tabSize);
}

function readScanPrefix(
  model: Monaco.editor.ITextModel,
  lineNumber: number,
  endColumn: number,
): string {
  const startLine = Math.max(1, lineNumber - CONTEXT_SCAN_LINES);
  return model.getValueInRange({
    startLineNumber: startLine,
    startColumn: 1,
    endLineNumber: lineNumber,
    endColumn: Math.max(1, endColumn),
  });
}

export type HtmlEmbeddedMode = 'markup' | 'style' | 'script';

export function detectHtmlEmbeddedMode(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): HtmlEmbeddedMode {
  const before = readScanPrefix(model, position.lineNumber, position.column);
  let mode: HtmlEmbeddedMode = 'markup';
  const tagRegex = /<(\/?)(style|script)\b[^>]*>/giu;
  let match: RegExpExecArray | null = tagRegex.exec(before);
  while (match !== null) {
    const isClosing = match[1] === '/';
    const tagName = (match[2] ?? '').toLowerCase();
    if (isClosing) {
      if ((tagName === 'style' && mode === 'style') || (tagName === 'script' && mode === 'script')) {
        mode = 'markup';
      }
    } else if (mode === 'markup') {
      mode = tagName === 'style' ? 'style' : 'script';
    }
    match = tagRegex.exec(before);
  }
  return mode;
}

export function isInsideCssDeclarationBlock(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): boolean {
  const before = readScanPrefix(model, position.lineNumber, position.column);
  let depth = 0;
  let inBlockComment = false;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < before.length; i += 1) {
    const ch = before[i];
    const next = before[i + 1];

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote || ch === '\n') {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  return depth > 0;
}

export function isInSuppressedContext(
  model: Monaco.editor.ITextModel,
  lineNumber: number,
  columnBeforeAbbreviation: number,
  options: { readonly isJsx: boolean; readonly isStyle: boolean },
): boolean {
  const before = readScanPrefix(model, lineNumber, columnBeforeAbbreviation);
  let inLineComment = false;
  let inBlockComment = false;
  let inHtmlComment = false;
  let quote: "'" | '"' | '`' | null = null;
  let inOpenTag = false;
  let tagBraceDepth = 0;

  for (let i = 0; i < before.length; i += 1) {
    const ch = before[i] ?? '';
    const next = before[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inHtmlComment) {
      if (ch === '-' && next === '-' && before[i + 2] === '>') {
        inHtmlComment = false;
        i += 2;
      }
      continue;
    }

    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      } else if (ch === '\n' && quote !== '`') {
        quote = null;
      }
      continue;
    }

    if (
      !options.isStyle &&
      ch === '<' &&
      next === '!' &&
      before[i + 2] === '-' &&
      before[i + 3] === '-'
    ) {
      inHtmlComment = true;
      i += 3;
      continue;
    }

    if ((options.isJsx || options.isStyle) && ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }

    if (options.isJsx && ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (options.isStyle) {
      if (ch === "'" || ch === '"') {
        quote = ch;
      }
      continue;
    }

    // Track HTML/JSX opening tags (<div ...>) so attributes don't trigger markup Emmet.
    if (inOpenTag) {
      if (ch === "'" || ch === '"' || (options.isJsx && ch === '`')) {
        quote = ch;
        continue;
      }
      if (options.isJsx && ch === '{') {
        tagBraceDepth += 1;
        continue;
      }
      if (options.isJsx && ch === '}' && tagBraceDepth > 0) {
        tagBraceDepth -= 1;
        continue;
      }
      if (ch === '>' && tagBraceDepth === 0 && before[i - 1] !== '=') {
        inOpenTag = false;
      }
      continue;
    }

    if (ch === '<' && /[A-Za-z_]/u.test(next)) {
      inOpenTag = true;
      tagBraceDepth = 0;
      continue;
    }

    // Only track JS/TS string literals outside raw HTML text (so apostrophes in HTML text don't suppress).
    if (options.isJsx && (ch === "'" || ch === '"' || ch === '`')) {
      quote = ch;
    }
  }

  return inLineComment || inBlockComment || inHtmlComment || quote !== null || inOpenTag;
}

export function expandEmmetAbbreviation(
  abbr: string,
  options: {
    readonly isJsx: boolean;
    readonly isStyle: boolean;
    readonly language?: string;
    readonly indent?: string;
  },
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
    const expanded = expandAbbreviation(trimmed, buildMarkupConfig(options.isJsx, options.indent));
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

function formatMarkupCompletionDetail(preview: string): string {
  if (!preview.includes('\n') && preview.length <= MAX_INLINE_DETAIL_PREVIEW_LENGTH) {
    return `Emmet: ${preview}`;
  }
  return 'Emmet Abbreviation';
}

interface EmmetExtensionSettings {
  readonly triggerExpansionOnTab: boolean;
  readonly showAbbreviationSuggestions: boolean;
}

function parseEmmetSettings(raw: Readonly<Record<string, unknown>>): EmmetExtensionSettings {
  return {
    triggerExpansionOnTab: raw.triggerExpansionOnTab !== false,
    showAbbreviationSuggestions: raw.showAbbreviationSuggestions !== false,
  };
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
  activate({ monaco, getSettings, onDidChangeSettings, onDidMountEditor }) {
    const disposables: Monaco.IDisposable[] = [];
    let settings = parseEmmetSettings(getSettings());
    disposables.push(
      onDidChangeSettings((next) => {
        settings = parseEmmetSettings(next);
      }),
    );

    for (const lang of MARKUP_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          triggerCharacters: [...MARKUP_TRIGGERS],
          provideCompletionItems(model, position) {
            if (!settings.showAbbreviationSuggestions) return null;
            const isJsx = lang !== 'html';
            if (isJsx && !isJsxCapableModel(model)) return null;

            let effectiveStyle = false;
            if (!isJsx) {
              const htmlMode = detectHtmlEmbeddedMode(model, position);
              if (htmlMode === 'script') return null;
              if (htmlMode === 'style') {
                if (!isInsideCssDeclarationBlock(model, position)) return null;
                effectiveStyle = true;
              }
            }

            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, effectiveStyle);
            if (!extracted) return null;
            if (
              isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
                isJsx,
                isStyle: effectiveStyle,
              })
            ) {
              return null;
            }

            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: isJsx && !effectiveStyle,
              isStyle: effectiveStyle,
              language: effectiveStyle ? 'css' : lang,
              indent: resolveModelIndent(model),
            });
            if (!expanded) return null;

            const preview = stripSnippetPlaceholders(expanded);
            const docLang = effectiveStyle ? 'css' : isJsx ? 'tsx' : 'html';
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: effectiveStyle
                    ? `Emmet: ${preview}`
                    : formatMarkupCompletionDetail(preview),
                  documentation: {
                    value: `\`\`\`${docLang}\n${preview}\n\`\`\``,
                  },
                  filterText: extracted.token,
                  preselect: effectiveStyle || !isJsx || /[>#*+^()]/u.test(extracted.token),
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
            if (!settings.showAbbreviationSuggestions) return null;
            if (!isInsideCssDeclarationBlock(model, position)) return null;
            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, true);
            if (!extracted) return null;
            if (
              isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
                isJsx: false,
                isStyle: true,
              })
            ) {
              return null;
            }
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
          'editorTextFocus && !editorTabMovesFocus && !editorHasSelection && !inSnippetMode && !suggestWidgetVisible',
        run(ed) {
          const model = ed.getModel();
          const position = ed.getPosition();
          const selection = ed.getSelection();
          if (
            !settings.triggerExpansionOnTab ||
            !model ||
            !position ||
            (selection && !selection.isEmpty())
          ) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const lang = model.getLanguageId();
          let isStyle = lang === 'css' || lang === 'scss' || lang === 'less';
          let isMarkup = lang === 'html' || isJsxCapableModel(model);
          if (!isStyle && !isMarkup) {
            ed.trigger('emmet', 'tab', null);
            return;
          }

          if (lang === 'html') {
            const htmlMode = detectHtmlEmbeddedMode(model, position);
            if (htmlMode === 'script') {
              ed.trigger('emmet', 'tab', null);
              return;
            }
            if (htmlMode === 'style') {
              isStyle = true;
              isMarkup = false;
            }
          }

          if (isStyle && !isInsideCssDeclarationBlock(model, position)) {
            ed.trigger('emmet', 'tab', null);
            return;
          }

          const lineText = model.getLineContent(position.lineNumber);
          const extracted = extractEmmet(lineText, position.column, isStyle);
          const isJsx = isMarkup && lang !== 'html';
          if (
            !extracted ||
            isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
              isJsx,
              isStyle,
            })
          ) {
            ed.trigger('emmet', 'tab', null);
            return;
          }

          const expanded = expandEmmetAbbreviation(extracted.token, {
            isJsx,
            isStyle,
            language: isStyle && lang === 'html' ? 'css' : lang,
            indent: resolveModelIndent(model),
          });
          if (!expanded) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const snippetController = getSnippetController(ed);
          if (snippetController?.insert) {
            const overwriteBefore = position.column - extracted.startColumn;
            const overwriteAfter = Math.max(0, extracted.endColumn - position.column);
            snippetController.insert(expanded, { overwriteBefore, overwriteAfter });
            return;
          }
          const leadingIndent = /^\s*/u.exec(lineText)?.[0] ?? '';
          const indented = indentMultilineText(expanded, leadingIndent);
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
