/**
 * @file 提供工作台性能剖析的 SQLite 历史与确定性正文回放。
 * @implementation 真实读取首屏，随后从测试回放端提供连续正文和范围变更，复用渲染器已有增量查询。
 * @updated 2027-01-02T01:03:00+08:00
 */
import { equal, ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { createSessionFixture } from '#e2e/session-performance/fixture.js';
import {
  transcriptChangesSchema,
  type TranscriptChange,
} from '#shared/sessions/performance/change-feed.js';
import { transcriptPageSchema, type TranscriptPage } from '#shared/sessions/performance/reads.js';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { persistFixture } from './storage-fixture.js';

const marker = 'SP01 transcript ready';
export const streamTicks = 120;
export const tickMs = 85;
const timeout = 20_000;

export async function startProfileElectron() {
  const projectId = randomUUID();
  const sessionId = randomUUID();
  const emptySessionId = randomUUID();
  const fixture = createSessionFixture('large', 0, { projectId, sessionId });
  const runtime = await startElectronRuntime(async ({ dataDir, tmpRoot }) => {
    const path = join(tmpRoot, 'project');
    await mkdir(path);
    const database = openWorkbenchDatabase(join(dataDir, 'atelier.sqlite'));
    try {
      database.configurePragmas();
      for (const migration of database.migrations) {
        if (migration.version <= 40) database.writeTransaction(migration.apply);
      }
      const { repos } = database;
      const store = {
        legacyDb: database.db,
        repos,
        transaction: database.writeTransaction,
        put: repos.documents.put,
      };
      const { session } = fixture;
      store.put('projects', {
        id: projectId,
        name: 'SP141 performance fixture',
        path,
        branch: '',
        available: true,
        createdAt: session.createdAt,
      });
      await persistFixture(store, fixture, new AbortController().signal);
      repos.projectSessionRefs.attach(projectId, sessionId, session.createdAt);
      const emptyCreatedAt = new Date(Date.parse(session.updatedAt) + 1000).toISOString();
      store.put('sessions', {
        ...session,
        id: emptySessionId,
        title: 'SP141 empty session',
        createdAt: emptyCreatedAt,
        updatedAt: emptyCreatedAt,
      });
      repos.projectSessionRefs.attach(projectId, emptySessionId, emptyCreatedAt);
      database.assertForeignKeyIntegrity();
    } finally {
      database.db.close();
    }
  });
  return { runtime, tailMessageId: fixture.tailMessageId, sessionId, emptySessionId };
}

export async function openProfileHistory(
  page: Page,
  { sessionId, emptySessionId, tailMessageId }: Awaited<ReturnType<typeof startProfileElectron>>,
  beforeOpen: () => Promise<void>,
) {
  await page.addInitScript(() => {
    const BrowserEventSource = window.EventSource;
    window.EventSource = new Proxy(BrowserEventSource, {
      construct(target, args) {
        const source: EventSource = Reflect.construct(target, args);
        if (new URL(source.url, location.href).pathname !== '/api/events') return source;
        window.addEventListener('atelier-profile-transcript', (event) => {
          if (source.readyState !== BrowserEventSource.CLOSED && event instanceof CustomEvent) {
            source.dispatchEvent(new MessageEvent('transcript.changed', { data: event.detail }));
          }
        });
        return source;
      },
    });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator(`[data-session-node="${emptySessionId}"] .history-item`).click({ timeout });
  const history = page.locator(`[data-session-node="${sessionId}"] .history-item`);
  const endpoint = `/api/sessions/${sessionId}/transcript`;
  const tail = page.locator(`#conversation-content [data-message-id="${tailMessageId}"]`);
  await page
    .locator(`#conversation-content [data-session-id="${emptySessionId}"]`)
    .waitFor({ timeout });
  equal(await tail.count(), 0, 'Cold history must be closed');
  await page.evaluate(() => performance.setResourceTimingBufferSize(2000));
  equal(
    await page.evaluate(
      (path) =>
        performance
          .getEntriesByType('resource')
          .some((entry) => new URL(entry.name).pathname === path),
      endpoint,
    ),
    false,
    'Cold history must not have been prefetched',
  );
  await beforeOpen();
  const start = performance.now();
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'GET' && new URL(candidate.url()).pathname === endpoint,
      { timeout },
    ),
    history.click({ timeout }),
  ]);
  equal(response.status(), 200);
  await tail.getByText(marker, { exact: true }).waitFor({ timeout });
  const clickToTailMs = performance.now() - start;
  const initial = transcriptPageSchema.parse(await response.json());
  return { endpoint, initial, clickToTailMs, tail };
}

