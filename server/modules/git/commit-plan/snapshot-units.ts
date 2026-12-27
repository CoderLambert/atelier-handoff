/**
 * @file 将冻结的提交规划文件状态拆解为 hunk/atomic/unsupported 候选单元并计算跨层依赖。
 * @implementation 按 staged/unstaged/untracked/conflict 分层校验属性与行尾，生成稳定指纹并关联同路径的 staged 前置依赖。
 * @updated 2026-12-27T04:16:00-06:00
 */
import { applyPatch, structuredPatch } from 'diff';
import { fingerprint } from '#server/infra/attachments/files.js';
import {
  gitCommitPlanHunkSchema,
  INDEX_ASSUME_UNCHANGED,
  INDEX_INTENT_TO_ADD,
  INDEX_RELEVANT_FLAGS,
  INDEX_SKIP_WORKTREE,
  type GitCommitPlanFile,
  type GitCommitPlanFileState,
  type GitCommitPlanHunk,
  type GitCommitPlanIndexEntry,
  type GitCommitPlanReason,
  type GitCommitPlanUnit,
} from './snapshot-schema.js';

export function buildUnitsForFile(
  file: GitCommitPlanFile,
  entry: GitCommitPlanIndexEntry | undefined,
  configuration: string,
): GitCommitPlanUnit[] {
  const units: GitCommitPlanUnit[] = [];
  const add = (
    layer: GitCommitPlanUnit['layer'],
    kind: GitCommitPlanUnit['kind'],
    reason: GitCommitPlanReason | null,
    from: GitCommitPlanFileState,
    to: GitCommitPlanFileState,
    hunk: GitCommitPlanHunk | null = null,
  ) => {
    const value = {
      fileId: file.id,
      path: file.path,
      ...(file.previousPath ? { previousPath: file.previousPath } : {}),
      layer,
      kind,
      reason,
      dependsOn: [] as string[],
      hunk,
    };
    const identity = (state: GitCommitPlanFileState) =>
      state.kind === 'file' ? [state.kind, state.mode, state.oid, state.digest] : state;
    units.push({
      id: fingerprint(JSON.stringify([value, identity(from), identity(to)])),
      ...value,
    });
  };
  if (file.conflictStages.length || file.statuses.some((row) => row.kind === 'conflict')) {
    add('conflict', 'unsupported', 'conflict', file.index, file.worktree);
    return units;
  }
  const layer = (
    name: 'staged' | 'unstaged' | 'untracked',
    from: GitCommitPlanFileState,
    to: GitCommitPlanFileState,
  ) => {
    if (from.kind === 'unavailable') {
      add(name, 'unsupported', from.reason, from, to);
      return;
    }
    if (to.kind === 'unavailable') {
      add(name, 'unsupported', to.reason, from, to);
      return;
    }
    if (entry && entry.flags & (INDEX_SKIP_WORKTREE + INDEX_ASSUME_UNCHANGED)) {
      add(name, 'unsupported', 'indexFlags', from, to);
      return;
    }
    if (entry && entry.flags & INDEX_INTENT_TO_ADD) {
      add(name, 'unsupported', 'intentToAdd', from, to);
      return;
    }
    if (
      file.attributes.some((attr) => attr.value !== 'unspecified') ||
      /core\.autocrlf\n(?:true|input)\0/u.test(configuration)
    ) {
      add(name, 'unsupported', 'attributes', from, to);
      return;
    }
    if (file.statuses.some((status) => status.index === 'C' || status.worktree === 'C')) {
      add(name, 'unsupported', 'copy', from, to);
      return;
    }
    if (name === 'staged' && file.previousPath) {
      add(name, 'atomic', 'rename', from, to);
      return;
    }
    if (from.kind === 'missing' || to.kind === 'missing') {
      add(name, 'atomic', from.kind === 'missing' ? 'addition' : 'deletion', from, to);
      return;
    }
    if (from.encoding !== 'utf8' || to.encoding !== 'utf8') {
      add(name, 'atomic', 'binary', from, to);
      return;
    }
    if (from.mode !== to.mode) {
      add(name, 'atomic', 'modeChange', from, to);
      return;
    }
    if (from.content.includes('\r') || to.content.includes('\r')) {
      add(name, 'atomic', 'lineEndings', from, to);
      return;
    }
    const patch = structuredPatch(
      file.path,
      file.path,
      from.content,
      to.content,
      undefined,
      undefined,
      { context: 3, maxEditLength: 4000 },
    );
    if (
      !patch ||
      !patch.hunks.length ||
      applyPatch(from.content, patch, { fuzzFactor: 0, autoConvertLineEndings: false }) !==
        to.content
    ) {
      add(name, 'atomic', 'diffLimit', from, to);
      return;
    }
    for (const hunk of patch.hunks)
      add(name, 'hunk', null, from, to, gitCommitPlanHunkSchema.parse(hunk));
  };
  if (file.statuses.some((row) => row.kind === 'tracked' && row.index !== '.'))
    layer('staged', file.head, file.index);
  if (file.statuses.some((row) => row.kind === 'untracked'))
    layer('untracked', file.index, file.worktree);
  else if (
    file.statuses.some((row) => row.kind === 'tracked' && row.worktree !== '.') ||
    (entry && entry.flags & INDEX_RELEVANT_FLAGS)
  )
    layer('unstaged', file.index, file.worktree);
  return units;
}

export function attachUnitDependencies(units: GitCommitPlanUnit[]): void {
  const stagedByPath = new Map<string, string[]>();
  for (const unit of units) {
    if (unit.layer !== 'staged') continue;
    for (const path of [unit.path, ...(unit.previousPath ? [unit.previousPath] : [])]) {
      const ids = stagedByPath.get(path) ?? [];
      ids.push(unit.id);
      stagedByPath.set(path, ids);
    }
  }
  for (const unit of units) {
    if (unit.layer !== 'unstaged' && unit.layer !== 'untracked') continue;
    const touched = [unit.path, ...(unit.previousPath ? [unit.previousPath] : [])];
    unit.dependsOn = [...new Set(touched.flatMap((path) => stagedByPath.get(path) ?? []))];
  }
}
