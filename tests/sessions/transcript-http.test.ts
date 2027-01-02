/**
 * @file 在真实本地 HTTP 服务上验证有界历史、详情授权与提交后续读。
 * @implementation 使用隔离 SQLite 和确定性数据，默认跑小样本，显式开启万条消息压测。复核窗口关联信息、提问翻页与过期代次。
 * @updated 2027-01-02T11:30:00+08:00
 */
import { z } from 'zod';
import { transcriptQuestionsSchema } from '#shared/sessions/performance/context.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '#server/app.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import {
  transcriptPageSchema,
  transcriptToolDetailSchema,
} from '#shared/sessions/performance/reads.js';
import { transcriptChangesSchema } from '#shared/sessions/performance/change-feed.js';
import { createSessionFixture } from '#e2e/session-performance/fixture.js';
import { persistFixture } from '#e2e/seeding/session-performance/storage-fixture.js';

for (const profile of ['tiny', 'legacy', 'large'] as const) {
  test(
    'HTTP transcript ' + profile,
    { skip: profile === 'large' && process.env.ATELIER_TRANSCRIPT_LARGE !== '1' },
    async (t) => {
      const root = mkdtempSync(join(tmpdir(), 'atelier-transcript-'));
      const desktopPairing = randomUUID();
      const app = await createApp({ root, data: join(root, 'data'), desktopPairing });
      t.after(async () => {
        await app.close();
        rmSync(root, { recursive: true, force: true });
      });
      await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
      const address = app.server.address();
      assert.ok(address && typeof address === 'object');
      const fixture = createSessionFixture(profile, 0);
      const { store } = app;
      const seedStart = performance.now();
      await persistFixture(store, fixture, new AbortController().signal);
      const seedMs = performance.now() - seedStart;
      const id = fixture.session.id;
      const url = 'http://127.0.0.1:' + address.port + '/api/sessions/' + id + '/transcript';
      const headers = { [desktopPairingHeader]: desktopPairing };
      const get = async (path: string, status = 200) => {
        const response = await fetch(url + path, { headers });
        const text = await response.text();
        assert.equal(response.status, status, text.slice(0, 300));
        return text;
      };
      // A common tail makes the response independent of the fixture's batch insertion order.
      const sample = store.get('tools', id + '-run-0-tool-0');
      store.transaction(() => {
        for (let i = 0; i < 96; i++)
          store.put('tools', {
            ...sample,
            id: 'same-tail-' + i,
            transcriptOrder: 100 + i,
            inputSummary: 'DO_NOT_PREFETCH_INPUT',
            output: 'DO_NOT_PREFETCH_OUTPUT',
          });
      });
      const start = performance.now();
      const raw = await get('');
      const firstMs = performance.now() - start;
      const page = transcriptPageSchema.parse(JSON.parse(raw));
      assert.equal(page.entries.length, 96);
      assert.ok(
        page.entries.every(
          (entry) => entry.kind === 'tool' && entry.toolCallId.startsWith('same-tail-'),
        ),
      );
      assert.doesNotMatch(raw, /DO_NOT_PREFETCH/);
      const questions = transcriptQuestionsSchema.parse(JSON.parse(await get('/questions')));
      assert.deepEqual(questions.scope, page.scope);
      assert.equal(questions.items.length, Math.min(96, Array.from(fixture.runs).length));
      if (questions.before) {
        const previous = transcriptQuestionsSchema.parse(
          JSON.parse(await get('/questions?before=' + questions.before)),
        );
        assert.ok(
          previous.items.length &&
            !previous.items.some((row) => questions.items.some((q) => q.id === row.id)),
        );
      }
      const boot = await fetch(new URL('/api/bootstrap', url), { headers });
      const { csrfToken, sessionTranscriptVersion } = z
        .object({ csrfToken: z.string(), sessionTranscriptVersion: z.literal(1) })
        .parse(await boot.json());
      assert.equal(sessionTranscriptVersion, 1);
      const context = (instanceId: string, query = '') =>
        fetch(url + '/context' + query, {
          method: 'POST',
          headers: { ...headers, 'x-atelier-token': csrfToken, 'content-type': 'application/json' },
          body: JSON.stringify({
            instanceId,
            generation: page.scope.generation,
            runIds: [sample.runId],
            userIds: [],
            artifactIds: [],
            attachmentIds: [],
            subagentIds: [],
          }),
        });
      const reply = await context(page.scope.instanceId);
      const json = await reply.text();
      assert.equal(reply.status, 200, json.slice(0, 200));
      assert.doesNotMatch(json, /DO_NOT_PREFETCH/);
      const records = z
        .object({
          tools: z.array(z.unknown()).length(0),
          runs: z.array(z.object({ id: z.string() })).length(1),
          messages: z.array(z.unknown()).length(0),
        })
        .parse(JSON.parse(json));
      assert.equal(records.runs[0]?.id, sample.runId);
      assert.equal((await context(randomUUID())).status, 410);
      assert.equal(
        (await context(page.scope.instanceId, '?projectId=' + randomUUID())).status,
        404,
      );
      const filter = { sessionId: id, runId: undefined, view: 'timeline' } as const;
      const query = store.repos.transcriptHistory.selectPage(filter, 'before', undefined, 96);
      const statement = query.toSQL();
      const values = statement.params.map((value) => {
        assert(typeof value === 'number' || typeof value === 'string');
        return value;
      });
      const plan = store.db.prepare('EXPLAIN QUERY PLAN ' + statement.sql).all(...values);
      assert.match(JSON.stringify(plan), /SEARCH .*transcript_entry_position/);
      assert.doesNotMatch(JSON.stringify(plan), /SCAN |TEMP B-TREE/);
      const rows = query.all();
      const warm: number[] = [];
      for (let i = 0; i < 15; i++) {
        const before = performance.now();
        assert.equal(await get(''), raw);
        warm.push(performance.now() - before);
      }
      warm.sort((a, b) => a - b);
      const details = await get('/tool-calls/same-tail-0');
      assert.match(details, /DO_NOT_PREFETCH_INPUT/);
      assert.match(details, /DO_NOT_PREFETCH_OUTPUT/);
      if (profile !== 'tiny') {
        assert.ok(page.nextBefore);
        const cursor = encodeURIComponent(page.nextBefore);
        const previous = transcriptPageSchema.parse(JSON.parse(await get('?before=' + cursor)));
        assert.ok(previous.entries.length);
        assert.ok(previous.entries.every((e) => e.position < (page.entries[0]?.position ?? 0)));
        await get('?before=' + cursor + '&view=controls', 410);
        await get('?before=' + cursor + 'Z', 410);
      }
      await get('?projectId=wrong', 404);
      await get('?view=timeline&view=controls', 400);
      const tool = '/tool-calls/' + id + '-run-0-tool-0';
      const detail = transcriptToolDetailSchema.parse(JSON.parse(await get(tool)));
      assert.ok(detail.sections.length);
      await get(tool + '?projectId=wrong', 404);
      const params = new URLSearchParams({
        instanceId: page.scope.instanceId,
        generation: page.scope.generation,
      });
      const since = (after: number) => '/changes?' + params + '&after=' + after;
      await get(since(page.watermark).replace(page.scope.instanceId, randomUUID()), 410);
      let watermark = page.watermark;
      const message = store.get('messages', fixture.tailMessageId);
      assert.ok(message);
      const timings: number[] = [];
      const cpuStart = process.cpuUsage();
      const sizes: number[] = [];
      for (let i = 1; i <= 30; i++) {
        const begin = performance.now();
        store.update('messages', message.id, { text: message.text + 'x'.repeat(i) });
        const delta = await get(since(watermark));
        timings.push(performance.now() - begin);
        sizes.push(Buffer.byteLength(delta));
        const changes = transcriptChangesSchema.parse(JSON.parse(delta));
        assert.ok(changes.through > watermark);
        assert.equal(changes.changes[0]?.type, 'text.append');
        watermark = changes.through;
      }
      const cpu = process.cpuUsage(cpuStart);
      timings.sort((a, b) => a - b);
      t.diagnostic(
        JSON.stringify({
          profile,
          firstMs,
          warmMedian: warm[7],
          warmMax: warm[14],
          detailBytes: Buffer.byteLength(details),
          plan,
          readRows: rows.length,
          readBytes: rows.reduce((total, row) => total + Buffer.byteLength(row.payload), 0),
          seedMs,
          cpuMsPerAppend: (cpu.user + cpu.system) / 30000,
          pageBytes: Buffer.byteLength(raw),
          entries: page.entries.length,
          deltaMaxBytes: Math.max(...sizes),
          p50: timings[14],
          p95: timings[28],
          max: timings[29],
        }),
      );
    },
  );
}
