/**
 * @file 定义显式运行范围契约及稳定作用域键。
 * @implementation 用联合类型区分 workspace 与 workspace_free 运行，为旧 Run 提供确定性兜底，统一供队列、SDK 续接与检查点隔离使用。
 * @updated 2026-11-30T14:15:00+08:00
 */
import { z } from 'zod';

export const workspaceRunScopeSchema = z.strictObject({
  kind: z.literal('workspace'),
  projectId: z.string().min(1),
  worktreeId: z.string().min(1).nullable().optional(),
});

export const workspaceFreeRunScopeSchema = z.strictObject({
  kind: z.literal('workspace_free'),
});

export const runScopeSchema = z.discriminatedUnion('kind', [
  workspaceRunScopeSchema,
  workspaceFreeRunScopeSchema,
]);

export type RunScope = z.infer<typeof runScopeSchema>;

/** Deterministic fallback for legacy runs without a persisted runScope. */
export function resolveRunScope(run: { runScope?: RunScope; projectId: string | null }): RunScope {
  if (run.runScope) return run.runScope;
  return run.projectId
    ? { kind: 'workspace', projectId: run.projectId, worktreeId: null }
    : { kind: 'workspace_free' };
}

export function runScopeKey(scope: RunScope): string {
  return scope.kind === 'workspace_free'
    ? 'workspace_free'
    : `workspace:${scope.projectId}:${scope.worktreeId ?? ''}`;
}

export function isWorkspaceFreeScope(scope: RunScope): scope is { kind: 'workspace_free' } {
  return scope.kind === 'workspace_free';
}
