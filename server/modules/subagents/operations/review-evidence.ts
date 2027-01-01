/**
 * @file 核对审查发现项在本次统一 Diff 中的位置和证据。
 * @implementation 仅解析请求内补丁；按增删侧分别推进新旧文件行号，不读取文件系统或信任模型提供的路径。
 * @updated 2026-12-31T22:18:00+08:00
 */
import { parsePatch } from 'diff';
import type { SubagentOperationResult } from '#shared/subagents/operations.js';

type Review = Extract<SubagentOperationResult, { operationId: 'review-diff' }>;

export function matchesReviewEvidence(
  diff: string,
  findings: Review['output']['findings'],
): boolean {
  if (!findings.length) return true;
  const pending = new Set(findings);
  for (const file of parsePatch(diff)) {
    const before = file.oldFileName?.replace(/^a\//u, '');
    const after = file.newFileName?.replace(/^b\//u, '');
    for (const hunk of file.hunks) {
      let oldLine = hunk.oldStart;
      let newLine = hunk.newStart;
      for (const entry of hunk.lines) {
        const marker = entry[0];
        if (marker === '+' || marker === '-') {
          const path = marker === '+' ? after : before;
          const line = marker === '+' ? newLine : oldLine;
          for (const finding of pending) {
            if (
              finding.path === path &&
              finding.line === line &&
              entry.includes(finding.evidence, 1)
            ) {
              pending.delete(finding);
            }
          }
        }
        if (marker === ' ' || marker === '-') oldLine++;
        if (marker === ' ' || marker === '+') newLine++;
      }
    }
  }
  return pending.size === 0;
}
