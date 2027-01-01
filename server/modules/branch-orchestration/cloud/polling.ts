/**
 * @file 分支编排云端会话巡检采样协调器。
 * @implementation 负责 pollCloudTasks 的单任务超时与错误隔离、三信号稳态检测、缩略图刷新、远端 Git 提交推进检测与时间线记录。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import type {
  BranchWaveDetail,
  OrchestrationWave,
  PollWaveCloudSessionsRequest,
  PollWaveCloudSessionsResponse,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  cloudSessionProviders,
  type CloudSessionBrowserDriver,
} from '#server/modules/cloud-sessions/index.js';
import { clearBranchGeminiSubmission, recheckBranchGeminiSubmission } from './gemini-pending.js';
import { classifyBrowserPollError } from './watcher-snapshot.js';
import type { createCloudSessionWatcher } from './watcher.js';
import { inspectRemoteBranchGitState } from '../verification/preview-runner.js';
import { sleepWithAbort, type PollCloudTasksInternalOptions } from '../service-types.js';
import { recordSimpleWaveEvent } from '../wave/timeline.js';

export interface CloudPollingOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly watcher: ReturnType<typeof createCloudSessionWatcher>;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly createDriver: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => CloudSessionBrowserDriver;
  readonly now: () => string;
}

export function createCloudPollingOps(deps: CloudPollingOpsDeps) {
  async function pollCloudTasks(
    projectId: string,
    waveId: string,
    input: PollWaveCloudSessionsRequest = {},
    signal?: AbortSignal,
    internal?: PollCloudTasksInternalOptions,
  ): Promise<PollWaveCloudSessionsResponse> {
    const wave = deps.requireWave(projectId, waveId);
    const repoPath = deps.resolveProjectRoot(projectId) ?? undefined;
    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks.filter((task) => {
      if (task.executor !== 'cloud-web' || !task.cloudBinding?.tabId) return false;
      if (requestedIds !== null) return requestedIds.has(task.id);
      if (task.cloudBinding.submissionUnconfirmed) return !internal;
      const isActivePollable =
        task.status === 'running' ||
        task.status === 'needs_approval' ||
        task.status === 'needs_human_auth' ||
        (Boolean(internal?.includePrefilled) && task.status === 'prefilled');
      const isMonitorRefreshable =
        Boolean(input.captureThumbnails) &&
        (task.status === 'ready_for_verify' ||
          task.status === 'needs_human_review' ||
          task.status === 'verified');
      return isActivePollable || isMonitorRefreshable;
    });

    const results: PollWaveCloudSessionsResponse['results'] = [];
    for (let idx = 0; idx < targets.length; idx += 1) {
      const task = targets[idx];
      if (!task) continue;
      signal?.throwIfAborted();
      if (idx > 0 && internal?.taskStaggerMs && internal.taskStaggerMs > 0) {
        await sleepWithAbort(internal.taskStaggerMs, signal);
      }
      const binding = task.cloudBinding;
      if (!binding?.tabId) continue;
      const provider = cloudSessionProviders.get(binding.providerId);
      if (!provider) continue;
      let taskAbort: AbortController | null = null;
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      let onOuterAbort: (() => void) | null = null;
      try {
        let pollSignal = signal;
        if (internal?.taskTimeoutMs && internal.taskTimeoutMs > 0) {
          taskAbort = new AbortController();
          onOuterAbort = () => taskAbort?.abort(signal?.reason);
          signal?.addEventListener('abort', onOuterAbort, { once: true });
          timeoutHandle = setTimeout(() => {
            taskAbort?.abort(new Error('单任务巡检超时'));
          }, internal.taskTimeoutMs);
          pollSignal = taskAbort.signal;
        }
        const driver = deps.createDriver({
          projectId,
          runId: randomUUID(),
          allowedOrigins: [...provider.navigationOrigins],
          writeOrigins: [...provider.writeOrigins],
          navigationOrigins: [...provider.navigationOrigins],
        });

        if (binding.submissionUnconfirmed) {
          if (!internal) {
            const confirmed = await recheckBranchGeminiSubmission({
              taskId: task.id,
              tabId: binding.tabId,
              sessionUrl: binding.sessionUrl,
              driver,
              signal: pollSignal ?? AbortSignal.timeout(30_000),
            });
            const current = deps.repo.getTask(wave.id, task.id);
            if (
              confirmed &&
              current?.cloudBinding?.submissionUnconfirmed &&
              current.cloudBinding.tabId === binding.tabId &&
              current.cloudBinding.turnCount === binding.turnCount
            ) {
              deps.watcher.clearTask(task.id);
              deps.repo.upsertTask({
                ...current,
                status: 'running',
                cloudBinding: {
                  ...current.cloudBinding,
                  ...confirmed,
                  submissionUnconfirmed: undefined,
                  turnCount: binding.turnCount + 1,
                },
                updatedAt: deps.now(),
              });
              clearBranchGeminiSubmission(task.id);
            }
          }
          continue;
        }

        const outcome = await deps.watcher.pollTask({
          task,
          provider,
          driver,
          repoPath,
          remoteName: input.remoteName,
          settleMs: input.settleMs,
          captureThumbnail: input.captureThumbnails,
          skipGitFetch: internal?.skipGitFetch,
          signal: pollSignal,
        });

        const timestamp = deps.now();
        const nextCloudBinding = {
          ...binding,
          ...(outcome.sessionUrl ? { sessionUrl: outcome.sessionUrl } : {}),
          ...(outcome.digest ? { lastAssistantDigest: outcome.digest } : {}),
        };
        let nextGitState = task.gitState;
        if (repoPath && !internal?.skipGitFetch) {
          const targetBranch = (binding.remoteBranchName ?? task.branchName).trim();
          const inspected = await inspectRemoteBranchGitState({
            repoPath,
            remoteName: input.remoteName,
            branchName: targetBranch,
            baseCommit: task.baseCommit,
            parentBranch: wave.parentBranch,
            fetchRemote: !outcome.newCommit,
            signal: pollSignal,
          });
          nextGitState = {
            remoteBranchExists: inspected.remoteBranchExists || Boolean(outcome.newCommit),
            ...(outcome.newCommit || inspected.latestCommit
              ? { latestCommit: outcome.newCommit ?? inspected.latestCommit }
              : {}),
            aheadOfParent: inspected.aheadOfParent,
            behindParent: inspected.behindParent,
            ...(task.gitState?.outOfScopeFiles
              ? { outOfScopeFiles: task.gitState.outOfScopeFiles }
              : {}),
            lastFetchedAt: timestamp,
          };
        } else if (outcome.newCommit) {
          nextGitState = {
            remoteBranchExists: true,
            latestCommit: outcome.newCommit,
            aheadOfParent: task.gitState?.aheadOfParent ?? 1,
            behindParent: task.gitState?.behindParent ?? 0,
            outOfScopeFiles: task.gitState?.outOfScopeFiles,
            lastFetchedAt: timestamp,
          };
        }

        const current = deps.repo.getTask(wave.id, task.id);
        if (
          !current ||
          current.cloudBinding?.submissionUnconfirmed ||
          current.cloudBinding?.tabId !== binding.tabId ||
          current.cloudBinding?.turnCount !== binding.turnCount
        )
          continue;

        const prevCommit = task.gitState?.latestCommit;
        const nextCommit = nextGitState?.latestCommit;
        deps.repo.upsertTask({
          ...task,
          status: outcome.status,
          cloudBinding: nextCloudBinding,
          pendingApproval: outcome.pendingApproval,
          ...(nextGitState !== undefined ? { gitState: nextGitState } : {}),
          updatedAt: timestamp,
        });
        if (nextCommit && nextCommit !== prevCommit) {
          recordSimpleWaveEvent(
            deps.repo,
            wave.id,
            'git',
            prevCommit ? 'remote_commit_advanced' : 'remote_branch_detected',
            'cloud-agent',
            prevCommit
              ? `远端分支推进新提交：${task.branchName}`
              : `检测到远端分支首次提交：${task.branchName}`,
            timestamp,
            {
              taskId: task.id,
              summary: `${prevCommit ? `${prevCommit.slice(0, 8)} → ` : ''}${nextCommit.slice(0, 8)}`,
              commitSha: nextCommit,
            },
          );
        }

        results.push({
          taskId: outcome.taskId,
          branchName: outcome.branchName,
          previousStatus: outcome.previousStatus,
          status: outcome.status,
          settled: outcome.settled,
          settledDurationMs: outcome.settledDurationMs,
          ...(outcome.newCommit ? { newCommit: outcome.newCommit } : {}),
          pendingApproval: outcome.pendingApproval,
          ...(outcome.thumbnailDataUrl ? { thumbnailDataUrl: outcome.thumbnailDataUrl } : {}),
          message: outcome.message,
          ...(outcome.digest ? { digest: outcome.digest } : {}),
          ...(outcome.stopButtonPresent !== undefined
            ? { stopButtonPresent: outcome.stopButtonPresent }
            : {}),
          ...(outcome.inputEditable !== undefined ? { inputEditable: outcome.inputEditable } : {}),
          ...(outcome.authHost ? { authHost: outcome.authHost } : {}),
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        const pollErrorKind = classifyBrowserPollError(error);
        results.push({
          taskId: task.id,
          branchName: task.branchName,
          previousStatus: task.status,
          status: task.status,
          settled: false,
          settledDurationMs: 0,
          pendingApproval: task.pendingApproval ?? null,
          message:
            pollErrorKind === 'human_controlled'
              ? '浏览器由用户控制，后台采样已暂停。'
              : `采样失败（已隔离，不影响同波次其他标签）：${error instanceof Error ? error.message : String(error)}`,
          pollErrorKind,
        });
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (onOuterAbort) signal?.removeEventListener('abort', onOuterAbort);
      }
    }

    return {
      waveId: wave.id,
      polledAt: deps.now(),
      results,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  return {
    pollCloudTasks,
  };
}
