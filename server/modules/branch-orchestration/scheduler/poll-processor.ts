/**
 * @file 处理云端任务单次轮询结果的状态迁移、卡死判定与有效事件门控。
 * @implementation 区分人工接管暂停、标签失联与瞬态错误，根据摘要/状态/提交变化重置进度时钟，针对 4 类可操作状态及运行态卡死（长思考 9m / 冻结 3m）去重记录 ActionableEvent。
 * @updated 2027-01-02T11:15:47+08:00
 */
import type { BranchOrchestrationService } from '../service.js';
import type {
  ActionableEvent,
  BranchTaskCard,
  CloudTaskPollResult,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import {
  ensureTaskRuntimeTracker,
  recordSchedulerActionableEvent,
  type TaskRuntimeTracker,
} from './summary-events.js';

export interface ProcessPollResultContext {
  readonly taskRuntime: Map<string, TaskRuntimeTracker>;
  readonly emittedFingerprints: Set<string>;
  readonly eventsByProject: Map<string, ActionableEvent[]>;
  readonly nowMs: () => number;
  readonly stalledWithStopButtonMs: number;
  readonly stalledFrozenMs: number;
}

export function processCloudTaskPollResult(
  ctx: ProcessPollResultContext,
  wave: OrchestrationWave,
  task: BranchTaskCard,
  result: CloudTaskPollResult,
): boolean {
  const {
    taskRuntime,
    emittedFingerprints,
    eventsByProject,
    nowMs,
    stalledWithStopButtonMs,
    stalledFrozenMs,
  } = ctx;
  const tracker = ensureTaskRuntimeTracker(taskRuntime, task, nowMs);
  const now = nowMs();
  let changed = false;

  if (result.pollErrorKind === 'human_controlled') {
    if (!tracker.pausedByHuman || tracker.lastError !== null || tracker.stalled) {
      changed = true;
    }
    tracker.pausedByHuman = true;
    tracker.lastError = null;
    tracker.stalled = false;
    tracker.stalledSince = null;
    tracker.lastProgressAtMs = now;
    return changed;
  }

  if (result.pollErrorKind === 'tab_detached') {
    if (!tracker.tabDetached) changed = true;
    tracker.tabDetached = true;
    tracker.pausedByHuman = false;
    tracker.stalled = false;
    tracker.stalledSince = null;
    tracker.lastError = result.message;
    return changed;
  }

  if (result.pollErrorKind === 'transient') {
    if (tracker.lastError !== result.message) {
      tracker.lastError = result.message;
      changed = true;
    }
    return changed;
  }

  // Successful poll clears human-pause and transient error
  if (tracker.pausedByHuman) {
    tracker.pausedByHuman = false;
    tracker.lastProgressAtMs = now;
    changed = true;
  }
  if (tracker.lastError !== null) {
    tracker.lastError = null;
    changed = true;
  }

  const statusChanged =
    result.previousStatus !== result.status || tracker.lastStatus !== result.status;
  const digestChanged = Boolean(result.digest && result.digest !== tracker.lastDigest);
  const commitChanged = Boolean(result.newCommit && result.newCommit !== tracker.lastCommit);

  if (statusChanged || digestChanged || commitChanged) {
    tracker.lastProgressAtMs = now;
    if (tracker.stalled) {
      tracker.stalled = false;
      tracker.stalledSince = null;
      changed = true;
    }
    if (statusChanged || commitChanged) {
      changed = true;
    }
  }

  if (result.digest) tracker.lastDigest = result.digest;
  if (result.newCommit) tracker.lastCommit = result.newCommit;
  // 同名按钮可能属于下一条命令，只在连续等待本次审批时去重。
  if (tracker.lastStatus === 'needs_approval' && result.status !== 'needs_approval')
    tracker.approvalRound++;
  tracker.lastStatus = result.status;

  const emitEvent = (
    kind: Parameters<typeof recordSchedulerActionableEvent>[0]['kind'],
    fingerprintKey: string,
    message: string,
  ): boolean =>
    recordSchedulerActionableEvent({
      emittedFingerprints,
      eventsByProject,
      nowMs,
      wave,
      task,
      kind,
      fingerprintKey,
      message,
    });

  // Actionable event gate (4 classes, running progress is silently absorbed)
  if (result.status === 'needs_approval' && result.pendingApproval) {
    if (
      emitEvent(
        'needs_approval',
        `${tracker.approvalRound}:${result.pendingApproval.id}`,
        result.pendingApproval.summary || result.message,
      )
    ) {
      changed = true;
    }
    return changed;
  }

  if (result.status === 'needs_human_auth') {
    const hostKey = result.authHost || 'auth-wall';
    if (emitEvent('needs_human_auth', hostKey, result.message)) {
      changed = true;
    }
    return changed;
  }

  if (result.status === 'ready_for_verify') {
    const commitKey = result.newCommit || task.gitState?.latestCommit || result.digest || 'settled';
    if (emitEvent('ready_for_verify', commitKey, result.message)) {
      changed = true;
    }
    return changed;
  }

  if (result.status === 'failed' || result.status === 'needs_human_review') {
    const key = result.digest || result.message.slice(0, 64);
    if (emitEvent(result.status, key, result.message)) {
      changed = true;
    }
    return changed;
  }

  // Stalled detection for running tasks only (never prefilled)
  if (result.status === 'running') {
    const silentMs = Math.max(0, now - tracker.lastProgressAtMs);
    const isFrozen = result.stopButtonPresent === false && result.inputEditable === false;
    const threshold = isFrozen ? stalledFrozenMs : stalledWithStopButtonMs;
    if (silentMs >= threshold && !tracker.stalled) {
      tracker.stalled = true;
      tracker.stalledSince = new Date(now).toISOString();
      changed = true;
      emitEvent(
        'stalled',
        `${tracker.lastDigest ?? 'none'}:${isFrozen ? 'frozen' : 'generating'}`,
        isFrozen
          ? `任务已冻结超过 ${Math.round(stalledFrozenMs / 60_000)} 分钟，建议人工检查标签页。`
          : `任务长思考无输出变化超过 ${Math.round(stalledWithStopButtonMs / 60_000)} 分钟，建议检查云端会话。`,
      );
    }
  }

  return changed;
}

export async function executeWavePoll(options: {
  pollProcessorCtx: ProcessPollResultContext;
  service: Pick<BranchOrchestrationService, 'pollCloudTasks'>;
  inFlightWaves: Set<string>;
  heavyOpsByProject: Map<string, number>;
  noChangeRoundsByProject: Map<string, number>;
  taskStaggerMs: number;
  taskTimeoutMs: number;
  emitChanged: (projectId: string, waveId: string | undefined, reason: string) => void;
  wave: OrchestrationWave;
  tasks: BranchTaskCard[];
  signal: AbortSignal;
}): Promise<boolean> {
  const {
    pollProcessorCtx,
    service,
    inFlightWaves,
    heavyOpsByProject,
    noChangeRoundsByProject,
    taskStaggerMs,
    taskTimeoutMs,
    emitChanged,
    wave,
    tasks,
    signal,
  } = options;
  if (inFlightWaves.has(wave.id)) return false;
  inFlightWaves.add(wave.id);
  try {
    const isHeavy = (heavyOpsByProject.get(wave.projectId) ?? 0) > 0;
    const response = await service.pollCloudTasks(
      wave.projectId,
      wave.id,
      { taskIds: tasks.map((t) => t.id), captureThumbnails: false },
      signal,
      { includePrefilled: true, skipGitFetch: isHeavy, taskStaggerMs, taskTimeoutMs },
    );
    const taskById = new Map(response.detail.tasks.map((t) => [t.id, t]));
    let anyChanged = false;
    for (const res of response.results) {
      const latestTask = taskById.get(res.taskId) ?? tasks.find((t) => t.id === res.taskId);
      if (latestTask && processCloudTaskPollResult(pollProcessorCtx, wave, latestTask, res)) {
        anyChanged = true;
      }
    }
    if (anyChanged) {
      noChangeRoundsByProject.set(wave.projectId, 0);
      emitChanged(wave.projectId, wave.id, 'poll_changed');
    } else {
      noChangeRoundsByProject.set(
        wave.projectId,
        (noChangeRoundsByProject.get(wave.projectId) ?? 0) + 1,
      );
    }
    return anyChanged;
  } finally {
    inFlightWaves.delete(wave.id);
  }
}
