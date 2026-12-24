/**
 * @file 提供人工终端的只读屏幕快照读取与异步输出等待原语。
 * @implementation 复用 TerminalInstance 的顺序队列与观察者订阅，支持关键字/正则匹配、输出静默等待、进程退出收敛与 AbortSignal 取消。
 * @updated 2026-12-24T18:12:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { TerminalRecord } from '#shared/terminal.js';
import type { TerminalReadScreenOptions, TerminalScreenText } from './screen.js';
import { isTerminalClosedOrClosing, type TerminalInstance } from './terminal-instance.js';

export type TerminalObserverEvent = { readonly type: 'output'; readonly seq: number } | { readonly type: 'exit' };

export interface TerminalScreenSnapshot extends TerminalScreenText {
  readonly terminal: TerminalRecord;
  readonly seq: number;
}

export interface TerminalWaitOptions extends TerminalReadScreenOptions {
  readonly pattern?: string;
  readonly isRegex?: boolean;
  readonly quietMs?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export type TerminalWaitReason = 'matched' | 'quiet' | 'exited' | 'timeout';

export interface TerminalWaitResult extends TerminalScreenSnapshot {
  readonly reason: TerminalWaitReason;
  readonly matched: boolean;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 30_000;
const DEFAULT_QUIET_MS = 800;
const MIN_QUIET_MS = 100;
const MAX_QUIET_MS = 5_000;

function buildMatcher(pattern: string | undefined, isRegex: boolean | undefined): ((text: string) => boolean) | undefined {
  if (!pattern) return undefined;
  if (!isRegex) return (text) => text.includes(pattern);
  try {
    const regex = new RegExp(pattern, 'u');
    return (text) => regex.test(text);
  } catch {
    throw new AppError('INVALID_INPUT', '终端等待模式不是有效的正则表达式。', 400);
  }
}

function emptyScreenText(record: TerminalRecord): TerminalScreenText {
  return {
    bufferType: 'normal',
    cols: record.cols,
    rows: record.rows,
    totalLines: 0,
    returnedLines: 0,
    truncated: false,
    text: '',
  };
}

export async function readTerminalEntryScreen(
  entry: TerminalInstance,
  options: TerminalReadScreenOptions = {},
): Promise<TerminalScreenSnapshot> {
  return entry.enqueue(() => {
    const screen = entry.screen;
    const snapshot = screen ? screen.readText(options) : emptyScreenText(entry.record);
    return {
      terminal: entry.snapshotRecord(),
      seq: entry.seq,
      ...snapshot,
    };
  });
}

function isTerminalStopped(entry: TerminalInstance): boolean {
  return (
    entry.observedExit ||
    entry.record.state === 'exited' ||
    isTerminalClosedOrClosing(entry.record.state)
  );
}

export async function waitForTerminalOutput(
  entry: TerminalInstance,
  options: TerminalWaitOptions = {},
): Promise<TerminalWaitResult> {
  const signal = options.signal;
  signal?.throwIfAborted();

  const matcher = buildMatcher(options.pattern, options.isRegex);
  const timeoutMs = Math.max(
    MIN_TIMEOUT_MS,
    Math.min(MAX_TIMEOUT_MS, options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  );
  const quietMs = Math.max(
    MIN_QUIET_MS,
    Math.min(MAX_QUIET_MS, options.quietMs ?? DEFAULT_QUIET_MS),
  );
  const readOptions: TerminalReadScreenOptions = {
    view: options.view,
    maxLines: options.maxLines,
  };

  const initial = await readTerminalEntryScreen(entry, readOptions);
  if (matcher?.(initial.text)) {
    return { ...initial, reason: 'matched', matched: true };
  }
  if (isTerminalStopped(entry)) {
    return { ...initial, reason: 'exited', matched: false };
  }

  return new Promise<TerminalWaitResult>((resolve, reject) => {
    let settled = false;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};

    const cleanup = () => {
      if (quietTimer) clearTimeout(quietTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (reason: TerminalWaitReason, matched: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      void readTerminalEntryScreen(entry, readOptions).then(
        (snapshot) => resolve({ ...snapshot, reason, matched }),
        reject,
      );
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(signal?.reason ?? new Error('Aborted'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    timeoutTimer = setTimeout(() => finish('timeout', false), timeoutMs);
    timeoutTimer.unref?.();

    unsubscribe = entry.subscribeObserver((event) => {
      if (settled) return;
      if (event.type === 'exit') {
        if (matcher) {
          const text = entry.screen?.readText(readOptions).text ?? '';
          if (matcher(text)) {
            finish('matched', true);
            return;
          }
        }
        finish('exited', false);
        return;
      }

      if (matcher) {
        const text = entry.screen?.readText(readOptions).text ?? '';
        if (matcher(text)) {
          finish('matched', true);
        }
        return;
      }

      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(() => finish('quiet', false), quietMs);
      quietTimer.unref?.();
    });
  });
}
