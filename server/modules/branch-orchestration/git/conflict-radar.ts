/**
 * @file 实现并行分支的 exclusivePaths 路径冲突雷达与运行时越界改动检测。
 * @implementation 按段解析文件路径与 glob 通配符（支持 * 与 **，转义字面量 ?），在全量任务图上计算传递依赖后仅对比活跃卡片，自动豁免 sharedAppendPaths。
 * @updated 2026-12-23T01:25:00+08:00
 */
import type { BranchTaskCard, PathConflict } from '#shared/branch-orchestration/index.js';

export function normalizeRepoPath(raw: string): string {
  return raw
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
}

function splitSegments(pattern: string): string[] {
  const normalized = normalizeRepoPath(pattern);
  if (!normalized) return [];
  return normalized.split('/');
}

function matchWildcardSegment(pattern: string, text: string): boolean {
  let pi = 0;
  let ti = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (ti < text.length) {
    if (pi < pattern.length && pattern[pi] === text[ti] && pattern[pi] !== '*') {
      pi += 1;
      ti += 1;
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIdx = pi;
      matchIdx = ti;
      pi += 1;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx += 1;
      ti = matchIdx;
    } else {
      return false;
    }
  }

  while (pi < pattern.length && pattern[pi] === '*') {
    pi += 1;
  }

  return pi === pattern.length;
}

function segmentsMayOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  if (a === '*' || b === '*') return true;
  if (!a.includes('*') && !b.includes('*')) return false;
  if (a.includes('*') && !b.includes('*')) return matchWildcardSegment(a, b);
  if (!a.includes('*') && b.includes('*')) return matchWildcardSegment(b, a);
  // Both segments contain wildcards: conservatively check fixed prefix/suffix compatibility.
  const aPrefix = a.slice(0, a.indexOf('*'));
  const bPrefix = b.slice(0, b.indexOf('*'));
  const minPrefix = Math.min(aPrefix.length, bPrefix.length);
  if (aPrefix.slice(0, minPrefix) !== bPrefix.slice(0, minPrefix)) return false;
  const aSuffix = a.slice(a.lastIndexOf('*') + 1);
  const bSuffix = b.slice(b.lastIndexOf('*') + 1);
  const minSuffix = Math.min(aSuffix.length, bSuffix.length);
  if (
    minSuffix > 0 &&
    aSuffix.slice(aSuffix.length - minSuffix) !== bSuffix.slice(bSuffix.length - minSuffix)
  ) {
    return false;
  }
  return true;
}

function matchSegmentsOverlap(
  aSegs: readonly string[],
  ai: number,
  bSegs: readonly string[],
  bi: number,
  memo: Map<string, boolean>,
): boolean {
  const key = `${ai}:${bi}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  let result = false;
  if (ai === aSegs.length && bi === bSegs.length) {
    result = true;
  } else if (ai < aSegs.length && aSegs[ai] === '**') {
    result =
      matchSegmentsOverlap(aSegs, ai + 1, bSegs, bi, memo) ||
      (bi < bSegs.length && matchSegmentsOverlap(aSegs, ai, bSegs, bi + 1, memo));
  } else if (bi < bSegs.length && bSegs[bi] === '**') {
    result =
      matchSegmentsOverlap(aSegs, ai, bSegs, bi + 1, memo) ||
      (ai < aSegs.length && matchSegmentsOverlap(aSegs, ai + 1, bSegs, bi, memo));
  } else if (ai < aSegs.length && bi < bSegs.length) {
    const segA = aSegs[ai];
    const segB = bSegs[bi];
    result =
      segA !== undefined &&
      segB !== undefined &&
      segmentsMayOverlap(segA, segB) &&
      matchSegmentsOverlap(aSegs, ai + 1, bSegs, bi + 1, memo);
  }

  memo.set(key, result);
  return result;
}

export function patternsOverlap(patternA: string, patternB: string): boolean {
  const segsA = splitSegments(patternA);
  const segsB = splitSegments(patternB);
  if (segsA.length === 0 || segsB.length === 0) return false;
  return matchSegmentsOverlap(segsA, 0, segsB, 0, new Map());
}

export function pathMatchesPattern(filePath: string, pattern: string): boolean {
  const fileSegs = splitSegments(filePath);
  const patSegs = splitSegments(pattern);
  if (fileSegs.length === 0 || patSegs.length === 0) return false;
  return matchSegmentsOverlap(fileSegs, 0, patSegs, 0, new Map());
}

function buildTransitiveDependencies(tasks: readonly BranchTaskCard[]): Map<string, Set<string>> {
  const direct = new Map<string, string[]>();
  for (const task of tasks) {
    direct.set(task.id, task.dependsOnTaskIds);
  }

  const resolved = new Map<string, Set<string>>();
  for (const task of tasks) {
    const visited = new Set<string>();
    const stack = [...(direct.get(task.id) ?? [])];
    while (stack.length > 0) {
      const depId = stack.pop();
      if (!depId || visited.has(depId)) continue;
      visited.add(depId);
      for (const nextDep of direct.get(depId) ?? []) {
        if (!visited.has(nextDep)) stack.push(nextDep);
      }
    }
    resolved.set(task.id, visited);
  }
  return resolved;
}

function areSerialized(
  taskAId: string,
  taskBId: string,
  dependencies: Map<string, Set<string>>,
): boolean {
  return (
    Boolean(dependencies.get(taskAId)?.has(taskBId)) ||
    Boolean(dependencies.get(taskBId)?.has(taskAId))
  );
}

export function detectWaveConflicts(tasks: readonly BranchTaskCard[]): PathConflict[] {
  const dependencies = buildTransitiveDependencies(tasks);
  const activeTasks = tasks.filter((task) => task.status !== 'closed' && task.status !== 'merged');
  const conflicts: PathConflict[] = [];

  for (let i = 0; i < activeTasks.length; i += 1) {
    const taskA = activeTasks[i];
    if (!taskA) continue;
    for (let j = i + 1; j < activeTasks.length; j += 1) {
      const taskB = activeTasks[j];
      if (!taskB) continue;
      if (areSerialized(taskA.id, taskB.id, dependencies)) continue;

      for (const rawA of taskA.exclusivePaths) {
        const normA = normalizeRepoPath(rawA);
        if (!normA) continue;
        for (const rawB of taskB.exclusivePaths) {
          const normB = normalizeRepoPath(rawB);
          if (!normB) continue;
          if (!patternsOverlap(normA, normB)) continue;
          conflicts.push({
            taskAId: taskA.id,
            taskBId: taskB.id,
            patternA: normA,
            patternB: normB,
            reason: normA === normB ? 'exact' : 'prefix_or_glob_overlap',
          });
        }
      }
    }
  }

  return conflicts;
}

export function detectOutOfScopeFiles(
  changedFiles: readonly string[],
  exclusivePaths: readonly string[],
  sharedAppendPaths: readonly string[],
): string[] {
  const allowed = [...exclusivePaths, ...sharedAppendPaths];
  const outOfScope: string[] = [];
  for (const rawFile of changedFiles) {
    const normalized = normalizeRepoPath(rawFile);
    if (!normalized) continue;
    const isAllowed = allowed.some((pattern) => pathMatchesPattern(normalized, pattern));
    if (!isAllowed) outOfScope.push(normalized);
  }
  return outOfScope;
}
