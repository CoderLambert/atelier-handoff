/**
 * @file 分支编排设计文档变更规划与增量派发模块。
 * @implementation 封装 planDesignDocDiff（计算受影响分支任务）与 dispatchDesignDocDelta（向云端会话追问或向本地任务追加增量变更说明）。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  DispatchDesignDocDeltaRequest,
  DispatchDesignDocDeltaResponse,
  OrchestrationWave,
  PlanDesignDocDiffRequest,
  PlanDesignDocDiffResponse,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  cloudSessionProviders,
  type CloudSessionBrowserDriver,
} from '#server/modules/cloud-sessions/index.js';
import type { createCloudFollowUpOps } from '../cloud/follow-up.js';
import { sendCloudFollowUpPrompt } from '../cloud/remote-actions.js';
import type { createCloudSessionWatcher } from '../cloud/watcher.js';
import { computeDesignDocDiffPlan } from './diff.js';

export interface DesignDocDeltaOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly watcher: ReturnType<typeof createCloudSessionWatcher>;
  readonly inFlightLaunch: Set<string>;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly sendTaskFollowUp: ReturnType<typeof createCloudFollowUpOps>['sendTaskFollowUp'];
  readonly createDriver: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => CloudSessionBrowserDriver;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export function createDesignDocDeltaOps(deps: DesignDocDeltaOpsDeps) {
  async function planDesignDocDiff(
    projectId: string,
    waveId: string,
    input: PlanDesignDocDiffRequest = {},
    signal?: AbortSignal,
  ): Promise<PlanDesignDocDiffResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
    const docPath = input.designDocPath ?? wave.designDocPath;
    if (!docPath) {
      throw new AppError(
        'DESIGN_DOC_PATH_MISSING',
        '当前波次未绑定设计文档路径，请先指定 designDocPath。',
        400,
      );
    }
    const tasks = deps.repo.listTasksByWave(wave.id);
    return computeDesignDocDiffPlan({
      repoPath,
      baseCommit: wave.baseCommit,
      designDocPath: docPath,
      tasks,
      signal,
    });
  }

  async function dispatchDesignDocDelta(
    projectId: string,
    waveId: string,
    input: DispatchDesignDocDeltaRequest,
    signal?: AbortSignal,
  ): Promise<DispatchDesignDocDeltaResponse> {
    const wave = deps.requireWave(projectId, waveId);
    const extendMaxTurns = input.extendMaxTurns ?? true;
    const results: DispatchDesignDocDeltaResponse['results'] = [];

    for (const item of input.items) {
      signal?.throwIfAborted();
      const task = deps.repo.getTask(wave.id, item.taskId);
      if (!task) {
        results.push({
          taskId: item.taskId,
          ok: false,
          status: 'failed',
          error: `找不到分支任务：${item.taskId}`,
        });
        continue;
      }
      if (task.status === 'closed' || task.status === 'merged') {
        results.push({
          taskId: task.id,
          ok: false,
          status: task.status,
          error: '已关闭或已合并的任务不支持增量派发。',
        });
        continue;
      }

      const cloudBinding = task.executor === 'cloud-web' ? task.cloudBinding : undefined;
      const tabId = cloudBinding?.tabId;
      if (
        cloudBinding?.providerId === 'gemini-web' &&
        cloudBinding.sessionKind === 'task' &&
        (tabId || cloudBinding.sessionUrl || cloudBinding.submissionUnconfirmed)
      ) {
        try {
          const { status, turnCount, maxTurns } = await deps.sendTaskFollowUp(
            projectId,
            wave.id,
            task.id,
            { promptText: item.promptText },
            signal,
            extendMaxTurns,
          );
          results.push({ taskId: task.id, ok: true, status, turnCount, maxTurns });
        } catch (error) {
          if (signal?.aborted) throw error;
          const current = deps.repo.getTask(wave.id, task.id) ?? task;
          results.push({
            taskId: task.id,
            ok: false,
            status: current.status,
            turnCount: current.cloudBinding?.turnCount,
            maxTurns: current.cloudBinding?.maxTurns,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        continue;
      }
      if (cloudBinding && tabId) {
        const binding = cloudBinding;
        if (deps.inFlightLaunch.has(task.id)) {
          results.push({
            taskId: task.id,
            ok: false,
            status: task.status,
            turnCount: binding.turnCount,
            maxTurns: binding.maxTurns,
            error: `任务「${task.title}」正在发射或发送追问中，请稍候。`,
          });
          continue;
        }
        deps.inFlightLaunch.add(task.id);
        try {
          const provider = cloudSessionProviders.get(binding.providerId);
          if (!provider) {
            throw new AppError(
              'CLOUD_PROVIDER_NOT_FOUND',
              `不支持的云端会话提供方：${binding.providerId}`,
              400,
            );
          }

          let effectiveMaxTurns = binding.maxTurns;
          if (extendMaxTurns && binding.turnCount >= effectiveMaxTurns) {
            effectiveMaxTurns = Math.min(20, binding.turnCount + 1);
          }

          const driver = deps.createDriver({
            projectId,
            runId: randomUUID(),
            allowedOrigins: [...provider.writeOrigins],
            writeOrigins: [...provider.writeOrigins],
            navigationOrigins: [...provider.navigationOrigins],
          });

          const sent = await sendCloudFollowUpPrompt({
            tabId,
            promptText: item.promptText,
            provider,
            driver,
            turnCount: binding.turnCount,
            maxTurns: effectiveMaxTurns,
            signal,
          });

          deps.watcher.clearTask(task.id);
          deps.repo.upsertTask({
            ...task,
            status: 'running',
            cloudBinding: {
              ...binding,
              turnCount: sent.turnCount,
              maxTurns: effectiveMaxTurns,
            },
            pendingApproval: null,
            updatedAt: deps.now(),
          });

          results.push({
            taskId: task.id,
            ok: true,
            status: 'running',
            turnCount: sent.turnCount,
            maxTurns: effectiveMaxTurns,
          });
        } catch (error) {
          if (signal?.aborted) throw error;
          results.push({
            taskId: task.id,
            ok: false,
            status: task.status,
            turnCount: binding.turnCount,
            maxTurns: binding.maxTurns,
            error: error instanceof Error ? error.message : String(error),
          });
        } finally {
          deps.inFlightLaunch.delete(task.id);
        }
      } else {
        // Local worktree or not-yet-launched cloud task: append delta note into promptText (preserving new delta).
        const deltaSection = `--- 增量文档变更 ---\n${item.promptText}`.slice(0, 32_000);
        const maxPrefixLen = Math.max(0, 32_000 - deltaSection.length - 2);
        const prefix = task.promptText ? task.promptText.slice(0, maxPrefixLen) : '';
        const mergedPrompt = prefix ? `${prefix}\n\n${deltaSection}` : deltaSection;
        deps.repo.upsertTask({
          ...task,
          promptText: mergedPrompt,
          updatedAt: deps.now(),
        });
        results.push({
          taskId: task.id,
          ok: true,
          status: task.status,
        });
      }
    }

    deps.onMutation?.(projectId, wave.id, 'doc_delta_dispatched');
    return {
      results,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  return {
    planDesignDocDiff,
    dispatchDesignDocDelta,
  };
}
