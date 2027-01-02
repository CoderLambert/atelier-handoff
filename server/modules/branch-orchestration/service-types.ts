/**
 * @file 分支编排服务的依赖接口、内部轮询选项与公共工具函数。
 * @implementation 定义 BranchOrchestrationServiceDeps、WaveVerificationCoordinatorDeps、PollCloudTasksInternalOptions、可取消休眠 sleepWithAbort、默认父分支基线解析与云端发射状态映射，供 service 及各子域协调模块共享。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskStatus,
  BranchWaveDetail,
  GitPreflightResult,
  OrchestrationWave,
  SendCloudTaskFollowUpRequest,
  SendCloudTaskFollowUpResponse,
  DesignDocWatchEvent,
} from '#shared/branch-orchestration/index.js';
import type { CloudSessionLaunchResultItem } from '#shared/desktop/cloud-sessions.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { LocalGit } from '#server/modules/git/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import type {
  CloudSessionBrowserDriver,
  LaunchCloudSessionRequest,
} from '#server/modules/cloud-sessions/index.js';
import type { LocalWorktreeExecutor } from './local/types.js';
import type { SyncLocalParentFastForwardResult } from './git/sync-local-parent.js';
import type { CoordinatorSessionAdapter } from './wave/coordinator-session.js';

export const LAUNCHABLE_CLOUD_TASK_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'draft',
  'conflict_blocked',
  'failed',
  'fallback_clipboard',
  'needs_human_auth',
]);

export interface BranchOrchestrationServiceDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly logStreams?: LogStreamService;
  readonly coordinatorSessionAdapter?: CoordinatorSessionAdapter;
  readonly localWorktreeExecutor?: LocalWorktreeExecutor;
  readonly designDocWatchDebounceMs?: number;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly resolveWorktreeRoot?: () => string;
  readonly resolveBaseCommit?: (repoPath: string, parentBranch: string) => Promise<string>;
  readonly runPreflight?: (options: {
    repoPath: string;
    parentBranch: string;
  }) => Promise<GitPreflightResult>;
  readonly syncLocalParent?: (options: {
    repoPath: string;
    parentBranch: string;
    signal?: AbortSignal;
  }) => Promise<SyncLocalParentFastForwardResult>;
  readonly launchCloudBatch?: (
    tasks: readonly LaunchCloudSessionRequest[],
    projectId: string,
    options: { staggerMs: number; signal?: AbortSignal },
  ) => Promise<CloudSessionLaunchResultItem[]>;
  readonly createDriver?: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => CloudSessionBrowserDriver;
  readonly hooks?: {
    readonly onHeavyOpStart?: (projectId: string) => void;
    readonly onHeavyOpEnd?: (projectId: string) => void;
    readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
    readonly onDesignDocDrift?: (projectId: string, event: DesignDocWatchEvent) => void;
    readonly onDesignDocWatchError?: (
      projectId: string | undefined,
      waveId: string,
      error: unknown,
    ) => void;
  };
  readonly nowMs?: () => number;
  readonly now?: () => string;
}

export interface WaveVerificationCoordinatorDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly logStreams?: LogStreamService;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWorktreeRoot: () => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly sendTaskFollowUp: (
    projectId: string,
    waveId: string,
    taskId: string,
    input: SendCloudTaskFollowUpRequest,
    signal?: AbortSignal,
  ) => Promise<SendCloudTaskFollowUpResponse>;
  readonly withHeavyOp: <T>(projectId: string, fn: () => Promise<T>) => Promise<T>;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export interface PollCloudTasksInternalOptions {
  readonly includePrefilled?: boolean;
  readonly skipGitFetch?: boolean;
  readonly taskStaggerMs?: number;
  readonly taskTimeoutMs?: number;
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function defaultResolveBaseCommit(
  repoPath: string,
  parentBranch: string,
): Promise<string> {
  const git = await LocalGit.open(repoPath);
  const oid = await git.oid(`refs/heads/${parentBranch}`);
  if (!oid) {
    throw new AppError(
      'GIT_BASE_MISSING',
      `找不到本地父分支 ${parentBranch} 对应的基线提交。`,
      409,
    );
  }
  return oid;
}

export function mapLaunchStatusToTaskStatus(
  status: CloudSessionLaunchResultItem['status'],
): BranchTaskStatus {
  switch (status) {
    case 'prefilled':
      return 'prefilled';
    case 'sent':
      return 'running';
    case 'needs_human_auth':
      return 'needs_human_auth';
    case 'fallback_clipboard':
      return 'fallback_clipboard';
    case 'failed':
      return 'failed';
  }
}
