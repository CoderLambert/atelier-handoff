/**
 * @file 管理桌面端通道模块到本地 Atelier Server 的 SSE 运行事件流订阅。
 * @implementation 复用 shared/utils/async 的可中断退避重连与 LF/CRLF SSE 帧切分原语，负责 RunEvent 解析及 AbortController 清理。
 * @updated 2026-12-29T04:53:00-08:00
 */
import type { RunEvent } from '#shared/types.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import {
  extractSseData,
  ignoreAbortError,
  parseSseBlocks,
  sleepAbortable,
} from '#shared/utils/async.js';
import type { RuntimeConnectionInfo } from '../server-client-types.mjs';

export function subscribeChannelRunEvents(
  getConnection: () => RuntimeConnectionInfo | null | undefined,
  onEvent: (event: RunEvent) => void,
): () => void {
  const controller = new AbortController();
  let stopped = false;

  const pump = async () => {
    while (!stopped && !controller.signal.aborted) {
      const conn = getConnection();
      if (!conn) {
        await sleepAbortable(1000, controller.signal);
        continue;
      }
      try {
        const res = await fetch(new URL('/api/events', conn.origin), {
          headers: {
            [desktopPairingHeader]: conn.pairing,
            accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          await sleepAbortable(1500, controller.signal);
          continue;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseBlocks(buffer);
          buffer = parsed.remainder;
          for (const block of parsed.blocks) {
            const raw = extractSseData(block);
            if (!raw) continue;
            try {
              const event = JSON.parse(raw) as Partial<RunEvent>;
              if (typeof event.type === 'string' && typeof event.runId === 'string') {
                onEvent(event as RunEvent);
              }
            } catch {
              // Ignore non-RunEvent payloads like cursor-reset
            }
          }
        }
      } catch (error) {
        ignoreAbortError('[channels] run-events stream', error, {
          disposed: stopped,
          signal: controller.signal,
        });
        if (!stopped && !controller.signal.aborted) {
          await sleepAbortable(1500, controller.signal);
        }
      }
    }
  };

  void pump();
  return () => {
    stopped = true;
    controller.abort();
  };
}
