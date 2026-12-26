/**
 * @file 提供 Emmet 的 JSX 属性规范化、缩写准入判断与模型类型识别辅助函数。
 * @implementation 将 HTML 属性名转换为 React JSX 驼峰命名，拦截 JS 全局对象与相对路径误触发，并识别 HTML/SFC 与 JSX 模型。
 * @updated 2026-12-26T09:46:00-06:00
 */
import type * as Monaco from 'monaco-editor';

export const KNOWN_MARKUP_TAGS = new Set([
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

export function normalizeJsxAttributes(expanded: string): string {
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

export function shouldAllowJsxAbbreviation(abbr: string, allowBareKnownTag = false): boolean {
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

export function isJsxCapableModel(model: Monaco.editor.ITextModel): boolean {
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

export function isHtmlOrSfcModel(model: Monaco.editor.ITextModel): boolean {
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
