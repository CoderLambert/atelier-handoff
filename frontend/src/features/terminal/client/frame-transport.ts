/**
 * @file 终端 WebSocket 附着协议传输层（连接、重连、流量控制与输入分片）。
 * @implementation 实现单调 epoch 防陈旧回调、连续输出合批、输入缓冲水位限制与指数退避重连，帧消费委托给 frame-consumer。
 * @updated 2026-12-26T06:40:00-08:00
 */
import {
  splitTerminalInput,
  terminalLimits,
  terminalServerFrameSchema,
  type TerminalClientFrame,
  type TerminalServerFrame,
} from '@shared/terminal';
import { requestTerminalAttachment } from '@/use-query/terminal/use-attach-terminal';
import { consumeTerminalFrame } from './frame-consumer';
import type {
  QueuedTerminalFrame,
  TerminalSessionLifecycleHooks,
  TerminalSessionState,
} from './session-types';

const encoder = new TextEncoder();

export function abandonPendingInput(state: TerminalSessionState): boolean {
  const unconfirmed = state.snapshot.inputUnconfirmed || state.pendingInput.size > 0;
  state.pendingInput.clear();
  state.inputBytes = 0;
  return unconfirmed;
}

export function failTerminalSession(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  code: string,
  epoch: number,
): void {
  if (epoch !== state.epoch || state.snapshot.phase === 'disposed') return;
  ++state.epoch;
  clearTimeout(state.timer);
  clearTimeout(state.reconnectTimer);
  state.request?.abort();
  state.writable = false;
  if (state.terminal) state.terminal.options.disableStdin = true;
  hooks.publish({
    phase: 'failed',
    errorCode: code,
    inputUnconfirmed: abandonPendingInput(state),
  });
  state.socket?.close(1000, code.slice(0, 80));
}

export function sendTerminalFrame(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  frame: TerminalClientFrame,
): boolean {
  const socket = state.socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  const data = JSON.stringify(frame);
  if (
    encoder.encode(data).byteLength > terminalLimits.frameBytes ||
    socket.bufferedAmount > terminalLimits.liveBufferBytes
  ) {
    failTerminalSession(state, hooks, 'TERMINAL_SLOW_CONSUMER', state.epoch);
    return false;
  }
  try {
    socket.send(data);
    return true;
  } catch {
    failTerminalSession(state, hooks, 'TERMINAL_CONNECTION_LOST', state.epoch);
    return false;
  }
}

function reserveInput(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  sequence: number,
  bytes: number,
): boolean {
  if (state.inputBytes + bytes > terminalLimits.liveBufferBytes) {
    failTerminalSession(state, hooks, 'TERMINAL_SLOW_CONSUMER', state.epoch);
    return false;
  }
  state.pendingInput.set(sequence, bytes);
  state.inputBytes += bytes;
  return true;
}

export function sendTerminalInput(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  data: string,
): void {
  if (!data || !state.writable || state.snapshot.phase !== 'connected' || !state.attachmentId) {
    return;
  }
  for (const frame of splitTerminalInput(data, state.attachmentId, state.inputSequence + 1)) {
    const bytes = encoder.encode(frame.payload.data).byteLength;
    if (
      !reserveInput(state, hooks, frame.inputSeq, bytes) ||
      !sendTerminalFrame(state, hooks, frame)
    ) {
      return;
    }
    state.inputSequence = frame.inputSeq;
  }
}

export function sendTerminalBinary(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
  data: string,
): void {
  if (!state.writable || state.snapshot.phase !== 'connected' || !state.attachmentId) return;
  for (let offset = 0; offset < data.length; offset += terminalLimits.inputBytes) {
    const chunk = data.slice(offset, offset + terminalLimits.inputBytes);
    const inputSeq = state.inputSequence + 1;
    if (
      !reserveInput(state, hooks, inputSeq, chunk.length) ||
      !sendTerminalFrame(state, hooks, {
        type: 'input',
        attachmentId: state.attachmentId,
        inputSeq,
        payload: { encoding: 'binary', base64: btoa(chunk) },
      })
    ) {
      return;
    }
    state.inputSequence = inputSeq;
  }
}

