/**
 * @file 为工作台提供可重连的运行事件流。
 * @implementation 先验证或重置游标，再按事件 ID 回放和订阅，同时透传不落库的瞬态实时事件（如 lsp.diagnostics），断连后释放监听与心跳。
 * @updated 2026-12-26T01:24:00-06:00
 */
import type { ServerResponse } from 'node:http';
import type { RunEvent } from '#shared/types.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { Store } from '#server/store.js';
import type { RouteHandler } from '../types.js';

export interface EphemeralSseEvent {
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

export function createEventRoutes(
  store: Pick<Store, 'cursor' | 'events' | 'since'>,
  streams: Set<ServerResponse>,
): RouteHandler {
  return ({ req, res, url, method }) => {
    if (url.pathname !== '/api/events' || method !== 'GET') return false;
    const requested = Number(req.headers['last-event-id'] || url.searchParams.get('after') || 0);
    const latest = store.cursor();
    const reset = !Number.isSafeInteger(requested) || requested < 0 || requested > latest;
    let cursor = reset ? latest : requested;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    if (reset)
      res.write(`id: ${cursor}\nevent: cursor-reset\ndata: ${JSON.stringify({ cursor })}\n\n`);
    streams.add(res);
    const send = (event: RunEvent) => {
      if (event.id <= cursor) return;
      cursor = event.id;
      res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const sendEphemeral = (event: EphemeralSseEvent) => {
      res.write(
        `event: ${event.type}\ndata: ${JSON.stringify({ type: event.type, payload: event.payload })}\n\n`,
      );
    };
    const markClientOnline = () => {};
    store.events.on('sse.client', markClientOnline);
    store.events.on('event', send);
    store.events.on('ephemeral', sendEphemeral);
    while (true) {
      const events = store.since(cursor);
      events.forEach(send);
      if (events.length < 1000) break;
    }
    const scope = new ResourceScope();
    scope.setInterval(() => res.write(': heartbeat\n\n'), 15000);
    scope.add(() => {
      store.events.off('sse.client', markClientOnline);
      store.events.off('event', send);
      store.events.off('ephemeral', sendEphemeral);
      streams.delete(res);
    });
    res.once('close', () => scope.dispose());
    return true;
  };
}
