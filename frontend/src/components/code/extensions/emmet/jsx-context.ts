/**
 * @file 判断光标位置是否处于 JSX 文本节点上下文，用于允许裸 HTML 标签缩写 Tab 展开。
 * @implementation 追踪 200 行窗口内的 JSX 标签深度、表达式花括号深度、模板字符串与注释/正则，避免在普通 TS/JS 代码上下文误展开。
 * @updated 2026-12-26T09:46:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import {
  canStartJsRegex,
  prevNonWhitespaceChar,
  readScanPrefix,
  skipJsRegexLiteral,
} from './context-scanner';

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
