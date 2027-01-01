/**
 * @file 管理内置 Gemini 普通会话的请求去重、轮次状态和后台核对。
 * @implementation 进程内保留轮次与绑定，首轮预热后提交，本轮提交后的指定历史异常按固定时限只读复核。
 * @updated 2027-01-02T00:05:00+08:00
 */
import { randomUUID } from 'node:crypto';
import type {
  CloudTurn,
  CloudTurnActionRequest,
  CloudTurnFollowUpRequest,
  CloudTurnStartRequest,
} from '#shared/desktop/cloud-sessions.js';
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';
import { AppError } from '#shared/errors.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { warmGeminiHome } from './gemini-startup.js';
import { acquireGeminiThread } from './gemini-thread-lock.js';
import {
  checkGeminiSubmission,
  geminiFailureReason,
  GeminiTurnError,
  geminiMatchingExtraPairUrl,
  observeGemini,
  openGeminiPage,
  resolveGeminiPage,
  submitGeminiPrompt,
} from './gemini-submission.js';
import { geminiWebProvider } from './providers.js';
import type { CloudSessionBrowserDriver, GeminiSubmissionCheckpoint } from './types.js';

const MAX_TURNS = 256;
const MAX_ACTIVE_PER_PROJECT = 8;
const MAX_ACTIVE_GLOBAL = 24;
const PREPARE_MS = 60_000;
const THREAD_PREPARE_MS = 120_000;
const CONFIRM_MS = 40_000;
const HISTORY_DRIFT_LIMIT_MS = 40_000;
const HISTORY_DRIFT_SETTLED_GRACE_MS = 8_000;
const OBSERVE_MS = 10 * 60_000;
const MAX_REPLY_CHARS = 32_000;

interface Run {
  readonly abort: AbortController;
  readonly scope: ResourceScope;
  startedAt: number;
  stableReply?: string;
}

interface TurnRecord {
  readonly projectId: string;
  readonly sessionId: string;
  readonly turn: CloudTurn;
  run?: Run;
  checkpoint?: GeminiSubmissionCheckpoint;
  settled?: GeminiObservation;
  previous?: TurnRecord;
  unlock?: () => void;
  acknowledged?: boolean;
  historyDrift?: {
    readonly since: number;
    settledSince?: number;
    readonly candidate?: { readonly url: string; readonly tabId: string };
  };
}

interface GeminiTurnExecution {
  readonly signal: AbortSignal;
  readonly driver: CloudSessionBrowserDriver;
}

interface GeminiTurnOptions {
  createDriver(projectId: string, runId: string): CloudSessionBrowserDriver;
  fastPollMs?: number;
  preparePollMs?: number;
  confirmMs?: number;
  historyDriftGraceMs?: number;
  historyDriftSettledGraceMs?: number;
}

