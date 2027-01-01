/**
 * @file 提供固定工作流使用的 Gemini 会话客户端及内置传输。
 * @implementation 保存每轮请求和回复，串行提交，允许对原轮次续等与只读核对。
 * @updated 2027-01-01T23:49:00+08:00
 */
import { randomUUID } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  cloudSessionLaunchTaskSchema,
  cloudTurnResponseSchema,
  cloudTurnStatusResponseSchema,
  type CloudTurn,
} from '#shared/desktop/cloud-sessions.js';
import { AppError } from '#shared/errors.js';
import { sleepAbortable } from '#shared/utils/async.js';

export interface GeminiTransport {
  submit(
    input: { promptText: string; branchName: string; requestId: string; turnId?: string },
    signal?: AbortSignal,
  ): Promise<CloudTurn>;
  read(turnId: string, signal?: AbortSignal): Promise<CloudTurn>;
  stop(turnId: string): Promise<CloudTurn>;
  recheck(turnId: string, signal?: AbortSignal): Promise<CloudTurn>;
  findRequest?(requestId: string, signal?: AbortSignal): Promise<CloudTurn | undefined>;
}

interface GeminiClientOptions {
  pollMs?: number;
  timeoutMs?: number;
}

export class GeminiClient {
  readonly #sessions = new Map<string, GeminiSession>();
  readonly #pollMs: number;
  readonly #timeoutMs: number;

  constructor(
    private readonly transport: GeminiTransport,
    options: GeminiClientOptions = {},
  ) {
    this.#pollMs = options.pollMs ?? 1_000;
    this.#timeoutMs = options.timeoutMs ?? 12 * 60_000;
    if (!Number.isInteger(this.#pollMs) || this.#pollMs < 0 || this.#pollMs > 2_147_483_647) {
      throw new RangeError('Invalid Gemini poll interval');
    }
    if (
      !Number.isInteger(this.#timeoutMs) ||
      this.#timeoutMs < 1 ||
      this.#timeoutMs > 2_147_483_647
    ) {
      throw new RangeError('Invalid Gemini timeout');
    }
  }

  createSession(label = 'Gemini'): GeminiSession {
    const session = new GeminiSession(
      label,
      this.transport,
      this.#pollMs,
      this.#timeoutMs,
      (id) => {
        this.#sessions.delete(id);
      },
    );
    this.#sessions.set(session.id, session);
    return session;
  }

  continueSession(session: GeminiSession | string): GeminiSession {
    const existing = this.#sessions.get(typeof session === 'string' ? session : session.id);
    if (!existing || (typeof session !== 'string' && existing !== session)) {
      throw new AppError(
        'GEMINI_SESSION_NOT_FOUND',
        'This Gemini client does not own the session',
        404,
      );
    }
    return existing;
  }
}

export class GeminiSession {
  readonly id = randomUUID();
  readonly #history = new Map<string, CloudTurn>();
  #latest: CloudTurn | undefined;
  #pendingRequest: string | undefined;
  #operation: { controller: AbortController; promise: Promise<unknown> } | undefined;
  #stopping: Promise<CloudTurn | undefined> | undefined;
  #closing: Promise<void> | undefined;

  constructor(
    readonly label: string,
    private readonly transport: GeminiTransport,
    private readonly pollMs: number,
    private readonly timeoutMs: number,
    private readonly onClose: (id: string) => void,
  ) {}

  send(prompt: string, signal?: AbortSignal): Promise<CloudTurn> {
    return this.#run(signal, (active) => this.#send(prompt, active));
  }

  waitForReply(signal?: AbortSignal): Promise<string> {
    return this.#run(signal, (active) => this.#waitForReply(active));
  }

  ask(prompt: string, signal?: AbortSignal): Promise<string> {
    return this.#run(signal, (active) => this.#ask(prompt, active));
  }

  askJSON<T>(prompt: string, schema: ZodType<T>, signal?: AbortSignal): Promise<T> {
    return this.#run(signal, async (active) => {
      const reply = (await this.#ask(prompt, active)).trim();
      const json = /^```(?:json)?[\t ]*\r?\n([\s\S]*?)\r?\n```$/iu.exec(reply)?.[1] ?? reply;
      const decoded: unknown = JSON.parse(json);
      return schema.parseAsync(decoded);
    });
  }

  getHistory(): CloudTurn[] {
    return Array.from(this.#history.values(), (turn) => ({ ...turn }));
  }

  recheck(signal?: AbortSignal): Promise<CloudTurn> {
    return this.#run(signal, async (active) => {
      const current = await this.#currentTurn(active);
      active.throwIfAborted();
      return this.#refresh(current, await this.transport.recheck(current.turnId, active));
    });
  }

