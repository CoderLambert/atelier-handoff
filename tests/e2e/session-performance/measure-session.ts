/**
 * @file 测量实际 Atelier 单会话工作台的打开与切换。
 * @implementation 按正文尾部确认每次切换，分别记录首次打开、重复打开及 GC 后 Chromium 堆。
 * @updated 2027-01-01T03:23:37+08:00
 */
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { CDPSession, Page } from '@playwright/test';
import { HostShellSurface } from '#e2e/surfaces/host-shell.js';
import { heapBudgetBytes, percentiles, waitForTwoFrames } from './browser-probe.js';

const readyText = /SP01 transcript ready · stream \d+/;
const minimumSlopeWindowMs = 30_000;
const bytesPerMiB = 1024 * 1024;
const retainedBytesBudget = 128 * bytesPerMiB;
const releaseObservationMs = 15_000;
const switchSamples = 100;

type VisibleFixture = { sessionId: string; tailMessageId: string };

async function navigateHash(page: Page, sessionId: string) {
  return page.evaluate((id) => {
    const start = performance.now();
    location.hash = '/sessions/' + encodeURIComponent(id);
    return start;
  }, sessionId);
}

async function showEmptyConversation(page: Page, sessionId: string) {
  await navigateHash(page, sessionId);
  await page
    .locator(`#conversation-content [data-session-id="${sessionId}"]`)
    .waitFor({ state: 'attached', timeout: 15_000 });
  await page
    .locator('#prompt-input[contenteditable="true"]:not([aria-disabled="true"])')
    .waitFor({ timeout: 15_000 });
}

export async function openFixture(page: Page, emptySessionId: string, fixture: VisibleFixture) {
  const tail = page
    .locator(`[data-message-id="${fixture.tailMessageId}"]`)
    .filter({ hasText: readyText });
  await showEmptyConversation(page, emptySessionId);
  await tail.waitFor({ state: 'detached', timeout: 15_000 });
  const start = await navigateHash(page, fixture.sessionId);
  await page.waitForFunction(
    (tailId) => {
      const viewport = document.getElementById('conversation-content');
      const tail = viewport?.querySelector(
        '[data-message-id="' + CSS.escape(tailId) + '"] .chat-markdown',
      );
      const editor = document.getElementById('prompt-input');
      if (!(tail instanceof HTMLElement) || !(editor instanceof HTMLElement) || !viewport)
        return false;
      if (!editor.isContentEditable || editor.getAttribute('aria-disabled') === 'true')
        return false;
      if (!tail.textContent?.includes('SP01 transcript ready')) return false;
      const bounds = viewport.getBoundingClientRect();
      const message = tail.getBoundingClientRect();
      return message.top < bounds.bottom && message.bottom > bounds.top;
    },
    fixture.tailMessageId,
    { timeout: 15_000 },
  );
  await waitForTwoFrames(page);
  return page.evaluate(
    ({ start, sessionId, tailMessageId }) => {
      const end = performance.now();
      const elements = document.querySelectorAll(
        '[data-message-id="' + CSS.escape(tailMessageId) + '"] .chat-markdown',
      );
      const tick = Array.from(elements)
        .map(
          (element) =>
            element.textContent?.trim().match(/^SP01 transcript ready · stream (\d+)$/)?.[1],
        )
        .find((value) => value !== undefined);
      const decodes = window.__atelierSessionPerformance.decodes.filter(
        (sample) =>
          new URL(sample.url).pathname === '/api/sessions/' + sessionId &&
          sample.start >= start &&
          sample.end <= end &&
          sample.responseId?.split('-')[1] === tick,
      );
      const decode = decodes.length === 1 ? decodes[0] : undefined;
      const resources =
        decode &&
        performance
          .getEntriesByType('resource')
          .filter(
            (entry): entry is PerformanceResourceTiming =>
              entry instanceof PerformanceResourceTiming &&
              new URL(entry.name).pathname === '/api/sessions/' + sessionId &&
              entry.startTime >= start &&
              entry.serverTiming.some(
                ({ name, description }) => name === 'replay' && description === decode.responseId,
              ),
          );
      const resource = resources && resources.length === 1 ? resources[0] : undefined;
      return {
        start,
        end,
        elapsedMs: end - start,
        tick,
        ...(decode && resource
          ? {
              requestStart: resource.startTime,
              responseEnd: resource.responseEnd,
              responseBytes: resource.decodedBodySize,
              decodeEnd: decode.end,
              afterDecodeMs: end - decode.end,
            }
          : {}),
      };
    },
    { start, ...fixture },
  );
}

