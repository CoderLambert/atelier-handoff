/**
 * @file 为性能测试提供回环 HTTP 会话快照和真实 SSE 传输。
 * @implementation 只替换显式登记的合成历史和事件流，其余流量转发至隔离运行时；通过可选事件编号基线避开已有数据库游标，限制连接和待测事件数量。
 * @updated 2027-01-01T16:19:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import type { RunEvent } from '#shared/run/types.js';
import type { Tables } from '#shared/workspace/tables.js';
import { createSessionFixture, type SessionFixtureProfile } from './fixture.js';

export const replayCadences = {
  regular: { intervalMs: 85, eventsPerBatch: 1 },
  burst: { intervalMs: 425, eventsPerBatch: 5 },
} as const;
type ReplayCadence = keyof typeof replayCadences;
const maxStreamDurationMs = 300_000;

type Fixture = ReturnType<typeof createSessionFixture>;
type ActiveReplay = {
  fixture: Fixture;
  project: Tables['projects'] | null;
  snapshot?: Snapshot;
  tick: number;
  active: boolean;
};
type Snapshot = ReturnType<typeof materialize>;
type SnapshotSample = { sessionId: string; tick: number; stringifyMs: number; bytes: number };

function materialize(fixture: Fixture, project: Tables['projects'] | null) {
  return {
    session: fixture.session,
    project,
    runs: [...fixture.runs],
    messages: [...fixture.messages],
    tools: [...fixture.tools],
    permissions: [...fixture.permissions],
    attachments: [...fixture.attachments],
    subagents: [...fixture.subagents],
    artifacts: [],
    events: [],
    cursor: 0,
  };
}

function proxy(req: IncomingMessage, res: ServerResponse, origin: string) {
  const upstream = request(origin + (req.url ?? '/'), { method: req.method, headers: req.headers });
  upstream.setTimeout(30_000, () => upstream.destroy(new Error('Replay proxy upstream timeout')));
  req.pipe(upstream);
  upstream.on('response', (response) => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
    res.once('close', () => response.destroy());
  });
  upstream.on('error', (error) => {
    if (!res.headersSent) res.writeHead(502);
    res.end(String(error));
  });
}

export async function startSessionReplay(
  runtimeOrigin: string,
  profile: SessionFixtureProfile,
  cadence: ReplayCadence,
  eventIdBase = 0,
) {
  const { intervalMs, eventsPerBatch } = replayCadences[cadence];
  const replays = new Map<string, ActiveReplay>();
  const streams = new Set<ServerResponse>();
  const snapshotSamples: SnapshotSample[] = [];
  const startTime = performance.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  let sequence = 0;
  let responseSequence = 0;
  let started = 0;
  let stopped = 0;
  let backpressureDisconnects = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const prefix = '/api/sessions/';
    const sessionId = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
    const replay = replays.get(sessionId);
    if (req.method === 'GET' && url.pathname === '/api/events') {
      if (streams.size >= 16) {
        res.writeHead(429).end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      streams.add(res);
      res.once('close', () => streams.delete(res));
      return;
    }
    if (req.method !== 'GET' || !replay) {
      proxy(req, res, runtimeOrigin);
      return;
    }
    try {
      const snapshot = (replay.snapshot ??= materialize(replay.fixture, replay.project));
      const tail = snapshot.messages.at(-1);
      assert.ok(tail?.transcriptParts?.[0]);
      const title = `SP01 transcript ready · stream ${replay.tick}`;
      tail.text = title;
      tail.transcriptParts[0].end = title.length;
      const responseId = `${++responseSequence}-${replay.tick}`;
      const before = performance.now();
      const body = JSON.stringify(snapshot);
      const stringifyMs = performance.now() - before;
      const bytes = Buffer.byteLength(body);
      if (snapshotSamples.length < 5_000) {
        snapshotSamples.push({ sessionId, tick: replay.tick, stringifyMs, bytes });
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': bytes,
        'Cache-Control': 'no-store',
        'Server-Timing': `stringify;dur=${stringifyMs}, replay;desc="${responseId}"`,
        'X-Atelier-Replay-Response': responseId,
      });
      res.end(body);
    } catch (error) {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(error));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;

  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
    stopped ||= performance.now();
  }

  return {
    origin,
    add(
      session: Tables['sessions'],
      index: number,
      project: Tables['projects'] | null,
      active: boolean,
    ) {
      if (replays.size >= 10) throw new Error('At most ten active fixture sessions are supported.');
      const fixture = createSessionFixture(profile, index, {
        sessionId: session.id,
        ...(session.projectId ? { projectId: session.projectId } : {}),
      });
      Object.assign(fixture.session, session);
      replays.set(session.id, { fixture, project, tick: 0, active });
      return fixture.tailMessageId;
    },
    get subscribers() {
      return streams.size;
    },
    get publishing() {
      return timer !== undefined;
    },
    publish() {
      if (started) throw new Error('This replay already streamed.');
      started = performance.now();
      timer = setInterval(() => {
        if (performance.now() - started >= maxStreamDurationMs) {
          stop();
          return;
        }
        const at = new Date().toISOString();
        let frames = '';
        for (let batch = 0; batch < eventsPerBatch; batch++) {
          for (const [sessionId, replay] of replays) {
            if (!replay.active) continue;
            const turn = replay.fixture.tailMessageId.slice(0, -'-assistant'.length);
            const event: RunEvent = {
              id: eventIdBase + ++sequence,
              seq: ++replay.tick,
              runId: turn,
              sessionId,
              type: 'message.delta',
              at,
              payload: { messageId: replay.fixture.tailMessageId, text: String(replay.tick) },
            };
            frames += `id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`;
          }
        }
        for (const stream of streams) {
          if (!stream.write(frames)) {
            backpressureDisconnects++;
            stream.destroy();
          }
        }
      }, intervalMs);
    },
    stop,
    measurements() {
      return {
        sinceStartMs: performance.now() - startTime,
        streamDurationMs: started ? (stopped || performance.now()) - started : 0,
        events: sequence,
        backpressureDisconnects,
        perSession: [...replays].map(([sessionId, value]) => ({ sessionId, events: value.tick })),
        snapshots: snapshotSamples,
      };
    },
    async close() {
      stop();
      const closed = once(server, 'close');
      server.close();
      for (const stream of streams) stream.destroy();
      server.closeAllConnections();
      await closed;
    },
  };
}
