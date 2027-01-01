/**
 * @file 在 Chromium 中验证多会话布局的几何、输入与焦点。
 * @implementation 使用真实分隔条、主题、双语词条和键盘菜单，测试进程内 SG01 布局动作。
 * @updated 2027-01-01T16:44:51+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const entryCode = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { uiI18n } from '@/i18n';
  import { reduceGrid, restoreGrid } from '@/app/workspace/session-grid/model';
  import { SessionGridPanes, SessionGridPresetButton } from '@/app/workspace/session-grid/panes';

  void uiI18n.changeLanguage(document.documentElement.lang);
  const context = { projectId: 'project', initialSessionId: 'alpha', sessionAccess: () => 'available', gitAccess: () => 'available' };
  const title = id => id === 'alpha' ? 'Alpha ' + 'long session title '.repeat(12) : id;
  function App() {
    const [layout, setLayout] = useState(() => restoreGrid(context, null));
    const dispatch = action => setLayout(previous => reduceGrid(previous, action, context));
    const [insufficient, setInsufficient] = useState(false);
    return <TooltipProvider>
      <main className="flex flex-col bg-background text-foreground" style={{width: '100vw', height: '100vh'}}>
        <header className="flex h-10 shrink-0 items-center gap-1 px-2">
          <SessionGridPresetButton layout={layout} dispatch={dispatch} />
          <button onClick={() => {
            dispatch({ type: 'open', paneId: layout.focus, sessionId: 'beta' });
            dispatch({ type: 'open', paneId: layout.focus, sessionId: 'gamma' });
          }}>Seed</button>
        </header>
        <div data-testid="grid-shell" className="flex min-h-0 min-w-0 flex-1" data-insufficient={insufficient}>
          <SessionGridPanes layout={layout} dispatch={dispatch} tabLabel={title}
            onInsufficientSpaceChange={setInsufficient}
            onSelectSession={id => dispatch({ type: 'open', paneId: id, sessionId: 'delta' })}
            renderContent={(pane) => <article data-session-content={pane.active}
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <pre className="min-h-0 overflow-auto">{'Long code line '.repeat(150)}</pre>
              <input aria-label={'Composer ' + pane.active} className="mt-auto" />
            </article>}
          />
        </div>
      </main>
      <output hidden data-testid="layout">{JSON.stringify(layout)}</output>
    </TooltipProvider>;
  }
  createRoot(document.getElementById('app')).render(<App />);
`;

const source = path.join(FRONTEND_ROOT, 'src');

async function gridStyles() {
  const utilities = await compile(readResolvedCss(path.join(source, 'styles.css')), {
    base: source,
    onDependency() {},
  });
  const files = [
    ...['button', 'dropdown-menu', 'tooltip'].map((name) => `components/ui/${name}.tsx`),
    ...['pane-menu', 'pane-view', 'session-grid-panes', 'split-view'].map(
      (name) => `app/workspace/session-grid/panes/${name}.tsx`,
    ),
  ].map((file) => readFileSync(path.join(source, file), 'utf8'));
  return utilities.build(
    [entryCode, ...files].flatMap((text) =>
      Array.from(text.matchAll(/['"]([^'"\n]+)['"]/g), (match) => match[1] ?? '').flatMap((value) =>
        value.split(/\s+/),
      ),
    ),
  );
}

const presetLabels = [
  ['Single pane', '单栏', 1],
  ['Two columns', '左右双栏', 2],
  ['Three columns', '三栏', 3],
  ['Main and two stacked panes', '一主两辅', 3],
  ['Four panes', '四宫格', 4],
  ['Six panes', '六宫格', 6],
] as const;

test('all six layouts fit three desktop sizes in both themes and preserve sessions', async ({
  mountBundle,
  page,
}) => {
  const styles = await gridStyles();
  for (const [language, theme] of [
    ['en', 'classic'],
    ['zh-CN', 'midnight'],
  ] as const) {
    await mountBundle({
      entryCode,
      htmlLang: language,
      headHtml: `<style>${styles}</style><script>document.documentElement.dataset.theme = '${theme}'</script>`,
    });
    const grid = page.locator('[data-session-grid]');
    const pane = grid.locator('[data-session-grid-pane]');
    await expect(pane).toHaveCount(1);
    await expect(grid.getByRole('tablist')).toHaveCount(0);
    await page.getByRole('button', { name: 'Seed' }).click();
    for (const [width, height] of [
      [1280, 800],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const [en, zh, count] of presetLabels) {
        await page.getByRole('button', { name: /Session layout|分屏布局/ }).click();
        await page
          .getByRole('menuitem', { name: language === 'en' ? en : zh, exact: true })
          .click();
        await expect(pane).toHaveCount(count);
        await expect(pane.locator('[data-session-content="gamma"]')).toHaveCount(1);
        await expect(grid.locator('[data-focused="true"][data-session-grid-pane]')).toHaveCount(1);
        expect(
          await pane.evaluateAll((panes) => {
            const bounds = panes.map((item) => item.getBoundingClientRect());
            return panes.every((item, i) => {
              const rect = bounds[i];
              if (!rect || rect.width < 239 || rect.height < 179) return false;
              return (
                item.scrollWidth <= item.clientWidth &&
                bounds.every(
                  (other, j) =>
                    i === j ||
                    rect.left >= other.right ||
                    rect.right <= other.left ||
                    rect.top >= other.bottom ||
                    rect.bottom <= other.top,
                )
              );
            });
          }),
        ).toBe(true);
      }
    }
  }
});

test('focus, drag cancel, close/undo, split, resize and restore use one controlled layout', async ({
  mountBundle,
  page,
}) => {
  await mountBundle({
    entryCode,
    htmlLang: 'en',
    headHtml: `<style>${await gridStyles()}</style>`,
  });
  const grid = page.locator('[data-session-grid]');
  const panes = grid.locator('[data-session-grid-pane]');
  const first = panes.first();
  const last = panes.last();
  const alpha = grid.getByRole('tab', { name: /^Alpha/ });
  const gamma = grid.getByRole('tab', { name: 'gamma' });
  const preset = page.getByRole('button', { name: 'Session layout' });
  const saved = page.getByTestId('layout');

  await page.getByRole('button', { name: 'Seed' }).click();
  await preset.press('Enter');
  await page.getByRole('menuitem', { name: 'Two columns' }).press('Enter');
  await expect(panes).toHaveCount(2);
  await first.getByRole('textbox').focus();
  await expect(first).toHaveAttribute('data-focused', 'true');

  const original = await saved.textContent();
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await alpha.dispatchEvent('dragstart', { dataTransfer: transfer });
  await alpha.dispatchEvent('dragend', { dataTransfer: transfer });
  await last.dispatchEvent('drop', { dataTransfer: transfer });
  await expect(saved).toHaveText(original ?? '');

  await alpha.dragTo(gamma);
  await expect(last.getByRole('tab', { name: /^Alpha/ })).toHaveAttribute('aria-selected', 'true');
  await expect(last).toHaveAttribute('data-focused', 'true');
  await alpha.press('ArrowRight');
  await expect(gamma).toBeFocused();
  await expect(gamma).toHaveAttribute('aria-selected', 'true');
  await gamma.press('Delete');
  await expect(gamma).toHaveCount(0);
  await last.getByRole('button', { name: 'Reopen closed tab' }).click();
  await expect(gamma).toHaveAttribute('aria-selected', 'true');

  const splitter = grid.getByRole('separator').first();
  await splitter.press('ArrowRight');
  await expect(saved).not.toContainText('"ratio":0.5,');
  await splitter.dblclick();
  await expect(saved).toContainText('"ratio":0.5,');

  await last.getByRole('button', { name: 'Pane actions' }).click();
  await page.getByRole('menuitem', { name: 'Maximize pane' }).click();
  await expect(panes).toHaveCount(1);
  await first.getByRole('button', { name: 'Pane actions' }).click();
  await page.getByRole('menuitem', { name: 'Restore splits' }).click();
  await expect(panes).toHaveCount(2);

  const firstPaneId = await first.getAttribute('data-session-grid-pane');
  await first.locator('[data-session-grid-pane-drag]').dragTo(last);
  await expect(last).toHaveAttribute('data-session-grid-pane', firstPaneId ?? '');
  await last.getByRole('button', { name: 'Pane actions' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Merge into' }).press('ArrowRight');
  await page.getByRole('menuitem', { name: 'Pane 1' }).press('Enter');
  await expect(panes).toHaveCount(1);
  await expect(alpha).toHaveCount(1);
  await expect(gamma).toHaveCount(1);

  await preset.click();
  await page.getByRole('menuitem', { name: 'Two columns' }).click();
  await expect(panes).toHaveCount(2);
  await last.getByRole('button', { name: 'Pane actions' }).click();
  await page.getByRole('menuitem', { name: 'Split down' }).click();
  await expect(panes).toHaveCount(3);
  await last.getByRole('button', { name: 'Choose a session' }).click();
  await expect(last.getByRole('textbox', { name: 'Composer delta' })).toBeVisible();

  await page.setViewportSize({ width: 430, height: 500 });
  await expect(page.getByTestId('grid-shell')).toHaveAttribute('data-insufficient', 'true');
  await expect(panes).toHaveCount(1);
  await expect(first.getByRole('textbox', { name: 'Composer delta' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId('grid-shell')).toHaveAttribute('data-insufficient', 'false');
  await expect(panes).toHaveCount(3);
});
