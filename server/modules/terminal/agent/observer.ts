/**
 * @file 提供面向 Agent 的终端列表投影与统一快照/等待编排原语。
 * @implementation 按会话生成含宿主私有附着凭据的列表，在脱敏后匹配等待条件，保留 OSC 空闲、静默、交互提示、退出与增量快照。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { terminalAttachment } from '#shared/terminal/agent.js';
import type {
  AgentTerminalListItem,
  TerminalSnapshotOptions,
  TerminalSnapshotReason,
  TerminalSnapshotResult,
} from '#shared/terminal/agent.js';
import type { TerminalReadScreenOptions, TerminalScreenSnapshotData } from '../screen.js';
import {
  isTerminalClosedOrClosing,
  isTerminalRetained,
  type TerminalInstance,
} from '../terminal-instance.js';

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 300_000;
const DEFAULT_FALLBACK_SETTLE_MS = 800;
const MIN_SETTLE_MS = 100;
const MAX_SETTLE_MS = 5_000;
const MIN_MAX_SILENCE_MS = 100;
const MAX_MAX_SILENCE_MS = 120_000;
const MAX_PATTERNS = 8;
const MAX_PATTERN_LENGTH = 200;
const OSC_PASSWORD_CHECK_DELAY_MS = 150;
const INTERACTIVE_PROMPT_SETTLE_MS = 350;
const TRANSITION_GRACE_MS = 500;

export function computeScreenHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

export function buildPatternsMatcher(
  pattern: string | undefined,
  patterns: readonly string[] | undefined,
  isRegex: boolean | undefined,
): ((text: string) => string | undefined) | undefined {
  const combined: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (raw: string | undefined) => {
    if (raw === undefined) return;
    if (raw.length < 1 || raw.length > MAX_PATTERN_LENGTH) {
      throw new AppError(
        'INVALID_INPUT',
        `终端等待模式长度必须在 1..${MAX_PATTERN_LENGTH} 字符之间。`,
        400,
      );
    }
    if (!seen.has(raw)) {
      seen.add(raw);
      combined.push(raw);
    }
  };

  pushUnique(pattern);
  if (patterns) {
    for (const item of patterns) pushUnique(item);
  }
  if (combined.length === 0) return undefined;
  if (combined.length > MAX_PATTERNS) {
    throw new AppError('INVALID_INPUT', `终端等待模式最多支持 ${MAX_PATTERNS} 条。`, 400);
  }

  if (!isRegex) {
    return (text) => combined.find((item) => text.includes(item));
  }

  const compiled: Array<{ readonly raw: string; readonly regex: RegExp }> = [];
  for (const item of combined) {
    try {
      compiled.push({ raw: item, regex: new RegExp(item, 'u') });
    } catch {
      throw new AppError('INVALID_INPUT', '终端等待模式不是有效的正则表达式。', 400);
    }
  }
  return (text) => compiled.find((entry) => entry.regex.test(text))?.raw;
}

function emptyScreenData(entry: TerminalInstance): TerminalScreenSnapshotData {
  return {
    bufferType: 'normal',
    cols: entry.record.cols,
    rows: entry.record.rows,
    cursor: { row: 1, col: 1 },
    osc: {
      integrationActive: false,
      phase: 'unknown',
      lastExitCode: null,
      liveCwd: null,
      remoteHost: null,
      commandStartedAtMs: null,
    },
    awaitingPasswordPrompt: false,
    awaitingInputPrompt: false,
    totalLines: 0,
    returnedLines: 0,
    collapsedBlankLines: 0,
    truncated: false,
    rawText: '',
    text: '',
  };
}

function toSnapshotResult(
  entry: TerminalInstance,
  data: TerminalScreenSnapshotData,
  reason: TerminalSnapshotReason,
  matched: boolean,
  matchedPattern?: string,
  sinceHash?: string,
): TerminalSnapshotResult {
  const record = entry.snapshotRecord();
  const screenHash = computeScreenHash(redactSecrets(data.text, 'diagnostic'));
  const unchanged = Boolean(sinceHash && sinceHash === screenHash);
  const now = Date.now();
  const commandElapsedMs =
    data.osc.phase === 'executing' && data.osc.commandStartedAtMs !== null
      ? Math.max(0, now - data.osc.commandStartedAtMs)
      : undefined;
  const sinceLastOutputMs =
    entry.lastOutputAtMs !== null ? Math.max(0, now - entry.lastOutputAtMs) : undefined;

  return {
    terminalId: record.terminalId,
    shellName: redactSecrets(record.shellName, 'diagnostic'),
    ...(record.title ? { title: redactSecrets(record.title, 'diagnostic') } : {}),
    state: record.state,
    reason,
    matched,
    ...(matchedPattern !== undefined ? { matchedPattern } : {}),
    screenHash,
    ...(unchanged ? { unchanged: true } : {}),
    bufferType: data.bufferType,
    cols: data.cols,
    rows: data.rows,
    cursor: data.cursor,
    liveCwd: data.osc.liveCwd && redactSecrets(data.osc.liveCwd, 'diagnostic'),
    remoteHost: data.osc.remoteHost && redactSecrets(data.osc.remoteHost, 'diagnostic'),
    commandPhase: data.osc.phase,
    ...(commandElapsedMs !== undefined ? { commandElapsedMs } : {}),
    ...(sinceLastOutputMs !== undefined ? { sinceLastOutputMs } : {}),
    lastExitCode: data.osc.lastExitCode,
    exitCode: record.exitCode,
    awaitingPasswordPrompt: data.awaitingPasswordPrompt,
    ...(data.awaitingInputPrompt ? { awaitingInputPrompt: true } : {}),
    totalLines: data.totalLines,
    returnedLines: unchanged ? 0 : data.returnedLines,
    collapsedBlankLines: data.collapsedBlankLines,
    truncated: data.truncated,
    text: unchanged ? '' : data.text,
  };
}

function isTerminalStopped(entry: TerminalInstance): boolean {
  return (
    entry.observedExit ||
    entry.record.state === 'exited' ||
    isTerminalClosedOrClosing(entry.record.state)
  );
}

async function readOrderedScreenData(
  entry: TerminalInstance,
  options: TerminalReadScreenOptions,
): Promise<TerminalScreenSnapshotData> {
  return entry.enqueue(() =>
    entry.screen ? entry.screen.readSnapshot(options) : emptyScreenData(entry),
  );
}

export function listAgentTerminals(
  entries: Iterable<TerminalInstance>,
  sessionId: string,
): AgentTerminalListItem[] {
  const items: AgentTerminalListItem[] = [];
  for (const entry of entries) {
    if (entry.record.sessionId !== sessionId || !isTerminalRetained(entry.record.state)) continue;
    const record = entry.snapshotRecord();
    const osc = entry.screen?.oscState() ?? {
      integrationActive: false,
      phase: 'unknown' as const,
      lastExitCode: null,
      liveCwd: null,
      remoteHost: null,
      commandStartedAtMs: null,
    };
    const attachment = entry.attachment;
    const inputSeq = attachment?.inputSeq ?? 0;
    items.push({
      [terminalAttachment]: {
        sessionId,
        projectId: record.projectId,
        worktreeId: record.workspaceId,
        attachmentId: attachment?.ready && !attachment.closed ? attachment.id : null,
        inputSeq,
        isCurrent: () =>
          entry.attachment === attachment &&
          !!attachment?.ready &&
          !attachment.closed &&
          attachment.inputSeq === inputSeq &&
          !isTerminalClosedOrClosing(entry.record.state),
      },
      terminalId: record.terminalId,
      shellName: redactSecrets(record.shellName, 'diagnostic'),
      ...(record.title ? { title: redactSecrets(record.title, 'diagnostic') } : {}),
      state: record.state,
      cols: record.cols,
      rows: record.rows,
      initialCwd: redactSecrets(record.initialCwd, 'diagnostic'),
      liveCwd: osc.liveCwd && redactSecrets(osc.liveCwd, 'diagnostic'),
      remoteHost: osc.remoteHost && redactSecrets(osc.remoteHost, 'diagnostic'),
      bufferType: entry.screen?.bufferType() ?? 'normal',
      commandPhase: osc.phase,
      lastExitCode: osc.lastExitCode,
      exitCode: record.exitCode,
      awaitingPasswordPrompt: entry.screen?.isAwaitingPasswordPrompt() ?? false,
      ...(entry.screen?.isAwaitingInputPrompt() ? { awaitingInputPrompt: true } : {}),
      createdAt: record.createdAt,
    });
  }
  return items;
}

export interface InternalCaptureOptions extends TerminalSnapshotOptions {
  readonly expectCommandTransition?: boolean;
}

export async function captureTerminalSnapshot(
  entry: TerminalInstance,
  options: InternalCaptureOptions = {},
): Promise<TerminalSnapshotResult> {
  const signal = options.signal;
  signal?.throwIfAborted();

  const match = buildPatternsMatcher(options.pattern, options.patterns, options.isRegex);
  // Even a boolean match against unredacted data would let a caller probe a secret.
  const matcher = match && ((text: string) => match(redactSecrets(text, 'diagnostic')));
  const sinceHash = options.sinceHash;
  const readOptions: TerminalReadScreenOptions = {
    view: options.view,
    maxLines: options.maxLines,
  };
  const requestedSettleMs = options.settleMs ?? 0;
  const waitForIdle = options.waitForIdle === true;
  const effectiveMaxSilenceMs =
    options.maxSilenceMs !== undefined
      ? Math.max(MIN_MAX_SILENCE_MS, Math.min(MAX_MAX_SILENCE_MS, options.maxSilenceMs))
      : undefined;

  const initial = await readOrderedScreenData(entry, readOptions);
  signal?.throwIfAborted();

  const initialHash = sinceHash
    ? computeScreenHash(redactSecrets(initial.text, 'diagnostic'))
    : undefined;
  const skipStaleInitialMatch = Boolean(sinceHash && initialHash === sinceHash);
  const initialMatch = skipStaleInitialMatch ? undefined : matcher?.(initial.rawText);
  if (initialMatch !== undefined) {
    return toSnapshotResult(entry, initial, 'matched', true, initialMatch, sinceHash);
  }
  if (!matcher && !waitForIdle && requestedSettleMs <= 0 && effectiveMaxSilenceMs === undefined) {
    return toSnapshotResult(entry, initial, 'immediate', false, undefined, sinceHash);
  }
  if (initial.awaitingPasswordPrompt) {
    return toSnapshotResult(entry, initial, 'awaiting_password', false, undefined, sinceHash);
  }
  if (isTerminalStopped(entry)) {
    return toSnapshotResult(entry, initial, 'exited', false, undefined, sinceHash);
  }

  const useOscIdle =
    waitForIdle && initial.bufferType === 'normal' && initial.osc.integrationActive;
  const awaitTransitionFromPrompt =
    useOscIdle && initial.osc.phase === 'prompt' && options.expectCommandTransition === true;
  if (useOscIdle && initial.osc.phase === 'prompt' && !awaitTransitionFromPrompt) {
    return toSnapshotResult(entry, initial, 'idle', false, undefined, sinceHash);
  }

  let useQuietSettle =
    !matcher && (!useOscIdle || requestedSettleMs > 0) && (waitForIdle || requestedSettleMs > 0);
  const resolveSettleMs = () =>
    Math.max(
      MIN_SETTLE_MS,
      Math.min(
        MAX_SETTLE_MS,
        requestedSettleMs > 0 ? requestedSettleMs : DEFAULT_FALLBACK_SETTLE_MS,
      ),
    );
  let effectiveSettleMs = useQuietSettle ? resolveSettleMs() : 0;
  const timeoutMs = Math.max(
    MIN_TIMEOUT_MS,
    Math.min(MAX_TIMEOUT_MS, options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  );

  return new Promise<TerminalSnapshotResult>((resolve, reject) => {
    let settled = false;
    let dirty = false;
    let baselineFingerprint = entry.screen?.viewportFingerprint() ?? '';
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let sawExecuting = !awaitTransitionFromPrompt;
    let passwordCheckTimer: ReturnType<typeof setTimeout> | undefined;
    let inputPromptTimer: ReturnType<typeof setTimeout> | undefined;
    let transitionGraceTimer: ReturnType<typeof setTimeout> | undefined;
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};

    const cleanup = () => {
      if (quietTimer) clearTimeout(quietTimer);
      if (passwordCheckTimer) clearTimeout(passwordCheckTimer);
      if (inputPromptTimer) clearTimeout(inputPromptTimer);
      if (transitionGraceTimer) clearTimeout(transitionGraceTimer);
      if (silenceTimer) clearTimeout(silenceTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (reason: TerminalSnapshotReason, matched: boolean, matchedPattern?: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted) {
        reject(signal.reason ?? new Error('Aborted'));
        return;
      }
      void readOrderedScreenData(entry, readOptions).then((data) => {
        if (signal?.aborted) {
          reject(signal.reason ?? new Error('Aborted'));
          return;
        }
        resolve(toSnapshotResult(entry, data, reason, matched, matchedPattern, sinceHash));
      }, reject);
    };

    const scheduleOscPasswordCheck = () => {
      if (settled || useQuietSettle || matcher) return;
      if (passwordCheckTimer) clearTimeout(passwordCheckTimer);
      passwordCheckTimer = setTimeout(() => {
        passwordCheckTimer = undefined;
        if (settled) return;
        if (entry.screen?.isAwaitingPasswordPrompt()) {
          finish('awaiting_password', false);
        }
      }, OSC_PASSWORD_CHECK_DELAY_MS);
      passwordCheckTimer.unref?.();
    };

    const scheduleInputPromptCheck = () => {
      if (settled || useQuietSettle) return;
      if (inputPromptTimer) clearTimeout(inputPromptTimer);
      inputPromptTimer = setTimeout(() => {
        inputPromptTimer = undefined;
        if (settled) return;
        if (entry.screen?.isAwaitingPasswordPrompt()) {
          finish('awaiting_password', false);
          return;
        }
        if (entry.screen?.isAwaitingInputPrompt()) {
          finish('awaiting_input', false);
        }
      }, INTERACTIVE_PROMPT_SETTLE_MS);
      inputPromptTimer.unref?.();
    };

    const resetSilenceTimer = () => {
      if (effectiveMaxSilenceMs === undefined || settled) return;
      if (silenceTimer) clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => {
        silenceTimer = undefined;
        if (settled) return;
        if (entry.screen?.isAwaitingPasswordPrompt()) {
          finish('awaiting_password', false);
          return;
        }
        if (entry.screen?.isAwaitingInputPrompt()) {
          finish('awaiting_input', false);
          return;
        }
        finish('stalled', false);
      }, effectiveMaxSilenceMs);
      silenceTimer.unref?.();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(signal?.reason ?? new Error('Aborted'));
    };

    const scheduleQuietCheck = () => {
      if (!useQuietSettle || settled) return;
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        if (settled) return;
        const screen = entry.screen;
        if (screen?.isAwaitingPasswordPrompt()) {
          finish('awaiting_password', false);
          return;
        }
        if (screen?.isAwaitingInputPrompt()) {
          finish('awaiting_input', false);
          return;
        }
        if (!dirty) {
          finish('quiet', false);
          return;
        }
        dirty = false;
        const currentFingerprint = screen?.viewportFingerprint() ?? '';
        if (currentFingerprint === baselineFingerprint) {
          finish('quiet', false);
          return;
        }
        baselineFingerprint = currentFingerprint;
        scheduleQuietCheck();
      }, effectiveSettleMs);
      quietTimer.unref?.();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    timeoutTimer = setTimeout(() => finish('timeout', false), timeoutMs);
    timeoutTimer.unref?.();

    if (awaitTransitionFromPrompt) {
      transitionGraceTimer = setTimeout(() => {
        transitionGraceTimer = undefined;
        if (settled || sawExecuting) return;
        if (entry.screen?.oscState().phase === 'prompt') {
          finish('idle', false);
        }
      }, TRANSITION_GRACE_MS);
      transitionGraceTimer.unref?.();
    }

    if (useQuietSettle) {
      scheduleQuietCheck();
    } else if (initial.awaitingInputPrompt) {
      scheduleInputPromptCheck();
    }
    resetSilenceTimer();

    unsubscribe = entry.subscribeObserver((event) => {
      if (settled) return;
      if (event.type === 'exit') {
        if (matcher) {
          const data = entry.screen?.readSnapshot(readOptions);
          const matchedPat = data ? matcher(data.rawText) : undefined;
          if (matchedPat !== undefined) {
            finish('matched', true, matchedPat);
            return;
          }
        }
        finish('exited', false);
        return;
      }

      // Hot path O(1): mark dirty and reset silence timer without reading screen on every chunk.
      dirty = true;
      resetSilenceTimer();

      if (matcher && entry.screen) {
        const data = entry.screen.readSnapshot(readOptions);
        const matchedPat = matcher(data.rawText);
        if (matchedPat !== undefined) {
          finish('matched', true, matchedPat);
          return;
        } else if (data.awaitingPasswordPrompt) {
          finish('awaiting_password', false);
          return;
        } else if (data.awaitingInputPrompt) {
          scheduleInputPromptCheck();
        } else if (inputPromptTimer) {
          clearTimeout(inputPromptTimer);
          inputPromptTimer = undefined;
        }
      }

      if (useOscIdle && entry.screen) {
        if (entry.screen.bufferType() === 'alternate') {
          // Entered TUI mid-wait; switch to viewport-fingerprint quiet settle debounce.
          if (!useQuietSettle && !matcher) {
            useQuietSettle = true;
            effectiveSettleMs = resolveSettleMs();
            baselineFingerprint = entry.screen.viewportFingerprint();
            dirty = false;
            if (passwordCheckTimer) {
              clearTimeout(passwordCheckTimer);
              passwordCheckTimer = undefined;
            }
            if (inputPromptTimer) {
              clearTimeout(inputPromptTimer);
              inputPromptTimer = undefined;
            }
            if (transitionGraceTimer) {
              clearTimeout(transitionGraceTimer);
              transitionGraceTimer = undefined;
            }
            scheduleQuietCheck();
          }
          return;
        }
        const phase = entry.screen.oscState().phase;
        if (phase === 'executing') {
          sawExecuting = true;
          if (transitionGraceTimer) {
            clearTimeout(transitionGraceTimer);
            transitionGraceTimer = undefined;
          }
        }
        if (phase === 'prompt' && sawExecuting) {
          finish('idle', false);
          return;
        }
      }

      if (!useQuietSettle && !matcher && entry.screen) {
        scheduleOscPasswordCheck();
        scheduleInputPromptCheck();
      }
    });
  });
}
