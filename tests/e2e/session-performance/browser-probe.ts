/**
 * @file 安装 SP01 浏览器计时探针并采集真实输入、滚动及正文更新。
 * @implementation 区分旧端和分页尾标记，记录 P99。记录按键至正文变化后的首帧、连续滚动帧间隔与响应解码时点，用受控长任务验证告警。
 * @updated 2027-01-01T16:32:00+08:00
 */
import assert from 'node:assert/strict';
import type { CDPSession, Page } from '@playwright/test';

const samplesPerInteraction = 100;
export const interactionBudgetMs = 100;
export const heapBudgetBytes = 512 * 1024 * 1024;

type Frame = { at: number; ms: number };
type BodyDecode = { url: string; start: number; end: number; responseId: string | null };
type VisibleUpdate = { tick: number; at: number };
type Probe = {
  acceptingInput: boolean;
  awaiting: boolean;
  inputFrames: Frame[];
  longTasks: Frame[];
  decodes: BodyDecode[];
  updates: VisibleUpdate[];
  scrollCapture?: { active: boolean; frames: Frame[] };
  watch(id: string): void;
};
declare global {
  interface Window {
    __atelierSessionPerformance: Probe;
  }
}

export function configureProbe(legacy = false) {
  performance.setResourceTimingBufferSize(3_000);
  const probe: Probe = {
    acceptingInput: false,
    awaiting: false,
    inputFrames: [],
    longTasks: [],
    decodes: [],
    updates: [],
    watch(id) {
      new MutationObserver(() => {
        const row = document.querySelector(
          '[data-message-id="' + CSS.escape(id) + '"] .chat-markdown',
        );
        const tick = row?.textContent
          ?.trim()
          .match(/^(?:SP01 transcript ready · )?stream (\d+)$/)?.[1];
        if (tick === undefined || Number(tick) === probe.updates.at(-1)?.tick) return;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (Number(tick) === probe.updates.at(-1)?.tick) return;
            if (probe.updates.length < 3_000)
              probe.updates.push({ tick: Number(tick), at: performance.now() });
          });
        });
      }).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    },
  };
  window.__atelierSessionPerformance = probe;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (probe.longTasks.length < 3_000) {
        probe.longTasks.push({ at: entry.startTime, ms: entry.duration });
      }
    }
  }).observe({ type: 'longtask', buffered: true });
  const json = Response.prototype.json;
  Response.prototype.json = async function () {
    if (legacy && /\/api\/bootstrap(?:\?|$)/.test(this.url)) {
      const payload: unknown = await json.call(this);
      if (payload && typeof payload === 'object' && 'sessionTranscriptVersion' in payload)
        Reflect.deleteProperty(payload, 'sessionTranscriptVersion');
      return payload;
    }
    if (!/\/api\/sessions\/[^/?]+(?:\?|$)/.test(this.url)) return json.call(this);
    const start = performance.now();
    const decoded: unknown = await json.call(this);
    if (probe.decodes.length < 3_000) {
      probe.decodes.push({
        url: this.url,
        start,
        end: performance.now(),
        responseId: this.headers.get('X-Atelier-Replay-Response'),
      });
    }
    return decoded;
  };

  document.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || !probe.acceptingInput || probe.awaiting) return;
      if (!(event.target instanceof HTMLElement)) return;
      const editor = event.target.closest('#prompt-input');
      if (!editor) return;
      probe.awaiting = true;
      const at = event.timeStamp;
      const before = editor.textContent;
      const observer = new MutationObserver(() => {
        if (editor.textContent === before) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          probe.inputFrames.push({ at, ms: performance.now() - at });
          probe.acceptingInput = false;
          probe.awaiting = false;
        });
      });
      observer.observe(editor, { subtree: true, characterData: true, childList: true });
    },
    true,
  );
}

export function percentiles(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (percent: number) => Math.max(0, Math.ceil((sorted.length * percent) / 100) - 1);
  return {
    count: sorted.length,
    p50: sorted[index(50)],
    p95: sorted[index(95)],
    p99: sorted[index(99)],
    max: sorted.at(-1),
  };
}

export async function waitForTwoFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

export async function trySlowInteraction(page: Page) {
  const calibrationStart = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        setTimeout(() => {
          const start = performance.now();
          while (performance.now() - start < 150) {
            // Test-only deterministic delay for the long-task probe.
          }
          resolve(start);
        }, 0);
      }),
  );
  await page.waitForFunction(
    (start) =>
      window.__atelierSessionPerformance.longTasks.some(
        ({ at, ms }) => at >= start - 5 && ms >= 100,
      ),
    calibrationStart,
    { timeout: 8_000 },
  );
  const observed = await page.evaluate(
    (start) =>
      window.__atelierSessionPerformance.longTasks.find(
        ({ at, ms }) => at >= start - 5 && ms >= 100,
      ),
    calibrationStart,
  );
  assert.ok(observed, 'Expected a long-task warning for the injected delay');
  return { injectedMs: 150, observed };
}

