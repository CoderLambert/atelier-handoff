/**
 * @file 通过隔离生产 Electron 验证项目内分栏、焦点与路由恢复。
 * @implementation 通过布局菜单和选择器切换并检查草稿，逐项确认六个独立正文与唯一输入框，拒绝模型写请求。
 * @updated 2027-01-01T16:57:00+08:00
 */
import { percentiles } from '#e2e/session-performance/browser-probe.js';
import { equal, ok } from 'node:assert/strict';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { makeTenHistoryFixture } from './ten-fixture.js';
import { historyRow } from './ten-click.js';

const profile = process.argv.includes('--large') ? 'large' : 'tiny';
const fixture = makeTenHistoryFixture(profile);
let launched = 0;
const runtime = await startElectronRuntime(
  async (paths) => {
    await fixture.seed(paths);
    launched = performance.now();
  },
  profile === 'large' ? 90000 : undefined,
);
const launchMs = performance.now() - launched;
console.error('Launch including migration (ms)', launchMs);
const page = runtime.initialPage;
try {
  ok(page);
  page.setDefaultTimeout(7000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  await page.setViewportSize({ width: 1920, height: 1080 });
  const first = fixture.sessions[0];
  ok(first);
  await historyRow(page, fixture.emptyId).click();
  if (!(await historyRow(page, first.id).count())) await page.locator('.sidebar-see-all').click();
  await historyRow(page, first.id).click();
  await page.getByText(first.marker, { exact: true }).waitFor();
  const choose = async (name: RegExp) => {
    await page.getByRole('button', { name: /分屏布局|Session layout/ }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  await choose(/六宫格|Six panes/);
  const panes = page.locator('[data-session-grid-pane]');
  await panes.nth(5).waitFor();
  for (const [i, s] of fixture.sessions.slice(1, 6).entries()) {
    await panes
      .nth(i + 1)
      .getByRole('button', { name: /选择会话|Choose a session/ })
      .last()
      .click();
    await page.getByRole('dialog').getByText(s.fixture.session.title, { exact: true }).click();
    await panes
      .nth(i + 1)
      .getByText(s.marker, { exact: true })
      .waitFor();
  }
  const verify = async () => {
    await panes.nth(5).waitFor();
    for (const [i, s] of fixture.sessions.slice(0, 6).entries()) {
      const marker = panes.nth(i).getByText(s.marker, { exact: true });
      await marker.waitFor();
      await page.waitForFunction(
        (el) => {
          const box = el.getBoundingClientRect();
          const parent = el.closest('[data-transcript-viewport]')?.getBoundingClientRect();
          return (
            parent &&
            box.top < parent.bottom &&
            box.bottom > parent.top &&
            box.left < parent.right &&
            box.right > parent.left
          );
        },
        await marker.elementHandle(),
      );
    }
    equal(await page.locator('#prompt-input').count(), 1);
  };
  await verify();
  const editor = page.locator('#prompt-input');
  await editor.fill('draft-six');
  await historyRow(page, first.id).click();
  await panes.first().locator('#prompt-input').waitFor();
  ok(!(await editor.innerText()).includes('draft-six'));
  const sixth = fixture.sessions[5];
  ok(sixth);
  await historyRow(page, sixth.id).click();
  await panes.nth(5).locator('#prompt-input').waitFor();
  await page.waitForFunction(() =>
    document.querySelector('#prompt-input')?.textContent?.includes('draft-six'),
  );
  const switches: number[] = [];
  if (process.argv.includes('--switches')) {
    for (let n = 0; n < 100; n++) {
      const index = n % 2 === 0 ? 0 : 5;
      const target = fixture.sessions[index];
      ok(target);
      const ms = await panes
        .nth(index)
        .getByRole('tab')
        .evaluate(
          async (tab, { id, draft }) => {
            const start = performance.now();
            (tab as HTMLElement).click();
            let frames = 0;
            while (performance.now() - start < 5000) {
              await new Promise<void>((resolve) => {
                requestAnimationFrame(() => resolve());
              });
              const pane = document.querySelector('[data-session-grid-pane][data-focused="true"]');
              const input = pane?.querySelector('#prompt-input');
              const body = pane?.querySelector('#conversation-content [data-session-id]');
              if (
                input instanceof HTMLElement &&
                input.isContentEditable &&
                body?.getAttribute('data-session-id') === id
              ) {
                if (!draft && input.innerText.includes('draft-six'))
                  throw new Error('Draft crossed session');
                if (draft && !input.innerText.includes('draft-six')) {
                  frames = 0;
                  continue;
                }
                if (++frames === 3) return performance.now() - start;
              } else frames = 0;
            }
            throw new Error('Focus did not restore the expected session and draft');
          },
          { id: target.id, draft: index === 5 },
        );
      switches.push(ms);
    }
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await verify();
  await choose(/单栏|Single pane/);
  await panes.nth(1).waitFor({ state: 'detached' });
  await page.locator('#prompt-input').waitFor();
  equal(errors.length, 0);
  equal(runtime.mockGateway.requests.filter((r) => !['GET', 'HEAD'].includes(r.method)).length, 0);
  console.log(
    JSON.stringify({
      profile,
      launchMs,
      visible: 6,
      restored: true,
      switchMs: percentiles(switches),
      errors,
    }),
  );
} catch (error) {
  console.error(
    await page
      ?.locator('body')
      .innerText()
      .then((s) => s.slice(0, 500)),
  );
  throw error;
} finally {
  await runtime.close();
}
