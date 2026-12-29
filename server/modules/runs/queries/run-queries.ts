/**
 * @file 提供运行详情与诊断所需的只读查询服务。
 * @implementation 通过显式仓储端口聚合工具调用、权限审批与产物查询，隔离 server/http/runs 与 store.repos。
 * @updated 2026-12-29T04:57:00-08:00
 */
import type { Artifact, Permission, ToolCall } from '#shared/types.js';

export interface RunQueriesStore {
  readonly tools: { listByRun(runId: string): ToolCall[] };
  readonly permissions: { listByRun(runId: string): Permission[] };
  readonly artifacts: { listByRun(runId: string): Artifact[] };
}

export interface RunQueries {
  listTools(runId: string): ToolCall[];
  listPermissions(runId: string): Permission[];
  listArtifacts(runId: string): Artifact[];
}

export function createRunQueries(repos: RunQueriesStore): RunQueries {
  return {
    listTools: (runId) => repos.tools.listByRun(runId),
    listPermissions: (runId) => repos.permissions.listByRun(runId),
    listArtifacts: (runId) => repos.artifacts.listByRun(runId),
  };
}
