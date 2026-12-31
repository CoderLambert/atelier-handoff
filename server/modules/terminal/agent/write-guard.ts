/**
 * @file 在共享终端写入 PTY 的最后一步复核外部调用与前台状态。
 * @implementation 将逐字、连按与追加回车统一收口到屏幕队列内同步核验并写入，队列外读取阻断快照。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  isBusyInterruptAction,
  isTerminalBusyForInput,
  TERMINAL_BUSY_HINT,
  type TerminalInputOptions,
  type TerminalInputResult,
} from '#shared/terminal/agent.js';
import { isTerminalRunning, type TerminalInstance } from '../terminal-instance.js';
import { captureTerminalSnapshot } from './observer.js';

type StopReason = 'busy' | 'awaiting_password' | 'exited';

export function isBusy(entry: TerminalInstance, options: TerminalInputOptions) {
  if (options.allowWhileBusy || options.actions.every(isBusyInterruptAction)) return false;
  return isTerminalBusyForInput({
    commandPhase: entry.screen?.oscState().phase ?? 'unknown',
    bufferType: entry.screen?.bufferType() ?? 'normal',
    awaitingPasswordPrompt: entry.screen?.isAwaitingPasswordPrompt() ?? false,
    awaitingInputPrompt: entry.screen?.isAwaitingInputPrompt() ?? false,
  });
}

export async function stoppedInput(
  entry: TerminalInstance,
  options: TerminalInputOptions,
  executedActions: number,
  reason: StopReason,
): Promise<TerminalInputResult> {
  const snap = await captureTerminalSnapshot(entry, {
    view: options.view,
    maxLines: options.maxLines,
    settleMs: 0,
    signal: options.signal,
  });
  return {
    ...snap,
    reason,
    executedActions,
    blockedByPasswordPrompt: reason === 'awaiting_password',
    ...(reason === 'busy' && { blockedByBusyCommand: true, busyHint: TERMINAL_BUSY_HINT }),
  };
}

export async function writeToProcess(
  entry: TerminalInstance,
  payload: string,
  options: TerminalInputOptions,
  executedActions: number,
): Promise<TerminalInputResult | null> {
  function write(): StopReason | null {
    options.signal?.throwIfAborted();
    if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) return 'exited';
    if (options.verifyWrite) {
      if (!entry.screen || entry.screen.isAwaitingPasswordPrompt()) return 'awaiting_password';
      if (isBusy(entry, options)) return 'busy';
      options.verifyWrite();
    }
    try {
      entry.process.write(payload);
      return null;
    } catch {
      if (!isTerminalRunning(entry.record, entry.observedExit)) return 'exited';
      throw new AppError('TERMINAL_NOT_RUNNING', '终端写入失败或进程已关闭。', 409);
    }
  }
  // Process pending output first. Never enqueue a snapshot from inside this same queue.
  const reason = options.verifyWrite ? await entry.enqueue(write) : write();
  return reason ? stoppedInput(entry, options, executedActions, reason) : null;
}
