/**
 * @file 检测 Markdown 光标所在行是否位于代码围栏或 YAML Frontmatter 内部。
 * @implementation 线性扫描至目标行，按 CommonMark 规则匹配长度对齐的 ```/~~~ 围栏与文件首行起始的 --- Frontmatter，供列表续写与粘贴成链安全退避。
 * @updated 2026-12-30T08:08:00-08:00
 */

const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})/u;

export function isInsideMarkdownCodeOrFrontmatter(
  lines: readonly string[],
  targetLineNumber: number,
): boolean {
  if (targetLineNumber < 1 || lines.length === 0) return false;
  const maxIndex = Math.min(targetLineNumber, lines.length) - 1;

  let index = 0;
  // Check YAML frontmatter starting on line 1 (`---`).
  if (lines[0]?.trim() === '---') {
    let closedAt = -1;
    for (let i = 1; i < lines.length; i += 1) {
      const trimmed = lines[i]?.trim();
      if (trimmed === '---' || trimmed === '...') {
        closedAt = i;
        break;
      }
    }
    if (closedAt !== -1) {
      if (maxIndex <= closedAt) {
        return true;
      }
      index = closedAt + 1;
    }
  }

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (let i = index; i <= maxIndex; i += 1) {
    const line = lines[i] ?? '';
    const match = FENCE_OPEN_RE.exec(line);
    if (!activeFenceChar) {
      if (match?.[1]) {
        const marker = match[1];
        const ch = marker[0];
        if (ch === '`' || ch === '~') {
          activeFenceChar = ch;
          activeFenceLen = marker.length;
        }
      }
      continue;
    }

    if (match?.[1]) {
      const marker = match[1];
      const rest = line.slice(match[0].length).trim();
      if (marker[0] === activeFenceChar && marker.length >= activeFenceLen && rest.length === 0) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }

  return activeFenceChar !== null;
}
