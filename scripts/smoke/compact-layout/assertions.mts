/**
 * @file 紧凑布局验收的视口几何断言、交互焦点验证与截图采集。
 * @implementation 覆盖首条会话位置、顶栏与底部导航、原地搜索、项目/会话切换、侧栏折叠、标签键盘导航、草稿保留与 800px 浏览器面板场景。
 * @updated 2026-12-29T21:14:00-06:00
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from 'playwright-core';
import {
  artifact,
  type CaseResult,
  config,
  draftText,
  failedRun,
  firstId,
  firstProject,
  labels,
  longTitle,
  otherId,
  otherProject,
  secondId,
} from './fixtures.mjs';

async function focused(locator: Locator) {
  await locator.waitFor({ state: 'visible' });
  await locator.page().waitForFunction(
    (selector) => document.activeElement?.matches(selector),
    await locator.evaluate((element) => {
      element.setAttribute('data-compact-focus-target', 'true');
      return '[data-compact-focus-target="true"]';
    }),
  );
  assert.equal(await locator.evaluate((element) => element === document.activeElement), true);
  await locator.evaluate((element) => element.removeAttribute('data-compact-focus-target'));
}

async function within(locator: Locator, boundary: Locator) {
  const box = await locator.boundingBox();
  const outer = await boundary.boundingBox();
  assert.ok(box && outer);
  assert.ok(
    box.x >= outer.x - 1 && box.x + box.width <= outer.x + outer.width + 1,
    JSON.stringify({ box, outer }),
  );
  assert.ok(
    box.y >= outer.y - 1 && box.y + box.height <= outer.y + outer.height + 1,
    JSON.stringify({ box, outer }),
  );
}

export async function screenshot(page: Page, path: string) {
  await page.mouse.move(1, 1);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path });
}

export async function checkCase(
  application: ElectronApplication,
  page: Page,
  origin: string,
  evidence: string,
  result: CaseResult,
  resetFixtureState: () => void,
) {
  const t = labels[result.locale];
  resetFixtureState();
  await application.evaluate(
    ({ BrowserWindow }, size) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error('No isolated Electron window');
      window.setContentSize(size.width, size.height);
    },
    { width: result.width, height: result.height },
  );
  await page.goto(
    `${origin}/compact-layout?locale=${result.locale}&size=${result.width}x${result.height}#/sessions/${firstId}`,
  );
  await page.waitForFunction((size) => innerWidth === size.width && innerHeight === size.height, {
    width: result.width,
    height: result.height,
  });
  const navigation = page.getByRole('navigation', { name: t.navigation, exact: true });
  const topbar = page.locator('.topbar');
  const footer = navigation.locator('.sidebar-bottom');
  const firstRow = navigation.locator('.history-item').first();
  const firstSession = navigation.locator(`[data-session-node="${firstId}"] .history-item`).first();
  const secondSession = navigation
    .locator(`[data-session-node="${secondId}"] .history-item`)
    .first();
  const otherSession = navigation.locator(`[data-session-node="${otherId}"] .history-item`).first();
  const menu = navigation.getByRole('button', { name: t.menu, exact: true });
  const search = navigation.getByRole('button', { name: t.search, exact: true });
  const input = navigation.getByRole('searchbox', { name: t.search, exact: true });
  const composer = page.locator('#prompt-input');
  await firstRow.waitFor();
  await composer.waitFor();
  const thread = page.getByRole('region', { name: t.currentConversation, exact: true });
  const previewArtifact = thread.getByRole('button', { name: t.previewArtifact, exact: true });
  await previewArtifact.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const geometry = await page.evaluate(() => {
    const row = document.querySelector('.history-item')?.getBoundingClientRect();
    const top = document.querySelector('.topbar')?.getBoundingClientRect();
    const side = document.querySelector('.atelier-sidebar')?.getBoundingClientRect();
    const bottom = document.querySelector('.sidebar-bottom')?.getBoundingClientRect();
    const conversation = document.querySelector('.chat-conversation')?.getBoundingClientRect();
    const composer = document.querySelector('.chat-composer')?.getBoundingClientRect();
    if (!row || !top || !side || !bottom || !conversation || !composer)
      throw new Error('Workspace geometry is missing');
    return {
      firstSessionTop: row.top,
      topbarHeight: top.height,
      sidebarWidth: side.width,
      footerBottom: bottom.bottom,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      messageViewportHeight: conversation.height,
      composerBottom: composer.bottom,
    };
  });
  result.measurements = geometry;
  result.conversationRows = await page
    .locator('.conversation-screen')
    .evaluate((element) => getComputedStyle(element).gridTemplateRows);
  result.screenshot = `${result.locale}-${result.width}x${result.height}.png`;
  await screenshot(page, join(evidence, result.screenshot));
  assert.equal(geometry.viewportWidth, result.width);
  assert.equal(geometry.viewportHeight, result.height);
  assert.ok(
    geometry.firstSessionTop <= 360,
    `First session starts at ${geometry.firstSessionTop}px`,
  );
  assert.equal(geometry.topbarHeight, 48);
  assert.ok(result.height - geometry.footerBottom <= 12);
  result.checks.push('first session ≤360px; 48px topbar; footer at window bottom');
  assert.ok(
    geometry.messageViewportHeight >= result.height / 2,
    `Message viewport collapsed to ${geometry.messageViewportHeight}px; rows: ${result.conversationRows}`,
  );
  assert.ok(
    geometry.composerBottom >= result.height - 48,
    `Composer ends at ${geometry.composerBottom}px in a ${result.height}px window`,
  );
  result.checks.push('message viewport uses the available height and composer stays at the bottom');
  const successSummary = thread.locator('.run-summary');
  assert.equal(await successSummary.count(), 1);
  await successSummary.getByText(t.toolSummary, { exact: true }).waitFor();
  assert.equal(await thread.locator('.run-recovery').count(), 0);
  assert.equal(await thread.getByRole('button', { name: t.viewTrace, exact: true }).count(), 1);
  assert.equal(
    await thread.getByRole('button', { name: t.viewTrace, exact: true }).isEnabled(),
    true,
  );
  await within(previewArtifact, thread);
  const download = thread.getByRole('link', { name: t.downloadArtifact, exact: true });
  await download.waitFor();
  assert.equal(await download.getAttribute('href'), `/api/artifacts/${artifact.id}/download`);
  result.checks.push(
    'successful tool receipt has one trace action and no duplicate result card; compact artifact row is visible',
  );

  for (const name of [t.artifacts, t.runs]) {
    assert.equal(await footer.getByRole('button', { name, exact: true }).count(), 0);
  }
  const primaryNav = navigation.locator('.sidebar-nav-section');
  for (const name of [t.extensions, t.agents]) {
    const button = primaryNav.getByRole('button', { name, exact: true });
    await within(button, navigation);
    assert.equal(await button.locator('svg').count(), 1);
  }
  const settingsButton = footer.getByRole('button', { name: t.settings, exact: true });
  await within(settingsButton, navigation);
  assert.equal(await settingsButton.locator('svg').count(), 1);
  assert.equal(
    await footer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    true,
  );
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(
    await topbar.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    true,
  );
  assert.equal(await page.getByRole('heading', { name: longTitle, exact: true }).count(), 1);
  assert.equal(
    await topbar.getByRole('heading', { name: longTitle, exact: true }).getAttribute('title'),
    longTitle,
  );
  result.checks.push(
    'bottom navigation icons have names; long title does not duplicate or overflow',
  );

  const toolbarBefore = await navigation.locator('.sidebar-toolbar').boundingBox();
  await search.click();
  await focused(input);
  const toolbarDuring = await navigation.locator('.sidebar-toolbar').boundingBox();
  assert.deepEqual(toolbarDuring, toolbarBefore, 'Search must replace the existing toolbar row');
  await input.fill('Beta');
  await firstSession.waitFor({ state: 'hidden' });
  await otherSession.waitFor();
  await input.press('Escape');
  await input.waitFor({ state: 'hidden' });
  await focused(search);
  await firstSession.waitFor();
  await search.click();
  assert.equal(await input.inputValue(), '');
  await input.fill('not-a-fixture-session');
  await navigation.getByRole('button', { name: t.closeSearch, exact: true }).click();
  await focused(search);
  await firstSession.waitFor();
  result.checks.push('in-place search autofocus, filtering, Escape/button clear and focus return');

  await menu.click();
  await page.getByRole('menuitem', { name: t.all, exact: true }).waitFor();
  await page.getByRole('menuitem', { name: t.projects, exact: true }).click();
  const projectDialog = page.getByRole('dialog', { name: t.projectDialog, exact: true });
  await projectDialog.waitFor();
  await page.keyboard.press('Escape');
  await projectDialog.waitFor({ state: 'hidden' });
  await topbar.getByRole('button', { name: t.openProjects, exact: true }).click();
  await projectDialog
    .getByRole('button', { name: `${otherProject.name} · ${otherProject.path}`, exact: true })
    .click();
  await projectDialog.waitFor({ state: 'hidden' });
  await topbar.getByText(otherProject.name, { exact: true }).waitFor();
  await menu.waitFor();
  await search.waitFor();
  await secondSession.click();
  await page.waitForURL((url) => url.hash === `#/sessions/${secondId}`);
  await topbar.getByText(firstProject.name, { exact: true }).waitFor();
  const failure = thread.getByRole('region', { name: t.runResult, exact: true });
  assert.ok(failedRun.error);
  await failure.getByText(failedRun.error, { exact: true }).waitFor();
  for (const name of [t.retry, t.viewTrace]) {
    const action = failure.getByRole('button', { name, exact: true });
    await within(action, thread);
    assert.equal(await action.isEnabled(), true);
  }
  if (result.width === 1280)
    await screenshot(page, join(evidence, `${result.locale}-failed-session.png`));
  result.checks.push('failed run retains its error text and enabled retry/trace actions');
  await firstSession.click();
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}`);
  await footer.getByRole('button', { name: t.extensions, exact: true }).click();
  await page.waitForURL((url) => url.hash === '#/extensions');
  await menu.click();
  await page.getByRole('menuitem', { name: t.all, exact: true }).click();
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}`);
  result.checks.push('session/project switching and global navigation preserve entry points');

  await navigation.getByRole('button', { name: t.collapse, exact: true }).click();
  const expand = navigation.getByRole('button', { name: t.expand, exact: true });
  await expand.waitFor();
  await page.waitForFunction(
    () =>
      Math.abs(
        (document.querySelector('.atelier-sidebar')?.getBoundingClientRect().width ?? 0) - 48,
      ) < 1,
  );
  for (const name of [t.extensions, t.agents, t.settings])
    await within(footer.getByRole('button', { name, exact: true }), navigation);
  if (result.width === 1280)
    await screenshot(page, join(evidence, `${result.locale}-collapsed.png`));
  await expand.click();
  await firstSession.waitFor();
  await menu.waitFor();
  result.checks.push('48px collapsed navigation and explicit re-expansion');

  const conversation = topbar.getByRole('tab', { name: t.conversation, exact: true });
  const trace = topbar.getByRole('tab', { name: t.trace, exact: true });
  const artifacts = topbar.getByRole('tab', { name: t.artifacts, exact: true });
  assert.equal(await topbar.getByRole('tab').count(), 3);
  for (const tab of [conversation, trace, artifacts]) await within(tab, topbar);
  await conversation.focus();
  await conversation.press('ArrowRight');
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/trace`);
  await focused(trace);
  assert.equal(await trace.getAttribute('aria-selected'), 'true');
  await trace.press('ArrowRight');
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/artifacts`);
  await focused(artifacts);
  assert.equal(await artifacts.getAttribute('aria-selected'), 'true');
  await artifacts.press('Home');
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}`);
  await focused(conversation);
  assert.equal(await conversation.getAttribute('aria-selected'), 'true');
  result.checks.push(
    'three tabs occupy the topbar and support ArrowRight/Home keyboard activation',
  );

  await composer.waitFor();
  assert.equal(await composer.textContent(), draftText);
  const mode = page.getByRole('combobox', { name: t.mode, exact: true });
  assert.ok((await mode.innerText()).includes(t.readonly));
  await mode.click();
  await page.getByRole('option', { name: new RegExp(`^${t.readonly}`) }).waitFor();
  await page.keyboard.press('Escape');
  await focused(mode);
  const model = page.getByRole('button', { name: t.model, exact: true });
  assert.ok((await model.innerText()).includes(config.model));
  await model.click();
  await page
    .getByRole('combobox', {
      name: result.locale === 'en' ? 'Choose model' : '选择模型',
      exact: true,
    })
    .waitFor();
  await page.keyboard.press('Escape');
  await focused(model);
  for (const name of [t.context, t.upload])
    await page.getByRole('button', { name, exact: true }).waitFor();
  result.checks.push(
    'draft, mode and model survive navigation; menus and composer icon names remain usable',
  );

  for (const name of ['Git', t.terminal, t.browser]) {
    const button = topbar.getByRole('button', { name, exact: true });
    await within(button, topbar);
    assert.equal(await button.isEnabled(), true);
    assert.equal((await button.innerText()).trim(), '');
    await button.focus();
    await focused(button);
  }
  await topbar.getByRole('button', { name: t.terminal, exact: true }).press('Enter');
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/terminal`);
  await page.getByRole('button', { name: t.closeTerminal, exact: true }).click();
  assert.equal(new URL(page.url()).hash, `#/sessions/${firstId}/terminal`);
  await focused(topbar.getByRole('button', { name: t.terminal, exact: true }));
  await topbar.getByRole('button', { name: t.browser, exact: true }).press('Enter');
  await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/browser`);
  await page.getByRole('button', { name: t.closeBrowser, exact: true }).click();
  assert.equal(new URL(page.url()).hash, `#/sessions/${firstId}/browser`);
  await focused(topbar.getByRole('button', { name: t.browser, exact: true }));
  result.checks.push(
    'Git/terminal/browser icons are named and keyboard reachable; panel closure restores focus',
  );
  if (result.width === 1280) {
    await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error('No isolated Electron window');
      window.setContentSize(800, 800);
    });
    await page.waitForFunction(() => innerWidth === 800 && innerHeight === 800);
    await topbar.getByRole('button', { name: t.browser, exact: true }).click();
    await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/browser`);
    assert.equal(await page.locator('#conversation').getAttribute('inert'), '');
    await page.getByRole('button', { name: t.closeBrowser, exact: true }).waitFor();
    await page
      .getByText(result.locale === 'en' ? 'Opening panel…' : '正在打开面板…', { exact: true })
      .waitFor({ state: 'hidden' });
    await screenshot(page, join(evidence, `${result.locale}-browser-800x800.png`));
    await page.getByRole('button', { name: t.closeBrowser, exact: true }).click();
    assert.equal(new URL(page.url()).hash, `#/sessions/${firstId}/browser`);
    await conversation.waitFor();
    assert.equal(await topbar.getByRole('tab').count(), 3);
    await conversation.focus();
    await conversation.press('ArrowRight');
    await page.waitForURL((url) => url.hash === `#/sessions/${firstId}/trace`);
    await focused(trace);
    await trace.press('Home');
    await page.waitForURL((url) => url.hash === `#/sessions/${firstId}`);
    await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error('No isolated Electron window');
      window.setContentSize(1280, 800);
    });
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800);
    result.checks.push(
      '800px browser fills the workspace; collapse restores tabs and keyboard switching',
    );
  }
}
