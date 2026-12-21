/**
 * @file 基于官方 emmet（emmetio/emmet，与 VS Code 内置 Emmet 同源）的 Monaco 扩展适配器（builtin.emmet）。
 * @implementation 复用官方 extract/expand/resolveConfig 处理 HTML、JSX/TSX（className/htmlFor/tabIndex/Fragment/自定义组件）、Vue/Svelte/Astro 内嵌区块与完整 CSS/SCSS/LESS 缩写展开；支持词法上下文守卫、文档缩进自适应、多光标 Tab 展开、Wrap with Abbreviation、结构化标签编辑与安全数学求值，停用时完整 dispose。
 * @updated 2026-12-21T05:46:00-08:00
 */
import expandAbbreviation, { extract, resolveConfig } from 'emmet';
import type * as Monaco from 'monaco-editor';
import { registerEmmetEditingActions } from './emmet-actions';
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

const JSX_ATTR_NORMALIZATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\btabindex=/gu, 'tabIndex='],
  [/\breadonly(?==|\s|\/|>)/gu, 'readOnly'],
  [/\bmaxlength=/gu, 'maxLength='],
  [/\bminlength=/gu, 'minLength='],
  [/\bcolspan=/gu, 'colSpan='],
  [/\browspan=/gu, 'rowSpan='],
  [/\bautocomplete=/gu, 'autoComplete='],
  [/\bautofocus(?==|\s|\/|>)/gu, 'autoFocus'],
  [/\bspellcheck=/gu, 'spellCheck='],
];

function normalizeJsxAttributes(expanded: string): string {
  return expanded.replace(/<[^>]+>/gu, (tag) => {
    let next = tag;
    for (const [pattern, replacement] of JSX_ATTR_NORMALIZATIONS) {
      next = next.replace(pattern, replacement);
    }
    return next;
  });
}

function snippetField(index: number, placeholder: string): string {
  return placeholder ? `\${${index}:${placeholder}}` : `\${${index}}`;
}

