/**
 * @file 提供文件树多选范围计算、拖拽落点校验、双文件 Unified Diff 构造与 AI/终端快捷命令纯函数。
 * @implementation 零 DOM 依赖，支持 Cmd/Ctrl 反选与 Shift 区间选择、祖先目录去重、LCS 行级 Unified Diff 生成（含大文件兜底保护）与安全单引号 shell 转义。
 * @updated 2026-12-22T20:06:00-08:00
 */
import { getParentDir, normalizeTreePath } from './file-tree-navigation';
import { buildChatPathReference } from './file-tree-context-actions';
import type { PluginLocale } from './i18n';

export interface TreeSelectionModifiers {
  readonly multi: boolean;
  readonly range: boolean;
}

export interface TreeSelectionResult {
  readonly selected: ReadonlySet<string>;
  readonly anchor: string;
}

/**
 * 计算点击文件树节点后的多选集合与新锚点。
 */
export function resolveTreeSelection(
  currentSelected: ReadonlySet<string>,
  anchorPath: string | null,
  visibleOrder: readonly string[],
  targetPath: string,
  modifiers: TreeSelectionModifiers,
): TreeSelectionResult {
  const target = normalizeTreePath(targetPath);
  if (!target) {
    return { selected: currentSelected, anchor: anchorPath ?? '' };
  }

  if (modifiers.range && anchorPath) {
    const startIdx = visibleOrder.indexOf(anchorPath);
    const endIdx = visibleOrder.indexOf(target);
    if (startIdx >= 0 && endIdx >= 0) {
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      const next = modifiers.multi ? new Set(currentSelected) : new Set<string>();
      for (let i = lo; i <= hi; i += 1) {
        const p = visibleOrder[i];
        if (p) next.add(p);
      }
      return { selected: next, anchor: anchorPath };
    }
  }

  if (modifiers.multi) {
    const next = new Set(currentSelected);
    if (next.has(target)) {
      next.delete(target);
    } else {
      next.add(target);
    }
    return { selected: next, anchor: target };
  }

  return { selected: new Set([target]), anchor: target };
}

/**
 * 过滤掉已被选中祖先目录覆盖的子路径，避免批量删除或批量移动时重复操作后代节点。
 */
export function filterMinimalBatchTargets(paths: readonly string[]): readonly string[] {
  const unique = Array.from(new Set(paths.map((p) => normalizeTreePath(p)).filter(Boolean)));
  const byShortest = [...unique].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const keptSet = new Set<string>();
  for (const candidate of byShortest) {
    let covered = false;
    for (const ancestor of keptSet) {
      if (candidate.startsWith(`${ancestor}/`)) {
        covered = true;
        break;
      }
    }
    if (!covered) {
      keptSet.add(candidate);
    }
  }
  return unique.filter((p) => keptSet.has(p));
}

export function resolveDropDestinationDir(targetPath: string, isDirectory: boolean): string {
  const norm = normalizeTreePath(targetPath);
  if (!norm) return '';
  return isDirectory ? norm : getParentDir(norm);
}

/**
 * 校验将一组源路径拖放到目标目录是否合法且有实际移动效果。
 */
export function canDropTreeNodes(sourcePaths: readonly string[], targetDir: string): boolean {
  const minimal = filterMinimalBatchTargets(sourcePaths);
  if (minimal.length === 0) return false;
  const dest = normalizeTreePath(targetDir);

  let hasEffectiveMove = false;
  for (const src of minimal) {
    if (dest === src || dest.startsWith(`${src}/`)) {
      return false;
    }
    if (getParentDir(src) !== dest) {
      hasEffectiveMove = true;
    }
  }
  return hasEffectiveMove;
}

export interface UnifiedFileDiffResult {
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly identical: boolean;
}

interface DiffOp {
  readonly kind: 'equal' | 'delete' | 'insert';
  readonly line: string;
}

const MAX_LCS_CELLS = 2_500_000;

