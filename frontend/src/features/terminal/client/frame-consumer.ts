/**
 * @file 终端服务端有序帧消费器（snapshot、readyAccepted、output、resized、state 与 error）。
 * @implementation 负责按序将服务端帧写入 xterm 并回发 ready/outputAck，通过回调与传输层解耦以避免循环依赖。
 * @updated 2026-12-28T12:52:00-08:00
 */
import type { TerminalClientFrame, TerminalRecord } from '@shared/terminal';
import type {
  OrderedTerminalFrame,
  TerminalSessionLifecycleHooks,
  TerminalSessionState,
} from './session-types';

export interface FrameConsumerTransport {
  readonly fail: (code: string, epoch: number) => void;
  readonly send: (frame: TerminalClientFrame) => boolean;
}

function updateRecord(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  record: TerminalRecord,
): void {
  const own = state.snapshot.record;
  if (
    record.runtimeId !== own.runtimeId ||
    record.terminalId !== own.terminalId ||
    record.sessionId !== own.sessionId ||
    record.projectId !== own.projectId
  ) {
    throw new Error('TERMINAL_PROTOCOL');
  }
  hooks.publish({ record });
  state.callbacks.receive(record);
}

async function writeToTerminal(state: TerminalSessionState, data: string): Promise<void> {
  const terminal = state.terminal;
  if (!terminal) throw new Error('TERMINAL_PROTOCOL');
  await new Promise<void>((resolve) => {
    terminal.write(data, resolve);
  });
}

export async function consumeTerminalFrame(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  transport: FrameConsumerTransport,
  frame: OrderedTerminalFrame,
  epoch: number,
  lastOutputSeq?: number,
): Promise<void> {
  if (frame.type === 'error') {
    if (frame.code === 'TERMINAL_CLOSED') hooks.closed();
    else if (frame.code === 'TERMINAL_REPLACED') {
      hooks.publish({ phase: 'replaced', errorCode: frame.code });
      state.writable = false;
      if (state.terminal) state.terminal.options.disableStdin = true;
      state.socket?.close(1000, 'TERMINAL_REPLACED');
    } else {
      transport.fail(frame.code, epoch);
    }
    return;
  }
  if (frame.type === 'snapshot') {
    if (state.receivedSnapshot || !state.terminal) throw new Error('TERMINAL_PROTOCOL');
    state.receivedSnapshot = true;
    state.attachmentId = frame.attachmentId;
    state.sequence = frame.seq;
    updateRecord(state, hooks, frame.terminal);
    hooks.publish({ phase: 'restoring' });
    state.terminal.options.disableStdin = true;
    state.terminal.reset();
    state.terminal.resize(frame.terminal.cols, frame.terminal.rows);
    await writeToTerminal(state, frame.screen);
    if (epoch !== state.epoch) return;
    state.terminal.options.disableStdin = false;
    transport.send({
      type: 'ready',
      attachmentId: frame.attachmentId,
      seq: frame.seq,
    });
    return;
  }
  if (!state.attachmentId || frame.attachmentId !== state.attachmentId) {
    throw new Error('TERMINAL_PROTOCOL');
  }
  if (frame.type === 'readyAccepted') {
    if (state.snapshot.phase !== 'restoring') throw new Error('TERMINAL_PROTOCOL');
    clearTimeout(state.timer);
    updateRecord(state, hooks, frame.terminal);
    state.retryCount = 0;
    state.writable = frame.writable;
    if (state.terminal) state.terminal.options.disableStdin = !state.writable;
    hooks.publish({ phase: 'connected', errorCode: undefined });
    hooks.scheduleFit(true);
    if (
      state.focusPending &&
      state.view &&
      (document.activeElement === state.view || state.view.contains(document.activeElement))
    ) {
      hooks.focus();
    }
    state.focusPending = false;
    return;
  }
  if (frame.type === 'commandResult') {
    if (!state.pendingCommands.delete(frame.commandSeq)) throw new Error('TERMINAL_PROTOCOL');
    if (!frame.ok) state.lastResize = undefined;
    return;
  }
  if (state.snapshot.phase !== 'connected' || frame.seq !== state.sequence + 1) {
    throw new Error('TERMINAL_PROTOCOL');
  }
  if (frame.type === 'output') await writeToTerminal(state, frame.data);
  else if (frame.type === 'resized') state.terminal?.resize(frame.cols, frame.rows);
  else if (frame.type === 'state') {
    updateRecord(state, hooks, frame.terminal);
    if (!['running', 'starting'].includes(frame.terminal.state)) {
      state.writable = false;
      if (state.terminal) state.terminal.options.disableStdin = true;
    }
  }
  if (epoch !== state.epoch) return;
  state.sequence = lastOutputSeq ?? frame.seq;
  transport.send({
    type: 'outputAck',
    attachmentId: state.attachmentId,
    seq: state.sequence,
  });
  if (frame.type === 'state' && frame.terminal.state === 'closed') {
    hooks.forget(frame.terminal);
  }
}
