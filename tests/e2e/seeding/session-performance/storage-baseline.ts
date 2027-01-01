/**
 * @file 采集隔离 SQLite 长会话快照与 JSON 响应的性能基线。
 * @implementation 每轮向回环 HTTP 发起有界请求，分段计时真实快照读取、序列化及客户端接收；只保留脱敏数值并清理临时库。
 * @updated 2027-01-01T03:07:00+08:00
 */
import { equal, ok } from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { createSessionFixture, SESSION_FIXTURE_SEED } from '#e2e/session-performance/fixture.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { openSnapshotReader, persistFixture, verifySnapshot } from './storage-fixture.js';

const runOptions = z.object({
  profile: z.enum(['tiny', 'legacy', 'large']),
  concurrency: z
    .string()
    .regex(/^(1|2|6|10)$/)
    .transform(Number),
  rounds: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)),
  warmup: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(10)),
});

const expectedScale = {
  tiny: { messages: 6, tools: 30 },
  legacy: { messages: 84, tools: 3570 },
  large: { messages: 10000, tools: 50000 },
};

const options = {
  profile: { type: 'string', default: 'tiny' },
  concurrency: { type: 'string', default: '1' },
  rounds: { type: 'string', default: '5' },
  warmup: { type: 'string', default: '1' },
  help: { type: 'boolean', short: 'h' },
} satisfies Parameters<typeof parseArgs>[0]['options'];

function sampleMemory() {
  const { rss, heapUsed, external } = process.memoryUsage();
  return { rss, heapUsed, external };
}

function getResponse(port: number, slot: number, signal: AbortSignal) {
  return new Promise<{ httpMs: number; bytes: number }>((resolve, reject) => {
    const start = performance.now();
    const request = get(
      { hostname: '127.0.0.1', port, path: `/${slot}`, agent: false, signal },
      (response) => {
        let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
        });
        response.once('error', reject);
        response.once('end', () => {
          if (response.statusCode !== 200) {
            reject(new Error(`Snapshot loopback response status ${response.statusCode}`));
            return;
          }
          resolve({ httpMs: performance.now() - start, bytes });
        });
      },
    );
    request.once('error', reject);
    request.setTimeout(60_000, () => request.destroy(new Error('Snapshot loopback timed out')));
  });
}

