/**
 * @file 实现面向 Agent 的共享终端受控输入驱动器。
 * @implementation 支持 DECCKM (SS3/CSI) 方向键自动切换、F1..F12 与修饰方向键、单字符与 Ctrl/Alt 组合键、key.repeat 重复限额、text 逐字符敲键（delayMs）、防逃逸 Bracketed Paste、透传等待条件与三段式敏感密码提示阻断。
 * @updated 2026-12-25T12:45:00+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import {
  isBusyInterruptAction,
  isTerminalBusyForInput,
  TERMINAL_BUSY_HINT,
  TERMINAL_LOOP_GUARD_HINT,
  type TerminalInputAction,
  type TerminalInputKey,
  type TerminalInputOptions,
  type TerminalInputResult,
  type TerminalModesSnapshot,
} from '#shared/terminal/agent.js';
import { isTerminalRunning, type TerminalInstance } from '../terminal-instance.js';
import { buildPatternsMatcher, captureTerminalSnapshot, computeScreenHash } from './observer.js';

export const MAX_TERMINAL_INPUT_ACTIONS = 20;
export const MAX_TERMINAL_INPUT_BYTES = 16 * 1024;
export const MAX_KEY_REPEAT = 50;
export const MAX_BATCH_TOTAL_KEYSTROKES = 100;
export const DEFAULT_TERMINAL_INPUT_SETTLE_MS = 500;
export const MIN_TERMINAL_WAIT_ACTION_MS = 50;
export const MAX_TERMINAL_WAIT_ACTION_MS = 5_000;
export const MAX_TEXT_CHAR_DELAY_MS = 200;
export const MAX_TEXT_TOTAL_TYPING_DELAY_MS = 10_000;

const BRACKETED_PASTE_START = '\x1b[200~';
const BRACKETED_PASTE_END = '\x1b[201~';
const BRACKETED_PASTE_MARKER_REGEX = /\x1b\[20[01]~/g;
const POST_ENTER_YIELD_MS = 30;
const INTER_KEY_YIELD_MS = 15;
const MAX_CONSECUTIVE_NO_CHANGE_REPEATS = 2;
const CTRL_KEY_REGEX = /^Ctrl\+([A-Za-z[\]\\])$/;

function isLoopGuardExemptAction(action: TerminalInputAction | undefined): boolean {
  if (action?.type === 'wait') return true;
  return (
    action?.type === 'key' &&
    (action.key === 'Ctrl+C' ||
      action.key === 'Escape' ||
      action.key === 'Ctrl+D' ||
      action.key === 'Ctrl+Z' ||
      action.key === 'Ctrl+\\') &&
    (action.repeat ?? 1) === 1
  );
}

function normalizeActionForFingerprint(action: TerminalInputAction): Record<string, unknown> {
  if (action.type === 'text') {
    const normalized: Record<string, unknown> = { type: 'text', value: action.value };
    if (action.delayMs && action.delayMs > 0) normalized.delayMs = action.delayMs;
    if (action.appendEnter) normalized.appendEnter = true;
    return normalized;
  }
  if (action.type === 'paste') {
    return { type: 'paste', value: action.value };
  }
  if (action.type === 'key') {
    const normalized: Record<string, unknown> = { type: 'key', key: action.key };
    if (action.repeat !== undefined && action.repeat !== 1) normalized.repeat = action.repeat;
    return normalized;
  }
  return { type: 'wait', ms: action.ms };
}

function computeActionsFingerprint(actions: readonly TerminalInputAction[]): string {
  return createHash('sha256')
    .update(JSON.stringify(actions.map(normalizeActionForFingerprint)))
    .digest('hex')
    .slice(0, 16);
}
const ALT_KEY_REGEX = /^Alt\+([\x20-\x7e])$/;

export function isEscapeInterruptAction(action: TerminalInputAction | undefined): boolean {
  return (
    action?.type === 'key' &&
    (action.key === 'Ctrl+C' || action.key === 'Escape') &&
    (action.repeat ?? 1) === 1
  );
}

export function encodeTerminalKey(key: TerminalInputKey, modes: TerminalModesSnapshot): string {
  const app = modes.applicationCursorKeysMode;
  switch (key) {
    case 'Enter':
      return '\r';
    case 'Tab':
      return '\t';
    case 'Shift+Tab':
      return '\x1b[Z';
    case 'Escape':
      return '\x1b';
    case 'Backspace':
      return '\x7f';
    case 'Alt+Backspace':
      return '\x1b\x7f';
    case 'Delete':
      return '\x1b[3~';
    case 'Space':
      return ' ';
    case 'Up':
      return app ? '\x1bOA' : '\x1b[A';
    case 'Down':
      return app ? '\x1bOB' : '\x1b[B';
    case 'Right':
      return app ? '\x1bOC' : '\x1b[C';
    case 'Left':
      return app ? '\x1bOD' : '\x1b[D';
    case 'Ctrl+Up':
      return '\x1b[1;5A';
    case 'Ctrl+Down':
      return '\x1b[1;5B';
    case 'Ctrl+Right':
      return '\x1b[1;5C';
    case 'Ctrl+Left':
      return '\x1b[1;5D';
    case 'Alt+Up':
      return '\x1b[1;3A';
    case 'Alt+Down':
      return '\x1b[1;3B';
    case 'Alt+Right':
      return '\x1b[1;3C';
    case 'Alt+Left':
      return '\x1b[1;3D';
    case 'Home':
      return app ? '\x1bOH' : '\x1b[H';
    case 'End':
      return app ? '\x1bOF' : '\x1b[F';
    case 'PageUp':
      return '\x1b[5~';
    case 'PageDown':
      return '\x1b[6~';
    case 'F1':
      return '\x1bOP';
    case 'F2':
      return '\x1bOQ';
    case 'F3':
      return '\x1bOR';
    case 'F4':
      return '\x1bOS';
    case 'F5':
      return '\x1b[15~';
    case 'F6':
      return '\x1b[17~';
    case 'F7':
      return '\x1b[18~';
    case 'F8':
      return '\x1b[19~';
    case 'F9':
      return '\x1b[20~';
    case 'F10':
      return '\x1b[21~';
    case 'F11':
      return '\x1b[23~';
    case 'F12':
      return '\x1b[24~';
  }

  const ctrlMatch = CTRL_KEY_REGEX.exec(key);
  if (ctrlMatch?.[1]) {
    const ch = ctrlMatch[1].toUpperCase();
    if (ch === '[') return '\x1b';
    if (ch === '\\') return '\x1c';
    if (ch === ']') return '\x1d';
    return String.fromCharCode(ch.charCodeAt(0) - 64);
  }

  const altMatch = ALT_KEY_REGEX.exec(key);
  if (altMatch?.[1]) {
    return `\x1b${altMatch[1]}`;
  }

  const points = Array.from(key);
  if (points.length === 1) {
    const code = key.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) {
      return key;
    }
  }

  throw new AppError(
    'INVALID_INPUT',
    `不支持的按键名称 ${JSON.stringify(key)}。请使用特殊键名、F1..F12、Ctrl/Alt+方向键、Ctrl+A..Z、Alt+<字符> 或单个可打印字符。`,
    400,
  );
}

export function encodePastePayload(value: string, modes: TerminalModesSnapshot): string {
  const sanitized = value.replace(BRACKETED_PASTE_MARKER_REGEX, '');
  return modes.bracketedPasteMode
    ? `${BRACKETED_PASTE_START}${sanitized}${BRACKETED_PASTE_END}`
    : sanitized;
}

export function validateTerminalInputActions(actions: readonly TerminalInputAction[]): void {
  if (actions.length < 1 || actions.length > MAX_TERMINAL_INPUT_ACTIONS) {
    throw new AppError(
      'INVALID_INPUT',
      `终端输入动作步数必须在 1..${MAX_TERMINAL_INPUT_ACTIONS} 之间。`,
      400,
    );
  }
  const probeModes: TerminalModesSnapshot = {
    bracketedPasteMode: false,
    applicationCursorKeysMode: false,
  };
  let totalBytes = 0;
  let totalKeystrokes = 0;
  for (const action of actions) {
    if (action.type === 'text' || action.type === 'paste') {
      totalBytes += Buffer.byteLength(action.value, 'utf8');
      if (totalBytes > MAX_TERMINAL_INPUT_BYTES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批终端输入文本总字节数不能超过 ${MAX_TERMINAL_INPUT_BYTES} 字节。`,
          400,
        );
      }
      if (action.type === 'text' && action.delayMs !== undefined) {
        if (
          !Number.isInteger(action.delayMs) ||
          action.delayMs < 0 ||
          action.delayMs > MAX_TEXT_CHAR_DELAY_MS
        ) {
          throw new AppError(
            'INVALID_INPUT',
            `text.delayMs 必须在 0..${MAX_TEXT_CHAR_DELAY_MS}ms 之间。`,
            400,
          );
        }
        const charCount = Array.from(action.value).length;
        if (action.delayMs > 0 && charCount * action.delayMs > MAX_TEXT_TOTAL_TYPING_DELAY_MS) {
          throw new AppError(
            'INVALID_INPUT',
            `逐字符输入总延迟不能超过 ${MAX_TEXT_TOTAL_TYPING_DELAY_MS}ms。`,
            400,
          );
        }
      }
    } else if (action.type === 'key') {
      encodeTerminalKey(action.key, probeModes);
      const repeat = action.repeat ?? 1;
      if (!Number.isInteger(repeat) || repeat < 1 || repeat > MAX_KEY_REPEAT) {
        throw new AppError('INVALID_INPUT', `key.repeat 必须在 1..${MAX_KEY_REPEAT} 之间。`, 400);
      }
      totalKeystrokes += repeat;
      if (totalKeystrokes > MAX_BATCH_TOTAL_KEYSTROKES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批累计按键次数不能超过 ${MAX_BATCH_TOTAL_KEYSTROKES} 次。`,
          400,
        );
      }
    } else if (action.type === 'wait') {
      if (
        !Number.isInteger(action.ms) ||
        action.ms < MIN_TERMINAL_WAIT_ACTION_MS ||
        action.ms > MAX_TERMINAL_WAIT_ACTION_MS
      ) {
        throw new AppError(
          'INVALID_INPUT',
          `wait 动作时长必须在 ${MIN_TERMINAL_WAIT_ACTION_MS}..${MAX_TERMINAL_WAIT_ACTION_MS}ms 之间。`,
          400,
        );
      }
    }
  }
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function writeToProcess(
  entry: TerminalInstance,
  payload: string,
  options: TerminalInputOptions,
  executedActions: number,
): Promise<TerminalInputResult | null> {
  if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) {
    const snap = await captureTerminalSnapshot(entry, {
      view: options.view,
      maxLines: options.maxLines,
      settleMs: 0,
      signal: options.signal,
    });
    return {
      ...snap,
      reason: 'exited',
      executedActions,
      blockedByPasswordPrompt: false,
    };
  }
  try {
    entry.process.write(payload);
    return null;
  } catch {
    if (!isTerminalRunning(entry.record, entry.observedExit)) {
      const snap = await captureTerminalSnapshot(entry, {
        view: options.view,
        maxLines: options.maxLines,
        settleMs: 0,
        signal: options.signal,
      });
      return {
        ...snap,
        reason: 'exited',
        executedActions,
        blockedByPasswordPrompt: false,
      };
    }
    throw new AppError('TERMINAL_NOT_RUNNING', '终端写入失败或进程已关闭。', 409);
  }
}

async function writeTrailingEnterIfNeeded(
  entry: TerminalInstance,
  options: TerminalInputOptions,
  executedActions: number,
  hasMoreActions: boolean,
): Promise<TerminalInputResult | null> {
  options.signal?.throwIfAborted();
  const exitedAfterEnter = await writeToProcess(entry, '\r', options, executedActions);
  if (exitedAfterEnter) return exitedAfterEnter;
  if (hasMoreActions) {
    await abortableDelay(POST_ENTER_YIELD_MS, options.signal);
  }
  return null;
}

export async function sendTerminalInput(
  entry: TerminalInstance,
  options: TerminalInputOptions,
): Promise<TerminalInputResult> {
  validateTerminalInputActions(options.actions);
  buildPatternsMatcher(options.pattern, options.patterns, options.isRegex);
  const signal = options.signal;
  signal?.throwIfAborted();

  if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) {
    throw new AppError('TERMINAL_NOT_RUNNING', '终端未处于运行状态，无法写入输入。', 409);
  }

  if (!options.allowWhileBusy && !options.actions.every(isBusyInterruptAction)) {
    const busyState = await entry.enqueue(() => {
      const osc = entry.screen?.oscState();
      return {
        commandPhase: osc?.phase ?? ('unknown' as const),
        bufferType: entry.screen?.bufferType() ?? ('normal' as const),
        awaitingPasswordPrompt: entry.screen?.isAwaitingPasswordPrompt() ?? false,
        awaitingInputPrompt: entry.screen?.isAwaitingInputPrompt() ?? false,
      };
    });
    if (isTerminalBusyForInput(busyState)) {
      const snap = await captureTerminalSnapshot(entry, {
        view: options.view,
        maxLines: options.maxLines,
        settleMs: 0,
        signal,
      });
      return {
        ...snap,
        reason: 'busy',
        executedActions: 0,
        blockedByPasswordPrompt: false,
        blockedByBusyCommand: true,
        busyHint: TERMINAL_BUSY_HINT,
      };
    }
  }

  const isWaitOnly = options.actions.every((action) => action.type === 'wait');
  const isLoopGuardExempt = options.actions.every(isLoopGuardExemptAction);
  const actionsFingerprint = isLoopGuardExempt ? null : computeActionsFingerprint(options.actions);
  const beforeScreenHash = isLoopGuardExempt
    ? null
    : await entry.enqueue(() => {
        if (!entry.screen) return '';
        const snapData = entry.screen.readSnapshot({
          view: options.view,
          maxLines: options.maxLines,
        });
        return computeScreenHash(redactSecrets(snapData.text, 'diagnostic'));
      });

  if (
    actionsFingerprint !== null &&
    beforeScreenHash !== null &&
    entry.loopGuard &&
    entry.loopGuard.actionsFingerprint === actionsFingerprint &&
    entry.loopGuard.screenHash === beforeScreenHash &&
    entry.loopGuard.consecutiveNoChangeCount >= MAX_CONSECUTIVE_NO_CHANGE_REPEATS
  ) {
    const snap = await captureTerminalSnapshot(entry, {
      view: options.view,
      maxLines: options.maxLines,
      settleMs: 0,
      signal,
    });
    return {
      ...snap,
      reason: 'stalled_loop',
      executedActions: 0,
      blockedByPasswordPrompt: false,
      blockedByLoopGuard: true,
      loopHint: TERMINAL_LOOP_GUARD_HINT,
    };
  }

  let executedActions = 0;

  for (let i = 0; i < options.actions.length; i++) {
    const action = options.actions[i];
    if (!action) continue;
    signal?.throwIfAborted();

    if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) {
      const snap = await captureTerminalSnapshot(entry, {
        view: options.view,
        maxLines: options.maxLines,
        settleMs: 0,
        signal,
      });
      return {
        ...snap,
        reason: 'exited',
        executedActions,
        blockedByPasswordPrompt: false,
      };
    }

    const awaitingPassword = await entry.enqueue(
      () => entry.screen?.isAwaitingPasswordPrompt() ?? false,
    );
    if (awaitingPassword && !isEscapeInterruptAction(action)) {
      const snap = await captureTerminalSnapshot(entry, {
        view: options.view,
        maxLines: options.maxLines,
        settleMs: 0,
        signal,
      });
      return {
        ...snap,
        reason: 'awaiting_password',
        executedActions,
        blockedByPasswordPrompt: true,
      };
    }

    if (action.type === 'wait') {
      await abortableDelay(action.ms, signal);
      executedActions++;
      continue;
    }

    if (action.type === 'text' && action.delayMs && action.delayMs > 0) {
      const points = Array.from(action.value);
      for (let c = 0; c < points.length; c++) {
        signal?.throwIfAborted();
        const ch = points[c];
        if (!ch) continue;
        const exitedResult = await writeToProcess(entry, ch, options, executedActions);
        if (exitedResult) return exitedResult;
        if (c + 1 < points.length) {
          await abortableDelay(action.delayMs, signal);
        }
      }
      if (action.appendEnter) {
        const exitedAfterEnter = await writeTrailingEnterIfNeeded(
          entry,
          options,
          executedActions,
          i + 1 < options.actions.length,
        );
        if (exitedAfterEnter) return exitedAfterEnter;
      }
      executedActions++;
      continue;
    }

    const modes = await entry.enqueue(
      () =>
        entry.screen?.readModes() ?? {
          bracketedPasteMode: false,
          applicationCursorKeysMode: false,
        },
    );

    if (action.type === 'key') {
      const payload = encodeTerminalKey(action.key, modes);
      const repeat = action.repeat ?? 1;
      const yieldMs = action.key === 'Enter' ? POST_ENTER_YIELD_MS : INTER_KEY_YIELD_MS;
      for (let r = 0; r < repeat; r++) {
        signal?.throwIfAborted();
        const exitedResult = await writeToProcess(entry, payload, options, executedActions);
        if (exitedResult) return exitedResult;
        if (r + 1 < repeat) {
          await abortableDelay(yieldMs, signal);
        }
      }
      executedActions++;
      if (i + 1 < options.actions.length) {
        await abortableDelay(yieldMs, signal);
      }
      continue;
    }

    const payload = action.type === 'text' ? action.value : encodePastePayload(action.value, modes);

    const exitedResult = await writeToProcess(entry, payload, options, executedActions);
    if (exitedResult) return exitedResult;
    if (action.type === 'text' && action.appendEnter) {
      const exitedAfterEnter = await writeTrailingEnterIfNeeded(
        entry,
        options,
        executedActions,
        i + 1 < options.actions.length,
      );
      if (exitedAfterEnter) return exitedAfterEnter;
    }
    executedActions++;
  }

  const hasExplicitWait = Boolean(
    options.waitForIdle ||
    options.pattern ||
    (options.patterns && options.patterns.length > 0) ||
    options.maxSilenceMs !== undefined,
  );
  const snap = await captureTerminalSnapshot(entry, {
    view: options.view,
    maxLines: options.maxLines,
    settleMs:
      options.settleMs !== undefined
        ? options.settleMs
        : hasExplicitWait
          ? undefined
          : DEFAULT_TERMINAL_INPUT_SETTLE_MS,
    waitForIdle: options.waitForIdle,
    expectCommandTransition: options.waitForIdle === true,
    pattern: options.pattern,
    patterns: options.patterns,
    isRegex: options.isRegex,
    maxSilenceMs: options.maxSilenceMs,
    timeoutMs: options.timeoutMs,
    signal,
  });

  if (actionsFingerprint !== null && beforeScreenHash !== null) {
    if (snap.screenHash === beforeScreenHash) {
      const prev = entry.loopGuard;
      const nextCount =
        prev &&
        prev.actionsFingerprint === actionsFingerprint &&
        prev.screenHash === beforeScreenHash
          ? prev.consecutiveNoChangeCount + 1
          : 1;
      entry.loopGuard = {
        actionsFingerprint,
        screenHash: snap.screenHash,
        consecutiveNoChangeCount: nextCount,
      };
    } else {
      entry.loopGuard = null;
    }
  } else if (!isWaitOnly) {
    entry.loopGuard = null;
  }

  return {
    ...snap,
    executedActions,
    blockedByPasswordPrompt: false,
  };
}
