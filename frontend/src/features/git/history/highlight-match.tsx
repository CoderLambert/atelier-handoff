/**
 * @file 提供分支名与提交信息中的搜索关键词高亮渲染。
 * @implementation 忽略大小写拆分字符串，支持整串高亮及跨 `/` 路径分段的多分支并集区间投影高亮。
 * @updated 2026-12-17T00:07:00-08:00
 */
import React from 'react';

export function highlightMatch(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);
  if (index === -1) return text;

  const before = text.slice(0, index);
  const match = text.slice(index, index + trimmed.length);
  const after = text.slice(index + trimmed.length);

  return (
    <>
      {before}
      <mark className="git-match-highlight">{match}</mark>
      {highlightMatch(after, query)}
    </>
  );
}

function collectSegmentRanges(
  fullText: string,
  segStart: number,
  segEnd: number,
  lowerQuery: string,
  out: Array<[number, number]>,
): void {
  const lowerFull = fullText.toLowerCase();
  let searchFrom = 0;

  while (searchFrom < lowerFull.length) {
    const idx = lowerFull.indexOf(lowerQuery, searchFrom);
    if (idx === -1) break;
    const matchEnd = idx + lowerQuery.length;
    const start = Math.max(idx, segStart) - segStart;
    const end = Math.min(matchEnd, segEnd) - segStart;
    if (start < end) {
      out.push([start, end]);
    }
    searchFrom = matchEnd;
  }
}

export function highlightSegmentMatch(
  fullTexts: string | readonly string[],
  segStart: number,
  segEnd: number,
  query: string,
): React.ReactNode {
  const primary = typeof fullTexts === 'string' ? fullTexts : (fullTexts[0] ?? '');
  const segment = primary.slice(segStart, segEnd);
  const trimmed = query.trim();
  if (!trimmed || !segment) return segment;

  const lowerQuery = trimmed.toLowerCase();
  const rawRanges: Array<[number, number]> = [];
  if (typeof fullTexts === 'string') {
    collectSegmentRanges(fullTexts, segStart, segEnd, lowerQuery, rawRanges);
  } else {
    for (const text of fullTexts) {
      collectSegmentRanges(text, segStart, segEnd, lowerQuery, rawRanges);
    }
  }

  if (rawRanges.length === 0) return segment;

  rawRanges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ranges: Array<[number, number]> = [];
  for (const [start, end] of rawRanges) {
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev[1]) {
      prev[1] = Math.max(prev[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) {
      parts.push(segment.slice(cursor, start));
    }
    parts.push(
      <mark key={start} className="git-match-highlight">
        {segment.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < segment.length) {
    parts.push(segment.slice(cursor));
  }
  return <>{parts}</>;
}
