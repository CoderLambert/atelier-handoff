/**
 * @file 验证虚拟时间线的真实布局、分页锚点及焦点。
 * @implementation 在 1280×720 Chromium 中用 608px 消息视口驱动翻页、分栏与跳转。
 * @updated 2027-01-01T16:44:00+08:00
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const css = readFileSync(new URL('../../styles/virtual-thread.css', import.meta.url), 'utf8');

const fixture = (startAtEnd = false) => `
  import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { VirtualThread } from '@features/chat/transcript/virtual-thread';

  function Fixture() {
    const viewport = useRef(null);
    const [begin, setBegin] = useState(100);
    const [narrow, setNarrow] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [jump, setJump] = useState();
    useLayoutEffect(() => {
      if (${startAtEnd}) viewport.current.scrollTop = viewport.current.scrollHeight;
    }, []);
    const projection = useMemo(() => {
      const rows = Array.from({ length: 5200 - begin }, (_, index) => ({
        key: 'm'+(begin+index), estimate: 52, kind: 'legacy',
      }));
      return { rows, messages: new Map(rows.map((row, i) => [row.key, i])) };
    }, [begin]);
    return (
      <>
        <button id="split" onClick={() => setNarrow(true)}>Split</button>
        <button id="jump" onClick={() => setJump({
          messageId: 'm4500', complete: node => {
            node.dataset.jumpTarget = 'true';
            node.tabIndex = -1;
            node.focus({ preventScroll: true });
          },
        })}>Jump</button>
        <button id="bottom" onClick={() => { viewport.current.scrollTop = viewport.current.scrollHeight }}>Bottom</button>
        <div id="viewport" data-page-start={begin} data-transcript-viewport ref={viewport} style={{ height: 608, width: narrow ? 320 : 760, overflow: 'auto', overflowAnchor: 'none' }}>
          <VirtualThread
            startAtEnd={${startAtEnd}}
            viewport={viewport}
            projection={projection}
            jump={jump}
            hasOlder={begin > 0}
            hasNewer={false}
            isFetching={false}
            onLoadOlder={() => setBegin(0)}
            onLoadNewer={() => {}}
            render={(row) => (
              <article data-message-id={row.key} style={{ padding: 4 }}>
                <button onClick={() => window.setTimeout(() => setExpanded(true), 40)}>{row.key}</button>
                <div style={{ font: '16px monospace', lineHeight: '24px' }}>
                  Test message wraps as the right-hand split opens. Repeat for a second line in the narrow layout.
                </div>
                {row.key === 'm4498' && expanded ? <div style={{ height: 440 }} /> : null}
              </article>
            )}
          />
        </div>
      </>
    );
  }
  createRoot(document.getElementById('root')).render(<Fixture />);
`;

test('virtual timeline retains the reading anchor across prepend, reflow and asynchronous growth', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const mounted = await mountComponentBundle(page, {
    headHtml: `<style>${css}</style>`,
    bodyHtml: '<div id="root"></div>',
    entryCode: fixture(),
  });
  try {
    const viewport = page.locator('#viewport');
    const getTop = (key: string) =>
      page
        .locator(`[data-message-id="${key}"]`)
        .evaluate((entry) => entry.getBoundingClientRect().top);
    await expect(page.getByRole('button', { name: 'm100', exact: true })).toBeVisible();
    expect(await viewport.evaluate((element) => element.clientHeight)).toBe(608);
    await viewport.evaluate((element) => (element.scrollTop = 100));
    await expect
      .poll(() => viewport.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(4900);
    await expect(page.locator('.virtual-thread-row')).not.toHaveCount(5100);
    expect(await page.locator('.virtual-thread-row').count()).toBeLessThan(40);

    await page.locator('#jump').click();
    await expect(page.locator('[data-message-id="m4500"]')).toBeFocused();
    const initial = await getTop('m4500');
    await page.locator('#split').click();
    await expect
      .poll(async () => Math.abs((await getTop('m4500')) - initial))
      .toBeLessThanOrEqual(4);

    const toggle = page.getByRole('button', { name: 'm4498', exact: true });
    // Programmatic activation avoids Playwright scrolling an overscan row into view.
    await toggle.evaluate((element) => {
      if (element instanceof HTMLButtonElement) element.click();
    });
    await expect(toggle.locator('..').locator('div').last()).toHaveCSS('height', '440px');
    await expect
      .poll(async () => Math.abs((await getTop('m4500')) - initial))
      .toBeLessThanOrEqual(4);

    await page.locator('[data-message-id="m4500"]').focus();
    await viewport.evaluate((element) => (element.scrollTop += 1800));
    await expect(page.locator('[data-message-id="m4500"]')).toBeFocused();
    expect(await page.locator('.virtual-thread-row').count()).toBeLessThan(40);

    const motion = await viewport.evaluate(async (element) => {
      const samples: number[] = [];
      let previous = await new Promise<number>(requestAnimationFrame);
      let peakRows = 0;
      for (let i = 0; i < 90; i++) {
        element.scrollTop += i < 45 ? 135 : -135;
        const time = await new Promise<number>(requestAnimationFrame);
        samples.push(time - previous);
        previous = time;
        peakRows = Math.max(peakRows, element.querySelectorAll('.virtual-thread-row').length);
      }
      samples.sort((a, b) => a - b);
      return { p95: samples[85], sampleCount: samples.length, peakRows };
    });
    await test.info().attach('virtual-thread-motion', {
      body: JSON.stringify(motion),
      contentType: 'application/json',
    });
    expect(motion.sampleCount).toBe(90);
    expect(motion.peakRows).toBeLessThan(40);

    await page.locator('#bottom').click();
    await expect(page.getByRole('button', { name: 'm5199', exact: true })).toBeInViewport();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('a tail window starts in view without mounting its head or requesting older pages', async ({
  page,
}) => {
  const mounted = await mountComponentBundle(page, {
    headHtml: `<style>${css}</style>`,
    bodyHtml: '<div id="root"></div>',
    entryCode:
      fixture(true) +
      `
      const head = '[data-message-id="m100"]';
      document.body.dataset.headMounted = 'false';
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches(head) || node.querySelector(head)))
              document.body.dataset.headMounted = 'true';
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    `,
  });
  try {
    await expect(page.getByRole('button', { name: 'm5199', exact: true })).toBeInViewport();
    expect(await page.locator('body').getAttribute('data-head-mounted')).toBe('false');
    await expect(page.locator('#viewport')).toHaveAttribute('data-page-start', '100');
    expect(await page.locator('.virtual-thread-row').count()).toBeLessThan(40);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
