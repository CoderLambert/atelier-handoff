/**
 * @file 实现面向 Agent 的共享终端受控输入驱动器。
 * @implementation 支持 DECCKM (SS3/CSI) 方向键自动切换、单字符与 Ctrl/Alt 组合键、text 逐字符敲键（delayMs）、防逃逸 Bracketed Paste、16KB/20 步限额校验与三段式敏感密码提示阻断。
 * @updated 2026-12-24T23:35:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  TerminalInputAction,
  TerminalInputKey,
  TerminalInputOptions,
  TerminalInputResult,
  TerminalModesSnapshot,
} from '#shared/terminal/agent.js';
import { isTerminalRunning, type TerminalInstance } from '../terminal-instance.js';
import { captureTerminalSnapshot } from './observer.js';

export const MAX_TERMINAL_INPUT_ACTIONS = 20;
export const MAX_TERMINAL_INPUT_BYTES = 16 * 1024;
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
const CTRL_KEY_REGEX = /^Ctrl\+([A-Za-z[\]])$/;
const ALT_KEY_REGEX = /^Alt\+([\x20-\x7e])$/;

export function isEscapeInterruptAction(action: TerminalInputAction | undefined): boolean {
  return action?.type === 'key' && (action.key === 'Ctrl+C' || action.key === 'Escape');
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
    case 'Home':
      return app ? '\x1bOH' : '\x1b[H';
    case 'End':
      return app ? '\x1bOF' : '\x1b[F';
    case 'PageUp':
      return '\x1b[5~';
    case 'PageDown':
      return '\x1b[6~';
  }

  const ctrlMatch = CTRL_KEY_REGEX.exec(key);
  if (ctrlMatch?.[1]) {
    const ch = ctrlMatch[1].toUpperCase();
    if (ch === '[') return '\x1b';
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
    `不支持的按键名称 ${JSON.stringify(key)}。请使用特殊键名、Ctrl+A..Z、Alt+<字符> 或单个可打印字符。`,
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

export async function sendTerminalInput(
  entry: TerminalInstance,
  options: TerminalInputOptions,
): Promise<TerminalInputResult> {
  validateTerminalInputActions(options.actions);
  const signal = options.signal;
  signal?.throwIfAborted();

  if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) {
    throw new AppError('TERMINAL_NOT_RUNNING', '终端未处于运行状态，无法写入输入。', 409);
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
    const payload =
      action.type === 'text'
        ? action.value
        : action.type === 'paste'
          ? encodePastePayload(action.value, modes)
          : encodeTerminalKey(action.key, modes);

    const exitedResult = await writeToProcess(entry, payload, options, executedActions);
    if (exitedResult) return exitedResult;
    executedActions++;

    if (action.type === 'key' && i + 1 < options.actions.length) {
      const yieldMs = action.key === 'Enter' ? POST_ENTER_YIELD_MS : INTER_KEY_YIELD_MS;
      await abortableDelay(yieldMs, signal);
    }
  }

  const snap = await captureTerminalSnapshot(entry, {
    view: options.view,
    maxLines: options.maxLines,
    settleMs: options.settleMs ?? DEFAULT_TERMINAL_INPUT_SETTLE_MS,
    timeoutMs: options.timeoutMs,
    signal,
  });

  return {
    ...snap,
    executedActions,
    blockedByPasswordPrompt: false,
  };
}
