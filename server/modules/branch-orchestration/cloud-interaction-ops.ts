/**
 * @file 分支编排云端任务追问、失败回传、低风险远程审批与设计文档增量派发操作。
 * @implementation 封装 sendTaskFollowUp（含失效标签页自动重开恢复）、feedbackTaskFailure、resolveTaskApproval、planDesignDocDiff 与 dispatchDesignDocDelta。
 * @updated 2026-12-26T02:45:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskStatus,
  BranchWaveDetail,
  DispatchDesignDocDeltaRequest,
  DispatchDesignDocDeltaResponse,
  FeedbackTaskFailureRequest,
  OrchestrationWave,
  PlanDesignDocDiffRequest,
  PlanDesignDocDiffResponse,
  ResolveCloudTaskApprovalRequest,
  SendCloudTaskFollowUpRequest,
  SendCloudTaskFollowUpResponse,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  cloudSessionProviders,
  isOriginAllowed,
  parseOpenTabResult,
  type CloudSessionBrowserDriver,
} from '#server/modules/cloud-sessions/index.js';
import {
  classifyBrowserPollError,
  remoteApproveLowRiskCloudAction,
  sendCloudFollowUpPrompt,
  type createCloudSessionWatcher,
} from './cloud-watcher.js';
import { computeDesignDocDiffPlan } from './design-doc-diff.js';
import { buildVerificationFailureFeedbackPrompt } from './feedback-prompt.js';
import { sleepWithAbort } from './service-types.js';
import type { createWaveVerificationCoordinator } from './verification-runs.js';

export interface CloudInteractionOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly watcher: ReturnType<typeof createCloudSessionWatcher>;
  readonly inFlightLaunch: Set<string>;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly getTaskSnapshot: ReturnType<typeof createWaveVerificationCoordinator>['getTaskSnapshot'];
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

export function createCloudInteractionOps(deps: CloudInteractionOpsDeps) {
  async function sendTaskFollowUp(
    projectId: string,
    waveId: string,
    taskId: string,
    input: SendCloudTaskFollowUpRequest,
    signal?: AbortSignal,
  ): Promise<SendCloudTaskFollowUpResponse> {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    if (task.status === 'closed' || task.status === 'merged') {
      throw new AppError('BRANCH_TASK_TERMINAL', '已关闭或已合并的分支任务不支持继续追问。', 409);
    }
    if (
      task.executor !== 'cloud-web' ||
      (!task.cloudBinding?.tabId && !task.cloudBinding?.sessionUrl)
    ) {
      throw new AppError(
        'BRANCH_TASK_NOT_CLOUD',
        '该任务尚未绑定云端浏览器标签页或会话链接。',
        409,
      );
    }
    const provider = cloudSessionProviders.get(task.cloudBinding.providerId);
    if (!provider) {
      throw new AppError(
        'CLOUD_PROVIDER_NOT_FOUND',
        `不支持的云端会话提供方：${task.cloudBinding.providerId}`,
        400,
      );
    }

    if (deps.inFlightLaunch.has(task.id)) {
      throw new AppError(
        'BRANCH_LAUNCH_IN_FLIGHT',
        `任务「${task.title}」正在发射或发送追问中，请稍候。`,
        409,
      );
    }
    deps.inFlightLaunch.add(task.id);
    try {
      const driver = deps.createDriver({
        projectId,
        runId: randomUUID(),
        allowedOrigins: [...provider.writeOrigins],
        writeOrigins: [...provider.writeOrigins],
        navigationOrigins: [...provider.navigationOrigins],
      });

      const canReopenSession = Boolean(
        task.cloudBinding.sessionUrl &&
        isOriginAllowed(task.cloudBinding.sessionUrl, provider.writeOrigins),
      );
      let activeTabId = task.cloudBinding.tabId;
      let sent: { turnCount: number } | null = null;

      if (activeTabId) {
        try {
          sent = await sendCloudFollowUpPrompt({
            tabId: activeTabId,
            promptText: input.promptText,
            provider,
            driver,
            turnCount: task.cloudBinding.turnCount,
            maxTurns: task.cloudBinding.maxTurns,
            signal,
          });
        } catch (firstError) {
          const code = firstError instanceof AppError ? firstError.code : undefined;
          const nonRecoverable =
            signal?.aborted ||
            code === 'BRANCH_MAX_TURNS_REACHED' ||
            code === 'BRANCH_EMPTY_PROMPT' ||
            code === 'CLOUD_AUTH_REQUIRED' ||
            classifyBrowserPollError(firstError) === 'human_controlled';
          if (nonRecoverable || !canReopenSession) {
            throw firstError;
          }
        }
      }

      if (!sent) {
        const reopenUrl = task.cloudBinding.sessionUrl;
        if (!reopenUrl || !canReopenSession) {
          throw new AppError(
            'BRANCH_TASK_NOT_CLOUD',
            '原云端标签页已关闭且缺少可恢复的会话链接，请重新发射任务。',
            409,
          );
        }
        const opened = await driver.invoke(
          {
            name: 'browser_open_tab',
            args: {
              url: reopenUrl,
              waitUntil: 'load',
              activate: true,
            },
          },
          signal,
        );
        const reopenedTabId = parseOpenTabResult(opened.text ?? '').tabId;
        if (!reopenedTabId) {
          throw new AppError(
            'CLOUD_REOPEN_FAILED',
            '自动重开云端会话标签页失败，请点击「打开会话」手动接管。',
            502,
          );
        }
        activeTabId = reopenedTabId;
        let lastReopenError: unknown;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          if (attempt > 0) {
            await sleepWithAbort(800, signal);
          }
          try {
            sent = await sendCloudFollowUpPrompt({
              tabId: reopenedTabId,
              promptText: input.promptText,
              provider,
              driver,
              turnCount: task.cloudBinding.turnCount,
              maxTurns: task.cloudBinding.maxTurns,
              signal,
            });
            break;
          } catch (retryError) {
            lastReopenError = retryError;
            if (
              !(retryError instanceof AppError && retryError.code === 'CLOUD_INPUT_NOT_FOUND') ||
              attempt === 3
            ) {
              throw retryError;
            }
          }
        }
        if (!sent) {
          throw lastReopenError;
        }
      }

      deps.watcher.clearTask(task.id);
      const timestamp = deps.now();
      deps.repo.upsertTask({
        ...task,
        status: 'running',
        cloudBinding: {
          ...task.cloudBinding,
          ...(activeTabId ? { tabId: activeTabId } : {}),
          turnCount: sent.turnCount,
        },
        pendingApproval: null,
        updatedAt: timestamp,
      });

      deps.onMutation?.(projectId, wave.id, 'follow_up');
      return {
        taskId: task.id,
        status: 'running',
        turnCount: sent.turnCount,
        maxTurns: task.cloudBinding.maxTurns,
        detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
      };
    } finally {
      deps.inFlightLaunch.delete(task.id);
    }
  }

  async function feedbackTaskFailure(
    projectId: string,
    waveId: string,
    taskId: string,
    input: FeedbackTaskFailureRequest = {},
    signal?: AbortSignal,
  ): Promise<SendCloudTaskFollowUpResponse> {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    const latestSnap = deps.getTaskSnapshot(wave.id, task.id);
    const promptText = buildVerificationFailureFeedbackPrompt({
      branchName: task.branchName,
      exclusivePaths: task.exclusivePaths,
      commandResults: input.commandResults ?? latestSnap?.commandResults ?? [],
      outOfScopeFiles:
        input.outOfScopeFiles ??
        latestSnap?.outOfScopeFiles ??
        task.gitState?.outOfScopeFiles ??
        [],
      extraNote: input.extraNote,
    });
    return sendTaskFollowUp(projectId, wave.id, task.id, { promptText }, signal);
  }

  async function resolveTaskApproval(
    projectId: string,
    waveId: string,
    taskId: string,
    input: ResolveCloudTaskApprovalRequest,
    signal?: AbortSignal,
  ): Promise<BranchWaveDetail> {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }

    if (input.action === 'remote_approve') {
      if (task.executor !== 'cloud-web' || !task.cloudBinding?.tabId) {
        throw new AppError('BRANCH_TASK_NOT_CLOUD', '该任务尚未绑定云端浏览器标签页。', 409);
      }
      if (!task.pendingApproval) {
        throw new AppError('APPROVAL_NOT_PENDING', '当前任务没有待处理的审批请求。', 409);
      }
      const provider = cloudSessionProviders.get(task.cloudBinding.providerId);
      if (!provider) {
        throw new AppError(
          'CLOUD_PROVIDER_NOT_FOUND',
          `不支持的云端会话提供方：${task.cloudBinding.providerId}`,
          400,
        );
      }
      const driver = deps.createDriver({
        projectId,
        runId: randomUUID(),
        allowedOrigins: [...provider.writeOrigins],
        writeOrigins: [...provider.writeOrigins],
        navigationOrigins: [...provider.navigationOrigins],
      });
      await remoteApproveLowRiskCloudAction({
        tabId: task.cloudBinding.tabId,
        pendingApproval: task.pendingApproval,
        approvalId: input.approvalId,
        actionName: input.actionName,
        provider,
        driver,
        signal,
      });
    }

    deps.watcher.clearTask(task.id);
    const nextStatus: BranchTaskStatus =
      input.action === 'mark_needs_review' ? 'needs_human_review' : 'running';
    deps.repo.upsertTask({
      ...task,
      status: nextStatus,
      pendingApproval: null,
      updatedAt: deps.now(),
    });
    deps.onMutation?.(projectId, wave.id, 'approval_resolved');
    return deps.buildWaveDetail(deps.requireWave(projectId, wave.id));
  }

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
    sendTaskFollowUp,
    feedbackTaskFailure,
    resolveTaskApproval,
    planDesignDocDiff,
    dispatchDesignDocDelta,
  };
}
