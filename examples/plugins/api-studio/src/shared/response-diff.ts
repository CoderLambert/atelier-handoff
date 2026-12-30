/**
 * @file 提供响应体行级 Diff 对比纯函数（用于对比当前响应与历史快照的差异）。
 * @implementation 支持 JSON 自动格式化后进行有界 LCS 行级对比（默认上限 1500 行 / 512 KB，防内存与 CPU 爆炸），输出增删改行及增删统计。
 * @updated 2026-12-20T00:22:00-08:00
 */

export const MAX_DIFF_LINES = 1500;
export const MAX_DIFF_CHARS = 512 * 1024;

export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  leftLine: number | null;
  rightLine: number | null;
  text: string;
}

export interface LineDiffResult {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  truncated: boolean;
}

/**
 * Normalizes a response body string for readable line-level diffing (pretty-prints valid JSON).
 */
export function formatBodyForDiff(raw: string): string {
  const safe = raw.length > MAX_DIFF_CHARS ? raw.slice(0, MAX_DIFF_CHARS) : raw;
  const trimmed = safe.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      /* fall back to raw text */
    }
  }
  return safe.replace(/\r\n/gu, '\n');
}

/**
 * Computes a bounded LCS line diff between `beforeText` and `afterText`.
 * Trims common prefix/suffix first so large mostly-equal payloads diff in O(changed^2) time.
 */
export function computeLineDiff(
  beforeText: string,
  afterText: string,
  maxLines = MAX_DIFF_LINES,
): LineDiffResult {
  const rawLeft = beforeText === '' ? [] : beforeText.replace(/\r\n/gu, '\n').split('\n');
  const rawRight = afterText === '' ? [] : afterText.replace(/\r\n/gu, '\n').split('\n');

  const truncated = rawLeft.length > maxLines || rawRight.length > maxLines;
  const left = rawLeft.slice(0, maxLines);
  const right = rawRight.slice(0, maxLines);

  // Strip common prefix
  let prefix = 0;
  const minLen = Math.min(left.length, right.length);
  while (prefix < minLen && left[prefix] === right[prefix]) {
    prefix += 1;
  }

  // Strip common suffix
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const lines: DiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  for (let i = 0; i < prefix; i += 1) {
    const text = left[i];
    if (text === undefined) continue;
    lines.push({ type: 'equal', leftLine: i + 1, rightLine: i + 1, text });
    unchangedCount += 1;
  }

  const midLeft = left.slice(prefix, left.length - suffix);
  const midRight = right.slice(prefix, right.length - suffix);
  const n = midLeft.length;
  const m = midRight.length;

  // Guard DP matrix size (max 400k cells ~ < 5ms); fall back to simple remove+add block if huge
  if (n * m > 400_000) {
    for (let i = 0; i < n; i += 1) {
      const text = midLeft[i];
      if (text === undefined) continue;
      lines.push({ type: 'remove', leftLine: prefix + i + 1, rightLine: null, text });
      removedCount += 1;
    }
    for (let j = 0; j < m; j += 1) {
      const text = midRight[j];
      if (text === undefined) continue;
      lines.push({ type: 'add', leftLine: null, rightLine: prefix + j + 1, text });
      addedCount += 1;
    }
  } else if (n > 0 || m > 0) {
    const dp = new Int32Array((n + 1) * (m + 1));
    const cols = m + 1;
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        if (midLeft[i] === midRight[j]) {
          dp[i * cols + j] = (dp[(i + 1) * cols + (j + 1)] ?? 0) + 1;
        } else {
          const down = dp[(i + 1) * cols + j] ?? 0;
          const across = dp[i * cols + (j + 1)] ?? 0;
          dp[i * cols + j] = down >= across ? down : across;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      const leftText = midLeft[i];
      const rightText = midRight[j];
      if (leftText === rightText && leftText !== undefined) {
        lines.push({
          type: 'equal',
          leftLine: prefix + i + 1,
          rightLine: prefix + j + 1,
          text: leftText,
        });
        unchangedCount += 1;
        i += 1;
        j += 1;
      } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + (j + 1)] ?? 0)) {
        if (leftText !== undefined) {
          lines.push({
            type: 'remove',
            leftLine: prefix + i + 1,
            rightLine: null,
            text: leftText,
          });
          removedCount += 1;
        }
        i += 1;
      } else {
        if (rightText !== undefined) {
          lines.push({
            type: 'add',
            leftLine: null,
            rightLine: prefix + j + 1,
            text: rightText,
          });
          addedCount += 1;
        }
        j += 1;
      }
    }
    while (i < n) {
      const text = midLeft[i];
      if (text !== undefined) {
        lines.push({ type: 'remove', leftLine: prefix + i + 1, rightLine: null, text });
        removedCount += 1;
      }
      i += 1;
    }
    while (j < m) {
      const text = midRight[j];
      if (text !== undefined) {
        lines.push({ type: 'add', leftLine: null, rightLine: prefix + j + 1, text });
        addedCount += 1;
      }
      j += 1;
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const lIdx = left.length - suffix + k;
    const rIdx = right.length - suffix + k;
    const text = left[lIdx];
    if (text === undefined) continue;
    lines.push({ type: 'equal', leftLine: lIdx + 1, rightLine: rIdx + 1, text });
    unchangedCount += 1;
  }

  return { lines, addedCount, removedCount, unchangedCount, truncated };
}
