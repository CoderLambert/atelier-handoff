/**
 * @file 内置 Emmet 缩写展开扩展（builtin.emmet），支持 HTML / JSX / TSX / CSS 缩写补全且零 Tab 键冲突。
 * @implementation 以 Monaco CompletionItemProvider 形式接入（不劫持 Tab 缩进），在 .tsx/.jsx 中自动输出 className 并完整支持 tag#id.cls>child*n{text}[attr=val] 与常用 CSS 缩写，停用时全量 dispose。
 * @updated 2026-12-21T03:40:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension } from './types';

const MARKUP_LANGUAGES = ['html', 'typescript', 'javascript'] as const;
const STYLE_LANGUAGES = ['css', 'scss', 'less'] as const;

const KNOWN_HTML_TAGS = new Set([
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

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'source']);

const CSS_ABBREVIATIONS: Readonly<Record<string, string>> = {
  df: 'display: flex;',
  dg: 'display: grid;',
  db: 'display: block;',
  dib: 'display: inline-block;',
  dn: 'display: none;',
  fdc: 'flex-direction: column;',
  fdr: 'flex-direction: row;',
  aic: 'align-items: center;',
  aifs: 'align-items: flex-start;',
  aife: 'align-items: flex-end;',
  jcc: 'justify-content: center;',
  jcsb: 'justify-content: space-between;',
  jcfe: 'justify-content: flex-end;',
  posr: 'position: relative;',
  posa: 'position: absolute;',
  posf: 'position: fixed;',
  oh: 'overflow: hidden;',
  oa: 'overflow: auto;',
  cp: 'cursor: pointer;',
  w100p: 'width: 100%;',
  h100p: 'height: 100%;',
  m0: 'margin: 0;',
  p0: 'padding: 0;',
  tac: 'text-align: center;',
  fwb: 'font-weight: 700;',
};

interface ParsedNode {
  readonly tag: string;
  readonly id?: string;
  readonly classes: readonly string[];
  readonly attrs: readonly string[];
  readonly text?: string;
  readonly count: number;
}

function parseSingleNode(segment: string): ParsedNode | null {
  const match =
    /^([a-z][a-z0-9-]*)?((?:[#.][a-zA-Z_-][a-zA-Z0-9_:/-]*)*)((?:\[[^\]]+\])*)(?:\{([^}]*)\})?(?:\*(\d{1,2}))?$/u.exec(
      segment,
    );
  if (!match) return null;
  const [, rawTag, rawSelectors = '', rawAttrs = '', text, rawCount] = match;
  let id: string | undefined;
  const classes: string[] = [];
  for (const sel of rawSelectors.matchAll(/([#.])([a-zA-Z_-][a-zA-Z0-9_:/-]*)/gu)) {
    if (sel[1] === '#') {
      id = sel[2];
    } else if (sel[2]) {
      classes.push(sel[2]);
    }
  }
  if (!rawTag && !id && classes.length === 0) return null;
  const tag = rawTag ?? 'div';
  if (rawTag && !KNOWN_HTML_TAGS.has(rawTag)) return null;
  const attrs: string[] = [];
  for (const attrMatch of rawAttrs.matchAll(/\[([^\]]+)\]/gu)) {
    const inner = attrMatch[1]?.trim();
    if (!inner) continue;
    const eqIdx = inner.indexOf('=');
    if (eqIdx === -1) {
      attrs.push(inner);
    } else {
      const k = inner.slice(0, eqIdx).trim();
      const v = inner
        .slice(eqIdx + 1)
        .trim()
        .replace(/^["']|["']$/gu, '');
      attrs.push(`${k}="${v}"`);
    }
  }
  const count = rawCount ? Math.max(1, Math.min(20, Number(rawCount))) : 1;
  return {
    tag,
    ...(id ? { id } : {}),
    classes,
    attrs,
    ...(text !== undefined ? { text } : {}),
    count,
  };
}

function renderNode(node: ParsedNode, childMarkup: string, isJsx: boolean): string {
  const attrParts: string[] = [];
  if (node.id) attrParts.push(`id="${node.id}"`);
  if (node.classes.length > 0) {
    const classAttr = isJsx ? 'className' : 'class';
    attrParts.push(`${classAttr}="${node.classes.join(' ')}"`);
  }
  for (const attr of node.attrs) attrParts.push(attr);
  const openAttrs = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';

  const items: string[] = [];
  for (let i = 1; i <= node.count; i += 1) {
    const bodyText = node.text !== undefined ? node.text.replace(/\$/gu, String(i)) : '';
    if (VOID_TAGS.has(node.tag)) {
      items.push(isJsx ? `<${node.tag}${openAttrs} />` : `<${node.tag}${openAttrs}>`);
    } else if (childMarkup) {
      items.push(`<${node.tag}${openAttrs}>\n  ${bodyText}${childMarkup}\n</${node.tag}>`);
    } else {
      const inner = bodyText || (i === 1 ? '$0' : '');
      items.push(`<${node.tag}${openAttrs}>${inner}</${node.tag}>`);
    }
  }
  return items.join('\n');
}

export function expandEmmetAbbreviation(
  abbr: string,
  options: { readonly isJsx: boolean; readonly isStyle: boolean },
): string | null {
  const trimmed = abbr.trim();
  if (!trimmed || trimmed.length > 120) return null;

  if (options.isStyle) {
    if (trimmed in CSS_ABBREVIATIONS) {
      return CSS_ABBREVIATIONS[trimmed] ?? null;
    }
    const spacingMatch = /^([mp])([trbl])?(\d{1,4})(p|rem|em|px)?$/u.exec(trimmed);
    if (spacingMatch) {
      const [, prop, side, num, rawUnit] = spacingMatch;
      const propName = prop === 'm' ? 'margin' : 'padding';
      const sideMap: Record<string, string> = { t: '-top', r: '-right', b: '-bottom', l: '-left' };
      const unit = rawUnit === 'p' ? '%' : (rawUnit ?? (num === '0' ? '' : 'px'));
      return `${propName}${side ? (sideMap[side] ?? '') : ''}: ${num}${unit};`;
    }
    return null;
  }

  if (trimmed === '!' && !options.isJsx) {
    return [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      '  <title>${1:Document}</title>',
      '</head>',
      '<body>',
      '  $0',
      '</body>',
      '</html>',
    ].join('\n');
  }

  // Require at least one Emmet operator (., #, >, +, *, [, {) for JSX/TSX so plain JS identifiers never expand
  if (options.isJsx && !/[.#>+*[{]/u.test(trimmed)) {
    return null;
  }

  const levels = trimmed.split('>');
  if (levels.length > 5) return null;

  let currentChild = '';
  for (let i = levels.length - 1; i >= 0; i -= 1) {
    const levelExpr = levels[i] ?? '';
    const siblings = levelExpr.split('+');
    if (siblings.length > 6) return null;
    const renderedSiblings: string[] = [];
    for (let s = 0; s < siblings.length; s += 1) {
      const node = parseSingleNode(siblings[s] ?? '');
      if (!node) return null;
      const attachChild = s === siblings.length - 1 ? currentChild : '';
      renderedSiblings.push(renderNode(node, attachChild, options.isJsx));
    }
    currentChild = renderedSiblings.join('\n');
  }
  return currentChild || null;
}

function extractEmmetTokenBeforeCursor(linePrefix: string): {
  readonly token: string;
  readonly startColumn: number;
} | null {
  const match = /(?:^|[\s(={,:])([!a-zA-Z0-9_.#>+*[\]=:"'-]+)$/u.exec(linePrefix);
  if (!match || !match[1]) return null;
  const token = match[1];
  const startIndex = linePrefix.length - token.length;
  return { token, startColumn: startIndex + 1 };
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

export const emmetExtension: MonacoClientExtension = {
  id: 'builtin.emmet',
  activate({ monaco }) {
    const disposables: Monaco.IDisposable[] = [];

    for (const lang of MARKUP_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          provideCompletionItems(model, position) {
            const isJsx = lang !== 'html';
            if (isJsx && !isJsxCapableModel(model)) return null;
            const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            const extracted = extractEmmetTokenBeforeCursor(prefix);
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
                    value: `\`\`\`html\n${expanded.replace(/\$\d|\$\{\d+:([^}]+)\}/gu, '$1')}\n\`\`\``,
                  },
                  insertText: expanded,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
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
          provideCompletionItems(model, position) {
            const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            const extracted = extractEmmetTokenBeforeCursor(prefix);
            if (!extracted) return null;
            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: false,
              isStyle: true,
            });
            if (!expanded) return null;
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: `Emmet: ${expanded}`,
                  insertText: expanded,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
                  },
                },
              ],
            };
          },
        }),
      );
    }

    return {
      dispose() {
        for (const d of disposables) d.dispose();
        disposables.length = 0;
      },
    };
  },
};
