/**
 * @file 测量真实 Electron 历史列表点击到目标尾部正文进入视口的时间。
 * @implementation 捕获可信鼠标点击，在渲染器内等候目标会话、消息与正文同时可见，记录首个匹配帧。
 * @updated 2027-01-01T17:20:00+08:00
 */
import { equal } from 'node:assert/strict';
import type { Page } from '@playwright/test';

const timeout = 15_000;

export function historyRow(page: Page, id: string) {
  return page.locator(`[data-session-node="${id}"] .history-item`);
}

export async function clickToTail(
  page: Page,
  target: { id: string; tailMessageId: string; marker: string },
) {
  const row = historyRow(page, target.id);
  const thread = `#conversation-content [data-session-id="${target.id}"]`;
  equal(await page.locator(thread).count(), 0, 'The next session must be closed before clicking');
  await row.evaluate(
    (element, { selector, marker }) => {
      const root = document.documentElement;
      delete root.dataset.sp12TailMs;
      document.addEventListener(
        'click',
        async (event) => {
          if (!event.isTrusted || !event.composedPath().includes(element)) return;
          while (performance.now() - event.timeStamp < 15_000) {
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => resolve());
            });
            const viewport = document.querySelector(
              '#conversation-content[data-transcript-viewport]',
            );
            const message = document.querySelector(selector);
            const clip = viewport?.getBoundingClientRect();
            const paragraph = [...(message?.querySelectorAll('p') ?? [])].find(
              (candidate) => candidate.textContent?.trim() === marker,
            );
            const bounds = paragraph?.getBoundingClientRect();
            if (
              clip &&
              paragraph &&
              bounds &&
              bounds.height > 0 &&
              bounds.bottom > Math.max(0, clip.top) &&
              bounds.top < Math.min(innerHeight, clip.bottom) &&
              bounds.right > Math.max(0, clip.left) &&
              bounds.left < Math.min(innerWidth, clip.right) &&
              getComputedStyle(paragraph).visibility === 'visible'
            ) {
              root.dataset.sp12TailMs = String(performance.now() - event.timeStamp);
              return;
            }
          }
        },
        { capture: true, once: true },
      );
    },
    { selector: `${thread} [data-message-id="${target.tailMessageId}"]`, marker: target.marker },
    { timeout },
  );
  await row.click({ timeout });
  const handle = await page.waitForFunction(
    () => document.documentElement.dataset.sp12TailMs,
    undefined,
    { timeout },
  );
  try {
    return Number(await handle.jsonValue());
  } finally {
    await handle.dispose();
  }
}
