/**
 * @file 提供 Git 文件阅读器的滚动状态类型、源码分行与搜索匹配索引纯函数。
 * @implementation 剥离行拆分、按行分组匹配项及循环步进索引计算，供阅读器与视口组件共用。
 * @updated 2026-12-04T06:38:00Z
 */
import type { LineMatch } from './search';

export type GitReaderScroll = { left: number; top: number };

export function splitSourceLines(text: string): string[] {
  const raw = text.replace(/\r\n/gu, '\n');
  return raw.replace(/\n$/u, '').split('\n');
}

export function groupMatchesByLine(matches: readonly LineMatch[]): Map<number, LineMatch[]> {
  const grouped = new Map<number, LineMatch[]>();
  for (const match of matches) {
    const list = grouped.get(match.lineIndex);
    if (list) {
      list.push(match);
    } else {
      grouped.set(match.lineIndex, [match]);
    }
  }
  return grouped;
}

export function wrapMatchIndex(index: number, total: number): number {
  return total > 0 ? ((index % total) + total) % total : 0;
}
