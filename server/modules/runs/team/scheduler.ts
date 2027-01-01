/**
 * @file 调度一次主任务中的具名子线程、目标消息与取消。
 * @implementation 先保存再公开状态，等待执行器释放后归还槽位，保留可核对的原线程与投递回执。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { isDeepStrictEqual } from 'node:util';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { AppError, now } from '#shared/types.js';
import {
  maxTeamTasks,
  teamMessageSchema,
  teamSpawnSchema,
  teamTaskSchema,
  type TeamExecutionResult,
  type TeamMessage,
  type TeamSchedulerOptions,
  type TeamSpawn,
  type TeamTask,
} from './scheduler-types.js';

type Attempt = {
  controller: AbortController;
  finished: Promise<void>;
};

const defaultConcurrency = 3;
const defaultQueueLimit = 16;
const defaultTimeoutMs = 15 * 60_000;
const maxMessages = 64;

function pending(task: TeamTask): boolean {
  return task.status === 'queued' || task.status === 'running';
}

function abandonMessages(task: TeamTask): TeamTask['messages'] {
  return task.messages.map((message) => {
    if (message.status === 'queued') return { ...message, status: 'undelivered' };
    if (message.status === 'delivering') return { ...message, status: 'unconfirmed' };
    return message;
  });
}

function closeTurn(
  task: TeamTask,
  status: Extract<TeamTask['status'], 'failed' | 'stopped' | 'interrupted' | 'blocked'>,
  error: string,
): TeamTask {
  return {
    ...task,
    status,
    error,
    finishedAt: now(),
    retryable: false,
    messages: abandonMessages(task),
  };
}

function configuredLimit(value: number, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new RangeError('Invalid team scheduler limit');
  return value;
}

export class TeamScheduler {
  private readonly tasks = new Map<string, TeamTask>();
  private readonly active = new Map<string, Attempt>();
  private readonly waiters = new Set<() => void>();
  private readonly lifetime = new ResourceScope();
  private readonly concurrency: number;
  private readonly queueLimit: number;
  private readonly timeoutMs: number | null;
  private scheduled = false;
  private closed = false;
  private failure?: Error;
  private closing?: Promise<TeamTask[]>;

  constructor(private readonly options: TeamSchedulerOptions) {
    this.concurrency = configuredLimit(options.concurrency ?? defaultConcurrency, 1, maxTeamTasks);
    this.queueLimit = configuredLimit(options.queueLimit ?? defaultQueueLimit, 0, maxTeamTasks);
    this.timeoutMs =
      options.attemptTimeoutMs === null
        ? null
        : configuredLimit(options.attemptTimeoutMs ?? defaultTimeoutMs, 1, 2 ** 31 - 1);
    for (const snapshot of options.restored ?? []) {
      const task = teamTaskSchema.parse(snapshot);
      if (this.tasks.has(task.id)) throw new Error('Duplicate restored team task');
      if (!pending(task)) {
        this.tasks.set(task.id, task);
      } else {
        this.save({
          ...closeTurn(task, 'interrupted', 'TEAM_RESTARTED'),
          retryable:
            task.readOnly &&
            task.turn === 1 &&
            !task.nativeThreadId &&
            (task.status === 'queued' || task.retryable === true),
        });
      }
    }
    const { signal } = options;
    if (signal) {
      const stop = () => void this.close().catch((error: unknown) => this.fail(error));
      if (signal.aborted) stop();
      else {
        signal.addEventListener('abort', stop, { once: true });
        this.lifetime.add(() => signal.removeEventListener('abort', stop));
      }
    }
  }

  list(): TeamTask[] {
    this.checkFailure();
    return Array.from(this.tasks.values(), (task) => structuredClone(task));
  }

  spawn(input: TeamSpawn): TeamTask {
    this.assertOpen();
    const declaration = teamSpawnSchema.parse(input);
    const prior = this.lookup(declaration.id);
    if (prior) {
      if (!isDeepStrictEqual(teamSpawnSchema.parse(prior), declaration))
        throw new AppError('TEAM_ID_CONFLICT', 'Team task ID already has different input.', 409);
      return structuredClone(prior);
    }
    if (declaration.readOnly && declaration.writes?.length)
      throw new AppError('TEAM_READ_ONLY', 'A read-only task cannot declare writes.', 400);
    for (const dependency of declaration.dependsOn ?? []) {
      if (!this.lookup(dependency))
        throw new AppError('TEAM_DEPENDENCY_UNKNOWN', 'Team task dependency does not exist.', 400);
    }
    this.assertCapacity();
    this.reclaim();
    return this.enqueue({
      ...declaration,
      status: 'queued',
      turn: 1,
      attempt: 0,
      messages: [],
      createdAt: now(),
    });
  }

  async wait(ids?: readonly string[], signal?: AbortSignal): Promise<TeamTask[]> {
    const targetIds = [...new Set(ids ?? this.tasks.keys())];
    while (true) {
      signal?.throwIfAborted();
      this.checkFailure();
      const tasks = targetIds.map((id) => this.find(id));
      if (tasks.every((task) => !pending(task))) return structuredClone(tasks);
      await this.waitForChange(signal);
    }
  }

  send(id: string, input: TeamMessage): TeamTask {
    this.assertOpen();
    const task = this.find(id);
    const message = teamMessageSchema.parse(input);
    const prior = task.messages.find(({ id }) => id === message.id);
    if (prior) {
      if (prior.text !== message.text)
        throw new AppError('TEAM_ID_CONFLICT', 'Team message ID already has different input.', 409);
      return structuredClone(task);
    }
    if (task.closed) throw new AppError('TEAM_CLOSED', 'This team task is closed.', 409);
    if (task.messages.length >= maxMessages)
      throw new AppError(
        'TEAM_MESSAGE_LIMIT',
        'This team task has reached its message limit.',
        409,
      );
    if (pending(task)) {
      return this.save({
        ...task,
        messages: [...task.messages, { ...message, turn: task.turn, status: 'queued' }],
      });
    }
    if (!task.nativeThreadId)
      throw new AppError(
        'TEAM_THREAD_UNAVAILABLE',
        'Original team task thread is unavailable.',
        409,
      );
    this.assertCapacity();
    const turn = task.turn + 1;
    return this.enqueue({
      ...task,
      status: 'queued',
      turn,
      attempt: 0,
      startedAt: undefined,
      finishedAt: undefined,
      result: undefined,
      retryable: false,
      error: undefined,
      messages: [...task.messages, { ...message, turn, status: 'queued' }],
    });
  }

  stop(id: string): TeamTask {
    this.checkFailure();
    return this.stopTask(this.find(id), false);
  }

  closeAgent(id: string): TeamTask {
    this.checkFailure();
    return this.stopTask(this.find(id), true);
  }

  resume(id: string): TeamTask {
    this.assertOpen();
    const task = this.find(id);
    if (task.closed || task.status !== 'interrupted' || !task.readOnly || !task.retryable)
      throw new AppError('TEAM_RESUME_UNSAFE', 'This team task cannot be safely restarted.', 409);
    this.assertCapacity();
    return this.enqueue({
      ...task,
      status: 'queued',
      startedAt: undefined,
      finishedAt: undefined,
      error: undefined,
      retryable: false,
    });
  }

  close(): Promise<TeamTask[]> {
    this.closing ??= this.shutdown();
    return this.closing;
  }

  private async shutdown(): Promise<TeamTask[]> {
    this.closed = true;
    this.lifetime.dispose();
    try {
      if (!this.failure)
        for (const task of this.tasks.values()) if (pending(task)) this.stopTask(task, false);
    } catch (error) {
      this.fail(error);
    } finally {
      for (const attempt of this.active.values()) attempt.controller.abort();
      await Promise.all(Array.from(this.active.values(), ({ finished }) => finished));
    }
    return this.list();
  }

  private stopTask(task: TeamTask, close: boolean): TeamTask {
    const active = pending(task);
    if (!active && (!close || task.closed)) return structuredClone(task);
    const updated = active ? closeTurn(task, 'stopped', 'TEAM_STOPPED') : task;
    const saved = this.save(close ? { ...updated, closed: true } : updated);
    if (active) this.active.get(task.id)?.controller.abort();
    this.schedule();
    return saved;
  }

  private find(id: string): TeamTask {
    const task = this.lookup(id);
    if (!task) throw new AppError('TEAM_TASK_UNKNOWN', 'Team task does not exist.', 404);
    return task;
  }

  private lookup(id: string): TeamTask | undefined {
    return this.tasks.get(id) ?? this.options.readArchived?.(id);
  }

  private reclaim(): void {
    if (this.tasks.size < maxTeamTasks) return;
    if (this.options.archiveClosed && this.options.readArchived) {
      for (const task of this.tasks.values()) {
        if (!task.closed || this.active.has(task.id)) continue;
        this.options.archiveClosed(structuredClone(task));
        this.tasks.delete(task.id);
        return;
      }
    }
    throw new AppError('TEAM_TASK_LIMIT', 'This parent task has reached its team task limit.', 409);
  }

  private checkFailure(): void {
    if (this.failure) throw this.failure;
  }

  private assertOpen(): void {
    this.checkFailure();
    if (this.closed) throw new AppError('TEAM_CLOSED', 'This team scheduler is closed.', 409);
  }

  private assertCapacity(): void {
    let queued = 0;
    for (const task of this.tasks.values()) if (task.status === 'queued') queued += 1;
    if (this.active.size + queued >= this.concurrency + this.queueLimit)
      throw new AppError('TEAM_QUEUE_FULL', 'The team task queue is full.', 409);
  }

  private save(task: TeamTask): TeamTask {
    const snapshot = structuredClone(task);
    try {
      this.options.onChange?.(structuredClone(snapshot));
    } catch (error) {
      throw this.fail(error);
    }
    this.tasks.set(task.id, snapshot);
    this.wake();
    return structuredClone(snapshot);
  }

  private enqueue(task: TeamTask): TeamTask {
    const queued = this.save(task);
    this.schedule();
    return queued;
  }

  private wake(): void {
    for (const wake of this.waiters) wake();
  }

  private waitForChange(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const finish = () => {
        this.waiters.delete(finish);
        signal?.removeEventListener('abort', abort);
        resolve();
      };
      const abort = () => {
        this.waiters.delete(finish);
        reject(signal?.reason);
      };
      this.waiters.add(finish);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }

  private fail(error: unknown): Error {
    const failure = (this.failure ??=
      error instanceof Error ? error : new Error('Team scheduler failed'));
    this.closed = true;
    this.lifetime.dispose();
    for (const attempt of this.active.values()) attempt.controller.abort();
    this.wake();
    return failure;
  }

  private schedule(): void {
    if (this.closed || this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      try {
        this.pump();
      } catch (error) {
        this.fail(error);
      }
    });
  }

  private pump(): void {
    for (const task of this.tasks.values()) {
      if (this.closed) return;
      if (task.status !== 'queued' || this.active.has(task.id)) continue;
      const dependencies = (task.dependsOn ?? []).map((id) => this.find(id));
      if (
        dependencies.some((dependency) => !pending(dependency) && dependency.status !== 'completed')
      ) {
        this.save(closeTurn(task, 'blocked', 'TEAM_DEPENDENCY_FAILED'));
        continue;
      }
      if (
        dependencies.some((dependency) => dependency.status !== 'completed') ||
        this.active.size >= this.concurrency ||
        (!task.readOnly && Array.from(this.active.keys()).some((id) => !this.find(id).readOnly))
      )
        continue;
      this.start(task);
    }
  }

  private start(task: TeamTask): void {
    const attempt: Attempt = {
      controller: new AbortController(),
      finished: Promise.resolve()
        .then(() => this.execute(this.find(task.id), attempt))
        .catch((error: unknown) => {
          this.fail(error);
        })
        .finally(() => {
          if (this.active.get(task.id) === attempt) this.active.delete(task.id);
          this.schedule();
        }),
    };
    this.active.set(task.id, attempt);
  }

  private async execute(task: TeamTask, attempt: Attempt): Promise<void> {
    const { signal } = attempt.controller;
    if (signal.aborted) return;
    const scope = new ResourceScope();
    const current = () => {
      const latest = this.find(task.id);
      return !signal.aborted && this.active.get(task.id) === attempt && latest.status === 'running'
        ? latest
        : undefined;
    };
    const input =
      task.turn > 1
        ? task.messages.find((message) => message.turn === task.turn && message.status === 'queued')
        : undefined;
    const running = this.save({
      ...task,
      status: 'running',
      startedAt: now(),
      attempt: task.attempt + 1,
      messages: task.messages.map((message) =>
        message.id === input?.id ? { ...message, status: 'delivering' } : message,
      ),
    });
    if (this.timeoutMs !== null) {
      scope.setTimeout(() => {
        try {
          const latest = current();
          if (latest) this.save(closeTurn(latest, 'interrupted', 'TEAM_TIMEOUT'));
          this.schedule();
        } catch (error) {
          this.fail(error);
        } finally {
          attempt.controller.abort();
        }
      }, this.timeoutMs);
    }
    let outcome: TeamExecutionResult;
    try {
      outcome = await this.options.run({
        task: running,
        prompt: input?.text ?? task.prompt,
        inputMessageId: input?.id,
        signal,
        onThread: (id) => {
          const latest = current();
          if (latest) this.bindThread(latest, id);
        },
        receive: async (receiverSignal) => {
          const effectiveSignal = receiverSignal
            ? AbortSignal.any([signal, receiverSignal])
            : signal;
          while (!effectiveSignal.aborted) {
            const latest = current();
            if (!latest) return undefined;
            const next = latest.messages.find(
              (message) => message.turn === latest.turn && message.status === 'queued',
            );
            if (next) {
              this.markMessage(latest, next.id, 'delivering');
              return { id: next.id, text: next.text };
            }
            try {
              await this.waitForChange(effectiveSignal);
            } catch (error) {
              if (!effectiveSignal.aborted) throw error;
            }
          }
          return undefined;
        },
        acknowledge: (id) => {
          const latest = current();
          if (
            latest?.messages.some((message) => message.id === id && message.status === 'delivering')
          )
            this.markMessage(latest, id, 'acknowledged');
        },
      });
    } catch {
      outcome = { status: 'failed', error: 'TEAM_EXECUTOR_FAILED' };
    } finally {
      scope.dispose();
      this.wake();
    }
    const latest = current();
    attempt.controller.abort();
    if (latest) {
      this.active.delete(task.id);
      this.finish(latest, outcome);
    }
  }

  private bindThread(task: TeamTask, id: string): TeamTask {
    const nativeThreadId = teamTaskSchema.shape.nativeThreadId.unwrap().parse(id);
    if (task.nativeThreadId === nativeThreadId) return task;
    if (task.nativeThreadId)
      throw new AppError('TEAM_THREAD_CHANGED', 'Team executor changed the original thread.', 409);
    return this.save({ ...task, nativeThreadId });
  }

  private markMessage(task: TeamTask, id: string, status: 'delivering' | 'acknowledged'): void {
    this.save({
      ...task,
      messages: task.messages.map((message) =>
        message.id === id ? { ...message, status } : message,
      ),
    });
  }

  private finish(task: TeamTask, outcome: TeamExecutionResult): void {
    if (outcome.nativeThreadId) {
      if (task.nativeThreadId && task.nativeThreadId !== outcome.nativeThreadId) {
        this.save(closeTurn(task, 'failed', 'TEAM_THREAD_CHANGED'));
        return;
      }
      task = this.bindThread(task, outcome.nativeThreadId);
    }
    const retryable =
      task.readOnly &&
      task.turn === 1 &&
      outcome.status === 'interrupted' &&
      outcome.retryable === true &&
      !task.nativeThreadId &&
      !task.messages.some((message) => message.status !== 'queued');
    if (retryable && task.attempt === 1) {
      this.enqueue({ ...task, status: 'queued' });
      return;
    }
    const messages = abandonMessages(task);
    const missed = messages.some(
      (message) =>
        message.turn === task.turn &&
        (message.status === 'undelivered' || message.status === 'unconfirmed'),
    );
    const status = outcome.status === 'completed' && missed ? 'interrupted' : outcome.status;
    this.save({
      ...task,
      status,
      result: outcome.result,
      error: missed ? 'TEAM_MESSAGE_UNCONFIRMED' : outcome.error,
      finishedAt: now(),
      messages,
      retryable,
    });
  }
}