export function createGeminiTurns(options: GeminiTurnOptions) {
  const records = new Map<string, TurnRecord>();
  const byRequest = new Map<string, TurnRecord>();
  const latest = new Map<string, TurnRecord>();
  const fastPollMs = options.fastPollMs ?? 1_000;
  const confirmMs = options.confirmMs ?? CONFIRM_MS;
  const historyDriftLimitMs = options.historyDriftGraceMs ?? HISTORY_DRIFT_LIMIT_MS;
  const historyDriftSettledGraceMs =
    options.historyDriftSettledGraceMs ?? HISTORY_DRIFT_SETTLED_GRACE_MS;

  function requireTurn({ projectId, turnId }: CloudTurnActionRequest): TurnRecord {
    const record = records.get(turnId);
    if (!record || record.projectId !== projectId) {
      throw new AppError('CLOUD_TURN_NOT_FOUND', '找不到该项目的 Gemini 会话轮次。', 404);
    }
    return record;
  }

  function checkCapacity(projectId: string, newRecord: boolean): void {
    const active = [...latest.values()].filter((record) => record.run);
    if (
      (newRecord && records.size >= MAX_TURNS) ||
      active.length >= MAX_ACTIVE_GLOBAL ||
      active.filter((record) => record.projectId === projectId).length >= MAX_ACTIVE_PER_PROJECT
    ) {
      throw new AppError('CLOUD_TURN_LIMIT', 'Gemini 会话的运行时记录或并行操作已达到上限。', 409);
    }
  }

  function stopRun(record: TurnRecord): void {
    const run = record.run;
    if (!run) return;
    record.run = undefined;
    run.scope.dispose();
    run.abort.abort();
  }

  function finish(record: TurnRecord, status: CloudTurn['status'], message?: string): void {
    stopRun(record);
    Object.assign(record.turn, {
      status,
      message,
      canFollowUp: status === 'completed' || (!record.checkpoint && Boolean(record.previous)),
    });
    if (!record.checkpoint || status === 'completed') {
      record.unlock?.();
      record.unlock = undefined;
    }
  }

  function fail(record: TurnRecord, run: Run, reason: string): void {
    if (record.run !== run) return;
    const paused = [
      'auth',
      'approval',
      'verification_required',
      'human_controlled',
      'tab_detached',
      'page_changed',
      'draft_present',
    ];
    finish(
      record,
      paused.includes(reason) ? 'paused' : record.checkpoint ? 'uncertain' : 'failed',
      reason,
    );
  }

  function newRun(record: TurnRecord, signal?: AbortSignal): Run {
    const run = { abort: new AbortController(), scope: new ResourceScope(), startedAt: Date.now() };
    record.run = run;
    if (signal) {
      const stop = () => finish(record, 'stopped');
      signal.addEventListener('abort', stop, { once: true });
      run.scope.add(() => signal.removeEventListener('abort', stop));
    }
    return run;
  }

  function schedule(
    record: TurnRecord,
    run: Run,
    driver: CloudSessionBrowserDriver,
    delayMs: number,
  ): void {
    run.scope.setTimeout(() => {
      void sample(record, run, driver).catch((error) =>
        fail(record, run, geminiFailureReason(error)),
      );
    }, delayMs);
  }

  async function sample(
    record: TurnRecord,
    run: Run,
    driver: CloudSessionBrowserDriver,
    reopen = false,
  ): Promise<void> {
    if (record.run !== run || !record.checkpoint) return;
    const signal = run.abort.signal;
    const sessionUrl = record.turn.sessionUrl;
    let tabId = record.turn.tabId;
    let observed: GeminiObservation | undefined;
    if (tabId) {
      try {
        observed = await observeGemini({ driver, tabId, signal });
      } catch (error) {
        if (!reopen || !sessionUrl || geminiFailureReason(error) !== 'tab_detached') throw error;
        tabId = undefined;
      }
    }
    if (!tabId && reopen && sessionUrl) {
      const tab = await openGeminiPage({
        driver,
        url: sessionUrl,
        signal,
        activate: false,
        onTab: (id) => {
          record.turn.tabId = id;
        },
      });
      tabId = tab.tabId;
      observed = await observeGemini(tab);
    }
    if (!observed || !tabId) throw new GeminiTurnError('tab_detached');
    if (record.run !== run) return;

    const candidate = record.historyDrift?.candidate;
    if (!sessionUrl && candidate && candidate.tabId !== tabId) {
      throw new GeminiTurnError('page_changed');
    }
    const expectedUrl = sessionUrl ?? candidate?.url;
    const duplicateOn = geminiMatchingExtraPairUrl(observed, record.checkpoint, expectedUrl);
    if (duplicateOn) {
      const now = performance.now();
      // A provisional URL fences later observations without confirming the send or granting a reopen target.
      record.historyDrift ??= {
        since: now,
        candidate: sessionUrl ? undefined : { url: duplicateOn, tabId },
      };
      const drift = record.historyDrift;
      if (!observed.generating) drift.settledSince ??= now;
      run.stableReply = undefined;
      const remaining = Math.min(
        historyDriftLimitMs - (now - drift.since),
        drift.settledSince === undefined
          ? Infinity
          : historyDriftSettledGraceMs - (now - drift.settledSince),
        (record.acknowledged ? OBSERVE_MS : confirmMs) - (Date.now() - run.startedAt),
      );
      if (remaining > 0) {
        schedule(record, run, driver, Math.min(fastPollMs, 500, remaining));
        return;
      }
    }

    const verdict = checkGeminiSubmission(observed, record.checkpoint, expectedUrl);
    if (verdict.sessionUrl && !sessionUrl) {
      record.unlock = acquireGeminiThread(record.projectId, verdict.sessionUrl, record.turn.turnId);
      record.turn.sessionUrl = verdict.sessionUrl;
    }
    if (verdict.acknowledged) record.acknowledged = true;
    if (observed.blocked !== 'none') {
      fail(record, run, observed.blocked);
      return;
    }
    if (verdict.replyText && verdict.replyText === run.stableReply) {
      record.turn.replyText = verdict.replyText.slice(0, MAX_REPLY_CHARS);
      record.turn.replyTruncated = verdict.replyText.length > MAX_REPLY_CHARS || undefined;
      record.settled = observed;
      record.checkpoint = undefined;
      finish(record, 'completed');
      return;
    }
    run.stableReply = verdict.replyText;
    const elapsed = Date.now() - run.startedAt;
    if (!record.acknowledged && elapsed > confirmMs) {
      finish(record, 'uncertain', 'submission_unconfirmed');
      return;
    }
    if (elapsed > OBSERVE_MS) {
      finish(record, 'uncertain', 'observation_timeout');
      return;
    }
    if (record.acknowledged) {
      record.turn.status = 'waiting';
      record.turn.message = undefined;
    }
    schedule(
      record,
      run,
      driver,
      elapsed > 30_000 && !run.stableReply ? Math.max(fastPollMs, 3_000) : fastPollMs,
    );
  }

  async function prepare(
    record: TurnRecord,
    run: Run,
    promptText: string,
    expectedUrl: string,
    prior?: GeminiObservation,
    execution?: GeminiTurnExecution,
  ): Promise<void> {
    const driver = execution?.driver ?? options.createDriver(record.projectId, record.turn.turnId);
    const prepareMs = record.turn.sessionUrl ? THREAD_PREPARE_MS : PREPARE_MS;
    const signal = AbortSignal.any([run.abort.signal, AbortSignal.timeout(prepareMs)]);
    const bindTab = (tabId: string) => {
      record.turn.tabId = tabId;
    };
    const prepareIn = (tabId: string, firstObservation?: GeminiObservation) =>
      submitGeminiPrompt({
        driver,
        tabId,
        signal,
        mode: 'task',
        promptText,
        expectedUrl,
        prior,
        firstObservation,
        pollMs: options.preparePollMs,
        beforeClick: (checkpoint) => {
          record.checkpoint = checkpoint;
          run.startedAt = Date.now();
          record.turn.status = 'submitting';
        },
      });

    let tabId = record.turn.tabId;
    let clickFailure: string | undefined;
    if (!record.previous) {
      const startup = { samples: [], recovered: false };
      record.turn.startup = startup;
      const warm = await warmGeminiHome({
        driver,
        signal,
        url: expectedUrl,
        onTab: bindTab,
        startup,
        pollMs: options.preparePollMs,
      });
      tabId = warm.tabId;
      clickFailure = await prepareIn(tabId, warm.observation);
    } else if (tabId) {
      try {
        clickFailure = await prepareIn(tabId);
      } catch (error) {
        if (!record.turn.sessionUrl || geminiFailureReason(error) !== 'tab_detached') throw error;
        tabId = undefined;
      }
    }
    if (!tabId) {
      const tab = await openGeminiPage({
        driver,
        url: expectedUrl,
        signal,
        activate: !record.turn.sessionUrl,
        onTab: bindTab,
      });
      clickFailure = await prepareIn(tab.tabId);
    }
    if (record.run !== run) return;
    if (clickFailure === 'human_controlled' || clickFailure === 'verification_required') {
      fail(record, run, clickFailure);
      return;
    }
    await sample(record, run, driver);
  }

  function register(
    input: CloudTurnStartRequest | CloudTurnFollowUpRequest,
    previous?: TurnRecord,
  ): TurnRecord {
    const turnId = randomUUID();
    const turn: CloudTurn = {
      requestId: input.requestId,
      turnId,
      status: 'preparing',
      branchName: 'branchName' in input ? input.branchName : (previous?.turn.branchName ?? ''),
      turnCount: (previous?.turn.turnCount ?? 0) + 1,
      tabId: previous?.turn.tabId,
      sessionUrl: previous?.turn.sessionUrl,
    };
    const record: TurnRecord = {
      projectId: input.projectId,
      sessionId: previous?.sessionId ?? turnId,
      turn,
      previous,
    };
    if (turn.sessionUrl)
      record.unlock = acquireGeminiThread(input.projectId, turn.sessionUrl, turnId);
    records.set(turnId, record);
    latest.set(record.sessionId, record);
    byRequest.set(JSON.stringify([input.projectId, input.requestId]), record);
    return record;
  }

  function findRequest(input: { projectId: string; requestId: string }): TurnRecord | undefined {
    return byRequest.get(JSON.stringify([input.projectId, input.requestId]));
  }

  return {
    start(input: CloudTurnStartRequest, execution?: GeminiTurnExecution): CloudTurn {
      execution?.signal.throwIfAborted();
      const prior = findRequest(input);
      if (prior) return prior.turn;
      const entry = resolveGeminiPage(input.entryUrl ?? geminiWebProvider.entryUrl);
      if (!entry || entry.sessionUrl) {
        throw new AppError('CLOUD_GEMINI_ENTRY_INVALID', '请从受支持的 Gemini 首页新建任务。', 400);
      }
      checkCapacity(input.projectId, true);
      const record = register(input);
      const run = newRun(record, execution?.signal);
      void prepare(record, run, input.promptText, entry.entryUrl, undefined, execution).catch(
        (error) => fail(record, run, geminiFailureReason(error)),
      );
      return record.turn;
    },
    status(projectId: string): CloudTurn[] {
      return [...latest.values()]
        .filter((record) => record.projectId === projectId)
        .map(({ turn }) => turn);
    },
    followUp(input: CloudTurnFollowUpRequest, execution?: GeminiTurnExecution): CloudTurn {
      execution?.signal.throwIfAborted();
      const prior = findRequest(input);
      if (prior) return prior.turn;
      const current = requireTurn(input);
      const previous = current.turn.status === 'completed' ? current : current.previous;
      const sessionUrl = previous?.turn.sessionUrl;
      if (
        latest.get(current.sessionId) !== current ||
        !current.turn.canFollowUp ||
        !previous ||
        !sessionUrl ||
        !previous.settled
      ) {
        throw new AppError(
          'CLOUD_TURN_NOT_READY',
          '等待上一轮完成并绑定原 Gemini 会话后才能追问。',
          409,
        );
      }
      checkCapacity(input.projectId, true);
      const record = register(input, previous);
      record.turn.tabId = current.turn.tabId ?? previous.turn.tabId;
      const run = newRun(record, execution?.signal);
      void prepare(record, run, input.promptText, sessionUrl, previous.settled, execution).catch(
        (error) => fail(record, run, geminiFailureReason(error)),
      );
      return record.turn;
    },
    stop(input: CloudTurnActionRequest): CloudTurn {
      const record = requireTurn(input);
      if (
        latest.get(record.sessionId) === record &&
        !['completed', 'failed'].includes(record.turn.status)
      ) {
        finish(record, 'stopped');
      }
      return record.turn;
    },
    recheck(input: CloudTurnActionRequest, execution?: GeminiTurnExecution): CloudTurn {
      execution?.signal.throwIfAborted();
      const record = requireTurn(input);
      if (
        latest.get(record.sessionId) !== record ||
        !record.checkpoint ||
        record.run ||
        !['paused', 'uncertain', 'stopped'].includes(record.turn.status)
      )
        return record.turn;
      checkCapacity(input.projectId, false);
      const driver =
        execution?.driver ?? options.createDriver(record.projectId, record.turn.turnId);
      const run = newRun(record, execution?.signal);
      record.turn.status = record.acknowledged ? 'waiting' : 'submitting';
      record.turn.message = undefined;
      void sample(record, run, driver, true).catch((error) =>
        fail(record, run, geminiFailureReason(error)),
      );
      return record.turn;
    },
  };
}
