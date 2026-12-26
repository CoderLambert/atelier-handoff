/**
 * @file 封装人工终端的流控、屏幕输出泵、进程启停、帧协议处理与分级信号关闭逻辑。
 * @implementation 从 TerminalManager 拆出的纯 I/O 与进程生命周期协作者，通过 TerminalLifecycleHost 回调与管理器解耦。
 * @updated 2026-12-26T07:38:00-06:00
 */
import { AppError } from '#shared/errors.js';
import {
  terminalClientFrameSchema,
  terminalLimits,
  type TerminalCloseResponse,
} from '#shared/terminal.js';
import type { TerminalAttachmentSession } from '../attachment-session.js';
import type { TerminalProcessExit } from '../process.js';
import {
  isTerminalClosing,
  isTerminalRetained,
  isTerminalRunning,
  outputChunks,
  type TerminalInstance,
} from '../terminal-instance.js';
import { terminalError, type TerminalLifecycleHost } from './types.js';

export function pauseTerminalEntry(
  host: TerminalLifecycleHost,
  entry: TerminalInstance,
  reason: string,
  paused: boolean,
): void {
  entry.setPause(reason, paused, () => {
    void closeTerminalEntry(host, entry);
  });
}

export function emitTerminalState(entry: TerminalInstance): void {
  entry.seq++;
  const attachment = entry.attachment;
  if (attachment) {
    attachment.sendFrame({
      type: 'state',
      attachmentId: attachment.id,
      seq: entry.seq,
      terminal: entry.snapshotRecord(),
    });
  }
}

export function handleTerminalOutput(
  host: TerminalLifecycleHost,
  entry: TerminalInstance,
  data: string,
): void {
  if (!entry.screen || !isTerminalRetained(entry.record.state)) return;
  const bytes = Buffer.byteLength(data);
  if (entry.queuedBytes + bytes > terminalLimits.screenHardBytes) {
    entry.record.errorCode = 'TERMINAL_OUTPUT_LIMIT';
    entry.attachment?.close('TERMINAL_OUTPUT_LIMIT');
    void closeTerminalEntry(host, entry);
    return;
  }
  entry.queuedBytes += bytes;
  if (entry.queuedBytes >= terminalLimits.screenHighBytes) {
    pauseTerminalEntry(host, entry, 'screen', true);
  }
  void entry
    .enqueue(async () => {
      try {
        const screen = entry.screen;
        if (!screen) return;
        for (const chunk of outputChunks(data)) {
          const active = entry.attachment;
          if (active?.shouldPauseOutput()) await active.waitForOutputCapacity();
          if (entry.screen !== screen) return;
          await screen.write(chunk);
          entry.seq++;
          entry.notifyObservers({ type: 'output', seq: entry.seq });
          entry.attachment?.sendFrame({
            type: 'output',
            attachmentId: entry.attachment.id,
            seq: entry.seq,
            data: chunk,
          });
        }
      } finally {
        entry.queuedBytes -= bytes;
        if (entry.queuedBytes <= terminalLimits.screenLowBytes) {
          pauseTerminalEntry(host, entry, 'screen', false);
        }
      }
    })
    .catch(() => {
      entry.record.errorCode = 'TERMINAL_SCREEN_FAILED';
      void closeTerminalEntry(host, entry);
    });
}

export function handleTerminalExit(entry: TerminalInstance, exit: TerminalProcessExit): void {
  if (entry.observedExit) return;
  entry.observedExit = true;
  entry.record.exitCode = exit.exitCode;
  entry.record.exitSignal = exit.signal;
  void entry
    .enqueue(() => {
      entry.process?.dispose();
      entry.process = undefined;
      entry.reservation?.release();
      entry.reservation = undefined;
      entry.pauses.clear();
      if (isTerminalClosing(entry.record.state)) entry.finalizeClosed();
      else {
        entry.record.state = 'exited';
        emitTerminalState(entry);
      }
      entry.notifyObservers({ type: 'exit' });
      entry.finishExit();
    })
    .catch(() => {
      entry.record.state = 'cleanup-failed';
      entry.record.errorCode = 'TERMINAL_CLEANUP_FAILED';
      entry.finishExit();
    });
}

export async function startTerminalProcess(
  host: TerminalLifecycleHost,
  entry: TerminalInstance,
  attachment: TerminalAttachmentSession,
): Promise<void> {
  if (entry.starting) await entry.starting.catch(() => {});
  host.assertCurrent(entry, attachment);
  if (entry.process || entry.record.state === 'exited') return;
  entry.record.state = 'starting';
  const starting = (async () => {
    const reservation = entry.reservation;
    const spawn = entry.spawn;
    if (!reservation || !spawn) throw terminalError('TERMINAL_CLOSED');
    const baseCwd = await reservation.resolve();
    const cwd = await host.resolveTerminalCwd(baseCwd, entry.cwdRelative);
    host.assertCurrent(entry, attachment);
    host.assertTerminalSession(entry);
    reservation.assertSpawnAllowed();
    entry.process = spawn({
      cwd,
      cols: entry.record.cols,
      rows: entry.record.rows,
      onData: (data) => handleTerminalOutput(host, entry, data),
      onExit: (exit) => handleTerminalExit(entry, exit),
    });
    entry.record.state = 'running';
    pauseTerminalEntry(host, entry, attachment.id, true);
    clearTimeout(entry.firstReadyTimer);
  })();
  entry.starting = starting;
  try {
    await starting;
  } catch (error) {
    if (entry.record.state === 'starting') entry.record.state = 'awaiting-attach';
    throw error;
  } finally {
    if (entry.starting === starting) entry.starting = undefined;
  }
}