  cancel(): Promise<CloudTurn | undefined> {
    if (this.#stopping) return this.#stopping;
    const operation = this.#operation;
    operation?.controller.abort();
    this.#stopping = Promise.resolve()
      .then(async () => {
        await operation?.promise.then(
          () => undefined,
          () => undefined,
        );
        if (!this.#latest && !this.#pendingRequest) return undefined;
        const current = await this.#currentTurn(AbortSignal.timeout(this.timeoutMs));
        if (
          current.status === 'completed' ||
          current.status === 'failed' ||
          current.status === 'stopped'
        ) {
          return current;
        }
        return this.#refresh(current, await this.transport.stop(current.turnId));
      })
      .finally(() => {
        this.#stopping = undefined;
      });
    return this.#stopping;
  }

  close(): Promise<void> {
    if (this.#closing) return this.#closing;
    this.#closing = this.cancel().then(() => undefined);
    this.onClose(this.id);
    return this.#closing;
  }

  async #run<T>(
    signal: AbortSignal | undefined,
    action: (active: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (this.#closing) throw new AppError('GEMINI_SESSION_CLOSED', 'Gemini session is closed', 409);
    if (this.#operation || this.#stopping) {
      throw new AppError(
        'GEMINI_SESSION_BUSY',
        'An operation is in progress for this Gemini session',
        409,
      );
    }
    const controller = new AbortController();
    const active = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(this.timeoutMs),
      ...(signal ? [signal] : []),
    ]);
    const promise = Promise.resolve()
      .then(() => {
        active.throwIfAborted();
        return action(active);
      })
      .then((result) => {
        active.throwIfAborted();
        return result;
      })
      .finally(() => {
        this.#operation = undefined;
      });
    this.#operation = { controller, promise };
    return promise;
  }

  async #ask(prompt: string, signal: AbortSignal): Promise<string> {
    await this.#send(prompt, signal);
    return this.#waitForReply(signal);
  }

  async #send(prompt: string, signal: AbortSignal): Promise<CloudTurn> {
    if (
      this.#pendingRequest ||
      (this.#latest &&
        (isActive(this.#latest) ||
          !(this.#latest.canFollowUp ?? this.#latest.status === 'completed')))
    ) {
      throw new AppError(
        'GEMINI_TURN_NOT_READY',
        'Wait for or recheck the current Gemini turn before sending',
        409,
      );
    }
    const { branchName, promptText } = cloudSessionLaunchTaskSchema.parse({
      branchName: this.label,
      promptText: prompt,
    });
    const requestId = randomUUID();
    this.#pendingRequest = requestId;
    const turn = await this.transport.submit(
      { branchName, promptText, requestId, turnId: this.#latest?.turnId },
      signal,
    );
    const recorded = this.#acceptReceipt(requestId, turn);
    signal.throwIfAborted();
    return recorded;
  }

  async #currentTurn(signal: AbortSignal): Promise<CloudTurn> {
    if (this.#pendingRequest) {
      const requestId = this.#pendingRequest;
      const receipt = await this.transport.findRequest?.(requestId, signal);
      if (receipt) return this.#acceptReceipt(requestId, receipt);
      signal.throwIfAborted();
      throw new AppError(
        'GEMINI_SUBMISSION_UNCERTAIN',
        'Gemini has yet to confirm the submission',
        409,
      );
    }
    if (!this.#latest)
      throw new AppError('GEMINI_TURN_NOT_FOUND', 'This Gemini session has no turns', 404);
    return { ...this.#latest };
  }

  async #waitForReply(signal: AbortSignal): Promise<string> {
    let current = await this.#currentTurn(signal);
    while (isActive(current)) {
      signal.throwIfAborted();
      current = this.#refresh(current, await this.transport.read(current.turnId, signal));
      if (isActive(current)) await sleepAbortable(this.pollMs, signal);
    }
    signal.throwIfAborted();
    if (current.status !== 'completed') {
      throw new AppError('GEMINI_TURN_INCOMPLETE', `Gemini turn is ${current.status}`, 409, false, {
        status: current.status,
        reason:
          current.message && /^[a-z_]{1,64}$/u.test(current.message) ? current.message : undefined,
      });
    }
    if (current.replyTruncated) {
      throw new AppError('GEMINI_REPLY_TRUNCATED', 'Gemini returned a truncated reply', 502);
    }
    if (!current.replyText?.trim()) {
      throw new AppError('GEMINI_REPLY_MISSING', 'Gemini completed the turn without a reply', 502);
    }
    return current.replyText;
  }

  #acceptReceipt(requestId: string, turn: CloudTurn): CloudTurn {
    if (turn.requestId !== requestId || this.#history.has(turn.turnId)) {
      throw new AppError(
        'GEMINI_TURN_MISMATCH',
        'Gemini submission receipt does not match its request',
        502,
      );
    }
    this.#pendingRequest = undefined;
    return this.#remember(turn);
  }

  #refresh(current: CloudTurn, turn: CloudTurn): CloudTurn {
    if (current.turnId !== turn.turnId || current.requestId !== turn.requestId) {
      throw new AppError(
        'GEMINI_TURN_MISMATCH',
        'Gemini response does not match the current turn',
        502,
      );
    }
    return this.#remember(turn);
  }

  #remember(turn: CloudTurn): CloudTurn {
    this.#latest = { ...turn };
    this.#history.set(turn.turnId, this.#latest);
    return { ...this.#latest };
  }
}

function isActive(turn: CloudTurn): boolean {
  return turn.status === 'preparing' || turn.status === 'submitting' || turn.status === 'waiting';
}

export function builtinGeminiTransport(
  projectId: string,
  post: (path: string, body: unknown, signal?: AbortSignal) => Promise<unknown>,
): GeminiTransport {
  const basePath = '/api/cloud-sessions/turns';
  const status = async (signal?: AbortSignal) =>
    cloudTurnStatusResponseSchema.parse(await post(`${basePath}/status`, { projectId }, signal))
      .turns;
  const action = async (operation: string, payload: object, signal?: AbortSignal) =>
    cloudTurnResponseSchema.parse(
      await post(`${basePath}/${operation}`, { projectId, ...payload }, signal),
    ).turn;
  return {
    submit({ branchName, promptText, requestId, turnId }, signal) {
      return turnId
        ? action('follow-up', { turnId, promptText, requestId }, signal)
        : action('start', { branchName, promptText, requestId }, signal);
    },
    async read(turnId, signal) {
      const turn = (await status(signal)).find((candidate) => candidate.turnId === turnId);
      if (!turn) throw new AppError('GEMINI_TURN_NOT_FOUND', 'Could not find the Gemini turn', 404);
      return turn;
    },
    stop: (turnId) => action('stop', { turnId }),
    recheck: (turnId, signal) => action('recheck', { turnId }, signal),
    async findRequest(requestId, signal) {
      return (await status(signal)).find((turn) => turn.requestId === requestId);
    },
  };
}