function splitLines(content: string): string[] {
  if (!content) return [];
  const normalized = content.replace(/\r\n/gu, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function computeLineDiffOps(leftLines: readonly string[], rightLines: readonly string[]): DiffOp[] {
  let prefix = 0;
  const minLen = Math.min(leftLines.length, rightLines.length);
  while (prefix < minLen && leftLines[prefix] === rightLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    leftLines[leftLines.length - 1 - suffix] === rightLines[rightLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midLeft = leftLines.slice(prefix, leftLines.length - suffix);
  const midRight = rightLines.slice(prefix, rightLines.length - suffix);

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({ kind: 'equal', line: leftLines[i] ?? '' });
  }

  const n = midLeft.length;
  const m = midRight.length;

  if (n === 0 && m === 0) {
    // identical
  } else if (n === 0) {
    for (const line of midRight) ops.push({ kind: 'insert', line });
  } else if (m === 0) {
    for (const line of midLeft) ops.push({ kind: 'delete', line });
  } else if (n * m > MAX_LCS_CELLS) {
    // Guard against quadratic memory blowup on very large files
    for (const line of midLeft) ops.push({ kind: 'delete', line });
    for (const line of midRight) ops.push({ kind: 'insert', line });
  } else {
    const cols = m + 1;
    const dp = new Int32Array((n + 1) * cols);
    for (let i = n - 1; i >= 0; i -= 1) {
      const rowOffset = i * cols;
      const nextRowOffset = (i + 1) * cols;
      const lLine = midLeft[i];
      for (let j = m - 1; j >= 0; j -= 1) {
        if (lLine === midRight[j]) {
          dp[rowOffset + j] = (dp[nextRowOffset + j + 1] ?? 0) + 1;
        } else {
          const down = dp[nextRowOffset + j] ?? 0;
          const right = dp[rowOffset + j + 1] ?? 0;
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midLeft[i] === midRight[j]) {
        ops.push({ kind: 'equal', line: midLeft[i] ?? '' });
        i += 1;
        j += 1;
      } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + (j + 1)] ?? 0)) {
        ops.push({ kind: 'delete', line: midLeft[i] ?? '' });
        i += 1;
      } else {
        ops.push({ kind: 'insert', line: midRight[j] ?? '' });
        j += 1;
      }
    }
    while (i < n) {
      ops.push({ kind: 'delete', line: midLeft[i] ?? '' });
      i += 1;
    }
    while (j < m) {
      ops.push({ kind: 'insert', line: midRight[j] ?? '' });
      j += 1;
    }
  }

  for (let i = leftLines.length - suffix; i < leftLines.length; i += 1) {
    ops.push({ kind: 'equal', line: leftLines[i] ?? '' });
  }

  return ops;
}

/**
 * 为两个工作区文件内容构造标准 Unified Diff 文本，供宿主 DiffBlock 渲染分栏/统一视图。
 */
export function buildUnifiedFileDiff(
  leftPath: string,
  leftContent: string,
  rightPath: string,
  rightContent: string,
  contextLines = 3,
): UnifiedFileDiffResult {
  const leftLines = splitLines(leftContent);
  const rightLines = splitLines(rightContent);
  const ops = computeLineDiffOps(leftLines, rightLines);

  let additions = 0;
  let deletions = 0;
  const changeIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    const op = ops[idx];
    if (!op) continue;
    if (op.kind === 'insert') {
      additions += 1;
      changeIndices.push(idx);
    } else if (op.kind === 'delete') {
      deletions += 1;
      changeIndices.push(idx);
    }
  }

  if (changeIndices.length === 0) {
    return { diff: '', additions: 0, deletions: 0, identical: true };
  }

  const hunks: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    const prev = hunks[hunks.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      hunks.push({ start, end });
    }
  }

  const out: string[] = [
    `--- a/${normalizeTreePath(leftPath) || leftPath}`,
    `+++ b/${normalizeTreePath(rightPath) || rightPath}`,
  ];

  // Precompute 1-based line numbers before each op
  const leftLineBefore = new Int32Array(ops.length + 1);
  const rightLineBefore = new Int32Array(ops.length + 1);
  let lCur = 1;
  let rCur = 1;
  for (let idx = 0; idx < ops.length; idx += 1) {
    leftLineBefore[idx] = lCur;
    rightLineBefore[idx] = rCur;
    const op = ops[idx];
    if (op?.kind === 'equal') {
      lCur += 1;
      rCur += 1;
    } else if (op?.kind === 'delete') {
      lCur += 1;
    } else if (op?.kind === 'insert') {
      rCur += 1;
    }
  }
  leftLineBefore[ops.length] = lCur;
  rightLineBefore[ops.length] = rCur;

  for (const hunk of hunks) {
    const lStart = leftLineBefore[hunk.start] ?? 1;
    const rStart = rightLineBefore[hunk.start] ?? 1;
    let lCount = 0;
    let rCount = 0;
    const body: string[] = [];
    for (let idx = hunk.start; idx <= hunk.end; idx += 1) {
      const op = ops[idx];
      if (!op) continue;
      if (op.kind === 'equal') {
        lCount += 1;
        rCount += 1;
        body.push(` ${op.line}`);
      } else if (op.kind === 'delete') {
        lCount += 1;
        body.push(`-${op.line}`);
      } else {
        rCount += 1;
        body.push(`+${op.line}`);
      }
    }
    out.push(`@@ -${lStart},${lCount} +${rStart},${rCount} @@`);
    out.push(...body);
  }

  return {
    diff: out.join('\n'),
    additions,
    deletions,
    identical: false,
  };
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/gu, "'\\''")}'`;
}