export async function receiveTerminalFrame(
  host: TerminalLifecycleHost,
  entry: TerminalInstance,
  attachment: TerminalAttachmentSession,
  raw: unknown,
): Promise<void> {
  host.assertCurrent(entry, attachment);
  const frame = terminalClientFrameSchema.parse(raw);
  if (frame.attachmentId !== attachment.id) throw terminalError('TERMINAL_REPLACED');
  if (frame.type === 'ready') {
    if (frame.seq !== attachment.snapshotSeq) throw terminalError('TERMINAL_PROTOCOL_ERROR');
    if (attachment.readyWork) return attachment.readyWork;
    attachment.readyWork = (async () => {
      if (entry.record.state !== 'exited') await startTerminalProcess(host, entry, attachment);
      host.assertCurrent(entry, attachment);
      attachment.completeReady(
        isTerminalRunning(entry.record, entry.observedExit),
        entry.snapshotRecord(),
      );
    })().catch((error: unknown) => {
      attachment.close(error instanceof AppError ? error.code : 'TERMINAL_START_FAILED');
      throw error;
    });
    return attachment.readyWork;
  }
  if (!attachment.ready) throw terminalError('TERMINAL_NOT_READY');
  if (frame.type === 'outputAck') {
    attachment.acknowledgeOutput(frame.seq);
    return;
  }
  host.assertTerminalSession(entry);
  if (!isTerminalRunning(entry.record, entry.observedExit) || !entry.process) {
    throw terminalError('TERMINAL_NOT_RUNNING');
  }
  if (frame.type === 'input') {
    attachment.acceptInputSeq(frame.inputSeq);
    entry.process.write(
      frame.payload.encoding === 'utf8'
        ? frame.payload.data
        : Buffer.from(frame.payload.base64, 'base64'),
    );
    attachment.sendFrame({
      type: 'inputAccepted',
      attachmentId: attachment.id,
      inputSeq: frame.inputSeq,
    });
    return;
  }
  attachment.acceptCommandSeq(frame.commandSeq);
  await entry.enqueue(() => {
    host.assertCurrent(entry, attachment);
    host.assertTerminalSession(entry);
    if (!entry.process || !isTerminalRunning(entry.record, entry.observedExit)) {
      throw terminalError('TERMINAL_NOT_RUNNING');
    }
    entry.screen?.resize(frame.cols, frame.rows);
    entry.process.resize(frame.cols, frame.rows);
    entry.record.cols = frame.cols;
    entry.record.rows = frame.rows;
    entry.seq++;
    attachment.sendFrame({
      type: 'resized',
      attachmentId: attachment.id,
      seq: entry.seq,
      cols: frame.cols,
      rows: frame.rows,
    });
    attachment.sendFrame({
      type: 'commandResult',
      attachmentId: attachment.id,
      commandSeq: frame.commandSeq,
      ok: true,
    });
  });
}

export function closeTerminalEntry(
  host: TerminalLifecycleHost,
  entry: TerminalInstance,
): Promise<TerminalCloseResponse> {
  const result = (): TerminalCloseResponse => ({
    runtimeId: host.runtimeId,
    terminalId: entry.record.terminalId,
    state:
      entry.record.state === 'closed'
        ? 'closed'
        : entry.record.state === 'cleanup-failed'
          ? 'cleanup-failed'
          : 'closing',
  });
  if (entry.record.state === 'closed') return Promise.resolve(result());
  if (entry.closeWork) return entry.closeWork;
  entry.record.state = 'closing';
  clearTimeout(entry.firstReadyTimer);
  host.revokeTickets(entry.record.terminalId);
  entry.attachment?.close('TERMINAL_CLOSED');
  entry.pauses.clear();
  try {
    entry.process?.resume();
  } catch {
    entry.record.errorCode = 'TERMINAL_CLEANUP_FAILED';
  }
  const work = (async () => {
    if (!entry.process) {
      entry.finalizeClosed();
      return result();
    }
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const signal = (name: NodeJS.Signals) => {
      if (!entry.observedExit) {
        try {
          entry.process?.kill(name);
        } catch {
          entry.record.errorCode = 'TERMINAL_CLEANUP_FAILED';
        }
      }
    };
    const isWin = process.platform === 'win32';
    signal(isWin ? 'SIGTERM' : 'SIGHUP');
    if (!isWin) timers.push(setTimeout(() => signal('SIGTERM'), 2000));
    timers.push(setTimeout(() => signal('SIGKILL'), isWin ? 1500 : 3000));
    try {
      const completed = await Promise.race([
        entry.exitDone.then(() => true),
        new Promise<false>((resolve) => {
          timers.push(setTimeout(() => resolve(false), terminalLimits.closeTimeoutMs));
        }),
      ]);
      if (completed && entry.observedExit && entry.record.state !== 'closed') {
        entry.finalizeClosed();
      }
      if (!completed || entry.record.state !== 'closed') {
        entry.record.state = 'cleanup-failed';
        entry.record.errorCode = 'TERMINAL_CLEANUP_FAILED';
      }
      return result();
    } finally {
      for (const timer of timers) clearTimeout(timer);
    }
  })().catch(() => {
    entry.record.state = 'cleanup-failed';
    entry.record.errorCode = 'TERMINAL_CLEANUP_FAILED';
    return result();
  });
  entry.closeWork = work;
  void work.then(() => {
    if (entry.closeWork === work) entry.closeWork = undefined;
  });
  return work;
}
