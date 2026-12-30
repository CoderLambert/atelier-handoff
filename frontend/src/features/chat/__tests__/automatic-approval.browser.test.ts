/**
 * @file 验证运行模式选择器在真实浏览器中的切换与权限边界约束。
 * @implementation 通过 Playwright component project 检查本机信任、受控修改、全工具自动化及只读画像下的菜单选项与草稿状态。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { ComposerModeSelector } from '@features/chat/mode-selector';
  import { composerMode, withComposerMode } from '@features/chat/run/mode';

  function App() {
    const [draft, setDraft] = useState({
      text: '',
      contextPaths: [],
      attachmentIds: [],
      mode: 'edit',
      executionPreference: 'native-v1',
    });
    const [available, setAvailable] = useState(true);
    const [readonly, setReadonly] = useState(false);
    window.configureFixture = (nextAvailable, nextReadonly) => {
      setAvailable(nextAvailable);
      setReadonly(nextReadonly);
    };
    return (
      <>
        <ComposerModeSelector
          mode={composerMode(draft, readonly, available)}
          nativeExecution={available}
          readonlyProfile={readonly}
          disabled={false}
          onModeChange={(mode) => setDraft((previous) => withComposerMode(previous, mode))}
        />
        <output id="draft">{JSON.stringify(draft)}</output>
      </>
    );
  }

  createRoot(document.getElementById('app')).render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );
`;

test('native mode menu explicitly switches to controlled and follows authoritative availability and profile scope', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    entryCode: ENTRY_CODE,
  });

  try {
    const selector = page.getByRole('combobox', { name: '运行模式', exact: true });
    await selector.waitFor();
    expect(await selector.innerText()).toMatch(/本机信任/);

    await selector.click();
    await page.getByRole('option', { name: /^受控修改/ }).click();
    expect(await selector.innerText()).toMatch(/受控修改/);
    expect(await page.locator('#draft').innerText()).toMatch(/project-v1/);

    await selector.click();
    await page.getByRole('option', { name: /^本机信任/ }).click();
    expect(await page.locator('#draft').innerText()).toMatch(/native-v1/);

    await page.evaluate('window.configureFixture(false, false)');
    await selector.click();
    expect(await page.getByRole('option', { name: /^本机信任/ }).count()).toBe(0);
    await page.keyboard.press('Escape');
    expect(await selector.innerText()).toMatch(/受控修改/);

    await selector.click();
    await page.getByRole('option', { name: /^全工具自动化/ }).click();
    expect(await selector.innerText()).toMatch(/全工具自动化/);
    expect(await page.getByRole('button', { name: /全网搜索 Skill/ }).count()).toBe(0);

    await page.evaluate('window.configureFixture(true, true)');
    await selector.click();
    expect(await page.getByRole('option', { name: /^本机信任/ }).count()).toBe(0);
    expect(
      await page.getByRole('option', { name: /^受控修改/ }).getAttribute('aria-disabled'),
    ).toBe('true');
    await page.keyboard.press('Escape');
    expect(await selector.innerText()).toMatch(/只读/);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
