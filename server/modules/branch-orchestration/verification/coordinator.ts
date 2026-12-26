/**
 * @file 协调分支任务与波次 Dry-Run 的实时流式验收生命周期（同步等待与后台非阻塞双模式）。
 * @implementation 维护任务级与波次级最新验收快照及在途任务去重映射，并将单分支验收与波次 Dry-Run 具体执行分别委托给 task-verifier 与 dry-run-verifier。
 * @updated 2026-12-26T15:10:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  DryRunMergeWaveRequest,
  DryRunMergeWaveResponse,
  StartDryRunMergeWaveResponse,
  StartVerifyBranchTaskResponse,
  TaskVerificationSnapshot,
  VerifyBranchTaskRequest,
  VerifyBranchTaskResponse,
  WaveDryRunSnapshot,
} from '#shared/branch-orchestration/index.js';
import { createLogStreamService } from '#server/modules/log-streams/index.js';
import type { WaveVerificationCoordinatorDeps } from '../service-types.js';
import { prepareDryRunExecution } from './dry-run-verifier.js';
import { buildTaskVerificationKey, prepareTaskVerifyExecution } from './task-verifier.js';

export type { WaveVerificationCoordinatorDeps } from '../service-types.js';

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
    return taskSnapshots.get(buildTaskVerificationKey(waveId, taskId));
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

  const taskCtx = {
    deps,
    logStreams,
    taskSnapshots,
    inFlightTasks,
    getTaskVerificationsForWave,
  };

  const dryRunCtx = {
    deps,
    logStreams,
    waveDryRunSnapshots,
    inFlightDryRuns,
  };

  async function verifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
    signal?: AbortSignal,
  ): Promise<VerifyBranchTaskResponse> {
    const launched = prepareTaskVerifyExecution(taskCtx, projectId, waveId, taskId, input, signal);
    return launched.promise;
  }

  function startVerifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
  ): StartVerifyBranchTaskResponse {
    const launched = prepareTaskVerifyExecution(taskCtx, projectId, waveId, taskId, input);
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

  async function dryRunMergeWave(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<DryRunMergeWaveResponse> {
    const launched = prepareDryRunExecution(dryRunCtx, projectId, waveId, input, signal);
    return launched.promise;
  }

  function startDryRunMergeWave(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
  ): StartDryRunMergeWaveResponse {
    const launched = prepareDryRunExecution(dryRunCtx, projectId, waveId, input);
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