async function measure(
  store: Store,
  fixtureIds: string[],
  config: z.output<typeof runOptions>,
  signal: AbortSignal,
) {
  const readSnapshot = openSnapshotReader(store);
  const samples: {
    readMs: number;
    serializeMs: number;
    bytes: number;
    afterRead: ReturnType<typeof sampleMemory>;
    afterSerialize: ReturnType<typeof sampleMemory>;
  }[] = [];
  const server = createServer((req, res) => {
    const slot = Number(req.url?.slice(1));
    const id = fixtureIds[slot];
    if (req.method !== 'GET' || !id) {
      res.writeHead(404).end();
      return;
    }
    try {
      const start = performance.now();
      const snapshot = readSnapshot(id);
      const readMs = performance.now() - start;
      const afterRead = sampleMemory();
      const serializeStart = performance.now();
      const response = JSON.stringify(snapshot);
      const serializeMs = performance.now() - serializeStart;
      samples[slot] = {
        readMs,
        serializeMs,
        bytes: Buffer.byteLength(response),
        afterRead,
        afterSerialize: sampleMemory(),
      };
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(response);
    } catch (error) {
      res.destroy(error instanceof Error ? error : undefined);
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const address = server.address();
    ok(address && typeof address === 'object');
    const rounds = [];
    for (let index = 0; index < config.warmup + config.rounds; index++) {
      signal.throwIfAborted();
      samples.length = 0;
      const start = performance.now();
      const responses = await Promise.all(
        fixtureIds.map((_, slot) => getResponse(address.port, slot, signal)),
      );
      const wallMs = performance.now() - start;
      if (index < config.warmup) continue;
      const requests = responses.map(({ httpMs, bytes }, slot) => {
        const result = samples[slot];
        ok(result);
        equal(result.bytes, bytes, 'Complete response byte count');
        return { slot, httpMs, ...result };
      });
      rounds.push({ wallMs, requests, afterRound: sampleMemory() });
      await setImmediate(undefined, { signal });
    }
    return rounds;
  } finally {
    const closed = server.listening ? once(server, 'close') : undefined;
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

function percentiles(values: number[]) {
  const sorted = values.toSorted((left, right) => left - right);
  return {
    median: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max: sorted.at(-1),
  };
}

async function main() {
  const { values } = parseArgs({ options });
  if (values.help) {
    console.log(
      'node --import tsx tests/e2e/seeding/session-performance/storage-baseline.ts ' +
        '[--profile tiny|legacy|large] [--concurrency 1|2|6|10] [--rounds 1..100] [--warmup 0..10]',
    );
    return;
  }
  const config = runOptions.parse(values);
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error('Interrupted by SIGINT'));
  const terminate = () => controller.abort(new Error('Interrupted by SIGTERM'));
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', terminate);
  const directory = mkdtempSync(join(tmpdir(), 'atelier-session-storage-'));
  try {
    const beforeSeed = sampleMemory();
    const seedStarted = performance.now();
    const fixtureIds = [];
    const counts = [];
    const writer = new Store(directory);
    try {
      for (let slot = 0; slot < config.concurrency; slot++) {
        const fixture = createSessionFixture(config.profile, slot);
        fixtureIds.push(fixture.session.id);
        const count = await persistFixture(writer, fixture, controller.signal);
        const expected = expectedScale[config.profile];
        equal(count.messages, expected.messages, 'Fixture message count');
        equal(count.tools, expected.tools, 'Fixture tool count');
        counts.push(count);
      }
      writer.assertForeignKeyIntegrity();
    } finally {
      writer.close();
    }
    const seedMs = performance.now() - seedStarted;
    const databaseBytes = statSync(join(directory, 'atelier.sqlite')).size;
    const afterSeed = sampleMemory();
    const reader = new Store(directory);
    try {
      const readSnapshot = openSnapshotReader(reader);
      for (const [slot, id] of fixtureIds.entries()) {
        const expected = counts[slot];
        ok(expected);
        const snapshot = readSnapshot(id);
        equal(snapshot.session.id, id);
        verifySnapshot(snapshot, expected);
        await setImmediate(undefined, { signal: controller.signal });
      }
      const beforeMeasure = sampleMemory();
      const rounds = await measure(reader, fixtureIds, config, controller.signal);
      const measured = rounds.flatMap((round) => round.requests);
      console.log(
        JSON.stringify(
          {
            environment: {
              node: process.versions.node,
              platform: process.platform,
              arch: process.arch,
              availableParallelism: availableParallelism(),
              schemaVersion: LATEST_SCHEMA_VERSION,
            },
            config,
            seed: SESSION_FIXTURE_SEED,
            fixtureCountsAfterReopen: counts,
            databaseBytes,
            seedMs,
            memory: {
              beforeSeed,
              afterSeed,
              beforeMeasure,
              afterMeasure: sampleMemory(),
              processPeakRssBytes: process.resourceUsage().maxRSS * 1024,
            },
            summary: {
              samples: measured.length,
              readMs: percentiles(measured.map((sample) => sample.readMs)),
              serializeMs: percentiles(measured.map((sample) => sample.serializeMs)),
              httpMs: percentiles(measured.map((sample) => sample.httpMs)),
              bytesMin: Math.min(...measured.map((sample) => sample.bytes)),
              bytesMax: Math.max(...measured.map((sample) => sample.bytes)),
            },
            rounds,
          },
          null,
          2,
        ),
      );
    } finally {
      reader.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  }
}

await main();
