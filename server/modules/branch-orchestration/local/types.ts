/**
 * @file 定义并行分支编排本地 worktree 执行器与批量启动协调器的契约类型。
 * @implementation 约束本地工作树创建/复用输入输出、可执行器接口以及 LocalLaunchOpsDeps 依赖注入边界，便于在单测中注入轻量替身。
 * @updated 2026-12-26T18:10:00-08:00
 */
import type {
  BranchWaveDetail,
  LaunchLocalTaskResultItem,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';

export interface LocalWorktreeProvisionInput {
  readonly repoPath: string;
  readonly worktreeRoot: string;
  readonly waveId: string;
  readonly taskId: string;
  readonly branchName: string;
  readonly baseRef: string;
  readonly createBranchIfMissing: boolean;
  readonly linkNodeModules: boolean;
  readonly signal?: AbortSignal;
}

export interface LocalWorktreeProvisionResult {
  readonly status: 'launched' | 'reused';
  readonly worktreeId: string;
  readonly worktreePath: string;
  readonly baseCommit: string;
}

export interface LocalWorktreeExecutor {
  provisionWorktree(input: LocalWorktreeProvisionInput): Promise<LocalWorktreeProvisionResult>;
  removeWorktree(options: {
    readonly repoPath: string;
    readonly worktreeRoot: string;
    readonly worktreePath: string;
    readonly signal?: AbortSignal;
  }): Promise<void>;
}

export interface LocalLaunchOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly inFlightLaunch: Set<string>;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWorktreeRoot: () => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly executor?: LocalWorktreeExecutor;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export type { LaunchLocalTaskResultItem };
