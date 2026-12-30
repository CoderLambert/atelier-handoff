/**
 * @file examples/plugins/task-runner/src/worker/index.ts
 * @implementation Task Runner Worker IPC 入口：处理宿主终端流事件与 RPC/流请求分发。
 * @updated 2026-12-26
 */

import type { HostCallResultMessage } from '@atelier/plugin-sdk/worker';
import { appendCappedOutput, getErrorMessage, isRecord, stripAnsi } from './output';
import { handleRpc, handleStreamOpen } from './rpc';
import { finalizeRun } from './runner';
import { drainStream, pushToStream } from './stream-queue';
import {
  activeStreams,
  bridge,
  earlyExitByTerminal,
  runsByTerminal,
  type RunStatus,
} from './types';

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

process.on('message', async (msg: unknown) => {
  if (!isRecord(msg)) return;
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    const rawError = isRecord(msg.error) ? msg.error : undefined;
    const error = rawError
      ? {
          ...(typeof rawError.code === 'string' ? { code: rawError.code } : {}),
          ...(typeof rawError.message === 'string' ? { message: rawError.message } : {}),
        }
      : undefined;
    const hostResult: HostCallResultMessage = {
      id: msg.id,
      ok: Boolean(msg.ok),
      result: msg.result,
      ...(error ? { error } : {}),
    };
    bridge.handleHostResult(hostResult);
    return;
  }

  if (msg.kind === 'host-stream.chunk' && msg.source === 'terminal') {
    const terminalId = String(msg.streamId || '');
    const rawData = typeof msg.data === 'string' ? msg.data : String(msg.data ?? '');
    const bytes = Math.max(1, Number(msg.bytes) || Buffer.byteLength(rawData, 'utf8') || 1);

    if (terminalId) {
      void bridge.hostCall('terminal', 'ack', { terminalId, bytes }).catch(() => undefined);
    }

    const ctx = runsByTerminal.get(terminalId);
    if (!ctx || ctx.finished) return;

    const cleanChunk = stripAnsi(rawData);
    if (!cleanChunk) return;

    ctx.run.output = appendCappedOutput(ctx.run.output, cleanChunk);
    ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);

    bridge.emitEvent('task.output', {
      runId: ctx.run.runId,
      name: ctx.run.name,
      command: ctx.run.command,
      chunk: cleanChunk,
      totalBytes: Buffer.byteLength(ctx.run.output, 'utf8'),
    });

    for (const streamState of ctx.streams) {
      pushToStream(streamState, cleanChunk);
    }
    return;
  }

  if (msg.kind === 'host-stream.end' && msg.source === 'terminal') {
    const terminalId = String(msg.streamId || '');
    const ctx = runsByTerminal.get(terminalId);
    const resultObj = isRecord(msg.result) ? msg.result : null;
    if (!ctx) {
      if (terminalId) {
        earlyExitByTerminal.set(terminalId, {
          exitCode: typeof resultObj?.exitCode === 'number' ? resultObj.exitCode : 1,
          signal: typeof resultObj?.signal === 'string' ? resultObj.signal : null,
        });
      }
      return;
    }
    const exitCode = typeof resultObj?.exitCode === 'number' ? resultObj.exitCode : null;
    const status: RunStatus = ctx.stopped ? 'stopped' : exitCode === 0 ? 'passed' : 'failed';
    finalizeRun(ctx, status, exitCode);
    return;
  }

  if (
    msg.kind === 'stream.open' &&
    typeof msg.streamId === 'string' &&
    typeof msg.method === 'string'
  ) {
    void handleStreamOpen(msg.streamId, msg.method, msg.params);
    return;
  }

  if (msg.kind === 'stream.ack' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.ackedBytes += Number(msg.bytes) || 0;
      drainStream(state);
    }
    return;
  }

  if (msg.kind === 'stream.cancel' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      state.queue = [];
      state.ctx?.streams.delete(state);
      activeStreams.delete(msg.streamId);
    }
    return;
  }

  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: { code: 'WORKER_ERROR', message: getErrorMessage(error) },
      });
    }
  }
});
