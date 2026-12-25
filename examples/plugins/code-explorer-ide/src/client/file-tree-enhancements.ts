/**
 * @file 提供文件树多选范围计算、拖拽落点校验、基于 diff 库的双文件 Unified Diff 构造与 AI/终端快捷命令纯函数。
 * @implementation 零 DOM 依赖，复用仓库内置 diff 库的 createTwoFilesPatch 与 diffLines，支持 Cmd/Ctrl 反选与 Shift 区间选择、祖先目录去重及安全单引号 shell 转义。
 * @updated 2026-12-22T20:45:00-08:00
 */
import { createTwoFilesPatch, diffLines } from 'diff';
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

/**
 * 复用 diff 库的 createTwoFilesPatch + diffLines 构造标准 Unified Diff（正确处理末尾换行与 CRLF）。
 */
export function buildUnifiedFileDiff(
  leftPath: string,
  leftContent: string,
  rightPath: string,
  rightContent: string,
  contextLines = 3,
): UnifiedFileDiffResult {
  if (leftContent === rightContent) {
    return { diff: '', additions: 0, deletions: 0, identical: true };
  }

  const normalizedLeft = leftContent.replace(/\r\n/gu, '\n');
  const normalizedRight = rightContent.replace(/\r\n/gu, '\n');
  const changes = diffLines(normalizedLeft, normalizedRight);

  let additions = 0;
  let deletions = 0;
  for (const part of changes) {
    const count = part.count ?? 0;
    if (part.added) additions += count;
    else if (part.removed) deletions += count;
  }

  const leftLabel = `a/${normalizeTreePath(leftPath) || leftPath}`;
  const rightLabel = `b/${normalizeTreePath(rightPath) || rightPath}`;
  const rawPatch = createTwoFilesPatch(
    leftLabel,
    rightLabel,
    normalizedLeft,
    normalizedRight,
    '',
    '',
    { context: contextLines },
  );
  // Strip leading "===================================================================" header line
  // so DiffBlock receives standard "--- a/...\n+++ b/...\n@@ ..." unified diff.
  const lines = rawPatch.split('\n');
  const startIdx = lines.findIndex((line) => line.startsWith('--- '));
  const diff = (startIdx >= 0 ? lines.slice(startIdx) : lines).join('\n').trimEnd();

  return {
    diff,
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

export function buildBatchChatPromptInstruction(
  kind: 'review-changes' | 'explain-folder',
  locale: PluginLocale,
): string {
  if (kind === 'review-changes') {
    return locale === 'zh'
      ? '请帮我 Review 上述文件的当前 Git 改动，重点检查潜在 bug、边界条件和可维护性。'
      : 'Please review the current Git changes in the referenced files, focusing on potential bugs, edge cases, and maintainability.';
  }
  return locale === 'zh'
    ? '请帮我概览上述目录的模块结构、核心职责和主要文件关系。'
    : 'Please explain the module structure, core responsibilities, and key files inside the referenced folder.';
}
