/**
 * @file 验证生产会话正文从 SQLite 提交到 Chromium 更新及断线恢复。
 * @implementation 使用隔离运行时、真实事件流与增量请求，主动关闭一次 SSE 连接并核对离线写入的有序追赶与清理。
 * @updated 2027-01-02T01:03:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import {
  createIsolatedRuntimeEnv,
  REPO_ROOT,
  resolveChromiumExecutable,
} from '#e2e/drivers/env.js';
import { startMockGateway } from '#e2e/drivers/mock-gateway.js';
import { createSessionFixture } from '#e2e/session-performance/fixture.js';
import { HostShellSurface } from '#e2e/surfaces/host-shell.js';
import type { createApp } from '#server/app.js';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { transcriptChangesSchema } from '#shared/sessions/performance/change-feed.js';
import { transcriptPageSchema } from '#shared/sessions/performance/reads.js';
import { persistFixture } from './storage-fixture.js';

const timeout = 15_000;
const profile = 'large';
const fixture = createSessionFixture(profile, 0);
const onlineAppend = ' with online output';
const offlineAppends = [' and first offline output', ' and second offline output'];
type Runtime = Awaited<ReturnType<typeof createApp>>;

async function seedLegacyHistory(dataDir: string) {
  const database = openWorkbenchDatabase(join(dataDir, 'atelier.sqlite'));
  try {
    database.configurePragmas();
    for (const migration of database.migrations) {
      if (migration.version <= 40) database.writeTransaction(migration.apply);
    }
    const { repos } = database;
    return await persistFixture(
      {
        legacyDb: database.db,
        repos,
        transaction: database.writeTransaction,
        put: repos.documents.put,
      },
      fixture,
      new AbortController().signal,
    );
  } finally {
    database.db.close();
  }
}

async function waitForChanges(page: Page, endpoint: string, after: number) {
  const response = await page.waitForResponse(
    async (candidate) => {
      const url = new URL(candidate.url());
      if (url.pathname !== endpoint + '/changes' || url.searchParams.get('after') !== String(after))
        return false;
      assert.equal(candidate.status(), 200);
      return transcriptChangesSchema.parse(await candidate.json()).through > after;
    },
    { timeout },
  );
  return transcriptChangesSchema.parse(await response.json());
}

async function verifyReconnection(app: Runtime, page: Page, origin: string) {
  const id = fixture.session.id;
  const endpoint = '/api/sessions/' + id + '/transcript';
  const activeStreams = new Set<ServerResponse>();
  let requests = 0;
  let cleanups = 0;
  app.server.on('request', (request, response) => {
    if (new URL(request.url ?? '/', origin).pathname !== '/api/events') return;
    requests++;
    activeStreams.add(response);
    response.once('close', () => {
      cleanups++;
      activeStreams.delete(response);
    });
  });
  const listeners = () => ({
    event: app.store.events.listenerCount('event'),
    ephemeral: app.store.events.listenerCount('ephemeral'),
  });
  const initialListeners = listeners();
  const eventProbe = await page.context().newCDPSession(page);
  await eventProbe.send('Network.enable');
  const notifications: string[] = [];
  eventProbe.on('Network.eventSourceMessageReceived', ({ eventName, data }) => {
    if (eventName === 'transcript.changed') notifications.push(data);
  });
  const traffic: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET') traffic.push(new URL(request.url()).pathname);
  });
  const [initialResponse] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === endpoint, { timeout }),
    new HostShellSurface(page, origin).openSession(id),
  ]);
  assert.equal(initialResponse.status(), 200);
  const initial = transcriptPageSchema.parse(await initialResponse.json());
  const message = app.store.get('messages', fixture.tailMessageId);
  const tail = page.locator('[data-message-id="' + message.id + '"]');
  const rendered = (content: string) => tail.getByText(content, { exact: true });
  await expect(rendered(message.text)).toBeInViewport({ timeout });
  await expect.poll(() => activeStreams.size, { timeout }).toBe(1);
  assert.equal(requests, 1);
  const [stream] = activeStreams;
  assert.ok(stream);
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);

  let current = message;
  function append(text: string) {
    const next = current.text + text;
    current = app.store.update('messages', message.id, {
      text: next,
      transcriptParts: current.transcriptParts?.map((part) => ({ ...part, end: next.length })),
    });
  }

  // Observe the real HTTP page selected by the runtime's browser EventSource notification.
  let writingAt = performance.now();
  const online = waitForChanges(page, endpoint, initial.watermark);
  append(onlineAppend);
  await expect(rendered(current.text)).toBeInViewport({ timeout });
  const onlineVisibleMs = performance.now() - writingAt;
  const onlineChanges = await online;
  assert.deepEqual(
    notifications.map((data): unknown => JSON.parse(data)),
    [{ type: 'transcript.changed', payload: { sessionId: id } }],
  );
  assert.deepEqual(onlineChanges.scope, initial.scope);
  assert.ok(
    onlineChanges.changes.some(
      (change) => change.type === 'text.append' && change.text === onlineAppend,
    ),
  );

  const closed = once(stream, 'close', { signal: AbortSignal.timeout(timeout) });
  await page.context().setOffline(true);
  stream.destroy();
  await closed;
  assert.equal(activeStreams.size, 0);
  assert.deepEqual(listeners(), initialListeners);

  const beforeOffline = current.text;
  for (const text of offlineAppends) append(text);
  assert.equal(app.store.get('messages', message.id).text, current.text);
  await expect(rendered(beforeOffline)).toBeInViewport({ timeout });
  assert.equal(await rendered(current.text).count(), 0);
  assert.equal(requests, 1);
  assert.equal(activeStreams.size, 0);

  const reopened = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/events' && response.ok(),
    { timeout },
  );
  const caughtUp = waitForChanges(page, endpoint, onlineChanges.through);
  writingAt = performance.now();
  await page.context().setOffline(false);
  const [sseResponse, recovered] = await Promise.all([reopened, caughtUp]);
  assert.match(sseResponse.headers()['content-type'] ?? '', /^text\/event-stream/);
  await expect(rendered(current.text)).toBeInViewport({ timeout });
  const reconnectVisibleMs = performance.now() - writingAt;
  assert.deepEqual(recovered.scope, initial.scope);
  assert.deepEqual(
    recovered.changes.flatMap((change) => (change.type === 'text.append' ? [change.text] : [])),
    offlineAppends,
  );
  assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin);
  assert.equal(traffic.filter((pathname) => pathname === '/api/sessions/' + id).length, 0);
  assert.equal(traffic.filter((pathname) => pathname === endpoint).length, 1);
  assert.equal(requests, 2);
  assert.equal(activeStreams.size, 1);
  assert.equal(
    notifications.length,
    1,
    'No ephemeral event should be replayed for the offline writes',
  );
  await eventProbe.detach();
  await page.close();
  await expect.poll(() => activeStreams.size, { timeout }).toBe(0);
  assert.deepEqual(listeners(), initialListeners);
  return {
    watermark: {
      initial: initial.watermark,
      online: onlineChanges.through,
      recovered: recovered.through,
    },
    visible: {
      onlineMs: onlineVisibleMs,
      reconnectMs: reconnectVisibleMs,
      afterReconnect: current.text,
    },
    liveSse: {
      connections: requests,
      closed: cleanups,
      remaining: activeStreams.size,
      transcriptNotifications: notifications.length,
    },
    legacySnapshotReads: 0,
    initialTranscriptReads: 1,
  };
}

async function main() {
  const executablePath = resolveChromiumExecutable();
  const tempRoot = await mkdtemp(join(tmpdir(), 'atelier-live-transcript-'));
  const priorEnvironment = process.env;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let gateway: Awaited<ReturnType<typeof startMockGateway>> | undefined;
  let app: Runtime | undefined;
  try {
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    gateway = await startMockGateway();
    const { dataDir, env } = await createIsolatedRuntimeEnv(tempRoot, gateway.origin);
    process.env = env;
    const seeded = await seedLegacyHistory(dataDir);
    const { createApp } = await import('#server/app.js');
    app = await createApp({ root: REPO_ROOT, data: dataDir });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const viewport = { width: 1366, height: 768 };
    const page = await browser.newPage({ viewport });
    const report = await verifyReconnection(app, page, 'http://127.0.0.1:' + address.port);
    assert.equal(
      gateway.requests.filter(({ method }) => method !== 'GET' && method !== 'HEAD').length,
      0,
    );
    const index = await readFile(join(REPO_ROOT, 'dist/client/index.html'));
    return {
      status: 'passed',
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      chromium: browser.version(),
      rendererIndexSha256: createHash('sha256').update(index).digest('hex'),
      viewport,
      profile,
      seeded,
      modelRequests: 0,
      ...report,
    };
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        process.env = priorEnvironment;
        try {
          await gateway?.close();
        } finally {
          await rm(tempRoot, { recursive: true, force: true });
        }
      }
    }
  }
}

console.log(JSON.stringify(await main(), null, 2));
