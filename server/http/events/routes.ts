/**
 * @file 为工作台提供可重连的运行事件流。
 * @implementation 按写缓冲水位暂停持久事件发送，drain 后从数据库续读；瞬态积压超限断开并由客户端续订。
 * @updated 2027-01-01T13:03:00+08:00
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
    let paused = false;
    const send = (event: RunEvent) => {
      if (paused || event.id <= cursor || res.destroyed) return;
      cursor = event.id;
      paused = !res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const resume = () => {
      paused = false;
      while (!paused && !res.destroyed) {
        const events = store.since(cursor, 64);
        for (const event of events) {
          send(event);
          if (paused) return;
        }
        if (events.length < 64) return;
      }
    };
    const sendEphemeral = (event: EphemeralSseEvent) => {
      if (res.destroyed) return;
      if (res.writableLength > 256 * 1024) {
        res.destroy();
        return;
      }
      if (
        !res.write(
          `event: ${event.type}\ndata: ${JSON.stringify({ type: event.type, payload: event.payload })}\n\n`,
        )
      )
        paused = true;
    };
    const markClientOnline = () => {};
    store.events.on('sse.client', markClientOnline);
    store.events.on('event', send);
    store.events.on('ephemeral', sendEphemeral);
    res.on('drain', resume);
    const scope = new ResourceScope();
    scope.setInterval(() => {
      if (!paused) res.write(': heartbeat\n\n');
    }, 15000);
    scope.add(() => {
      store.events.off('sse.client', markClientOnline);
      store.events.off('event', send);
      store.events.off('ephemeral', sendEphemeral);
      res.off('drain', resume);
      streams.delete(res);
    });
    res.once('close', () => scope.dispose());
    resume();
    return true;
  };
}