export async function measureSwitches(
  page: Page,
  emptySessionId: string,
  fixture: VisibleFixture,
  streamActive: () => boolean,
  reportCount: (count: number) => void,
) {
  const samples = [];
  for (let index = 0; index < switchSamples; index++) {
    assert.ok(streamActive(), 'Bounded replay ended before collecting 100 streamed switch samples');
    samples.push(await openFixture(page, emptySessionId, fixture));
    reportCount(index + 1);
  }
  return { samples, elapsed: percentiles(samples.map((sample) => sample.elapsedMs)) };
}

export async function enterEmptySession(page: Page, origin: string, sessionId: string) {
  await new HostShellSurface(page, origin).openSession(sessionId);
  await page.locator('#prompt-input').waitFor({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
}

export function startHeapMonitor(cdp: CDPSession) {
  const start = performance.now();
  const afterGc: Array<{ atMs: number; usedBytes: number }> = [];
  let release:
    | {
        observationMs: number;
        usedBytes: number;
        retainedBytes: number;
        budgetBytes: number;
        warning: boolean;
      }
    | undefined;
  const samples: Array<{ atMs: number; usedBytes: number }> = [];
  const abort = new AbortController();
  const delayUntilSample = () => delay(1_000, undefined, { signal: abort.signal });
  let failure: unknown;
  let detached = false;
  cdp.once('close', () => {
    detached = true;
    abort.abort();
  });
  const readHeap = async () => {
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return { atMs: performance.now() - start, usedBytes: usedSize };
  };
  const monitoring = (async () => {
    while (!abort.signal.aborted) {
      samples.push(await readHeap());
      await delayUntilSample();
    }
  })().catch((error: unknown) => {
    if (!abort.signal.aborted) failure = error;
  });
  return {
    async forceGcSample() {
      await cdp.send('HeapProfiler.collectGarbage');
      afterGc.push(await readHeap());
    },
    async measureReleased(page: Page, emptySessionId: string) {
      await showEmptyConversation(page, emptySessionId);
      await delay(releaseObservationMs);
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedBytes } = await readHeap();
      const retainedBytes = usedBytes - (afterGc[0]?.usedBytes ?? 0);
      release = {
        observationMs: releaseObservationMs,
        usedBytes,
        retainedBytes,
        budgetBytes: retainedBytesBudget,
        warning: retainedBytes > retainedBytesBudget,
      };
    },
    async stop() {
      abort.abort();
      await monitoring;
      if (failure) throw failure;
      if (!detached) {
        detached = true;
        await cdp.detach();
      }
      const peakBytes = Math.max(0, ...samples.map(({ usedBytes }) => usedBytes));
      const steady = afterGc.slice(2);
      const first = steady.at(-3);
      const last = steady.at(-1);
      let memorySlope = { growthMiB: 0, growthMiBPerMinute: 0, observedMs: 0, warning: false };
      if (first && last) {
        const observedMs = last.atMs - first.atMs;
        const growthMiB = (last.usedBytes - first.usedBytes) / bytesPerMiB;
        const growthMiBPerMinute = (growthMiB * 60_000) / observedMs;
        memorySlope = {
          growthMiB,
          growthMiBPerMinute,
          observedMs,
          warning: observedMs >= minimumSlopeWindowMs && growthMiB > 16 && growthMiBPerMinute > 8,
        };
      }
      return {
        samples,
        afterGc,
        peakBytes,
        peakWarning: peakBytes > heapBudgetBytes,
        memorySlope,
        release,
      };
    },
  };
}

export async function verifyLiveUpdates(page: Page) {
  await page.waitForFunction(
    () => {
      const last = window.__atelierSessionPerformance.updates.at(-1);
      return Boolean(last && last.tick > 0);
    },
    undefined,
    { timeout: 15_000 },
  );
  const ticks = await page.evaluate(() =>
    window.__atelierSessionPerformance.updates.filter(({ tick }) => tick > 0),
  );
  assert.ok(ticks.length > 0, 'Expected the replayed SSE to refresh real transcript DOM');
  return ticks;
}
