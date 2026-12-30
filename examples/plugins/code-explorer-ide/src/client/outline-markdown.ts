/**
 * @file 提供 Markdown 文档标题大纲提取纯函数（支持 H1-H6，跳过 YAML Frontmatter 与代码围栏）。
 * @implementation 独立拆分自 outline-utils.ts 以遵守单文件 SRP 与 600 行门禁，按行号升序返回标题符号列表。
 * @updated 2026-12-30T08:30:00-08:00
 */
export interface MarkdownHeadingSymbol {
  readonly name: string;
  readonly kind: 'heading';
  readonly line: number;
  readonly column: number;
  readonly depth: number;
}

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/u;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/u;

export function extractMarkdownHeadingSymbols(
  lines: readonly string[],
  maxSymbols: number,
): readonly MarkdownHeadingSymbol[] {
  const symbols: MarkdownHeadingSymbol[] = [];
  let startIdx = 0;

  if (lines[0]?.trim() === '---') {
    for (let j = 1; j < lines.length; j += 1) {
      const trimmed = lines[j]?.trim();
      if (trimmed === '---' || trimmed === '...') {
        startIdx = j + 1;
        break;
      }
    }
  }

  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  for (let i = startIdx; i < lines.length; i += 1) {
    if (symbols.length >= maxSymbols) break;
    const line = lines[i] ?? '';
    const fenceMatch = FENCE_RE.exec(line);
    if (!fenceChar) {
      if (fenceMatch?.[1]) {
        const ch = fenceMatch[1][0];
        if (ch === '`' || ch === '~') {
          fenceChar = ch;
          fenceLen = fenceMatch[1].length;
          continue;
        }
      }
    } else {
      if (
        fenceMatch?.[1] &&
        fenceMatch[1][0] === fenceChar &&
        fenceMatch[1].length >= fenceLen &&
        line.slice(fenceMatch[0].length).trim().length === 0
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const name = (headingMatch[2] ?? '').trim();
      if (!name) continue;
      const colIdx = line.indexOf(name);
      symbols.push({
        name,
        kind: 'heading',
        line: i + 1,
        column: colIdx >= 0 ? colIdx + 1 : 1,
        depth: (headingMatch[1]?.length ?? 1) - 1,
      });
    }
  }

  return symbols;
}
