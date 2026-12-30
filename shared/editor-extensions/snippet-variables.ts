/**
 * @file 提供 TextMate 标准内置变量白名单与 O(N) 线性占位符变量派生函数。
 * @implementation 以 body 为唯一事实源（SSOT）实时解析 tabstop 编号、默认值、枚举选项与正则变换标记，供 Studio UI 与 AI 工具共享。
 * @updated 2026-12-30T14:20:00+08:00
 */

export const TEXTMATE_STANDARD_VARIABLES: ReadonlySet<string> = new Set([
  'TM_SELECTED_TEXT',
  'TM_CURRENT_LINE',
  'TM_CURRENT_WORD',
  'TM_LINE_INDEX',
  'TM_LINE_NUMBER',
  'TM_FILENAME',
  'TM_FILENAME_BASE',
  'TM_DIRECTORY',
  'TM_DIRECTORY_BASE',
  'TM_FILEPATH',
  'RELATIVE_FILEPATH',
  'CLIPBOARD',
  'WORKSPACE_NAME',
  'WORKSPACE_FOLDER',
  'CURSOR_INDEX',
  'CURSOR_NUMBER',
  'CURRENT_YEAR',
  'CURRENT_YEAR_SHORT',
  'CURRENT_MONTH',
  'CURRENT_MONTH_NAME',
  'CURRENT_MONTH_NAME_SHORT',
  'CURRENT_DATE',
  'CURRENT_DAY_NAME',
  'CURRENT_DAY_NAME_SHORT',
  'CURRENT_HOUR',
  'CURRENT_MINUTE',
  'CURRENT_SECOND',
  'CURRENT_SECONDS_UNIX',
  'CURRENT_TIMEZONE_OFFSET',
  'RANDOM',
  'RANDOM_HEX',
  'UUID',
  'BLOCK_COMMENT_START',
  'BLOCK_COMMENT_END',
  'LINE_COMMENT',
]);

export interface DerivedSnippetVariable {
  readonly index: number;
  readonly defaultValue?: string;
  readonly choices?: readonly string[];
  readonly hasTransform: boolean;
}

function findMatchingCloseBrace(src: string, openIdx: number): number {
  let depth = 1;
  for (let i = openIdx + 1; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '$' && src[i + 1] === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Parses TextMate tabstop variables ($1, ${1:default}, ${1|a,b|}, ${1/pat/fmt/flags})
 * from a snippet body in O(N) linear time. Excludes final cursor $0.
 */
export function extractSnippetVariables(
  body: string | readonly string[],
): readonly DerivedSnippetVariable[] {
  const src: string = typeof body === 'string' ? body : body.join('\n');
  const byIndex = new Map<
    number,
    { defaultValue?: string; choices?: readonly string[]; hasTransform: boolean }
  >();

  const ensureEntry = (idx: number) => {
    let entry = byIndex.get(idx);
    if (!entry) {
      entry = { hasTransform: false };
      byIndex.set(idx, entry);
    }
    return entry;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch !== '$') continue;

    const next = src[i + 1];
    if (next && next >= '0' && next <= '9') {
      let j = i + 1;
      while (j < src.length) {
        const c = src[j];
        if (!c || c < '0' || c > '9') break;
        j++;
      }
      const idx = Number.parseInt(src.slice(i + 1, j), 10);
      if (idx > 0 && idx <= 99) {
        ensureEntry(idx);
      }
      i = j - 1;
      continue;
    }

    if (next === '{') {
      const closeIdx = findMatchingCloseBrace(src, i + 1);
      if (closeIdx === -1) continue;
      const inner = src.slice(i + 2, closeIdx);
      const digitMatch = /^(\d+)/u.exec(inner);
      if (digitMatch?.[1]) {
        const idx = Number.parseInt(digitMatch[1], 10);
        if (idx > 0 && idx <= 99) {
          const entry = ensureEntry(idx);
          const rest = inner.slice(digitMatch[1].length);
          if (rest.startsWith(':')) {
            if (entry.defaultValue === undefined) {
              entry.defaultValue = rest.slice(1);
            }
          } else if (rest.startsWith('|') && rest.endsWith('|') && rest.length >= 2) {
            const rawChoices = rest.slice(1, -1);
            if (entry.choices === undefined) {
              entry.choices = rawChoices.split(',').filter((c) => c.length > 0);
            }
          } else if (rest.startsWith('/')) {
            entry.hasTransform = true;
          }
        }
      }
      i = closeIdx;
    }
  }

  return [...byIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, info]) => ({
      index,
      ...(info.defaultValue !== undefined ? { defaultValue: info.defaultValue } : {}),
      ...(info.choices !== undefined ? { choices: info.choices } : {}),
      hasTransform: info.hasTransform,
    }));
}
