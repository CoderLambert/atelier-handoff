/**
 * @file 在真实 Electron 历史窗口上回放十路并发事件。
 * @implementation 首屏读取隔离数据库，仅替换事件流和目标会话增量，逐阶段核验输入、滚动和最终序号。
 * @updated 2027-01-01T16:49:00+08:00
 */
import { measureStreamPhases } from './stream-pressure.js';
import { startProcessSampling } from '#e2e/session-performance/process-sampling.js';
import { randomUUID } from 'node:crypto';
import { equal, ok } from 'node:assert/strict';
import type { Page } from '@playwright/test';
import { configureProbe } from '#e2e/session-performance/browser-probe.js';
import { startSessionReplay } from '#e2e/session-performance/replay.js';
import type { SessionFixtureProfile } from '#e2e/session-performance/fixture.js';
import type { Session } from '#shared/sessions/types.js';
import { transcriptPageSchema } from '#shared/sessions/performance/reads.js';
import { transcriptChangesSchema } from '#shared/sessions/performance/change-feed.js';

export async function prepareStream(
  page: Page,
  origin: string,
  profile: SessionFixtureProfile,
  session: Session,
  stress = false,
) {
  const replay = await startSessionReplay(origin, profile, 'burst', 1_000_000);
  const sampler = startProcessSampling();
  try {
    const tailId = replay.add(session, 0, null, true);
    for (let i = 1; i < 10; i++) replay.add({ ...session, id: randomUUID() }, i, null, true);
    await page.addInitScript(configureProbe);
    await page.route('**/api/events?**', (route) => {
      const url = new URL(route.request().url());
      return route.continue({ url: replay.origin + url.pathname + url.search });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    return {
      close: () => {
        sampler.stop();
        return replay.close();
      },
      async measure(raw: unknown) {
        const { scope, watermark, entries } = transcriptPageSchema.parse(raw);
        const entry = entries.find((row) => row.kind === 'message' && row.messageId === tailId);
        ok(entry?.kind === 'message' && entry.text.format === 'inline');
        const length = entry.text.text.length;
        const title = (tick: number) => 'stream ' + String(tick).padStart(length - 7, '0');
        let requests = 0;
        let deltaBodyBytes = 0;
        await page.evaluate((id) => window.__atelierSessionPerformance.watch(id), tailId);
        if (stress) {
          if ((await page.locator('.session-git-toggle').getAttribute('aria-pressed')) !== 'true')
            await page.locator('.session-git-toggle').click({ timeout: 10000 });
          await page.locator('.git-board').waitFor({ timeout: 10000 });
        }
        const current = () => replay.measurements().perSession[0]?.events ?? 0;
        await page.route('**/api/sessions/' + session.id + '/transcript/changes?**', (route) => {
          requests++;
          const after = Number(new URL(route.request().url()).searchParams.get('after'));
          const high = watermark + current();
          const through = Math.min(high, after + 64);
          const changes = Array.from({ length: through - after }, (_, index) => {
            const seq = after + index + 1;
            return {
              type: 'upsert',
              seq,
              entry: {
                ...entry,
                revision: seq,
                text: { format: 'inline', text: title(seq - watermark) },
              },
            };
          });
          const json = transcriptChangesSchema.parse({
            version: 1,
            scope,
            after,
            through,
            changes,
            hasMore: high > through,
          });
          deltaBodyBytes += Buffer.byteLength(JSON.stringify(json));
          return route.fulfill({ json });
        });
        equal(replay.subscribers, 1);
        replay.publish();
        const tail = page.locator('[data-message-id="' + tailId + '"]');
        await tail.getByText(/^stream \d+$/).waitFor({ timeout: 8000 });
        const first = current();
        const phases = await measureStreamPhases(page, stress, () => requests);
        return async () => {
          replay.stop();
          const last = current();
          ok(last > first);
          await tail.getByText(title(last), { exact: true }).waitFor({ timeout: 8000 });
          equal(replay.subscribers, 1);
          const stats = replay.measurements();
          equal(stats.backpressureDisconnects, 0);
          equal(stats.events, last * 10);
          return {
            ...phases,
            stress,
            deltaBodyBytes,
            processUsage: sampler.stop(),
            streamDurationMs: stats.streamDurationMs,
            requests,
            events: stats.events,
            finalTick: last,
            subscribers: replay.subscribers,
          };
        };
      },
    };
  } catch (error) {
    sampler.stop();
    await replay.close();
    throw error;
  }
}
