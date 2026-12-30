/**
 * @file 验证安装态内置浏览器面板布局、项目授权与受控 SDK 交互。
 * @implementation 校验紧凑头部与设置弹窗恢复视口、项目浏览器授权修订冲突、只读超时提示、人工接管交还以及单次审批点击与 PNG 交付物验证。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { array, browserAccess, record, string, until } from '../contracts.mjs';
import {
  bluePixels,
  browserEditAnswer,
  browserEditPrompt,
  browserManualValue,
  browserReadAnswer,
  browserReadPrompt,
  browserTitle,
  type Fixtures,
} from '../fixtures.mjs';
import {
  api,
  appFetch,
  openBrowserPanel,
  root,
  type DriverContext,
  type Launch,
} from './runtime.mjs';

async function compactBrowserHeader(page: Page) {
  const browser = page.getByRole('region', { name: '桌面浏览器', exact: true });
  const tabbar = browser.locator('.desktop-browser-tabbar');
  const toolbar = browser.locator('.desktop-browser-toolbar');
  for (const name of ['新建标签页', '浏览器设置'])
    assert.equal(await tabbar.getByRole('button', { name, exact: true }).count(), 1);
  assert.equal(await tabbar.getByRole('group', { name: '网页标签', exact: true }).count(), 1);
  for (const name of ['后退', '前进', '刷新网页', '人工接管'])
    assert.equal(await toolbar.getByRole('button', { name, exact: true }).count(), 1);
  assert.equal(await toolbar.getByRole('textbox', { name: '网页地址', exact: true }).count(), 1);
  assert.equal(
    await browser.getByRole('button', { name: '允许 Agent 使用内置浏览器', exact: true }).count(),
    0,
    'Project authorization belongs in the closed settings dialog',
  );
  const bounds = await browser.evaluate((element) => {
    const box = (selector: string) => {
      const target = element.querySelector(selector);
      if (!target) throw new Error(`Missing browser header element ${selector}`);
      const rect = target.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom };
    };
    return {
      tabbar: box('.desktop-browser-tabbar'),
      toolbar: box('.desktop-browser-toolbar'),
      status: box('.desktop-browser-status'),
      slot: box('.desktop-browser-slot'),
      viewport: { width: innerWidth, height: innerHeight },
    };
  });
  const rows = [bounds.tabbar, bounds.toolbar, bounds.status, bounds.slot];
  assert.ok(rows.every(({ height }) => height > 0));
  for (const [index, row] of rows.slice(1).entries()) {
    assert.ok(
      Math.abs(row.y - (rows[index]?.bottom ?? 0)) <= 1,
      'Browser rows and slot must be adjacent',
    );
  }
  return { rows: rows.length - 1, height: bounds.slot.y - bounds.tabbar.y, ...bounds };
}

async function browserSettingsRestored(page: Page, native: Page) {
  const before = await compactBrowserHeader(page);
  if (before.viewport.width < 1120) {
    // Narrow / HiDPI Wayland viewports use the app's full-window browser layout
    // (no docked splitter); verify the settings dialog round-trip instead.
    await page.getByRole('button', { name: '浏览器设置', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '浏览器设置', exact: true });
    await dialog.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const restored = await compactBrowserHeader(page);
    const viewport = await native.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.ok(
      Math.abs(viewport.width - restored.slot.width) <= 2 &&
        Math.abs(viewport.height - restored.slot.height) <= 2,
      'Full-window browser slot must match the native viewport',
    );
    return { ...restored, nativeViewport: viewport, restoredAfterSettings: true, docked: false };
  }
  const splitter = page.getByRole('separator', { name: '调整右侧工具宽度', exact: true });
  await splitter.press('ArrowLeft');
  await until(
    async () => {
      const resized = await compactBrowserHeader(page);
      const nativeWidth = await native.evaluate(() => innerWidth);
      return (
        resized.slot.width > before.slot.width + 2 &&
        Math.abs(nativeWidth - resized.slot.width) <= 2
      );
    },
    5000,
    'native viewport follows the keyboard splitter',
  );
  await splitter.press('ArrowRight');
  await until(
    async () => {
      const restored = await compactBrowserHeader(page);
      return Math.abs(restored.slot.width - before.slot.width) <= 2;
    },
    5000,
    'browser pane returns to its original width',
  );
  await page.getByRole('button', { name: '浏览器设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '浏览器设置', exact: true });
  await dialog.waitFor({ state: 'visible' });
  try {
    // Change the renderer slot while the modal hides the native view. Its new
    // viewport can match this slot only after the host processes restored layout.
    await page.setViewportSize({
      width: before.viewport.width - 24,
      height: before.viewport.height - 24,
    });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const resized = await compactBrowserHeader(page);
    assert.ok(
      Math.abs(resized.slot.width - before.slot.width) > 2 ||
        Math.abs(resized.slot.height - before.slot.height) > 2,
      'Modal probe must change the native view layout',
    );
    let lastNative = { width: -1, height: -1 };
    try {
      await until(
        async () => {
          lastNative = await native.evaluate(() => ({ width: innerWidth, height: innerHeight }));
          return Math.abs(lastNative.width - resized.slot.width) <= 2 &&
            Math.abs(lastNative.height - resized.slot.height) <= 2
            ? lastNative
            : undefined;
        },
        5000,
        'native view restored with the resized slot after browser settings closes',
      );
    } catch (error) {
      throw new Error(
        `${error instanceof Error ? error.message : String(error)} (native=${lastNative.width}x${lastNative.height}, slot=${resized.slot.width}x${resized.slot.height}, viewport=${resized.viewport.width}x${resized.viewport.height})`,
      );
    }
    await native
      .getByRole('heading', { name: browserTitle, exact: true })
      .waitFor({ state: 'visible' });
  } finally {
    if (await dialog.isVisible()) {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
    await page.setViewportSize(before.viewport);
  }
  const restored = await compactBrowserHeader(page);
  const viewport = await until(
    async () => {
      const value = await native.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      return Math.abs(value.width - restored.slot.width) <= 2 &&
        Math.abs(value.height - restored.slot.height) <= 2
        ? value
        : undefined;
    },
    5000,
    'native viewport matches the restored browser slot',
  );
  assert.equal(native.isClosed(), false);
  return { ...restored, nativeViewport: viewport, restoredAfterSettings: true };
}

export async function nativeBrowserSdk(
  run: Launch,
  fixture: Fixtures,
  projectId: string,
  sessionId: string,
  ctx: DriverContext,
): Promise<void> {
  ctx.evidence.phase = 'native-browser-sdk';
  await ctx.save();
  const { page } = run;
  const route = `/api/projects/${projectId}/desktop-browser`;
  const token = string((await api(page, '/api/bootstrap')).csrfToken);
  let initial = browserAccess(await api(page, route));
  assert.equal(initial.available, true);
  assert.ok(initial.revision, 'Browser access must expose a revision');
  if (initial.enabled) {
    // Project browser access defaults to enabled; revoke first so the UI enable
    // flow and stale-revision assertions below start from a disabled state.
    const reset = await appFetch(page, route, {
      method: 'PATCH',
      body: { enabled: false, revision: initial.revision },
      token,
    });
    assert.equal(reset.status, 200);
    initial = browserAccess(JSON.parse(reset.body) as unknown);
  }
  assert.equal(initial.enabled, false);
  const extensions = await api(page, `/api/projects/${projectId}/extensions`);
  assert.equal(
    array(extensions.items).filter((item) => record(item).kind === 'mcp').length,
    0,
    'Native browser case must start without a configured MCP server',
  );
  await openBrowserPanel(page);
  await page.getByRole('button', { name: '浏览器设置', exact: true }).click();
  const browserSettings = page.getByRole('dialog', { name: '浏览器设置', exact: true });
  const enable = browserSettings.getByRole('button', {
    name: '允许 Agent 使用内置浏览器',
    exact: true,
  });
  assert.equal(await enable.getAttribute('aria-pressed'), 'false');
  const [enabledResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' && new URL(response.url()).pathname === route,
    ),
    enable.click(),
  ]);
  assert.equal(enabledResponse.status(), 200);
  assert.deepEqual(enabledResponse.request().postDataJSON() as unknown, {
    enabled: true,
    revision: initial.revision,
  });
  const enabled = browserAccess((await enabledResponse.json()) as unknown);
  assert.equal(enabled.available, true);
  assert.equal(enabled.enabled, true);
  assert.ok(enabled.revision, 'Enabling must issue a project authorization revision');
  await until(
    async () => ((await enable.getAttribute('aria-pressed')) === 'true' ? true : undefined),
    5000,
    'browser settings switch reflects project authorization',
  );
  await page.keyboard.press('Escape');
  await browserSettings.waitFor({ state: 'hidden' });
  assert.deepEqual(browserAccess(await api(page, route)), enabled);
  const unchanged = await appFetch(page, route, {
    method: 'PATCH',
    body: { enabled: true, revision: enabled.revision },
    token,
  });
  assert.equal(unchanged.status, 200);
  assert.deepEqual(browserAccess(JSON.parse(unchanged.body) as unknown), enabled);
  const stale = await appFetch(page, route, {
    method: 'PATCH',
    body: { enabled: false, revision: initial.revision },
    token,
  });
  assert.equal(stale.status, 409, 'A stale revision cannot revoke a newer authorization');
  assert.equal(
    record(record(JSON.parse(stale.body) as unknown).error).code,
    'BROWSER_ACCESS_CHANGED',
  );
  assert.deepEqual(browserAccess(await api(page, route)), enabled);

  const sessionRoute = `/api/sessions/${sessionId}`;
  const submit = async (text: string, mode: 'readonly' | 'edit') => {
    const response = await appFetch(page, sessionRoute + '/messages', {
      method: 'POST',
      body: { text, mode, idempotencyKey: randomUUID() },
      token,
    });
    assert.equal(response.status, 202, `Start native browser ${mode} run`);
    return string(record(record(JSON.parse(response.body) as unknown).run).id);
  };
  const snapshot = async (runId: string) => {
    assert.deepEqual(
      fixture.evidence.errors,
      [],
      'Loopback browser fixture must accept SDK requests',
    );
    const state = await api(page, sessionRoute);
    const current = array(state.runs)
      .map((value) => record(value))
      .find((item) => item.id === runId);
    assert.ok(current, 'Native browser run must be persisted');
    if (['failed', 'stopped', 'interrupted'].includes(string(current.status)))
      throw new Error(
        `Native browser run ${string(current.status)}: ${JSON.stringify(current.error)}`,
      );
    return { state, current };
  };
  const complete = (runId: string) =>
    until(
      async () => {
        const { state, current } = await snapshot(runId);
        return current.status === 'completed' ? state : undefined;
      },
      85_000,
      'real packaged SDK native browser round trip including the navigation deadline',
    );
  const readRunId = await submit(browserReadPrompt, 'readonly');
  const readState = await complete(readRunId);
  assert.equal(
    array(readState.permissions).filter((value) => record(value).runId === readRunId).length,
    0,
  );
  await page.getByText(browserReadAnswer, { exact: true }).waitFor({ state: 'visible' });
  const browserFailure = page.getByRole('region', { name: '浏览器操作异常' });
  await browserFailure.getByText(/60 秒内未完成。原标签已保留。/u).waitFor({ state: 'visible' });
  await browserFailure.getByText('后续浏览器操作已成功执行。').waitFor({ state: 'visible' });
  await page.getByText('Agent 正在操作', { exact: true }).waitFor({ state: 'hidden' });
  await browserFailure.screenshot({ path: join(root, 'native-browser-timeout-notice.png') });
  const readCalls = array(readState.tools)
    .map((value) => record(value))
    .filter((tool) => tool.runId === readRunId);
  const timedOut = readCalls.find((tool) => tool.status === 'failed');
  assert.equal(timedOut?.name, 'mcp__atelier__browser_navigate');
  assert.match(string(timedOut?.output), /60 秒内未完成/u);
  assert.equal(readCalls.filter((tool) => tool.status === 'succeeded').length, 2);
  const native = await until(
    async () =>
      run.browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => candidate.url() === `${fixture.siteUrl}/browser`),
    10_000,
    'SDK-created native browser Chromium target',
  );
  assert.notEqual(native, page, 'SDK browser must use a distinct WebContentsView target');
  await native
    .getByRole('heading', { name: browserTitle, exact: true })
    .waitFor({ state: 'visible' });
  assert.equal(await native.locator('body').getAttribute('data-agent-clicks'), '0');
  const header = await browserSettingsRestored(page, native);

  await page.getByRole('button', { name: '人工接管', exact: true }).click();
  await page.getByRole('button', { name: '交还控制', exact: true }).waitFor({ state: 'visible' });
  await native.getByLabel('Browser handoff input', { exact: true }).fill(browserManualValue);
  assert.equal(
    await native.getByLabel('Browser handoff input', { exact: true }).inputValue(),
    browserManualValue,
  );
  await page.getByRole('button', { name: '交还控制', exact: true }).click();
  await page.getByRole('button', { name: '人工接管', exact: true }).waitFor({ state: 'visible' });

  const editRunId = await submit(browserEditPrompt, 'edit');
  const permission = await until(
    async () => {
      const { state, current } = await snapshot(editRunId);
      const pending = array(state.permissions)
        .map((value) => record(value))
        .find((item) => item.runId === editRunId && item.status === 'pending');
      if (!pending)
        assert.notEqual(current.status, 'completed', 'Browser click must wait for approval');
      return pending;
    },
    60_000,
    'one native browser click approval',
  );
  assert.equal(permission.kind, 'browser');
  const [operation, ...input] = string(permission.command).split('\n');
  assert.equal(operation, 'browser_click');
  assert.deepEqual(JSON.parse(input.join('\n')) as unknown, {
    ref: fixture.evidence.nativeBrowser.refreshedRef,
  });
  assert.equal(
    await native.locator('body').getAttribute('data-agent-clicks'),
    '0',
    'Click must not run before approval',
  );
  assert.equal(
    fixture.evidence.nativeBrowser.editRequests,
    2,
    'SDK must pause at the browser approval',
  );
  const decision = await appFetch(page, `/api/permissions/${string(permission.id)}/decision`, {
    method: 'POST',
    body: { decision: 'allow', version: permission.version },
    token,
  });
  assert.equal(decision.status, 200, 'Paired renderer plus CSRF must allow the browser approval');
  assert.equal(record(record(JSON.parse(decision.body) as unknown).permission).status, 'allowed');
  const editState = await complete(editRunId);
  await page.getByText(browserEditAnswer, { exact: true }).waitFor({ state: 'visible' });
  const permissions = array(editState.permissions)
    .map((value) => record(value))
    .filter((item) => item.runId === editRunId);
  assert.equal(permissions.length, 1, 'Read tools must not create additional approvals');
  assert.equal(permissions[0]?.status, 'allowed');
  assert.equal(native.url(), `${fixture.siteUrl}/browser`);
  assert.equal(
    await native.locator('body').getAttribute('data-agent-clicks'),
    '1',
    'Exactly one approved SDK click must reach the native target',
  );
  await native.getByText('Browser action completed', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(
    await native.getByLabel('Browser handoff input', { exact: true }).inputValue(),
    browserManualValue,
  );
  const browserEvidence = fixture.evidence.nativeBrowser;
  assert.equal(browserEvidence.readRequests, 4);
  assert.equal(browserEvidence.editRequests, 5);
  assert.equal(browserEvidence.clickResultReturned, true);
  assert.ok(browserEvidence.screenshotArtifactId);
  const artifacts = array(editState.artifacts)
    .map((value) => record(value))
    .filter((item) => item.runId === editRunId);
  assert.equal(artifacts.length, 1, 'Screenshot must publish exactly one artifact');
  const artifact = record(artifacts[0], 'native screenshot artifact');
  assert.equal(artifact.id, browserEvidence.screenshotArtifactId);
  assert.equal(artifact.projectId, projectId);
  assert.equal(artifact.sessionId, sessionId);
  assert.equal(artifact.mime, 'image/png');
  assert.equal(artifact.availability, 'available');
  const download = await page.evaluate(
    async (path) => {
      const response = await fetch(path, { signal: AbortSignal.timeout(5000) });
      return {
        status: response.status,
        bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
      };
    },
    `/api/artifacts/${string(artifact.id)}/download`,
  );
  assert.equal(download.status, 200);
  const png = Buffer.from(download.bytes);
  assert.equal(png.length, artifact.size);
  const pixels = bluePixels(png);
  assert.ok(
    pixels.blue > 1000,
    'PNG artifact must show the live page changed by the approved click',
  );
  await writeFile(join(root, 'native-browser-artifact.png'), png, { mode: 0o600 });
  const revokedResponse = await appFetch(page, route, {
    method: 'PATCH',
    body: { enabled: false, revision: enabled.revision },
    token,
  });
  assert.equal(revokedResponse.status, 200);
  const revoked = browserAccess(JSON.parse(revokedResponse.body) as unknown);
  assert.equal(revoked.enabled, false);
  assert.ok(revoked.revision);
  assert.notEqual(revoked.revision, enabled.revision);
  assert.deepEqual(browserAccess(await api(page, route)), revoked);
  ctx.evidence.checks.nativeBrowserSdk = {
    realSdk: true,
    transport: 'loopback SSE replacement',
    paidModelCalls: 0,
    noConfiguredMcp: true,
    uiEnable: true,
    staleRevisionRejected: true,
    revoked: true,
    readonlyRun: readRunId,
    editRun: editRunId,
    navigationTimeout: {
      durationMs: Date.parse(string(timedOut?.endedAt)) - Date.parse(string(timedOut?.startedAt)),
      failureVisibleInChat: true,
      busyCleared: true,
      samePageReadAfterTimeout: true,
      sdkRunCompleted: true,
    },
    separateNativeTarget: true,
    header,
    manualTakeoverAndRelease: true,
    reobservedAfterHandoff: true,
    approvals: 1,
    clickCount: 1,
    artifactId: artifact.id,
    png: { bytes: png.length, ...pixels },
    ...browserEvidence,
  };
  await page.getByRole('button', { name: '收起浏览器面板', exact: true }).click();
  await ctx.save();
}