export async function measureInput(page: Page, reportCount: (count: number) => void) {
  const editor = page.locator('#prompt-input');
  const { phaseStart, samplesBefore } = await page.evaluate(() => ({
    phaseStart: performance.now(),
    samplesBefore: window.__atelierSessionPerformance.inputFrames.length,
  }));
  await editor.fill('');
  for (let index = 0; index < samplesPerInteraction; index++) {
    await editor.focus();
    await page.evaluate(() => {
      window.__atelierSessionPerformance.acceptingInput = true;
    });
    await page.keyboard.press(String(index % 10));
    await page.waitForFunction(
      () => !window.__atelierSessionPerformance.acceptingInput,
      undefined,
      {
        timeout: 8_000,
      },
    );
    reportCount(index + 1);
  }
  assert.equal(
    (await editor.textContent())?.length,
    samplesPerInteraction,
    'All trusted keystrokes must update the draft',
  );
  const data = await page.evaluate(
    ({ phaseStart, samplesBefore }) => {
      const probe = window.__atelierSessionPerformance;
      return {
        phaseStart,
        phaseEnd: performance.now(),
        frames: probe.inputFrames.slice(samplesBefore),
        longTasks: probe.longTasks.filter(({ at }) => at >= phaseStart),
      };
    },
    { phaseStart, samplesBefore },
  );
  assert.equal(data.frames.length, samplesPerInteraction);
  await editor.fill('');
  const summary = percentiles(data.frames.map(({ ms }) => ms));
  return { ...data, summary, warning: (summary.p95 ?? 0) > interactionBudgetMs };
}

export async function measureActiveScroll(
  page: Page,
  cdp: CDPSession,
  reportCount: (count: number) => void,
) {
  const conversation = page.locator('.main .chat-conversation');
  const box = await conversation.boundingBox();
  assert.ok(box, 'Conversation scroller must be on screen');
  const phaseStart = await page.evaluate(() => performance.now());
  const frames: Frame[] = [];
  for (let gesture = 0; gesture < 4 && frames.length < samplesPerInteraction; gesture++) {
    const distance = await conversation.evaluate((element) => {
      const position = element.scrollTop;
      const available = element.scrollHeight - element.clientHeight;
      const direction = position > available / 2 ? 1 : -1;
      return direction * Math.min(1_800, Math.floor(available * 0.45));
    });
    assert.ok(Math.abs(distance) >= 20, 'Expected a scrollable transcript');
    await conversation.evaluate((element) => {
      const initialTop = element.scrollTop;
      const probe = window.__atelierSessionPerformance;
      let previous: number | undefined;
      const capture = {
        active: true,
        frames: [] as Frame[],
        sample(at: number) {
          if (!capture.active) return;
          if (previous !== undefined) capture.frames.push({ at, ms: at - previous });
          if (previous !== undefined || element.scrollTop !== initialTop) previous = at;
          requestAnimationFrame((next) => capture.sample(next));
        },
      };
      probe.scrollCapture = capture;
      requestAnimationFrame((at) => capture.sample(at));
    });
    await cdp.send('Input.synthesizeScrollGesture', {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
      yDistance: distance,
      speed: Math.max(40, Math.round(Math.abs(distance) / 2.4)),
      preventFling: true,
      gestureSourceType: 'mouse',
    });
    frames.push(
      ...(await page.evaluate(() => {
        const capture = window.__atelierSessionPerformance.scrollCapture;
        if (!capture) return [];
        capture.active = false;
        return capture.frames;
      })),
    );
    reportCount(frames.length);
  }
  assert.ok(
    frames.length >= samplesPerInteraction,
    `Expected at least 100 active scroll intervals, received ${frames.length}`,
  );
  const phaseEnd = await page.evaluate(() => performance.now());
  const longTasks = await page.evaluate(
    ({ phaseStart, phaseEnd }) =>
      window.__atelierSessionPerformance.longTasks.filter(
        ({ at }) => at >= phaseStart && at <= phaseEnd,
      ),
    { phaseStart, phaseEnd },
  );
  const summary = percentiles(frames.map(({ ms }) => ms));
  const goToLatest = page.locator('.main .chat-conversation .new-messages');
  if (await goToLatest.isVisible()) await goToLatest.click();
  return {
    phaseStart,
    phaseEnd,
    frames,
    summary,
    longTasks,
    warning: (summary.p95 ?? 0) > interactionBudgetMs,
  };
}

export async function collectBrowserTiming(page: Page, sessionId: string) {
  return page.evaluate((id) => {
    const probe = window.__atelierSessionPerformance;
    const path = '/api/sessions/' + id;
    return {
      timeOrigin: performance.timeOrigin,
      domElements: document.querySelectorAll('*').length,
      updates: probe.updates,
      decode: probe.decodes.filter(({ url }) => new URL(url).pathname === path),
      network: performance
        .getEntriesByType('resource')
        .filter(
          (entry): entry is PerformanceResourceTiming =>
            entry instanceof PerformanceResourceTiming && new URL(entry.name).pathname === path,
        )
        .map(({ startTime, responseStart, responseEnd, transferSize, decodedBodySize }) => ({
          startTime,
          responseStart,
          responseEnd,
          transferSize,
          decodedBodySize,
        })),
    };
  }, sessionId);
}
