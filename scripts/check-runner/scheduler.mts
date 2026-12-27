/**
 * @file 提供双信号量权重并发调度器，按硬件配置限制全局并发与重型多核 tsc 并发。
 * @implementation 依据 CPU 核数与物理内存推导 globalSlots 与 tscSlots（低配机自动限制 tsc 并发为 1 防止 OOM），按 LPT 队列顺序调度任务，支持外部 AbortSignal 信号取消、默认全量收集失败与 --fail-fast 快速中断。
 * @updated 2026-12-28T03:38:00+08:00
 */
import { performance } from 'node:perf_hooks';

const GIB = 1024 * 1024 * 1024;

export type TaskLane = 'tsc' | 'node';

export interface ConcurrencyProfileInput {
  readonly cpus: number;
  readonly totalMemoryBytes: number;
  readonly overrideJobs?: number;
}

export interface ConcurrencyProfile {
  readonly globalSlots: number;
  readonly tscSlots: number;
}

export interface TaskRunOutput {
  readonly ok: boolean;
  readonly aborted?: boolean;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ScheduledTask {
  readonly id: string;
  readonly lane: TaskLane;
  readonly run: (signal: AbortSignal) => Promise<TaskRunOutput>;
}

export interface ScheduledTaskResult extends TaskRunOutput {
  readonly id: string;
  readonly lane: TaskLane;
  readonly durationMs: number;
}

export interface SchedulerOptions {
  readonly failFast: boolean;
  readonly signal?: AbortSignal;
  readonly onTaskStart?: (task: ScheduledTask) => void;
  readonly onTaskFinish?: (result: ScheduledTaskResult) => void;
}

export function computeConcurrencyProfile(input: ConcurrencyProfileInput): ConcurrencyProfile {
  const safeCpus = Math.max(1, Math.floor(input.cpus));
  if (input.overrideJobs !== undefined && Number.isFinite(input.overrideJobs)) {
    const jobs = Math.max(1, Math.floor(input.overrideJobs));
    return {
      globalSlots: jobs,
      tscSlots: Math.min(jobs, jobs <= 2 ? 1 : 2),
    };
  }

  // Low-spec VM or memory-constrained container: cap at 2 global + 1 native multi-threaded tsc (~1.9 GB peak RSS).
  if (safeCpus <= 2 || input.totalMemoryBytes < 6 * GIB) {
    return { globalSlots: 2, tscSlots: 1 };
  }

  // Standard CI runners (3-4 vCPU, 7-16 GiB RAM): allow up to 4 global + 2 tsc (~3.3 GB peak RSS).
  if (safeCpus < 8 || input.totalMemoryBytes < 12 * GIB) {
    return {
      globalSlots: Math.min(4, safeCpus),
      tscSlots: 2,
    };
  }

  // High-core desktop (8+ vCPU, 12+ GiB RAM): 2 multi-threaded Go tsc + up to 4 single-threaded Node checks.
  return {
    globalSlots: Math.min(6, safeCpus),
    tscSlots: 2,
  };
}

export async function runScheduledTasks(
  tasks: readonly ScheduledTask[],
  profile: ConcurrencyProfile,
  options: SchedulerOptions,
): Promise<ScheduledTaskResult[]> {
  const queue = [...tasks];
  const results: ScheduledTaskResult[] = [];
  const abortController = new AbortController();
  let activeGlobal = 0;
  let activeTsc = 0;
  let stopped = Boolean(options.signal?.aborted);

  const onExternalAbort = () => {
    if (!stopped) {
      stopped = true;
      abortController.abort();
    }
  };
  if (options.signal) {
    if (options.signal.aborted) {
      abortController.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return new Promise<ScheduledTaskResult[]>((resolve) => {
    const maybeFinish = () => {
      if (activeGlobal === 0 && (stopped || queue.length === 0)) {
        options.signal?.removeEventListener('abort', onExternalAbort);
        resolve(results);
      }
    };

    const pickNextIndex = (): number => {
      for (let i = 0; i < queue.length; i += 1) {
        const candidate = queue[i];
        if (!candidate) continue;
        if (candidate.lane === 'tsc' && activeTsc >= profile.tscSlots) {
          continue;
        }
        return i;
      }
      return -1;
    };

    const pump = () => {
      while (!stopped && activeGlobal < profile.globalSlots) {
        const nextIndex = pickNextIndex();
        if (nextIndex < 0) break;
        const [task] = queue.splice(nextIndex, 1);
        if (!task) break;

        activeGlobal += 1;
        if (task.lane === 'tsc') activeTsc += 1;
        options.onTaskStart?.(task);

        const startedAt = performance.now();
        void Promise.resolve()
          .then(() => task.run(abortController.signal))
          .catch((error: unknown): TaskRunOutput => ({
            ok: false,
            exitCode: 1,
            stdout: '',
            stderr: error instanceof Error ? (error.stack ?? error.message) : String(error),
          }))
          .then((output) => {
            const result: ScheduledTaskResult = {
              id: task.id,
              lane: task.lane,
              durationMs: performance.now() - startedAt,
              ...output,
            };
            results.push(result);
            activeGlobal -= 1;
            if (task.lane === 'tsc') activeTsc -= 1;
            options.onTaskFinish?.(result);

            if (!output.ok && options.failFast && !stopped) {
              stopped = true;
              abortController.abort();
            }
            pump();
            maybeFinish();
          });
      }
      maybeFinish();
    };

    pump();
  });
}