function buildMarkupConfig(
  isJsx: boolean,
  options?: {
    readonly indent?: string;
    readonly defaultLang?: string;
    readonly text?: string | string[];
  },
) {
  const indent = options?.indent ?? '  ';
  const lang = options?.defaultLang?.trim() || 'en';
  return resolveConfig({
    type: 'markup',
    syntax: isJsx ? 'jsx' : 'html',
    variables: { lang },
    ...(options?.text !== undefined ? { text: options.text } : {}),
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

function shouldAllowJsxAbbreviation(abbr: string, allowBareKnownTag = false): boolean {
  if (!abbr) return false;
  if (abbr === 'frag') return true;
  if (!/[.#>+*[{^()]/u.test(abbr)) {
    return allowBareKnownTag && KNOWN_MARKUP_TAGS.has(abbr);
  }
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

export interface EmbeddedBlockContext {
  readonly mode: HtmlEmbeddedMode;
  readonly styleLanguage: 'css' | 'scss' | 'less';
}

export function detectEmbeddedBlockContext(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): EmbeddedBlockContext {
  const before = readScanPrefix(model, position.lineNumber, position.column);
  let mode: HtmlEmbeddedMode = 'markup';
  let styleLanguage: 'css' | 'scss' | 'less' = 'css';
  const tagRegex = /<(\/?)(style|script|template)\b([^>]*)>/giu;
  let match: RegExpExecArray | null = tagRegex.exec(before);
  while (match !== null) {
    const isClosing = match[1] === '/';
    const tagName = (match[2] ?? '').toLowerCase();
    const attrs = match[3] ?? '';
    if (isClosing) {
      if ((tagName === 'style' && mode === 'style') || (tagName === 'script' && mode === 'script')) {
        mode = 'markup';
        styleLanguage = 'css';
      }
    } else if (tagName === 'template') {
      mode = 'markup';
    } else if (mode === 'markup') {
      if (tagName === 'style') {
        mode = 'style';
        const langMatch = /\blang\s*=\s*["']?(scss|less|css)["']?/iu.exec(attrs);
        const parsedLang = langMatch?.[1]?.toLowerCase();
        styleLanguage = parsedLang === 'scss' ? 'scss' : parsedLang === 'less' ? 'less' : 'css';
      } else {
        mode = 'script';
      }
    }
    match = tagRegex.exec(before);
  }
  return { mode, styleLanguage };
}

export function detectHtmlEmbeddedMode(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): HtmlEmbeddedMode {
  return detectEmbeddedBlockContext(model, position).mode;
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
    readonly defaultLang?: string;
    readonly allowBareKnownTag?: boolean;
    readonly wrapText?: string;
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

  if (options.isJsx && trimmed === 'frag') {
    const inner = options.wrapText ?? '${1}';
    return `<>${inner}</>`;
  }

  if (
    options.isJsx &&
    options.wrapText === undefined &&
    !shouldAllowJsxAbbreviation(trimmed, options.allowBareKnownTag)
  ) {
    return null;
  }

  try {
    const expanded = expandAbbreviation(
      trimmed,
      buildMarkupConfig(options.isJsx, {
        indent: options.indent,
        defaultLang: options.defaultLang,
        text: options.wrapText,
      }),
    );
    if (!expanded || expanded === trimmed) return null;
    return options.isJsx ? normalizeJsxAttributes(expanded) : expanded;
  } catch {
    return null;
  }
}

export function wrapSelectionWithEmmet(
  model: Monaco.editor.ITextModel,
  selection: Monaco.IRange,
  abbreviation: string,
  defaultLang = 'en',
): string | null {
  const selected = model.getValueInRange(selection);
  const lang = model.getLanguageId();
  const isJsx = lang !== 'html' && isJsxCapableModel(model);
  const indent = resolveModelIndent(model);
  const firstLine = model.getLineContent(selection.startLineNumber);
  const leadingIndent = /^\s*/u.exec(firstLine)?.[0] ?? '';

  const dedented = selected
    .split('\n')
    .map((line) => (leadingIndent && line.startsWith(leadingIndent) ? line.slice(leadingIndent.length) : line))
    .join('\n');

  const wrapped = expandEmmetAbbreviation(abbreviation, {
    isJsx,
    isStyle: false,
    indent,
    defaultLang,
    allowBareKnownTag: true,
    wrapText: dedented,
  });
  if (!wrapped) return null;
  return indentMultilineText(stripSnippetPlaceholders(wrapped), leadingIndent);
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

function isHtmlOrSfcModel(model: Monaco.editor.ITextModel): boolean {
  const lang = model.getLanguageId();
  if (lang === 'html') return true;
  const path = model.uri.path.toLowerCase();
  return path.endsWith('.html') || path.endsWith('.vue') || path.endsWith('.svelte') || path.endsWith('.astro');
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
  readonly defaultLang: string;
}

function parseEmmetSettings(raw: Readonly<Record<string, unknown>>): EmmetExtensionSettings {
  const rawLang = typeof raw.defaultLang === 'string' ? raw.defaultLang.trim() : '';
  return {
    triggerExpansionOnTab: raw.triggerExpansionOnTab !== false,
    showAbbreviationSuggestions: raw.showAbbreviationSuggestions !== false,
    defaultLang: rawLang || 'en',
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

interface ResolvedTabExpansion {
  readonly position: Monaco.Position;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly expanded: string;
  readonly lineText: string;
}

function resolveTabExpansionAtPosition(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  settings: EmmetExtensionSettings,
): ResolvedTabExpansion | null {
  const lang = model.getLanguageId();
  let isStyle = lang === 'css' || lang === 'scss' || lang === 'less';
  let styleLanguage: string = lang;
  const isHtmlLike = isHtmlOrSfcModel(model);
  let isMarkup = isHtmlLike || isJsxCapableModel(model);
  if (!isStyle && !isMarkup) return null;

  if (isHtmlLike) {
    const embedded = detectEmbeddedBlockContext(model, position);
    if (embedded.mode === 'script') return null;
    if (embedded.mode === 'style') {
      isStyle = true;
      isMarkup = false;
      styleLanguage = embedded.styleLanguage;
    }
  }

  if (isStyle && !isInsideCssDeclarationBlock(model, position)) return null;

  const lineText = model.getLineContent(position.lineNumber);
  const extracted = extractEmmet(lineText, position.column, isStyle);
  const isJsx = isMarkup && !isHtmlLike;
  if (
    !extracted ||
    isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
      isJsx,
      isStyle,
    })
  ) {
    return null;
  }

  const expanded = expandEmmetAbbreviation(extracted.token, {
    isJsx,
    isStyle,
    language: isStyle ? styleLanguage : lang,
    indent: resolveModelIndent(model),
    defaultLang: settings.defaultLang,
    allowBareKnownTag: true,
  });
  if (!expanded) return null;

  return {
    position,
    startColumn: extracted.startColumn,
    endColumn: extracted.endColumn,
    expanded,
    lineText,
  };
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
            const isHtmlLike = isHtmlOrSfcModel(model);
            const isJsx = !isHtmlLike;
            if (isJsx && !isJsxCapableModel(model)) return null;

            let effectiveStyle = false;
            let styleLanguage: 'css' | 'scss' | 'less' = 'css';
            if (isHtmlLike) {
              const embedded = detectEmbeddedBlockContext(model, position);
              if (embedded.mode === 'script') return null;
              if (embedded.mode === 'style') {
                if (!isInsideCssDeclarationBlock(model, position)) return null;
                effectiveStyle = true;
                styleLanguage = embedded.styleLanguage;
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
              language: effectiveStyle ? styleLanguage : lang,
              indent: resolveModelIndent(model),
              defaultLang: settings.defaultLang,
            });
            if (!expanded) return null;

            const preview = stripSnippetPlaceholders(expanded);
            const docLang = effectiveStyle ? styleLanguage : isJsx ? 'tsx' : 'html';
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
      const tabAction = editor.addAction({
        id: 'atelier.emmet.expandAbbreviation',
        label: 'Emmet: Expand Abbreviation',
        keybindings: [monaco.KeyCode.Tab],
        precondition:
          'editorTextFocus && !editorTabMovesFocus && !editorHasSelection && !inSnippetMode && !suggestWidgetVisible && !inlineSuggestionVisible',
        run(ed) {
          const model = ed.getModel();
          const selections = ed.getSelections() ?? (ed.getSelection() ? [ed.getSelection()] : []);
          const validSelections = selections.filter((s): s is Monaco.Selection => Boolean(s));
          if (
            !settings.triggerExpansionOnTab ||
            !model ||
            validSelections.length === 0 ||
            validSelections.some((s) => !s.isEmpty())
          ) {
            ed.trigger('emmet', 'tab', null);
            return;
          }

          // Multi-cursor atomic expansion (single undo step).
          if (validSelections.length > 1) {
            const resolved: ResolvedTabExpansion[] = [];
            for (const sel of validSelections) {
              const item = resolveTabExpansionAtPosition(model, sel.getPosition(), settings);
              if (!item) {
                ed.trigger('emmet', 'tab', null);
                return;
              }
              resolved.push(item);
            }
            const edits: Monaco.editor.IIdentifiedSingleEditOperation[] = resolved.map((item) => {
              const leadingIndent = /^\s*/u.exec(item.lineText)?.[0] ?? '';
              const indented = indentMultilineText(item.expanded, leadingIndent);
              return {
                range: new monaco.Range(
                  item.position.lineNumber,
                  item.startColumn,
                  item.position.lineNumber,
                  item.endColumn,
                ),
                text: stripSnippetPlaceholders(indented),
                forceMoveMarkers: true,
              };
            });
            ed.executeEdits('atelier.emmet', edits);
            return;
          }

          const position = validSelections[0]?.getPosition();
          if (!position) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const resolved = resolveTabExpansionAtPosition(model, position, settings);
          if (!resolved) {
            ed.trigger('emmet', 'tab', null);
            return;
          }

          const snippetController = getSnippetController(ed);
          if (snippetController?.insert) {
            const overwriteBefore = position.column - resolved.startColumn;
            const overwriteAfter = Math.max(0, resolved.endColumn - position.column);
            snippetController.insert(resolved.expanded, { overwriteBefore, overwriteAfter });
            return;
          }
          const leadingIndent = /^\s*/u.exec(resolved.lineText)?.[0] ?? '';
          const indented = indentMultilineText(resolved.expanded, leadingIndent);
          const range = new monaco.Range(
            position.lineNumber,
            resolved.startColumn,
            position.lineNumber,
            resolved.endColumn,
          );
          ed.executeEdits('atelier.emmet', [
            { range, text: stripSnippetPlaceholders(indented), forceMoveMarkers: true },
          ]);
        },
      });

      const editingActions = registerEmmetEditingActions({
        monaco,
        editor,
        wrapSelection: (model, selection, abbr) =>
          wrapSelectionWithEmmet(model, selection, abbr, settings.defaultLang),
      });

      return {
        dispose() {
          tabAction.dispose();
          editingActions.dispose();
        },
      };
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
