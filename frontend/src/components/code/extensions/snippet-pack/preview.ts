/**
 * @file 将 VS Code / TextMate 代码片段模板渲染为人类可读的预览代码与安全 Markdown 围栏。
 * @implementation 支持占位符默认值（含嵌套与最大递归深度保护）、选项枚举（${1|a,b|}）、引用变换（保留前后缀字面量与 capitalize/upcase/downcase）、$0 光标清理与反斜杠转义还原；围栏自动扩展反引号长度防止内容逃逸。
 * @updated 2026-12-29T21:25:00-08:00
 */

const SAFE_FENCE_LANG_REGEX = /^[a-z0-9][a-z0-9+#._-]{0,31}$/iu;
const MAX_SNIPPET_DEPTH = 16;

function applyCaseTransform(value: string, modifier: string): string {
  switch (modifier) {
    case 'capitalize':
      return value.length > 0 ? `${value.slice(0, 1).toUpperCase()}${value.slice(1)}` : value;
    case 'upcase':
      return value.toUpperCase();
    case 'downcase':
      return value.toLowerCase();
    case 'camelcase':
      return value
        .split(/[^a-zA-Z0-9]+/u)
        .filter(Boolean)
        .map((part, idx) =>
          idx === 0
            ? part.toLowerCase()
            : `${part.slice(0, 1).toUpperCase()}${part.slice(1).toLowerCase()}`,
        )
        .join('');
    case 'pascalcase':
      return value
        .split(/[^a-zA-Z0-9]+/u)
        .filter(Boolean)
        .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1).toLowerCase()}`)
        .join('');
    default:
      return value;
  }
}

function findMatchingBrace(input: string, openBraceIndex: number): number {
  let depth = 0;
  for (let i = openBraceIndex; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function resolveTransform(rawTransform: string, sourceValue: string): string {
  // Handle TextMate transform format: pattern/format/flags (e.g. (.*)/use${1:/capitalize}/),
  // ignoring '/' separators nested inside {...} format directives. Never compiles untrusted regexes.
  const parts: string[] = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < rawTransform.length; i++) {
    const ch = rawTransform[i];
    if (ch === '\\' && i + 1 < rawTransform.length) {
      current += rawTransform[i + 1];
      i += 1;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}' && braceDepth > 0) {
      braceDepth -= 1;
    }
    if (ch === '/' && braceDepth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);

  const format = parts[1] ?? '';
  if (!format) return sourceValue;

  let replaced = false;
  const rendered = format.replace(
    /\$\{\d+:\/(capitalize|upcase|downcase|camelcase|pascalcase)\}/gu,
    (_full, modifier: string) => {
      replaced = true;
      return applyCaseTransform(sourceValue, modifier);
    },
  );
  if (replaced) {
    return rendered.replace(/\$\{?\d+\}?/gu, sourceValue);
  }
  return sourceValue;
}

function resolveSnippetPass(
  input: string,
  capturedDefaults: Map<string, string>,
  isSecondPass: boolean,
  depth = 0,
): string {
  // Fail-safe depth cap prevents stack overflow or O(depth * N) blowup on malicious nested snippets.
  if (depth >= MAX_SNIPPET_DEPTH) {
    return input;
  }

  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    // Escaped characters in TextMate snippets: \$, \}, \\
    if (ch === '\\' && i + 1 < input.length) {
      const next = input[i + 1];
      if (next === '$' || next === '}' || next === '\\') {
        out += isSecondPass ? next : `\\${next}`;
        i += 1;
        continue;
      }
    }

    if (ch !== '$') {
      out += ch;
      continue;
    }

    const next = input[i + 1];
    // Braced expression: ${...}
    if (next === '{') {
      const closeIndex = findMatchingBrace(input, i + 1);
      if (closeIndex === -1) {
        out += ch;
        continue;
      }
      const inner = input.slice(i + 2, closeIndex);
      i = closeIndex;

      // ${1:default}
      const defaultMatch = /^(\d+):([\s\S]*)$/u.exec(inner);
      if (defaultMatch?.[1] !== undefined && defaultMatch[2] !== undefined) {
        const index = defaultMatch[1];
        const resolvedDefault = resolveSnippetPass(
          defaultMatch[2],
          capturedDefaults,
          isSecondPass,
          depth + 1,
        );
        if (!capturedDefaults.has(index) && resolvedDefault.length > 0) {
          capturedDefaults.set(index, resolvedDefault);
        }
        out += resolvedDefault;
        continue;
      }

      // ${1|opt1,opt2|}
      const choiceMatch = /^(\d+)\|([^|]+)\|$/u.exec(inner);
      if (choiceMatch?.[1] !== undefined && choiceMatch[2] !== undefined) {
        const firstChoice = choiceMatch[2].split(',')[0] ?? '';
        if (!capturedDefaults.has(choiceMatch[1]) && firstChoice.length > 0) {
          capturedDefaults.set(choiceMatch[1], firstChoice);
        }
        out += firstChoice;
        continue;
      }

      // ${1/pattern/format/flags}
      const transformMatch = /^(\d+)\/([\s\S]*)$/u.exec(inner);
      if (transformMatch?.[1] !== undefined && transformMatch[2] !== undefined) {
        const source = capturedDefaults.get(transformMatch[1]) ?? '';
        out += resolveTransform(transformMatch[2], source);
        continue;
      }

      // ${1} or ${0}
      if (/^\d+$/u.test(inner)) {
        out += inner === '0' ? '' : (capturedDefaults.get(inner) ?? '');
        continue;
      }

      // ${TM_FILENAME_BASE:Component} or other TextMate variable with fallback
      const varMatch = /^[A-Z_]+:([\s\S]*)$/u.exec(inner);
      if (varMatch?.[1] !== undefined) {
        out += resolveSnippetPass(varMatch[1], capturedDefaults, isSecondPass, depth + 1);
        continue;
      }

      continue;
    }

    // Bare tabstop: $0, $1, $12
    const rest = input.slice(i + 1);
    const bareMatch = /^(\d+)/u.exec(rest);
    if (bareMatch?.[1] !== undefined) {
      const index = bareMatch[1];
      i += index.length;
      out += index === '0' ? '' : (capturedDefaults.get(index) ?? '');
      continue;
    }

    out += ch;
  }
  return out;
}

/**
 * Renders a TextMate/VS Code snippet body into readable preview code by resolving
 * placeholders, choices, repeated tabstops, case transforms, and escapes.
 */
export function renderSnippetPreview(body: string | readonly string[]): string {
  const raw = typeof body === 'string' ? body : body.join('\n');
  const capturedDefaults = new Map<string, string>();
  // Pass 1 collects placeholder defaults (including forward references) before pass 2 resolves everything.
  resolveSnippetPass(raw, capturedDefaults, false, 0);
  return resolveSnippetPass(raw, capturedDefaults, true, 0);
}

/**
 * Wraps code in a Markdown fenced code block whose backtick run length exceeds any
 * backtick run inside the code, preventing fence breakouts from arbitrary snippet bodies.
 */
export function buildSafeCodeFence(code: string, language?: string): string {
  let maxBackticks = 2;
  const matches = code.match(/`+/gu);
  if (matches) {
    for (const run of matches) {
      if (run.length > maxBackticks) {
        maxBackticks = run.length;
      }
    }
  }
  const fence = '`'.repeat(maxBackticks + 1);
  const safeLang = language && SAFE_FENCE_LANG_REGEX.test(language) ? language : '';
  return `${fence}${safeLang}\n${code}\n${fence}`;
}
