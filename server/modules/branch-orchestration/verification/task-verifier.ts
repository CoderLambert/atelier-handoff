/**
 * @file 单分支任务流式验收执行器。
 * @implementation 编排单个分支任务的隔离验收日志流、实时快照更新、失败归因、时间线事件落库及可选云端自动回传反馈逻辑。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { AppError } from '#shared/errors.js';
import { analyzeVerificationFailure } from '#shared/branch-orchestration/index.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  TaskVerificationSnapshot,
  VerificationCommandResult,
  VerifyBranchTaskRequest,
  VerifyBranchTaskResponse,
} from '#shared/branch-orchestration/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import { dispatchVerificationAutoFeedback } from '../cloud/feedback-prompt.js';
import type { WaveVerificationCoordinatorDeps } from '../service-types.js';
import { recordWaveEvent } from '../wave/timeline.js';
import { inspectRemoteBranchGitState, runBranchPreviewVerification } from './preview-runner.js';

export interface TaskVerificationRuntimeContext {
  readonly deps: WaveVerificationCoordinatorDeps;
  readonly logStreams: LogStreamService;
  readonly taskSnapshots: Map<string, TaskVerificationSnapshot>;
  readonly inFlightTasks: Map<
    string,
    { readonly streamId: string; readonly promise: Promise<VerifyBranchTaskResponse> }
  >;
  readonly getTaskVerificationsForWave: (
    waveId: string,
  ) => Record<string, TaskVerificationSnapshot>;
}

export function buildTaskVerificationKey(waveId: string, taskId: string): string {
  return `${waveId}:${taskId}`;
}

export function prepareTaskVerifyExecution(
  ctx: TaskVerificationRuntimeContext,
  projectId: string,
  waveId: string,
  taskId: string,
  input: VerifyBranchTaskRequest = {},
  externalSignal?: AbortSignal,
): {
  readonly started: boolean;
  readonly streamId: string;
  readonly promise: Promise<VerifyBranchTaskResponse>;
} {
  const { deps, logStreams, taskSnapshots, inFlightTasks, getTaskVerificationsForWave } = ctx;
  const repoPath = deps.requireProjectRoot(projectId);
  const worktreeRoot = deps.requireWorktreeRoot();
  const wave = deps.requireWave(projectId, waveId);
  const task = deps.repo.getTask(wave.id, taskId);
  if (!task) throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);

  const key = buildTaskVerificationKey(wave.id, task.id);
  const existing = inFlightTasks.get(key);
  if (existing) return { started: false, streamId: existing.streamId, promise: existing.promise };

  const previousStatus = task.status === 'verifying' ? 'ready_for_verify' : task.status;
  const startedAt = deps.now();
  const targetBranch = (task.cloudBinding?.remoteBranchName ?? task.branchName).trim();
  const writer = logStreams.create({
    projectId,
    scopeKind: 'branch-task-verify',
    scopeId: key,
    title: `验收 ${task.branchName}`,
    subtitle: task.title,
    steps: [
      {
        id: 'checkout',
        label: `拉取与隔离检出 (${targetBranch})`,
        command: `git fetch & worktree checkout ${targetBranch}`,
      },
      ...task.verificationCommands.map((cmd, idx) => ({
        id: `cmd-${idx + 1}`,
        label: cmd,
        command: cmd,
      })),
    ],
    externalSignal,
  });

  const initialSnapshot: TaskVerificationSnapshot = {
    taskId: task.id,
    waveId: wave.id,
    streamId: writer.streamId,
    status: 'running',
    outOfScopeFiles: [],
    lockfileChanged: false,
    commandResults: [],
    startedAt,
  };
  taskSnapshots.set(key, initialSnapshot);
  deps.repo.updateTaskStatus(wave.id, task.id, 'verifying', startedAt);
  recordWaveEvent(deps.repo, {
    waveId: wave.id,
    taskId: task.id,
    category: 'verify',
    kind: 'task_verify_started',
    actor: 'system',
    title: `开始单分支验收：${task.branchName}`,
    summary: `${task.verificationCommands.length} 条验收命令`,
    commitSha: task.gitState?.latestCommit ?? task.baseCommit,
    logStreamId: writer.streamId,
    createdAt: startedAt,
  });
  deps.onMutation?.(projectId, wave.id, 'verify_started');

  const liveCommandResults: VerificationCommandResult[] = [];
  const promise = deps
    .withHeavyOp(projectId, async () => {
      try {
        writer.startStep(0);
        writer.appendLine(`==> Preparing isolated verification worktree for ${targetBranch}`);
        const result = await runBranchPreviewVerification({
          repoPath,
          worktreeRoot,
          baseCommit: task.baseCommit,
          parentBranch: wave.parentBranch,
          branchName: task.branchName,
          remoteBranchName: task.cloudBinding?.remoteBranchName,
          remoteName: input.remoteName,
          fetchRemote: input.fetchRemote,
          exclusivePaths: task.exclusivePaths,
          sharedAppendPaths: task.sharedAppendPaths,
          verificationCommands: task.verificationCommands,
          commandTimeoutMs: input.commandTimeoutMs,
          signal: writer.signal,
          onCheckoutOutput: (msg) => writer.appendLine(msg),
          onCheckoutFinish: (info) => {
            writer.appendLine(
              `Checked out ${info.headCommit.slice(0, 8)} (${info.changedFiles.length} changed file(s), lockfileChanged=${String(info.lockfileChanged)})`,
            );
            if (info.outOfScopeFiles.length > 0) {
              writer.appendLine(
                `[OUT-OF-SCOPE] ${info.outOfScopeFiles.length} file(s) outside exclusivePaths: ${info.outOfScopeFiles.join(', ')}`,
              );
            }
            writer.finishStep(0, {
              status: info.outOfScopeFiles.length > 0 ? 'failed' : 'succeeded',
            });
            taskSnapshots.set(key, {
              ...initialSnapshot,
              headCommit: info.headCommit,
              outOfScopeFiles: info.outOfScopeFiles,
              lockfileChanged: info.lockfileChanged,
              commandResults: [...liveCommandResults],
            });
          },
          onCommandStart: (idx, command) => {
            writer.startStep(idx + 1);
            writer.appendLine(`\n$ ${command}`);
          },
          onCommandOutput: (_idx, _command, chunk) => writer.append(chunk),
          onCommandFinish: (idx, cmdResult) => {
            liveCommandResults.push(cmdResult);
            const stepOk = cmdResult.exitCode === 0 && !cmdResult.timedOut;
            writer.appendLine(
              `\n[exit=${cmdResult.exitCode}${cmdResult.timedOut ? ' TIMED_OUT' : ''} duration=${Math.round(cmdResult.durationMs)}ms]`,
            );
            writer.finishStep(idx + 1, {
              status: writer.signal.aborted ? 'cancelled' : stepOk ? 'succeeded' : 'failed',
              exitCode: cmdResult.exitCode,
              durationMs: cmdResult.durationMs,
              timedOut: cmdResult.timedOut,
            });
            taskSnapshots.set(key, {
              ...(taskSnapshots.get(key) ?? initialSnapshot),
              commandResults: [...liveCommandResults],
              ...(stepOk ? {} : { failedCommand: cmdResult }),
            });
          },
        });

        if (writer.signal.aborted) {
          const cancelledAt = deps.now();
          deps.repo.updateTaskStatus(wave.id, task.id, previousStatus, cancelledAt);
          writer.complete('cancelled');
          taskSnapshots.set(key, {
            ...(taskSnapshots.get(key) ?? initialSnapshot),
            status: 'cancelled',
            finishedAt: cancelledAt,
          });
          throw new AppError('VERIFICATION_CANCELLED', '单分支验收已取消。', 499);
        }

        const finishedAt = deps.now();
        const latestTask = deps.repo.getTask(wave.id, task.id) ?? task;
        const nextStatus: BranchTaskStatus = result.ok
          ? 'verified'
          : result.outOfScopeFiles.length > 0
            ? 'needs_human_review'
            : 'failed';
        const inspected = await inspectRemoteBranchGitState({
          repoPath,
          remoteName: input.remoteName,
          branchName: targetBranch,
          baseCommit: latestTask.baseCommit,
          parentBranch: wave.parentBranch,
          fetchRemote: false,
          signal: writer.signal,
        });
        const updatedTask: BranchTaskCard = {
          ...latestTask,
          status: nextStatus,
          gitState: {
            remoteBranchExists: true,
            latestCommit: result.headCommit,
            aheadOfParent: inspected.aheadOfParent,
            behindParent: latestTask.gitState?.behindParent ?? inspected.behindParent,
            outOfScopeFiles: result.outOfScopeFiles,
            lastFetchedAt: finishedAt,
          },
          updatedAt: finishedAt,
        };
        deps.repo.upsertTask(updatedTask);

        const failedCommand = result.commandResults.find((c) => c.exitCode !== 0 || c.timedOut);
        const failReason = failedCommand
          ? `Command failed (exit ${failedCommand.exitCode}): ${failedCommand.command}`
          : result.outOfScopeFiles.length > 0
            ? `Out-of-scope files detected: ${result.outOfScopeFiles.join(', ')}`
            : undefined;
        writer.complete(result.ok ? 'succeeded' : 'failed', failReason);

        const siblingFailedCommands = Object.values(getTaskVerificationsForWave(wave.id)).flatMap(
          (snap) =>
            snap.taskId !== task.id && snap.status === 'failed' && snap.failedCommand
              ? [snap.failedCommand.command]
              : [],
        );
        const triage = result.ok
          ? undefined
          : analyzeVerificationFailure({
              commandResults: result.commandResults,
              changedFiles: result.changedFiles,
              exclusivePaths: updatedTask.exclusivePaths,
              sharedAppendPaths: updatedTask.sharedAppendPaths,
              outOfScopeFiles: result.outOfScopeFiles,
              siblingFailedCommands,
            });

        taskSnapshots.set(key, {
          taskId: task.id,
          waveId: wave.id,
          streamId: writer.streamId,
          status: result.ok ? 'succeeded' : 'failed',
          headCommit: result.headCommit,
          diffBase: result.diffBase,
          outOfScopeFiles: result.outOfScopeFiles,
          lockfileChanged: result.lockfileChanged,
          commandResults: result.commandResults,
          ...(failedCommand ? { failedCommand } : {}),
          ...(triage ? { triage } : {}),
          startedAt,
          finishedAt,
        });
        recordWaveEvent(deps.repo, {
          waveId: wave.id,
          taskId: task.id,
          category: 'verify',
          kind: result.ok ? 'task_verify_succeeded' : 'task_verify_failed',
          actor: 'system',
          title: result.ok
            ? `单分支验收通过：${task.branchName}`
            : `单分支验收失败：${task.branchName}`,
          summary: result.ok
            ? `提交 ${result.headCommit.slice(0, 8)}，${result.commandResults.length} 条命令全部通过`
            : failedCommand
              ? `失败命令：${failedCommand.command} (exit ${failedCommand.exitCode})${triage?.kind === 'likely_baseline' ? ' · 疑似父分支基线问题' : ''}`
              : result.outOfScopeFiles.length > 0
                ? `检测到越界改动：${result.outOfScopeFiles.join(', ')}`
                : undefined,
          commitSha: result.headCommit,
          logStreamId: writer.streamId,
          createdAt: finishedAt,
        });

        let finalTask = updatedTask;
        let feedbackSent: boolean | undefined;
        let feedbackError: string | undefined;
        if (
          !result.ok &&
          input.autoFeedbackOnFailure &&
          updatedTask.executor === 'cloud-web' &&
          updatedTask.cloudBinding?.tabId
        ) {
          const fb = await dispatchVerificationAutoFeedback({
            deps,
            projectId,
            waveId: wave.id,
            updatedTask,
            commandResults: result.commandResults,
            outOfScopeFiles: result.outOfScopeFiles,
            signal: writer.signal,
          });
          finalTask = fb.finalTask;
          feedbackSent = fb.feedbackSent;
          feedbackError = fb.feedbackError;
        }

        return {
          ok: result.ok,
          streamId: writer.streamId,
          task: finalTask,
          detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
          headCommit: result.headCommit,
          changedFiles: result.changedFiles,
          outOfScopeFiles: result.outOfScopeFiles,
          lockfileChanged: result.lockfileChanged,
          commandResults: result.commandResults,
          ...(feedbackSent !== undefined ? { feedbackSent } : {}),
          ...(feedbackError !== undefined ? { feedbackError } : {}),
        };
      } catch (error) {
        const finishedAt = deps.now();
        const prevSnap = taskSnapshots.get(key) ?? initialSnapshot;
        if (writer.signal.aborted) {
          deps.repo.updateTaskStatus(wave.id, task.id, previousStatus, finishedAt);
          writer.complete('cancelled');
          taskSnapshots.set(key, { ...prevSnap, status: 'cancelled', finishedAt });
        } else {
          const errMsg = error instanceof Error ? error.message : String(error);
          deps.repo.updateTaskStatus(wave.id, task.id, 'failed', finishedAt);
          writer.appendLine(`\n[ERROR] ${errMsg}`);
          writer.complete('failed', errMsg);
          taskSnapshots.set(key, { ...prevSnap, status: 'failed', error: errMsg, finishedAt });
        }
        throw error;
      } finally {
        deps.onMutation?.(projectId, wave.id, 'verify_finished');
      }
    })
    .finally(() => inFlightTasks.delete(key));

  inFlightTasks.set(key, { streamId: writer.streamId, promise });
  return { started: true, streamId: writer.streamId, promise };
}
