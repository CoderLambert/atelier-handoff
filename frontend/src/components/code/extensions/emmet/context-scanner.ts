/**
 * @file 提供 Emmet 的词法上下文扫描器：HTML/SFC 内嵌区块、CSS 声明块与注释/字符串/标签内抑制判断。
 * @implementation 基于前缀窗口扫描识别 <style>/<script>/<template> 区块、CSS 花括号深度以及注释、字符串、模板字面量、正则与未闭合标签。
 * @updated 2026-12-26T09:46:00-06:00
 */
import type * as Monaco from 'monaco-editor';

export const CONTEXT_SCAN_LINES = 60;
const EMBEDDED_SCAN_LINES = 2000;

export function readScanPrefix(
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

export function prevNonWhitespaceChar(source: string, index: number): string {
  for (let k = index - 1; k >= 0; k -= 1) {
    const ch = source[k] ?? '';
    if (!/\s/u.test(ch)) return ch;
  }
  return '';
}

export function canStartJsRegex(prevChar: string): boolean {
  return prevChar === '' || '([=,;:!?&|+-*%^~{'.includes(prevChar);
}

export function skipJsRegexLiteral(source: string, startIndex: number): number | null {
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
