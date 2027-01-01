/**
 * @file 验证工作区单条 SSE 在回放、背压与重连时不丢失有序事件。
 * @implementation 通过低写入水位的真实 HTTP 服务触发 drain，暂停时再追加终态并验证释放。
 * @updated 2027-01-01T13:08:00+08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import test from 'node:test';
import { createEventRoutes } from '#server/http/events/routes.js';

test(
  'SSE resumes persisted events after drain and reconnect with Last-Event-ID',
  { timeout: 15000 },
  async (t) => {
    const events = new EventEmitter();
    const streams = new Set<ServerResponse>();
    const rows = Array.from({ length: 131 }, (_, i) => ({
      id: i + 1,
      runId: 'r',
      sessionId: 's',
      seq: i + 1,
      type: 'output',
      at: 'now',
      payload: { text: 'x'.repeat(4096) },
    }));
    const handler = createEventRoutes(
      {
        events,
        cursor: () => rows.length,
        since: (after, limit) => {
          assert.equal(limit, 64);
          return rows.slice(after, after + 64);
        },
      },
      streams,
    );
    let drains = 0;
    const server = createServer({ highWaterMark: 1024 }, (req, res) => {
      res.on('drain', () => drains++);
      void handler({
        req,
        res,
        url: new URL('/api/events', 'http://localhost'),
        method: 'GET',
        parts: ['api', 'events'],
      });
      if (rows.length === 131) {
        const terminal = {
          id: 132,
          seq: 132,
          runId: 'r',
          sessionId: 's',
          type: 'run.finished',
          at: 'now',
          payload: { text: 'done' },
        };
        rows.push(terminal);
        events.emit('event', terminal);
      }
    });
    t.after(() => {
      for (const res of streams) res.destroy();
      server.close();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    for (const after of [0, 125]) {
      const response = await fetch('http://127.0.0.1:' + address.port + '/api/events', {
        headers: { 'Last-Event-ID': String(after) },
      });
      const stream = Array.from(streams)[0];
      assert.ok(stream && response.body);
      const closed = once(stream, 'close');
      let data = '';
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        data += chunk;
        if (data.includes('run.finished') && data.endsWith('\n\n')) break;
      }
      await closed;
      assert.deepEqual(
        [...data.matchAll(/^id: (\d+)/gm)].map((m) => Number(m[1])),
        rows.slice(after).map((row) => row.id),
      );
      assert.equal(streams.size, 0);
      assert.equal(events.listenerCount('event'), 0);
      assert.equal(events.listenerCount('ephemeral'), 0);
    }
    assert.ok(drains > 0);
  },
);
