/**
 * @file 波次 Dry-Run 预合并流式验收执行器。
 * @implementation 编排波次级多分支预合并冲突矩阵与集成验收命令的日志流输出、快照状态迁移、时间线记录与取消/异常清理。
 * @updated 2026-12-26T15:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  DryRunMergeWaveRequest,
  DryRunMergeWaveResponse,
  WaveDryRunSnapshot,
} from '#shared/branch-orchestration/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import { dryRunMergeWave as runDryRunMergeWave } from '../merge/execute.js';
import { recordWaveEvent } from '../wave/timeline.js';
import type { WaveVerificationCoordinatorDeps } from '../service-types.js';

export interface DryRunVerificationRuntimeContext {
  readonly deps: WaveVerificationCoordinatorDeps;
  readonly logStreams: LogStreamService;
  readonly waveDryRunSnapshots: Map<string, WaveDryRunSnapshot>;
  readonly inFlightDryRuns: Map<
    string,
    { readonly streamId: string; readonly promise: Promise<DryRunMergeWaveResponse> }
  >;
}

export function prepareDryRunExecution(
  ctx: DryRunVerificationRuntimeContext,
  projectId: string,
  waveId: string,
  input: DryRunMergeWaveRequest = {},
  externalSignal?: AbortSignal,
): {
  readonly started: boolean;
  readonly streamId: string;
  readonly promise: Promise<DryRunMergeWaveResponse>;
} {
  const { deps, logStreams, waveDryRunSnapshots, inFlightDryRuns } = ctx;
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
              writer.appendLine(`  [CLEAN] ${entry.branchName} (${entry.headCommit.slice(0, 8)})`);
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
        const prev = waveDryRunSnapshots.get(wave.id) ?? initialDryRun;
        if (writer.signal.aborted) {
          writer.complete('cancelled');
          waveDryRunSnapshots.set(wave.id, { ...prev, status: 'cancelled', finishedAt });
        } else {
          const errMsg = error instanceof Error ? error.message : String(error);
          writer.appendLine(`\n[ERROR] ${errMsg}`);
          writer.complete('failed', errMsg);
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
