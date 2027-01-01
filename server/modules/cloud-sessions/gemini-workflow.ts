/**
 * @file 在独立 Gemini 会话上运行调用方定义的固定步骤和定时任务。
 * @implementation 根据首轮就绪情况调整批量启动速度，沿用会话取消信号，定时任务由 Croner 跳过重叠触发。
 * @updated 2027-01-02T00:13:15+08:00
 */
import { Cron } from 'croner';
import type { CloudTurn } from '#shared/desktop/cloud-sessions.js';
import { AppError } from '#shared/errors.js';
import { sleepAbortable } from '#shared/utils/async.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { GeminiClient } from './gemini-client.js';

type GeminiWorkflowSession = Pick<ReturnType<GeminiClient['createSession']>, 'ask'> &
  Partial<Pick<ReturnType<GeminiClient['createSession']>, 'cancel' | 'close'>> & {
    getHistory?(): readonly Pick<CloudTurn, 'message' | 'startup'>[];
  };

interface GeminiBatchOptions {
  concurrency?: number;
  signal?: AbortSignal;
  staggerMs?: number;
  adaptive?: boolean;
  onDispatch?: (event: {
    index: number;
    active: number;
    concurrency: number;
    staggerMs: number;
  }) => void;
}

interface GeminiWorkflowStep {
  id: string;
  prompt: string;
  next?: (reply: string) => string | undefined;
}

interface GeminiScheduleOptions {
  timezone?: string;
  onError: (error: unknown) => void;
}

const MAX_TIMER_MS = 2_147_483_647;
const STARTUP_POLL_MS = 250;
const SLOW_STARTUP_MS = 8_000;
const HEALTHY_STARTS_TO_RECOVER = 2;
const STARTUP_PRESSURE = new Set([
  'mode_unknown',
  'input_unavailable',
  'input_control_unavailable',
  'task_control_unavailable',
  'page_busy',
]);

interface GeminiBatchStartup {
  session?: GeminiWorkflowSession;
  outcome?: 'healthy' | 'pressure' | 'unknown';
  dispatchGeneration: number;
}

class GeminiBatchPacing {
  #concurrency: number;
  #backoff = 0;
  #healthy = 0;
  generation = 0;

  constructor(
    private readonly limit: number,
    private readonly baseStaggerMs: number,
    readonly adaptive: boolean,
  ) {
    this.#concurrency = adaptive ? Math.min(2, limit) : limit;
  }

  get concurrency(): number {
    return this.#concurrency;
  }

