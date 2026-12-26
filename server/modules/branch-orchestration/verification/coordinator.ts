/**
 * @file 协调分支任务与波次 Dry-Run 的实时流式验收生命周期（同步等待与后台非阻塞双模式）。
 * @implementation 将 PreviewRunner 与 MergeCoordinator 接入通用 LogStreamService，维护任务级与波次级最新验收快照（支持弹窗关闭后后台继续执行、重开续传与显式取消），并为存量同步接口及 MCP 工具提供完全兼容的流式包装。
 * @updated 2026-12-26T12:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { analyzeVerificationFailure } from '#shared/branch-orchestration/index.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  BranchWaveDetail,
  DryRunMergeWaveRequest,
  DryRunMergeWaveResponse,
  OrchestrationWave,
  SendCloudTaskFollowUpRequest,
  SendCloudTaskFollowUpResponse,
  StartDryRunMergeWaveResponse,
  StartVerifyBranchTaskResponse,
  TaskVerificationSnapshot,
  VerificationCommandResult,
  VerifyBranchTaskRequest,
  VerifyBranchTaskResponse,
  WaveDryRunSnapshot,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  createLogStreamService,
  type LogStreamService,
} from '#server/modules/log-streams/index.js';
import { buildVerificationFailureFeedbackPrompt } from '../cloud/feedback-prompt.js';
import { dryRunMergeWave as runDryRunMergeWave } from '../merge/execute.js';
import { inspectRemoteBranchGitState, runBranchPreviewVerification } from './preview-runner.js';
import { recordWaveEvent } from '../wave/timeline.js';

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

export function createWaveVerificationCoordinator(deps: WaveVerificationCoordinatorDeps) {
  const logStreams = deps.logStreams ?? createLogStreamService();
  const taskSnapshots = new Map<string, TaskVerificationSnapshot>();
  const waveDryRunSnapshots = new Map<string, WaveDryRunSnapshot>();
  const inFlightTasks = new Map<
    string,
    { readonly streamId: string; readonly promise: Promise<VerifyBranchTaskResponse> }
  >();
  const inFlightDryRuns = new Map<
    string,
    { readonly streamId: string; readonly promise: Promise<DryRunMergeWaveResponse> }
  >();

  function taskKey(waveId: string, taskId: string): string {
    return `${waveId}:${taskId}`;
  }

  function getTaskVerificationsForWave(waveId: string): Record<string, TaskVerificationSnapshot> {
    const out: Record<string, TaskVerificationSnapshot> = {};
    const prefix = `${waveId}:`;
    for (const [key, snap] of taskSnapshots) {
      if (key.startsWith(prefix)) {
        out[snap.taskId] = snap;
      }
    }
    return out;
  }

  function getTaskSnapshot(waveId: string, taskId: string): TaskVerificationSnapshot | undefined {
    return taskSnapshots.get(taskKey(waveId, taskId));
  }

  function getWaveDryRunSnapshot(waveId: string): WaveDryRunSnapshot | null {
    return waveDryRunSnapshots.get(waveId) ?? null;
  }

  function clearWaveSnapshots(waveId: string): void {
    const prefix = `${waveId}:`;
    for (const key of Array.from(taskSnapshots.keys())) {
      if (key.startsWith(prefix)) taskSnapshots.delete(key);
    }
    waveDryRunSnapshots.delete(waveId);
  }

  function prepareVerifyExecution(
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
    const repoPath = deps.requireProjectRoot(projectId);
    const worktreeRoot = deps.requireWorktreeRoot();
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }

    const key = taskKey(wave.id, task.id);
    const existing = inFlightTasks.get(key);
    if (existing) {
      return {
        started: false,
        streamId: existing.streamId,
        promise: existing.promise,
      };
    }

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
            onCheckoutOutput: (msg) => {
              writer.appendLine(msg);
            },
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
            onCommandOutput: (_idx, _command, chunk) => {
              writer.append(chunk);
            },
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
              const currentSnap = taskSnapshots.get(key) ?? initialSnapshot;
              taskSnapshots.set(key, {
                ...currentSnap,
                commandResults: [...liveCommandResults],
                ...(stepOk ? {} : { failedCommand: cmdResult }),
              });
            },
          });

          if (writer.signal.aborted) {
            const cancelledAt = deps.now();
            deps.repo.updateTaskStatus(wave.id, task.id, previousStatus, cancelledAt);
            writer.complete('cancelled');
            const prevSnap = taskSnapshots.get(key) ?? initialSnapshot;
            taskSnapshots.set(key, {
              ...prevSnap,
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
          writer.complete(
            result.ok ? 'succeeded' : 'failed',
            failedCommand
              ? `Command failed (exit ${failedCommand.exitCode}): ${failedCommand.command}`
              : result.outOfScopeFiles.length > 0
                ? `Out-of-scope files detected: ${result.outOfScopeFiles.join(', ')}`
                : undefined,
          );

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
            if (updatedTask.cloudBinding.turnCount >= updatedTask.cloudBinding.maxTurns) {
              finalTask = {
                ...updatedTask,
                status: 'needs_human_review',
                updatedAt: deps.now(),
              };
              deps.repo.upsertTask(finalTask);
              feedbackSent = false;
            } else {
              try {
                const promptText = buildVerificationFailureFeedbackPrompt({
                  branchName: updatedTask.branchName,
                  exclusivePaths: updatedTask.exclusivePaths,
                  commandResults: result.commandResults,
                  outOfScopeFiles: result.outOfScopeFiles,
                });
                await deps.sendTaskFollowUp(
                  projectId,
                  wave.id,
                  updatedTask.id,
                  { promptText },
                  writer.signal,
                );
                finalTask = deps.repo.getTask(wave.id, updatedTask.id) ?? updatedTask;
                feedbackSent = true;
              } catch (fbError) {
                if (writer.signal.aborted) throw fbError;
                feedbackSent = false;
                feedbackError = fbError instanceof Error ? fbError.message : String(fbError);
              }
            }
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
          if (writer.signal.aborted) {
            deps.repo.updateTaskStatus(wave.id, task.id, previousStatus, finishedAt);
            writer.complete('cancelled');
            const prevSnap = taskSnapshots.get(key) ?? initialSnapshot;
            taskSnapshots.set(key, {
              ...prevSnap,
              status: 'cancelled',
              finishedAt,
            });
          } else {
            const errMsg = error instanceof Error ? error.message : String(error);
            deps.repo.updateTaskStatus(wave.id, task.id, 'failed', finishedAt);
            writer.appendLine(`\n[ERROR] ${errMsg}`);
            writer.complete('failed', errMsg);
            const prevSnap = taskSnapshots.get(key) ?? initialSnapshot;
            taskSnapshots.set(key, {
              ...prevSnap,
              status: 'failed',
              error: errMsg,
              finishedAt,
            });
          }
          throw error;
        } finally {
          inFlightTasks.delete(key);
          deps.onMutation?.(projectId, wave.id, 'verify_finished');
        }
      })
      .finally(() => {
        inFlightTasks.delete(key);
      });

    inFlightTasks.set(key, { streamId: writer.streamId, promise });
    return {
      started: true,
      streamId: writer.streamId,
      promise,
    };
  }

  async function verifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
    signal?: AbortSignal,
  ): Promise<VerifyBranchTaskResponse> {
    const launched = prepareVerifyExecution(projectId, waveId, taskId, input, signal);
    return launched.promise;
  }

  function startVerifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
  ): StartVerifyBranchTaskResponse {
    const launched = prepareVerifyExecution(projectId, waveId, taskId, input);
    // Prevent unhandled rejection when running detached in background.
    void launched.promise.catch(() => undefined);
    const meta = logStreams.getMeta(launched.streamId);
    if (!meta) {
      throw new AppError('LOG_STREAM_NOT_FOUND', '无法读取验收日志流元数据。', 500);
    }
    const wave = deps.requireWave(projectId, waveId);
    return {
      started: launched.started,
      streamId: launched.streamId,
      meta,
      detail: deps.buildWaveDetail(wave),
    };
  }

  function prepareDryRunExecution(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
    externalSignal?: AbortSignal,
  ): {
    readonly started: boolean;
    readonly streamId: string;
    readonly promise: Promise<DryRunMergeWaveResponse>;
  } {
    const repoPath = deps.requireProjectRoot(projectId);
    const worktreeRoot = deps.requireWorktreeRoot();
    const wave = deps.requireWave(projectId, waveId);

    const existing = inFlightDryRuns.get(wave.id);
    if (existing) {
      return {
        started: false,
        streamId: existing.streamId,
        promise: existing.promise,
      };
    }

    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks
      .filter((task) => {
        if (task.status === 'closed' || task.status === 'merged') return false;
        if (requestedIds !== null) return requestedIds.has(task.id);
        return task.status === 'verified';
      })
      .map((task) => ({
        taskId: task.id,
        branchName: task.branchName,
        remoteBranchName: task.cloudBinding?.remoteBranchName,
      }));

    if (targets.length === 0) {
      throw new AppError(
        'BRANCH_NO_VERIFIED_TASKS',
        '当前波次没有已通过单分支验证的可预合并任务。',
        409,
      );
    }

    const integrationCmds = input.runIntegrationCommands ?? [];
    const startedAt = deps.now();
    const writer = logStreams.create({
      projectId,
      scopeKind: 'branch-wave-dryrun',
      scopeId: wave.id,
      title: `Dry-Run 预合并 (${wave.parentBranch})`,
      subtitle: `${targets.length} branches`,
      steps: [
        {
          id: 'merge-matrix',
          label: `预合并冲突检测 (${targets.length} 个分支 → ${wave.parentBranch})`,
          command: `git merge --no-ff (${targets.map((t) => t.branchName).join(', ')})`,
        },
        ...integrationCmds.map((cmd, idx) => ({
          id: `integration-${idx + 1}`,
          label: cmd,
          command: cmd,
        })),
      ],
      externalSignal,
    });

    const initialDryRun: WaveDryRunSnapshot = {
      waveId: wave.id,
      streamId: writer.streamId,
      status: 'running',
      parentBranch: wave.parentBranch,
      entries: [],
      integrationResults: [],
      startedAt,
    };
    waveDryRunSnapshots.set(wave.id, initialDryRun);
    deps.onMutation?.(projectId, wave.id, 'dry_run_started');

    const promise = deps
      .withHeavyOp(projectId, async () => {
        try {
          writer.startStep(0);
          writer.appendLine(
            `==> Dry-run merging ${targets.length} branch(es) onto ${wave.parentBranch}`,
          );
          const result = await runDryRunMergeWave({
            repoPath,
            worktreeRoot,
            parentBranch: wave.parentBranch,
            remoteName: input.remoteName,
            targets,
            runIntegrationCommands: integrationCmds,
            commandTimeoutMs: input.commandTimeoutMs,
            signal: writer.signal,
            onMergeEntry: (entry) => {
              if (entry.ok) {
                writer.appendLine(
                  `  [CLEAN] ${entry.branchName} (${entry.headCommit.slice(0, 8)})`,
                );
              } else {
                writer.appendLine(
                  `  [CONFLICT] ${entry.branchName}: ${entry.conflictedFiles.join(', ') || entry.message || 'conflict'}`,
                );
              }
            },
            onMergeMatrixFinish: (entries) => {
              const allClean = entries.every((e) => e.ok);
              writer.finishStep(0, { status: allClean ? 'succeeded' : 'failed' });
              waveDryRunSnapshots.set(wave.id, {
                ...initialDryRun,
                entries: [...entries],
              });
            },
            onCommandStart: (idx, command) => {
              writer.startStep(idx + 1);
              writer.appendLine(`\n$ ${command}`);
            },
            onCommandOutput: (_idx, _command, chunk) => {
              writer.append(chunk);
            },
            onCommandFinish: (idx, cmdResult) => {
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
            },
          });

          const finishedAt = deps.now();
          if (writer.signal.aborted) {
            writer.complete('cancelled');
            waveDryRunSnapshots.set(wave.id, {
              ...initialDryRun,
              status: 'cancelled',
              parentHead: result.parentHead,
              entries: result.entries,
              integrationResults: result.integrationResults,
              finishedAt,
            });
            throw new AppError('DRY_RUN_CANCELLED', 'Dry-Run 预合并已取消。', 499);
          }

          writer.complete(result.ok ? 'succeeded' : 'failed');
          waveDryRunSnapshots.set(wave.id, {
            waveId: wave.id,
            streamId: writer.streamId,
            status: result.ok ? 'succeeded' : 'failed',
            ok: result.ok,
            parentBranch: result.parentBranch,
            parentHead: result.parentHead,
            entries: result.entries,
            integrationResults: result.integrationResults,
            startedAt,
            finishedAt,
          });
          recordWaveEvent(deps.repo, {
            waveId: wave.id,
            taskId: null,
            category: 'git',
            kind: result.ok ? 'dry_run_succeeded' : 'dry_run_failed',
            actor: 'system',
            title: result.ok
              ? `Dry-Run 预合并通过（${result.entries.length} 个分支 → ${result.parentBranch}）`
              : `Dry-Run 预合并失败（${result.parentBranch}）`,
            summary: result.entries
              .map((e) => `${e.branchName}:${e.ok ? 'CLEAN' : 'CONFLICT'}`)
              .join(' · '),
            commitSha: result.parentHead,
            logStreamId: writer.streamId,
            createdAt: finishedAt,
          });

          return {
            ...result,
            streamId: writer.streamId,
          };
        } catch (error) {
          const finishedAt = deps.now();
          if (writer.signal.aborted) {
            writer.complete('cancelled');
            const prev = waveDryRunSnapshots.get(wave.id) ?? initialDryRun;
            waveDryRunSnapshots.set(wave.id, {
              ...prev,
              status: 'cancelled',
              finishedAt,
            });
          } else {
            const errMsg = error instanceof Error ? error.message : String(error);
            writer.appendLine(`\n[ERROR] ${errMsg}`);
            writer.complete('failed', errMsg);
            const prev = waveDryRunSnapshots.get(wave.id) ?? initialDryRun;
            waveDryRunSnapshots.set(wave.id, {
              ...prev,
              status: 'failed',
              error: errMsg,
              finishedAt,
            });
          }
          throw error;
        } finally {
          inFlightDryRuns.delete(wave.id);
          deps.onMutation?.(projectId, wave.id, 'dry_run_finished');
        }
      })
      .finally(() => {
        inFlightDryRuns.delete(wave.id);
      });

    inFlightDryRuns.set(wave.id, { streamId: writer.streamId, promise });
    return {
      started: true,
      streamId: writer.streamId,
      promise,
    };
  }

  async function dryRunMergeWave(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<DryRunMergeWaveResponse> {
    const launched = prepareDryRunExecution(projectId, waveId, input, signal);
    return launched.promise;
  }

  function startDryRunMergeWave(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
  ): StartDryRunMergeWaveResponse {
    const launched = prepareDryRunExecution(projectId, waveId, input);
    void launched.promise.catch(() => undefined);
    const meta = logStreams.getMeta(launched.streamId);
    if (!meta) {
      throw new AppError('LOG_STREAM_NOT_FOUND', '无法读取预合并日志流元数据。', 500);
    }
    const wave = deps.requireWave(projectId, waveId);
    return {
      started: launched.started,
      streamId: launched.streamId,
      meta,
      detail: deps.buildWaveDetail(wave),
    };
  }

  return {
    logStreams,
    verifyTask,
    startVerifyTask,
    dryRunMergeWave,
    startDryRunMergeWave,
    getTaskSnapshot,
    getTaskVerificationsForWave,
    getWaveDryRunSnapshot,
    clearWaveSnapshots,
  };
}
