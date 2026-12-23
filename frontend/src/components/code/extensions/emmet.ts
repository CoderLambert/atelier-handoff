/**
 * @file 基于官方 emmet（emmetio/emmet，与 VS Code 内置 Emmet 同源）的 Monaco 扩展适配器（builtin.emmet）。
 * @implementation 复用官方 extract/expand/resolveConfig 处理 HTML、JSX/TSX（className/htmlFor/tabIndex/Fragment/自定义组件）、Vue/Svelte/Astro 内嵌区块与完整 CSS/SCSS/LESS 缩写展开；支持词法上下文守卫、文档缩进自适应、多光标 Tab 展开、Wrap with Abbreviation、结构化标签编辑与安全数学求值，停用时完整 dispose。
 * @updated 2026-12-21T05:56:00-08:00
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
const STYLE_TRIGGERS = [
  ':',
  '-',
  '!',
  '%',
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

const CONTEXT_SCAN_LINES = 60;
const EMBEDDED_SCAN_LINES = 2000;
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

const JSX_ATTR_NAME_MAP: Readonly<Record<string, string>> = {
  tabindex: 'tabIndex',
  readonly: 'readOnly',
  maxlength: 'maxLength',
  minlength: 'minLength',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  autocomplete: 'autoComplete',
  autofocus: 'autoFocus',
  spellcheck: 'spellCheck',
};

function normalizeJsxAttributes(expanded: string): string {
  const len = expanded.length;
  let out = '';
  let i = 0;

  while (i < len) {
    if (expanded[i] !== '<') {
      out += expanded[i];
      i += 1;
      continue;
    }

    // Skip HTML comments or closing tags verbatim.
    if (expanded.startsWith('<!--', i)) {
      const end = expanded.indexOf('-->', i + 4);
      const stop = end === -1 ? len : end + 3;
      out += expanded.slice(i, stop);
      i = stop;
      continue;
    }
    if (expanded[i + 1] === '/' || !/[A-Za-z_]/u.test(expanded[i + 1] ?? '')) {
      out += expanded[i];
      i += 1;
      continue;
    }

    // Opening tag: copy `<` and tag name.
    let j = i + 1;
    while (j < len && /[A-Za-z0-9_.:-]/u.test(expanded[j] ?? '')) j += 1;
    out += expanded.slice(i, j);
    i = j;

    // Walk attributes inside opening tag until closing `>`.
    while (i < len) {
      const ch = expanded[i] ?? '';
      if (/\s/u.test(ch)) {
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '>') {
        out += ch;
        i += 1;
        break;
      }
      if (ch === '/' && expanded[i + 1] === '>') {
        out += '/>';
        i += 2;
        break;
      }
      // Read exact attribute name token.
      if (/[A-Za-z_:]/u.test(ch)) {
        const nameStart = i;
        while (i < len && /[A-Za-z0-9_.:-]/u.test(expanded[i] ?? '')) i += 1;
        const attrName = expanded.slice(nameStart, i);
        out += JSX_ATTR_NAME_MAP[attrName] ?? attrName;

        // Copy optional whitespace + `=` + attribute value verbatim.
        let k = i;
        while (k < len && /\s/u.test(expanded[k] ?? '')) k += 1;
        if (expanded[k] === '=') {
          k += 1;
          while (k < len && /\s/u.test(expanded[k] ?? '')) k += 1;
          const valStart = k;
          const quote = expanded[valStart];
          if (quote === '"' || quote === "'") {
            k += 1;
            while (k < len) {
              if (expanded[k] === '\\') {
                k += 2;
                continue;
              }
              if (expanded[k] === quote) {
                k += 1;
                break;
              }
              k += 1;
            }
          } else if (quote === '{') {
            let depth = 0;
            let innerQuote: "'" | '"' | '`' | null = null;
            while (k < len) {
              const vc = expanded[k] ?? '';
              if (innerQuote) {
                if (vc === '\\') {
                  k += 2;
                  continue;
                }
                if (vc === innerQuote) innerQuote = null;
                k += 1;
                continue;
              }
              if (vc === "'" || vc === '"' || vc === '`') {
                innerQuote = vc;
              } else if (vc === '{') {
                depth += 1;
              } else if (vc === '}') {
                depth -= 1;
                if (depth === 0) {
                  k += 1;
                  break;
                }
              }
              k += 1;
            }
          } else {
            while (k < len && !/[\s/>]/u.test(expanded[k] ?? '')) k += 1;
          }
          out += expanded.slice(i, k);
          i = k;
        }
        continue;
      }
      out += ch;
      i += 1;
    }
  }

  return out;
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

function buildStyleConfig(lang: string, indent = '  ') {
  const syntax = lang === 'scss' ? 'scss' : lang === 'less' ? 'less' : 'css';
  return resolveConfig({
    type: 'stylesheet',
    syntax,
    options: {
      'output.indent': indent,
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
  maxLines = CONTEXT_SCAN_LINES,
): string {
  const startLine = Math.max(1, lineNumber - maxLines);
  return model.getValueInRange({
    startLineNumber: startLine,
    startColumn: 1,
    endLineNumber: lineNumber,
    endColumn: Math.max(1, endColumn),
  });
}

function prevNonWhitespaceChar(source: string, index: number): string {
  for (let k = index - 1; k >= 0; k -= 1) {
    const ch = source[k] ?? '';
    if (!/\s/u.test(ch)) return ch;
  }
  return '';
}

function canStartJsRegex(prevChar: string): boolean {
  return prevChar === '' || '([=,;:!?&|+-*%^~{'.includes(prevChar);
}

function skipJsRegexLiteral(source: string, startIndex: number): number | null {
  const len = source.length;
  let inCharClass = false;
  for (let k = startIndex + 1; k < len; k += 1) {
    const ch = source[k] ?? '';
    if (ch === '\n' || ch === '\r') return null;
    if (ch === '\\') {
      k += 1;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === ']') {
      inCharClass = false;
      continue;
    }
    if (ch === '/' && !inCharClass) {
      let end = k + 1;
      while (end < len && /[a-z]/iu.test(source[end] ?? '')) end += 1;
      return end;
    }
  }
  return null;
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
  const before = readScanPrefix(model, position.lineNumber, position.column, EMBEDDED_SCAN_LINES);
  const len = before.length;
  let mode: HtmlEmbeddedMode = 'markup';
  let styleLanguage: 'css' | 'scss' | 'less' = 'css';
  let i = 0;

  while (i < len) {
    if (mode === 'markup') {
      if (before.startsWith('<!--', i)) {
        const end = before.indexOf('-->', i + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (before[i] === '<') {
        const rest = before.slice(i);
        const openMatch = /^<(style|script|template)(?=[\s/>])([^>]*)>/iu.exec(rest);
        if (openMatch) {
          const tagName = (openMatch[1] ?? '').toLowerCase();
          const attrs = openMatch[2] ?? '';
          const selfClosing = /\/\s*$/u.test(attrs);
          i += openMatch[0].length;
          if (!selfClosing) {
            if (tagName === 'style') {
              mode = 'style';
              const langMatch = /\blang\s*=\s*["']?(scss|less|css)["']?/iu.exec(attrs);
              const parsedLang = langMatch?.[1]?.toLowerCase();
              styleLanguage =
                parsedLang === 'scss' ? 'scss' : parsedLang === 'less' ? 'less' : 'css';
            } else if (tagName === 'script') {
              mode = 'script';
            } else {
              mode = 'markup';
            }
          }
          continue;
        }
      }
      i += 1;
      continue;
    }

    // Inside <style> or <script>: skip comments and string literals before matching closing tag.
    const ch = before[i] ?? '';
    const next = before[i + 1] ?? '';

    if (ch === '/' && next === '*') {
      const end = before.indexOf('*/', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (
      ch === '/' &&
      next === '/' &&
      (mode === 'script' || styleLanguage === 'scss' || styleLanguage === 'less')
    ) {
      const nl = before.indexOf('\n', i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || (mode === 'script' && ch === '`')) {
      const q = ch;
      i += 1;
      while (i < len) {
        const sc = before[i] ?? '';
        if (sc === '\\') {
          i += 2;
          continue;
        }
        if (sc === q) {
          i += 1;
          break;
        }
        if (sc === '\n' && q !== '`') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (ch === '<' && next === '/') {
      const rest = before.slice(i);
      const closeMatch =
        mode === 'style' ? /^<\/style\s*>/iu.exec(rest) : /^<\/script\s*>/iu.exec(rest);
      if (closeMatch) {
        mode = 'markup';
        styleLanguage = 'css';
        i += closeMatch[0].length;
        continue;
      }
    }
    i += 1;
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
  options?: { readonly allowLineComments?: boolean },
): boolean {
  const before = readScanPrefix(model, position.lineNumber, position.column);
  let depth = 0;
  let inBlockComment = false;
  let inLineComment = false;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < before.length; i += 1) {
    const ch = before[i];
    const next = before[i + 1];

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

    if (options?.allowLineComments && ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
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
  options: {
    readonly isJsx: boolean;
    readonly isStyle: boolean;
    readonly allowLineComments?: boolean;
  },
): boolean {
  const before = readScanPrefix(model, lineNumber, columnBeforeAbbreviation);
  let inLineComment = false;
  let inBlockComment = false;
  let inHtmlComment = false;
  let quote: "'" | '"' | '`' | null = null;
  const templateBraceStack: number[] = [];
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
      if (quote === '`' && ch === '$' && next === '{') {
        templateBraceStack.push(0);
        quote = null;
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

    if ((options.isJsx || options.allowLineComments) && ch === '/' && next === '/') {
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

    // Track template-literal `${ ... }` nesting so nested backticks don't desync quote state.
    if (options.isJsx && templateBraceStack.length > 0) {
      if (ch === '{') {
        const top = templateBraceStack[templateBraceStack.length - 1] ?? 0;
        templateBraceStack[templateBraceStack.length - 1] = top + 1;
        if (inOpenTag) tagBraceDepth += 1;
        continue;
      }
      if (ch === '}') {
        const top = templateBraceStack[templateBraceStack.length - 1] ?? 0;
        if (top === 0) {
          templateBraceStack.pop();
          quote = '`';
        } else {
          templateBraceStack[templateBraceStack.length - 1] = top - 1;
          if (inOpenTag && tagBraceDepth > 0) tagBraceDepth -= 1;
        }
        continue;
      }
    }

    // Skip JS regex literals (e.g. /`/) so backticks or quotes inside regexes don't leak.
    if (
      options.isJsx &&
      !inOpenTag &&
      ch === '/' &&
      next !== '/' &&
      next !== '*' &&
      canStartJsRegex(prevNonWhitespaceChar(before, i))
    ) {
      const regexEnd = skipJsRegexLiteral(before, i);
      if (regexEnd !== null) {
        i = regexEnd - 1;
        continue;
      }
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
      if (options.isJsx && ch === ';' && tagBraceDepth === 0) {
        inOpenTag = false;
        continue;
      }
      if (ch === '>' && tagBraceDepth === 0 && before[i - 1] !== '=') {
        inOpenTag = false;
      }
      continue;
    }

    if (ch === '<' && /[A-Za-z_]/u.test(next)) {
      const prev = prevNonWhitespaceChar(before, i);
      if (!options.isJsx || !/[A-Za-z0-9_)\]]/u.test(prev)) {
        inOpenTag = true;
        tagBraceDepth = 0;
        continue;
      }
    }

    if (options.isJsx && (ch === "'" || ch === '"' || ch === '`')) {
      quote = ch;
    }
  }

  return inLineComment || inBlockComment || inHtmlComment || quote !== null || inOpenTag;
}

const JS_PREFIX_KEYWORD_RE =
  /(?:^|[^\w$])(const|let|var|return|function|class|import|export|from|type|interface|new|typeof|void|delete|throw|await|yield|case|default|extends|implements|in|of|as|else|do)\s+$/u;
const JS_PREFIX_PUNCT_RE = /[=:,(\[{.&|!?;+\-*/%^~]\s*$/u;

export function isLikelyJsxTextContext(
  model: Monaco.editor.ITextModel,
  lineNumber: number,
  startColumn: number,
): boolean {
  const linePrefix = model.getLineContent(lineNumber).slice(0, Math.max(0, startColumn - 1));
  if (
    JS_PREFIX_KEYWORD_RE.test(linePrefix) ||
    JS_PREFIX_PUNCT_RE.test(linePrefix) ||
    /=>\s*$/u.test(linePrefix)
  ) {
    return false;
  }

  const before = readScanPrefix(model, lineNumber, startColumn, 200);
  const len = before.length;
  let tagDepth = 0;
  let jsxExprBraceDepth = 0;
  const templateBraceStack: number[] = [];
  let inLineComment = false;
  let inBlockComment = false;
  let quote: "'" | '"' | '`' | null = null;
  let i = 0;

  while (i < len) {
    const ch = before[i] ?? '';
    const next = before[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (quote === '`' && ch === '$' && next === '{') {
        templateBraceStack.push(0);
        quote = null;
        i += 2;
        continue;
      }
      if (ch === quote || (ch === '\n' && quote !== '`')) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      i += 1;
      continue;
    }
    if (templateBraceStack.length > 0) {
      if (ch === '{') {
        const top = templateBraceStack[templateBraceStack.length - 1] ?? 0;
        templateBraceStack[templateBraceStack.length - 1] = top + 1;
        i += 1;
        continue;
      }
      if (ch === '}') {
        const top = templateBraceStack[templateBraceStack.length - 1] ?? 0;
        if (top === 0) {
          templateBraceStack.pop();
          quote = '`';
        } else {
          templateBraceStack[templateBraceStack.length - 1] = top - 1;
        }
        i += 1;
        continue;
      }
    }

    if (
      ch === '/' &&
      next !== '/' &&
      next !== '*' &&
      canStartJsRegex(prevNonWhitespaceChar(before, i))
    ) {
      const regexEnd = skipJsRegexLiteral(before, i);
      if (regexEnd !== null) {
        i = regexEnd;
        continue;
      }
    }

    if (tagDepth > 0 && ch === '{') {
      jsxExprBraceDepth += 1;
      i += 1;
      continue;
    }
    if (jsxExprBraceDepth > 0 && ch === '}') {
      jsxExprBraceDepth -= 1;
      i += 1;
      continue;
    }

    if (ch === '<' && jsxExprBraceDepth === 0) {
      if (next === '>') {
        tagDepth += 1;
        i += 2;
        continue;
      }
      if (next === '/' && before[i + 2] === '>') {
        tagDepth = Math.max(0, tagDepth - 1);
        i += 3;
        continue;
      }
      const prev = prevNonWhitespaceChar(before, i);
      if (/[A-Za-z0-9_)\]]/u.test(prev)) {
        i += 1;
        continue;
      }
      const isClose = next === '/';
      const nameStart = isClose ? i + 2 : i + 1;
      if (/[A-Za-z_]/u.test(before[nameStart] ?? '')) {
        let j = nameStart;
        while (j < len && /[A-Za-z0-9_.:-]/u.test(before[j] ?? '')) j += 1;
        let tQuote: "'" | '"' | '`' | null = null;
        let tBrace = 0;
        let closed = false;
        while (j < len) {
          const tc = before[j] ?? '';
          if (tQuote) {
            if (tc === '\\') {
              j += 2;
              continue;
            }
            if (tc === tQuote) tQuote = null;
            j += 1;
            continue;
          }
          if (tc === "'" || tc === '"' || tc === '`') {
            tQuote = tc;
          } else if (tc === '{') {
            tBrace += 1;
          } else if (tc === '}' && tBrace > 0) {
            tBrace -= 1;
          } else if (tBrace === 0 && (tc === '<' || tc === ';')) {
            break;
          } else if (tc === '>' && tBrace === 0 && before[j - 1] !== '=') {
            closed = true;
            j += 1;
            break;
          }
          j += 1;
        }
        if (closed) {
          const raw = before.slice(i, j);
          const selfClosing = !isClose && /\/\s*>$/u.test(raw);
          if (isClose) {
            tagDepth = Math.max(0, tagDepth - 1);
          } else if (!selfClosing) {
            tagDepth += 1;
          }
          i = j;
          continue;
        }
      }
    }

    i += 1;
  }

  return tagDepth > 0 && jsxExprBraceDepth === 0;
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
      const expanded = expandAbbreviation(
        trimmed,
        buildStyleConfig(options.language ?? 'css', options.indent),
      );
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
  const lang = model.getLanguageId();
  if (lang === 'css' || lang === 'scss' || lang === 'less') return null;

  const isHtmlLike = isHtmlOrSfcModel(model);
  if (isHtmlLike) {
    const embedded = detectEmbeddedBlockContext(model, {
      lineNumber: selection.startLineNumber,
      column: selection.startColumn,
    } as Monaco.Position);
    if (embedded.mode !== 'markup') return null;
  }

  const isJsx = !isHtmlLike && isJsxCapableModel(model);
  if (!isHtmlLike && !isJsx) return null;

  const selected = model.getValueInRange(selection);
  const indent = resolveModelIndent(model);
  const firstLine = model.getLineContent(selection.startLineNumber);
  const leadingIndent = /^\s*/u.exec(firstLine)?.[0] ?? '';

  const dedented = selected
    .split('\n')
    .map((line) =>
      leadingIndent && line.startsWith(leadingIndent) ? line.slice(leadingIndent.length) : line,
    )
    .join('\n');

  let sentinel = '__ATELIER_EMMET_WRAP_CONTENT__';
  while (dedented.includes(sentinel)) {
    sentinel = `${sentinel}_X`;
  }

  const wrappedTemplate = expandEmmetAbbreviation(abbreviation, {
    isJsx,
    isStyle: false,
    indent,
    defaultLang,
    allowBareKnownTag: true,
    wrapText: sentinel,
  });
  if (!wrappedTemplate) return null;

  const cleanedTemplate = stripSnippetPlaceholders(wrappedTemplate);
  const sentinelIdx = cleanedTemplate.indexOf(sentinel);
  if (sentinelIdx === -1) {
    return indentMultilineText(cleanedTemplate, leadingIndent);
  }
  const lineStart = cleanedTemplate.lastIndexOf('\n', sentinelIdx) + 1;
  const innerIndentMatch = /^\s*/u.exec(cleanedTemplate.slice(lineStart, sentinelIdx));
  const innerIndent = innerIndentMatch?.[0] ?? '';
  const indentedInner = indentMultilineText(dedented, innerIndent);
  const assembled =
    cleanedTemplate.slice(0, sentinelIdx) +
    indentedInner +
    cleanedTemplate.slice(sentinelIdx + sentinel.length);
  return indentMultilineText(assembled, leadingIndent);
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
  return (
    path.endsWith('.html') ||
    path.endsWith('.vue') ||
    path.endsWith('.svelte') ||
    path.endsWith('.astro')
  );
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

  const allowStyleLineComments = styleLanguage === 'scss' || styleLanguage === 'less';
  if (
    isStyle &&
    !isInsideCssDeclarationBlock(model, position, { allowLineComments: allowStyleLineComments })
  ) {
    return null;
  }

  const lineText = model.getLineContent(position.lineNumber);
  const extracted = extractEmmet(lineText, position.column, isStyle);
  const isJsx = isMarkup && !isHtmlLike;
  if (
    !extracted ||
    isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
      isJsx,
      isStyle,
      allowLineComments: isStyle && allowStyleLineComments,
    })
  ) {
    return null;
  }

  const allowBareKnownTag = isJsx
    ? isLikelyJsxTextContext(model, position.lineNumber, extracted.startColumn)
    : true;

  const expanded = expandEmmetAbbreviation(extracted.token, {
    isJsx,
    isStyle,
    language: isStyle ? styleLanguage : lang,
    indent: resolveModelIndent(model),
    defaultLang: settings.defaultLang,
    allowBareKnownTag,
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
                const allowStyleLineComments =
                  embedded.styleLanguage === 'scss' || embedded.styleLanguage === 'less';
                if (
                  !isInsideCssDeclarationBlock(model, position, {
                    allowLineComments: allowStyleLineComments,
                  })
                ) {
                  return null;
                }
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
                allowLineComments:
                  effectiveStyle && (styleLanguage === 'scss' || styleLanguage === 'less'),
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
            const allowStyleLineComments = lang === 'scss' || lang === 'less';
            if (
              !isInsideCssDeclarationBlock(model, position, {
                allowLineComments: allowStyleLineComments,
              })
            ) {
              return null;
            }
            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, true);
            if (!extracted) return null;
            if (
              isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
                isJsx: false,
                isStyle: true,
                allowLineComments: allowStyleLineComments,
              })
            ) {
              return null;
            }
            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: false,
              isStyle: true,
              language: lang,
              indent: resolveModelIndent(model),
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
            const seenRanges = new Set<string>();
            for (const sel of validSelections) {
              const item = resolveTabExpansionAtPosition(model, sel.getPosition(), settings);
              if (!item) {
                ed.trigger('emmet', 'tab', null);
                return;
              }
              const key = `${item.position.lineNumber}:${item.startColumn}:${item.endColumn}`;
              if (!seenRanges.has(key)) {
                seenRanges.add(key);
                resolved.push(item);
              }
            }
            resolved.sort(
              (a, b) =>
                a.position.lineNumber - b.position.lineNumber || a.startColumn - b.startColumn,
            );
            for (let idx = 1; idx < resolved.length; idx += 1) {
              const prev = resolved[idx - 1];
              const curr = resolved[idx];
              if (
                prev &&
                curr &&
                prev.position.lineNumber === curr.position.lineNumber &&
                prev.endColumn > curr.startColumn
              ) {
                ed.trigger('emmet', 'tab', null);
                return;
              }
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
