/**
 * @file 分支编排云端任务追问、验证失败回传与低风险审批处理模块。
 * @implementation 封装 sendTaskFollowUp（含失效标签页自动重开恢复）、feedbackTaskFailure 与 resolveTaskApproval。
 * @updated 2026-12-26T00:44:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskStatus,
  BranchWaveDetail,
  FeedbackTaskFailureRequest,
  OrchestrationWave,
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
import { classifyBrowserPollError } from './watcher-snapshot.js';
import { remoteApproveLowRiskCloudAction, sendCloudFollowUpPrompt } from './remote-actions.js';
import type { createCloudSessionWatcher } from './watcher.js';
import { buildVerificationFailureFeedbackPrompt } from './feedback-prompt.js';
import { sleepWithAbort } from '../service-types.js';
import type { createWaveVerificationCoordinator } from '../verification/coordinator.js';

export interface CloudFollowUpOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly watcher: ReturnType<typeof createCloudSessionWatcher>;
  readonly inFlightLaunch: Set<string>;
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

export function createCloudFollowUpOps(deps: CloudFollowUpOpsDeps) {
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

  return {
    sendTaskFollowUp,
    feedbackTaskFailure,
    resolveTaskApproval,
  };
}