export async function connectTerminalSession(
  state: TerminalSessionState,
  hooks: TerminalSessionLifecycleHooks,
): Promise<void> {
  const epoch = ++state.epoch;
  clearTimeout(state.timer);
  clearTimeout(state.reconnectTimer);
  clearTimeout(state.fitTimer);
  state.fitTimer = undefined;
  cancelAnimationFrame(state.fitFrame);
  state.request?.abort();
  state.socket?.close();
  state.socket = undefined;
  state.writable = false;
  if (state.terminal) state.terminal.options.disableStdin = true;
  hooks.publish({
    phase: 'connecting',
    errorCode: undefined,
    inputUnconfirmed: abandonPendingInput(state),
  });
  state.pendingCommands.clear();
  state.inputSequence = 0;
  state.commandSequence = 0;
  state.receivedSnapshot = false;
  state.attachmentId = undefined;
  state.lastResize = undefined;

  const request = new AbortController();
  state.request = request;
  state.timer = setTimeout(
    () => failTerminalSession(state, hooks, 'TERMINAL_TIMEOUT', epoch),
    terminalLimits.snapshotTimeoutMs,
  );
  const consumerTransport = {
    fail: (code: string, targetEpoch: number) =>
      failTerminalSession(state, hooks, code, targetEpoch),
    send: (frame: TerminalClientFrame) => sendTerminalFrame(state, hooks, frame),
  };

  try {
    await state.tail;
    if (epoch !== state.epoch) return;
    const ticket = await requestTerminalAttachment(state.snapshot.record, request.signal);
    if (epoch !== state.epoch) return;
    const url = new URL(ticket.streamPath, window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url, [ticket.protocol, `ticket.${ticket.ticket}`]);
    state.socket = socket;
    let pendingOutput: QueuedTerminalFrame | undefined;

    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (epoch !== state.epoch) return;
      if (typeof event.data !== 'string') {
        return failTerminalSession(state, hooks, 'TERMINAL_PROTOCOL', epoch);
      }
      const bytes = encoder.encode(event.data).byteLength;
      if (bytes > terminalLimits.snapshotBytes) {
        return failTerminalSession(state, hooks, 'TERMINAL_PROTOCOL', epoch);
      }
      let frame: TerminalServerFrame;
      try {
        frame = terminalServerFrameSchema.parse(JSON.parse(event.data));
        if (frame.type !== 'snapshot' && bytes > terminalLimits.frameBytes) {
          throw new Error('TERMINAL_PROTOCOL');
        }
        if (frame.type === 'inputAccepted') {
          const pendingBytes = state.pendingInput.get(frame.inputSeq);
          if (
            state.snapshot.phase !== 'connected' ||
            !state.attachmentId ||
            frame.attachmentId !== state.attachmentId ||
            pendingBytes === undefined
          ) {
            throw new Error('TERMINAL_PROTOCOL');
          }
          state.pendingInput.delete(frame.inputSeq);
          state.inputBytes -= pendingBytes;
          return;
        }
      } catch {
        return failTerminalSession(state, hooks, 'TERMINAL_PROTOCOL', epoch);
      }
      if (
        state.queuedBytes + bytes >
        terminalLimits.snapshotBufferBytes + terminalLimits.liveBufferBytes
      ) {
        return failTerminalSession(state, hooks, 'TERMINAL_SLOW_CONSUMER', epoch);
      }
      state.queuedBytes += bytes;
      if (
        frame.type === 'output' &&
        pendingOutput?.frame.type === 'output' &&
        frame.attachmentId === pendingOutput.frame.attachmentId &&
        frame.seq === (pendingOutput.lastOutputSeq ?? pendingOutput.frame.seq) + 1 &&
        pendingOutput.bytes + bytes <= terminalLimits.frameBytes
      ) {
        pendingOutput.frame.data += frame.data;
        pendingOutput.lastOutputSeq = frame.seq;
        pendingOutput.bytes += bytes;
        return;
      }
      const queued: QueuedTerminalFrame = { frame, bytes };
      pendingOutput = frame.type === 'output' ? queued : undefined;
      state.tail = state.tail
        .then(async () => {
          if (pendingOutput === queued) pendingOutput = undefined;
          if (epoch === state.epoch) {
            await consumeTerminalFrame(
              state,
              hooks,
              consumerTransport,
              queued.frame,
              epoch,
              queued.lastOutputSeq,
            );
          }
        })
        .catch(() => failTerminalSession(state, hooks, 'TERMINAL_PROTOCOL', epoch))
        .finally(() => {
          state.queuedBytes -= queued.bytes;
        });
    };

    socket.onerror = () => {
      /* onclose owns recovery; no input is retried. */
    };

    socket.onclose = (event) => {
      if (epoch !== state.epoch || state.snapshot.phase === 'disposed') return;
      if (event.reason === 'TERMINAL_CLOSED') {
        hooks.closed();
        return;
      }
      const disconnectedEpoch = ++state.epoch;
      clearTimeout(state.timer);
      state.writable = false;
      if (state.terminal) state.terminal.options.disableStdin = true;
      const replaced = event.reason === 'TERMINAL_REPLACED' || state.snapshot.phase === 'replaced';
      const stopped =
        event.reason.startsWith('TERMINAL_') && event.reason !== 'TERMINAL_CONNECTION_LOST';
      hooks.publish({
        phase: replaced
          ? 'replaced'
          : stopped || state.snapshot.phase === 'failed'
            ? 'failed'
            : 'disconnected',
        errorCode: stopped ? event.reason : state.snapshot.errorCode,
        inputUnconfirmed: abandonPendingInput(state),
      });
      if (
        !replaced &&
        state.snapshot.phase !== 'failed' &&
        state.retryCount < 3 &&
        state.snapshot.record.state !== 'closed'
      ) {
        const delay = 500 * 2 ** state.retryCount++;
        state.reconnectTimer = setTimeout(() => {
          if (disconnectedEpoch === state.epoch) void connectTerminalSession(state, hooks);
        }, delay);
      }
    };
  } catch (error) {
    if (epoch !== state.epoch) return;
    const code =
      error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'TERMINAL_CONNECTION_FAILED';
    if (code === 'TERMINAL_CLOSED' || code === 'TERMINAL_NOT_FOUND') {
      hooks.closed();
      return;
    }
    failTerminalSession(state, hooks, code, epoch);
    if (code === 'TERMINAL_RUNTIME_CHANGED') void state.callbacks.refreshRuntime();
  }
}