function generateChanges(initial: TranscriptPage, messageId: string, code: boolean) {
  const message = initial.entries.find(
    (row) => row.kind === 'message' && row.messageId === messageId,
  );
  ok(message?.kind === 'message' && message.text.format === 'inline');
  const part = initial.entries.find(
    (row) => row.kind === 'text-part' && row.messageId === messageId,
  );
  const run = initial.entries.find((row) => row.kind === 'run' && row.runId === message.runId);
  ok(part?.kind === 'text-part' && run?.kind === 'run');
  let seq = initial.watermark;
  let revision = message.revision;
  let start = message.text.text.length;
  const batches: TranscriptChange[][] = [];
  for (let index = 0; index < streamTicks; index++) {
    const position = index % 6;
    const line = `const sample_${index} = { sequence: ${index}, result: ${index + 1000} };\n`;
    const text =
      position === 0
        ? `\n\n${code ? '\x60\x60\x60ts' : 'Result'}\n${line}`
        : position === 5
          ? line + (code ? '\x60\x60\x60\n' : 'Done\n')
          : line;
    const batch: TranscriptChange[] = [
      {
        type: 'text.append',
        seq: ++seq,
        entryId: message.id,
        target: 'message',
        baseRevision: revision,
        start,
        text,
      },
    ];
    revision = seq;
    start += text.length;
    batch.push({ type: 'upsert', seq: ++seq, entry: { ...part, revision: seq, end: start } });
    if (index === 0 || index === streamTicks - 1) {
      batch.push({
        type: 'upsert',
        seq: ++seq,
        entry: { ...run, revision: seq, status: index === 0 ? 'running' : run.status },
      });
    }
    batches.push(batch);
  }
  return batches;
}

export async function configureProfileReplay(
  page: Page,
  endpoint: string,
  initial: TranscriptPage,
  messageId: string,
  code: boolean,
) {
  const batches = generateChanges(initial, messageId, code);
  const changes = batches.flat();
  const responses: { changes: number; bodyBytes: number; through: number }[] = [];
  let published = 0;
  let disconnects = 0;
  await page.route(`**${endpoint}/changes?*`, async (route) => {
    if (!published) return route.continue();
    const url = new URL(route.request().url());
    const after = Number(url.searchParams.get('after'));
    const offset = after - initial.watermark;
    const batch = changes.slice(offset, Math.min(offset + 64, published));
    const through = after + batch.length;
    const page = transcriptChangesSchema.parse({
      version: 1,
      scope: initial.scope,
      after,
      through,
      changes: batch,
      hasMore: offset + batch.length < published,
    });
    const body = JSON.stringify(page);
    responses.push({ changes: batch.length, bodyBytes: Buffer.byteLength(body), through });
    try {
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    } catch {
      disconnects++;
    }
  });
  return {
    async publish(signal: AbortSignal) {
      const data = JSON.stringify({ payload: { sessionId: initial.scope.sessionId } });
      const started = performance.now();
      for (const [index, batch] of batches.entries()) {
        await setTimeout(Math.max(0, started + index * tickMs - performance.now()), undefined, {
          signal,
        });
        published += batch.length;
        await page.evaluate(
          (data) =>
            window.dispatchEvent(new CustomEvent('atelier-profile-transcript', { detail: data })),
          data,
        );
      }
      return performance.now() - started;
    },
    measurements() {
      return { published, expected: changes.length, responses, disconnects };
    },
  };
}
