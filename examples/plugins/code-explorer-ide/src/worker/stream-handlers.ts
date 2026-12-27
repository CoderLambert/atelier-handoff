/**
 * @file examples/plugins/code-explorer-ide/src/worker/stream-handlers.ts
 * @implementation Code Explorer IDE Worker 文件流式分块读取与背压控制处理器。
 * @updated 2026-12-26
 */

import { activeStreams, bridge, type StreamState } from './state.js';
import { normalizeRelativePath } from './workspace-ops.js';

export async function handleStreamOpen(
  streamId: string,
  method: string,
  params: unknown,
): Promise<void> {
  if (method !== 'stream.readFileChunks') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};
  let filePath = '';
  try {
    filePath = normalizeRelativePath(input.path, 'path');
  } catch (error) {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: {
        code: 'INVALID_PATH',
        message: error instanceof Error ? error.message : String(error),
      },
    });
    return;
  }
  const chunkSize = Math.max(1024, Math.min(32768, Number(input.chunkSize) || 8192));
  const state: StreamState = { cancelled: false, sentBytes: 0, ackedBytes: 0, resume: null };
  activeStreams.set(streamId, state);

  try {
    const content = String(await bridge.hostCall<string>('fs', 'readFile', { path: filePath }));
    if (state.cancelled) return;
    process.send?.({ kind: 'stream.opened', streamId });

    for (let offset = 0; offset < content.length; offset += chunkSize) {
      if (state.cancelled) return;
      const slice = content.slice(offset, offset + chunkSize);
      const bytes = Buffer.byteLength(slice, 'utf8');
      process.send?.({ kind: 'stream.chunk', streamId, data: slice, bytes });
      state.sentBytes += bytes;
      if (state.sentBytes - state.ackedBytes >= 262144) {
        await new Promise<void>((resolve) => {
          state.resume = resolve;
        });
      }
    }

    if (!state.cancelled) {
      activeStreams.delete(streamId);
      process.send?.({
        kind: 'stream.end',
        streamId,
        result: { path: filePath, bytes: state.sentBytes },
      });
    }
  } catch (error) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: {
        code: 'STREAM_READ_FAILED',
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}