export function isTestFilePath(filePath: string): boolean {
  const norm = normalizeTreePath(filePath).toLowerCase();
  if (!norm) return false;
  return (
    /(?:^|\/)[^/]+\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(norm) ||
    /(?:^|\/)[^/]+_test\.(?:go|py|rs)$/u.test(norm) ||
    /(?:^|\/)test_[^/]+\.py$/u.test(norm)
  );
}

/**
 * 为常见语言测试文件推导单文件运行命令；非测试文件返回 null。
 */
export function buildRunTestCommand(filePath: string): string | null {
  const norm = normalizeTreePath(filePath);
  if (!norm || !isTestFilePath(norm)) return null;
  const lower = norm.toLowerCase();

  if (lower.endsWith('.py')) {
    return `pytest ${shellSingleQuote(norm)}`;
  }
  if (lower.endsWith('_test.go')) {
    const dir = getParentDir(norm);
    return `go test ${shellSingleQuote(dir ? `./${dir}` : './...')}`;
  }
  if (lower.endsWith('_test.rs')) {
    return 'cargo test';
  }
  if (norm.startsWith('frontend/') || norm.startsWith('examples/plugins/')) {
    return `npm run test:frontend -- ${shellSingleQuote(norm)}`;
  }
  if (/\.(?:ts|tsx|mts|cts)$/u.test(lower)) {
    return `npx tsx --test ${shellSingleQuote(norm)}`;
  }
  return `node --test ${shellSingleQuote(norm)}`;
}

export function buildBatchChatPrompt(
  paths: readonly string[],
  kind: 'reference' | 'review-changes' | 'explain-folder',
  locale: PluginLocale,
): string {
  const normalized = paths.map((p) => normalizeTreePath(p)).filter(Boolean);
  if (normalized.length === 0) return '';

  if (kind === 'reference') {
    return normalized.map((p) => buildChatPathReference(p, false)).join(' ');
  }

  if (kind === 'review-changes') {
    const refs = normalized.map((p) => buildChatPathReference(p, false)).join(' ');
    return locale === 'zh'
      ? `请帮我 Review ${refs} 的当前 Git 改动，重点检查潜在 bug、边界条件和可维护性。`
      : `Please review the current Git changes in ${refs}, focusing on potential bugs, edge cases, and maintainability.`;
  }

  const folderRef = buildChatPathReference(normalized[0] ?? '', true);
  return locale === 'zh'
    ? `请帮我概览 ${folderRef} 目录的模块结构、核心职责和主要文件关系。`
    : `Please explain the module structure, core responsibilities, and key files inside ${folderRef}.`;
}