  get staggerMs(): number {
    return Math.min(
      MAX_TIMER_MS,
      this.baseStaggerMs + (this.#backoff > 0 ? 1_000 * 2 ** (this.#backoff - 1) : 0),
    );
  }

  observe(
    dispatch: GeminiBatchStartup,
    finished?: { ok: true } | { ok: false; error: unknown },
  ): void {
    if (!this.adaptive || dispatch.outcome === 'pressure' || dispatch.outcome === 'unknown') return;
    const turn = dispatch.session?.getHistory?.()?.[0];
    const startup = turn?.startup;
    const reason =
      finished?.ok === false && finished.error instanceof AppError
        ? finished.error.details?.reason
        : undefined;
    const pressure =
      startup?.recovered ||
      startup?.firstFailure ||
      (startup?.readyMs !== undefined && startup.readyMs >= SLOW_STARTUP_MS) ||
      STARTUP_PRESSURE.has(turn?.message ?? '') ||
      (typeof reason === 'string' && STARTUP_PRESSURE.has(reason));
    if (pressure) {
      dispatch.outcome = 'pressure';
      this.#concurrency = Math.max(1, Math.floor(this.#concurrency / 2));
      this.#backoff = Math.min(3, this.#backoff + 1);
      this.generation += 1;
      this.#healthy = 0;
    } else if (!dispatch.outcome && (startup?.readyMs !== undefined || finished?.ok)) {
      dispatch.outcome = 'healthy';
      if (dispatch.dispatchGeneration === this.generation) this.#healthy += 1;
      if (this.#healthy >= HEALTHY_STARTS_TO_RECOVER) {
        this.#backoff = Math.max(0, this.#backoff - 1);
        if (this.#backoff === 0) this.#concurrency = Math.min(this.limit, this.#concurrency + 1);
        this.#healthy = 0;
      }
    } else if (!dispatch.outcome && finished) {
      dispatch.outcome = 'unknown';
      if (dispatch.dispatchGeneration === this.generation) this.#healthy = 0;
    }
  }
}

export class GeminiWorkflowScheduler {
  constructor(
    private readonly client: {
      createSession(): GeminiWorkflowSession;
    },
  ) {}

  runSequence(prompts: readonly string[], signal?: AbortSignal): Promise<string[]> {
    return this.#runSequence(prompts, signal);
  }

  async #runSequence(
    prompts: readonly string[],
    signal?: AbortSignal,
    dispatch?: GeminiBatchStartup,
    pacing?: GeminiBatchPacing,
  ): Promise<string[]> {
    signal?.throwIfAborted();
    if (prompts.length === 0) return [];

    return this.#withSession(async (session) => {
      if (dispatch) dispatch.session = session;
      const replies: string[] = [];
      for (const prompt of prompts) {
        signal?.throwIfAborted();
        let reply: string;
        try {
          reply = await session.ask(prompt, signal);
        } catch (error) {
          if (dispatch && replies.length === 0 && !signal?.aborted) {
            pacing?.observe(dispatch, { ok: false, error });
          }
          throw error;
        }
        signal?.throwIfAborted();
        if (dispatch && replies.length === 0) pacing?.observe(dispatch, { ok: true });
        replies.push(reply);
      }
      return replies;
    });
  }

  async runBatch(
    sequences: readonly (readonly string[])[],
    options: GeminiBatchOptions = {},
  ): Promise<PromiseSettledResult<string[]>[]> {
    const { concurrency = 1, signal, staggerMs = 0, adaptive = true, onDispatch } = options;
    if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
      throw new RangeError('Gemini batch concurrency must be a positive integer');
    }
    if (!Number.isSafeInteger(staggerMs) || staggerMs < 0 || staggerMs > MAX_TIMER_MS) {
      throw new RangeError('Gemini batch stagger must be a valid timer delay');
    }

    const results: PromiseSettledResult<string[]>[] = [];
    const active = new Map<Promise<void>, GeminiBatchStartup>();
    const pacing = new GeminiBatchPacing(concurrency, staggerMs, adaptive);
    let lastStartAt = -Infinity;
    for (const [index, prompts] of sequences.entries()) {
      while (!signal?.aborted) {
        let awaitingStartup = false;
        if (adaptive) {
          for (const dispatch of active.values()) {
            if (!dispatch.outcome) pacing.observe(dispatch);
            if (!dispatch.outcome && dispatch.session?.getHistory) awaitingStartup = true;
          }
        }
        const delay = Math.ceil(lastStartAt + pacing.staggerMs - performance.now());
        const hasSlot = active.size < pacing.concurrency;
        if (hasSlot && delay <= 0) break;

        if (awaitingStartup) {
          await sleepAbortable(
            hasSlot ? Math.min(delay, STARTUP_POLL_MS) : STARTUP_POLL_MS,
            signal,
          );
        } else if (hasSlot) {
          await sleepAbortable(delay, signal);
        } else {
          await Promise.race(active.keys());
        }
      }
      if (signal?.aborted) {
        results[index] = { status: 'rejected', reason: signal.reason };
        continue;
      }

      const dispatch = { dispatchGeneration: pacing.generation };
      lastStartAt = performance.now();
      const run = async () => {
        onDispatch?.({
          index,
          active: active.size + 1,
          concurrency: pacing.concurrency,
          staggerMs: pacing.staggerMs,
        });
        return this.#runSequence(prompts, signal, dispatch, pacing);
      };
      const job = run().then(
        (value) => {
          results[index] = { status: 'fulfilled', value };
        },
        (reason: unknown) => {
          results[index] = { status: 'rejected', reason };
        },
      );
      active.set(job, dispatch);
      void job.then(() => active.delete(job));
    }

    await Promise.all(active.keys());
    return results;
  }

  /** Start at the first step and follow only the named steps in this definition. */
  async runWorkflow(steps: readonly GeminiWorkflowStep[], signal?: AbortSignal): Promise<string[]> {
    signal?.throwIfAborted();
    const first = steps[0];
    if (!first) return [];

    const remaining = new Map(steps.map((step) => [step.id, step]));
    if (remaining.size !== steps.length) throw new Error('Duplicate Gemini workflow step');
    return this.#withSession(async (session) => {
      const replies: string[] = [];
      let id: string | undefined = first.id;
      while (id !== undefined) {
        signal?.throwIfAborted();
        const step = remaining.get(id);
        if (!step) throw new Error('Unknown or repeated Gemini workflow step');
        remaining.delete(id);
        const reply = await session.ask(step.prompt, signal);
        signal?.throwIfAborted();
        replies.push(reply);
        id = step.next?.(reply);
      }
      return replies;
    });
  }

  /** Send the fixed prompt at most maxIterations times in a single conversation. */
  async runUntil(
    prompt: string,
    matches: (reply: string) => boolean,
    maxIterations: number,
    signal?: AbortSignal,
  ): Promise<{ replies: string[]; matched: boolean }> {
    if (!Number.isSafeInteger(maxIterations) || maxIterations < 1) {
      throw new RangeError('Gemini workflow iteration limit must be a positive integer');
    }

    signal?.throwIfAborted();
    return this.#withSession(async (session) => {
      const replies: string[] = [];
      for (let iteration = 0; iteration < maxIterations; iteration += 1) {
        signal?.throwIfAborted();
        const reply = await session.ask(prompt, signal);
        signal?.throwIfAborted();
        replies.push(reply);
        if (matches(reply)) return { replies, matched: true };
      }
      return { replies, matched: false };
    });
  }

  /** Skip overlapping ticks and abort the current run when stopped. */
  schedule(
    pattern: string | Date,
    run: (signal: AbortSignal) => Promise<unknown>,
    options: GeminiScheduleOptions,
  ): { stop: () => void } {
    const abort = new AbortController();
    const scope = new ResourceScope();
    const job = new Cron(pattern, { timezone: options.timezone, protect: true }, async () => {
      if (abort.signal.aborted) return;
      try {
        await run(abort.signal);
      } catch (error) {
        if (!abort.signal.aborted) options.onError(error);
      }
    });
    scope.add(() => abort.abort());
    scope.add(() => job.stop());
    return { stop: () => scope.dispose() };
  }

  async #withSession<T>(run: (session: GeminiWorkflowSession) => Promise<T>): Promise<T> {
    const session = this.client.createSession();
    let result: T;
    let cleanupFailure: { error: unknown } | undefined;
    try {
      result = await run(session);
    } finally {
      try {
        if (session.close) await session.close();
        else await session.cancel?.();
      } catch (error) {
        cleanupFailure = { error };
      }
    }
    if (cleanupFailure) throw cleanupFailure.error;
    return result;
  }
}
