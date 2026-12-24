/**
 * @file 提供面向 Agent 的终端列表投影与统一快照/等待编排原语。
 * @implementation 支持立即读屏、折叠前 pattern 匹配、alternate 强制降级的 waitForIdle、入场即计时的 settleMs 定时器边界视口指纹去抖，以及密码提示与退出提前收敛。
 * @updated 2026-12-24T21:55:00+08:00
 */
import { AppError } from '#shared/errors.js';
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
const MAX_TIMEOUT_MS = 30_000;
const DEFAULT_FALLBACK_SETTLE_MS = 800;
const MIN_SETTLE_MS = 100;
const MAX_SETTLE_MS = 5_000;
const OSC_PASSWORD_CHECK_DELAY_MS = 150;

function buildMatcher(
  pattern: string | undefined,
  isRegex: boolean | undefined,
): ((text: string) => boolean) | undefined {
  if (!pattern) return undefined;
  if (!isRegex) return (text) => text.includes(pattern);
  try {
    const regex = new RegExp(pattern, 'u');
    return (text) => regex.test(text);
  } catch {
    throw new AppError('INVALID_INPUT', '终端等待模式不是有效的正则表达式。', 400);
  }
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
    },
    awaitingPasswordPrompt: false,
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
): TerminalSnapshotResult {
  const record = entry.snapshotRecord();
  return {
    terminalId: record.terminalId,
    shellName: record.shellName,
    ...(record.title ? { title: record.title } : {}),
    state: record.state,
    reason,
    matched,
    bufferType: data.bufferType,
    cols: data.cols,
    rows: data.rows,
    cursor: data.cursor,
    liveCwd: data.osc.liveCwd,
    remoteHost: data.osc.remoteHost,
    commandPhase: data.osc.phase,
    lastExitCode: data.osc.lastExitCode,
    exitCode: record.exitCode,
    awaitingPasswordPrompt: data.awaitingPasswordPrompt,
    totalLines: data.totalLines,
    returnedLines: data.returnedLines,
    collapsedBlankLines: data.collapsedBlankLines,
    truncated: data.truncated,
    text: data.text,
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
    };
    items.push({
      terminalId: record.terminalId,
      shellName: record.shellName,
      ...(record.title ? { title: record.title } : {}),
      state: record.state,
      cols: record.cols,
      rows: record.rows,
      initialCwd: record.initialCwd,
      liveCwd: osc.liveCwd,
      remoteHost: osc.remoteHost,
      bufferType: entry.screen?.bufferType() ?? 'normal',
      commandPhase: osc.phase,
      lastExitCode: osc.lastExitCode,
      exitCode: record.exitCode,
      awaitingPasswordPrompt: entry.screen?.isAwaitingPasswordPrompt() ?? false,
      createdAt: record.createdAt,
    });
  }
  return items;
}

export async function captureTerminalSnapshot(
  entry: TerminalInstance,
  options: TerminalSnapshotOptions = {},
): Promise<TerminalSnapshotResult> {
  const signal = options.signal;
  signal?.throwIfAborted();

  const matcher = buildMatcher(options.pattern, options.isRegex);
  const readOptions: TerminalReadScreenOptions = {
    view: options.view,
    maxLines: options.maxLines,
  };
  const requestedSettleMs = options.settleMs ?? 0;
  const waitForIdle = options.waitForIdle === true;

  const initial = await readOrderedScreenData(entry, readOptions);

  if (matcher?.(initial.rawText)) {
    return toSnapshotResult(entry, initial, 'matched', true);
  }
  if (!matcher && !waitForIdle && requestedSettleMs <= 0) {
    return toSnapshotResult(entry, initial, 'immediate', false);
  }
  if (initial.awaitingPasswordPrompt) {
    return toSnapshotResult(entry, initial, 'awaiting_password', false);
  }
  if (isTerminalStopped(entry)) {
    return toSnapshotResult(entry, initial, 'exited', false);
  }

  const useOscIdle =
    waitForIdle && initial.bufferType === 'normal' && initial.osc.integrationActive;
  if (useOscIdle && initial.osc.phase === 'prompt') {
    return toSnapshotResult(entry, initial, 'idle', false);
  }

  let useQuietSettle = !matcher && (!useOscIdle || requestedSettleMs > 0);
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
    let passwordCheckTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};

    const cleanup = () => {
      if (quietTimer) clearTimeout(quietTimer);
      if (passwordCheckTimer) clearTimeout(passwordCheckTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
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

    const finish = (reason: TerminalSnapshotReason, matched: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      void readOrderedScreenData(entry, readOptions).then(
        (data) => resolve(toSnapshotResult(entry, data, reason, matched)),
        reject,
      );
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

    if (useQuietSettle) {
      scheduleQuietCheck();
    }

    unsubscribe = entry.subscribeObserver((event) => {
      if (settled) return;
      if (event.type === 'exit') {
        if (matcher) {
          const data = entry.screen?.readSnapshot(readOptions);
          if (data && matcher(data.rawText)) {
            finish('matched', true);
            return;
          }
        }
        finish('exited', false);
        return;
      }

      // Hot path O(1): mark dirty without reading screen on every chunk.
      dirty = true;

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
            scheduleQuietCheck();
          }
          return;
        }
        if (entry.screen.oscState().phase === 'prompt') {
          finish('idle', false);
          return;
        }
        if (!useQuietSettle && !matcher) {
          scheduleOscPasswordCheck();
        }
      }

      if (matcher && entry.screen) {
        const data = entry.screen.readSnapshot(readOptions);
        if (matcher(data.rawText)) {
          finish('matched', true);
        } else if (data.awaitingPasswordPrompt) {
          finish('awaiting_password', false);
        }
      }
    });
  });
}
