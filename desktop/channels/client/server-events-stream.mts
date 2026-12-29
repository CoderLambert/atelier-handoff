/**
 * @file 管理桌面端通道模块到本地 Atelier Server 的 SSE 运行事件流订阅。
 * @implementation 负责自动重连、SSE 帧切分、RunEvent 解析及 AbortController 清理。
 * @updated 2026-12-29T03:15:00-08:00
 */
import type { RunEvent } from '#shared/types.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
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
        await new Promise<void>((r) => {
          setTimeout(r, 1000);
        });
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
          await new Promise<void>((r) => {
            setTimeout(r, 1500);
          });
          continue;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            const dataLines = block
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim());
            if (!dataLines.length) continue;
            const raw = dataLines.join('\n');
            try {
              const parsed = JSON.parse(raw) as Partial<RunEvent>;
              if (typeof parsed.type === 'string' && typeof parsed.runId === 'string') {
                onEvent(parsed as RunEvent);
              }
            } catch {
              // Ignore non-RunEvent payloads like cursor-reset
            }
          }
        }
      } catch {
        if (!stopped && !controller.signal.aborted) {
          await new Promise<void>((r) => {
            setTimeout(r, 1500);
          });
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
