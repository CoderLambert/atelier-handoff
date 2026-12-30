/**
 * @file 编排安装态功能验收、离线重开与 PDF 夹具预览。
 * @implementation 负责绑定项目、执行回环 SDK 基础回合、串联队列/实时插入/浏览器/自动化场景，并在停机后写入 PDF 夹具与验证离线重开和 PDF.js 渲染。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DesktopBrowserBridge } from '#shared/desktop/browser.js';
import type { Store } from '#server/store.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import { array, record, string, until } from '../contracts.mjs';
import {
  alternateModel,
  answer,
  automaticFollowupAnswer,
  automaticReceipt,
  automaticReceiptName,
  automaticToolCount,
  bluePixels,
  browserDownloadBody,
  browserDownloadLabel,
  browserDownloadName,
  prompt,
  receipt,
  receiptName,
  samplePdf,
  type Fixtures,
} from '../fixtures.mjs';
import { automaticToolsSdk } from './automatic-tools.mjs';
import { nativeBrowserSdk } from './browser-checks.mjs';
import {
  api,
  appFetch,
  openBrowserPanel,
  processes,
  role,
  root,
  settings,
  type DriverContext,
  type Launch,
} from './runtime.mjs';
import { attachmentLiveSdk, messageQueueSdk } from './sdk-flows.mjs';

export async function functional(
  run: Launch,
  fixture: Fixtures,
  ctx: DriverContext,
): Promise<{ projectId: string; sessionId: string; runId: string; artifactId: string }> {
  const { page, directory } = run;
  await settings(page, true);
  await page.getByRole('button', { name: '打开工作空间设置', exact: true }).click();
  await page.getByLabel('本机目录', { exact: true }).fill(join(directory, 'project'));
  await page.getByRole('button', { name: '绑定项目', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  let bootstrap = await api(page, '/api/bootstrap');
  const project = record(array(bootstrap.projects)[0], 'created project');
  const projectId = string(project.id);
  assert.equal(project.path, join(directory, 'project'));
  // Current app creates sessions lazily on first send (draft flow); create one
  // explicitly through the same API the composer uses, then open its route.
  const created = await appFetch(page, '/api/sessions', {
    method: 'POST',
    body: { projectId },
    token: string(bootstrap.csrfToken),
  });
  assert.equal(created.status, 201, 'Create project session');
  const session = record(record(JSON.parse(created.body) as unknown).session, 'created session');
  const sessionId = string(session.id);
  assert.equal(session.projectId, projectId);
  await page.goto(new URL(`/#/sessions/${sessionId}`, run.origin).href);
  await page
    .getByRole('textbox', { name: '继续对话', exact: true })
    .waitFor({ state: 'visible', timeout: 15_000 });
  bootstrap = await api(page, '/api/bootstrap');
  assert.ok(
    array(bootstrap.sessions).some((item) => record(item).id === sessionId),
    'Created session must be listed',
  );
  ctx.evidence.checks.projectCreatedThroughUi = true;
  async function nativeBrowser(): Promise<void> {
    ctx.evidence.phase = 'native-html';
    await ctx.save();
    await openBrowserPanel(page);
    await page.getByRole('textbox', { name: '网页地址', exact: true }).fill(fixture.siteUrl);
    await page.getByRole('textbox', { name: '网页地址', exact: true }).press('Enter');
    const native = await until(
      async () =>
        run.browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((candidate) => candidate.url() === `${fixture.siteUrl}/`),
      10_000,
      'native WebContentsView HTML target',
    );
    assert.notEqual(native, page, 'Native web view must be a distinct Chromium target');
    await native
      .getByRole('heading', { name: 'Installed native fixture', exact: true })
      .waitFor({ state: 'visible' });
    await native.getByLabel('Fixture input', { exact: true }).fill('installed-native-input');
    assert.equal(
      await native.getByLabel('Fixture input', { exact: true }).inputValue(),
      'installed-native-input',
    );
    await native.screenshot({ path: join(root, 'native-html.png') });
    ctx.evidence.checks.nativeHtml = { separateTarget: true, inputVerified: true };
    ctx.evidence.phase = 'native-browser-download';
    await ctx.save();
    const trigger = page.getByRole('button', { name: '浏览器下载', exact: true });
    const dialog = page.getByRole('dialog', { name: '下载', exact: true });
    await trigger.click();
    const destination = await dialog
      .getByRole('region', { name: '下载保存位置' })
      .locator('p')
      .innerText();
    const isolatedHome = join(directory, 'home');
    assert.ok(
      destination === isolatedHome || destination.startsWith(`${isolatedHome}/`),
      'Save folder stays in the isolated profile home',
    );
    await mkdir(destination, { recursive: true });
    await writeFile(join(destination, browserDownloadName), 'original file');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await native.getByRole('link', { name: browserDownloadLabel, exact: true }).click();
    await until(
      async () => (fixture.evidence.browserDownloadRequests === 1 ? true : undefined),
      5000,
      'attachment link reaches the local HTTP server',
    );
    await trigger.click();
    const progress = dialog.getByRole('progressbar');
    await progress.waitFor({ state: 'visible', timeout: 10_000 });
    assert.equal(
      Number(await progress.getAttribute('max')),
      Buffer.byteLength(browserDownloadBody),
    );
    await page.screenshot({ path: join(root, 'native-browser-download-progress.png') });
    await dialog
      .getByText('下载完成', { exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 });
    await dialog.getByRole('button', { name: '在文件夹中显示', exact: true }).waitFor();
    await dialog.getByRole('button', { name: '打开下载文件夹', exact: true }).waitFor();
    const saved = join(destination, `${browserDownloadLabel} (1).xls`);
    assert.deepEqual(await readFile(saved), browserDownloadBody);
    assert.equal(await readFile(join(destination, browserDownloadName), 'utf8'), 'original file');
    assert.equal(native.url(), `${fixture.siteUrl}/`);
    await page.screenshot({ path: join(root, 'native-browser-download-completed.png') });
    const previewButton = dialog.getByRole('button', { name: '预览', exact: true });
    await previewButton.click();
    const preview = page.getByRole('dialog', {
      name: `${browserDownloadLabel} (1).xls`,
      exact: true,
    });
    await preview
      .getByText('Suzhou jobs', { exact: true })
      .waitFor({ state: 'visible', timeout: 20_000 });
    await page.screenshot({ path: join(root, 'native-browser-download-preview.png') });
    await preview.getByRole('button', { name: '返回下载列表', exact: true }).click();
    await dialog.getByRole('button', { name: '用系统应用打开', exact: true }).click();
    const openLog = join(root, 'chat-link-external.txt');
    await until(
      async () => {
        const contents = await readFile(openLog, 'utf8').catch(() => '');
        return contents.split('\n').includes(saved) ? true : undefined;
      },
      5000,
      'system-opener receives the downloaded file path',
    );
    const unauthorized = await page.evaluate(
      async ({ project, other }) => {
        const bridge = (window as Window & { atelierDesktop?: DesktopBrowserBridge })
          .atelierDesktop;
        if (!bridge) return false;
        const id = await new Promise<string>((resolve, reject) => {
          const unsubscribe = bridge.subscribe((state) => {
            const file = state.downloads?.find((entry) => entry.status === 'completed');
            if (state.projectId === project && file) {
              unsubscribe();
              resolve(file.id);
            }
          });
          void bridge.command(project, 'state').catch((error: unknown) => {
            unsubscribe();
            reject(error);
          });
        });
        try {
          await bridge.readDownload(other, id);
          return false;
        } catch {
          return true;
        }
      },
      { project: projectId, other: randomUUID() },
    );
    assert.equal(unauthorized, true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    ctx.evidence.checks.nativeBrowserDownload = {
      targetBlank: true,
      progressVisible: true,
      systemDownloadsPath: true,
      duplicatePreserved: true,
      readableAttachmentTitle: true,
      originalPageRetained: true,
      folderActionsVisible: true,
      fileVistaWorkbookPreview: true,
      systemOpenerReceivedFile: true,
      crossProjectPreviewRejected: true,
      savedBytes: Buffer.byteLength(browserDownloadBody),
    };
    await page.getByRole('button', { name: '收起浏览器面板', exact: true }).click();
  }
  ctx.evidence.phase = 'packaged-sdk';
  await ctx.save();
  fixture.evidence.healthMode = 'online';
  // Reload clears the cached offline /api/config snapshot (global staleTime 10s).
  await page.reload();
  await page
    .getByRole('button', { name: '工作台设置', exact: true })
    .waitFor({ state: 'visible', timeout: 15_000 });
  // The ordinary renderer bootstraps gateway status when opening settings.
  await settings(page, false);
  // Edit mode ensures command absence is actually caused by missing bwrap.
  await page.getByRole('combobox', { name: '运行模式', exact: true }).click();
  await page.getByRole('option', { name: /受控修改/ }).click();
  await page.getByRole('textbox', { name: '继续对话', exact: true }).fill(prompt);
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  const snapshot = await until(
    async () => {
      const state = await api(page, `/api/sessions/${sessionId}`);
      const runs = array(state.runs).map((value) => record(value, 'run'));
      const latest = runs.at(-1);
      if (latest && ['failed', 'stopped', 'interrupted'].includes(string(latest.status)))
        throw new Error(
          `Packaged SDK run ${string(latest.status)}: ${JSON.stringify(latest.error)}`,
        );
      return latest?.status === 'completed' ? state : undefined;
    },
    60_000,
    'packaged SDK tool round trip',
  );
  const completedRun = record(array(snapshot.runs).at(-1), 'completed run');
  const artifact = record(array(snapshot.artifacts)[0], 'saved artifact');
  assert.equal(artifact.name, receiptName);
  const artifactId = string(artifact.id),
    runId = string(completedRun.id);
  const messages = array(snapshot.messages).map((value) => record(value, 'message'));
  assert.ok(
    messages.some(
      (message) => message.role === 'assistant' && JSON.stringify(message).includes(answer),
    ),
    'Final reply must be persisted',
  );
  assert.ok(
    string(record(snapshot.session).sdkSessionId),
    'Real SDK session handshake must be persisted',
  );
  assert.equal(fixture.evidence.requests, 2);
  assert.equal(fixture.evidence.toolResultReturned, true);
  assert.deepEqual(fixture.evidence.errors, []);
  await run.sample();
  assert.ok(
    [...run.seen.values()].some(
      (row) =>
        role(row) === 'packaged-sdk-cli' &&
        (row.executable === '/opt/atelier/resources/runtime/bin/node' ||
          row.executable ===
            '/opt/atelier/resources/runtime/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude'),
    ),
    'Observed SDK CLI must use the packaged native binary or packaged Node',
  );
  const response = await appFetch(page, `/api/artifacts/${artifactId}/download`);
  assert.equal(response.status, 200, 'Saved artifact content endpoint must work');
  assert.equal(response.body, receipt);
  await page.getByText(answer, { exact: true }).waitFor({ state: 'visible' });
  await page.screenshot({
    path: join(root, 'sdk-completed.png'),
    mask: [page.locator('.history-meta')],
  });
  ctx.evidence.checks.packagedSdk = {
    realSdk: true,
    transport: 'loopback SSE replacement',
    paidModelCalls: 0,
    requests: fixture.evidence.requests,
    toolResultReturned: true,
    receiptPersisted: true,
    sdkCliObserved: true,
  };
  await messageQueueSdk(run, fixture, sessionId, ctx);
  await attachmentLiveSdk(run, fixture, sessionId, ctx);
  await nativeBrowserSdk(run, fixture, projectId, sessionId, ctx);
  await automaticToolsSdk(run, fixture, projectId, ctx);
  // Address-bar navigation gives control to the user, so test it after the Agent runs.
  await nativeBrowser();
  return { projectId, sessionId, runId, artifactId };
}

export async function seedPdf(
  directory: string,
  runId: string,
  ctx: DriverContext,
): Promise<string> {
  const live = (await processes()).filter(
    (row) => row.pid !== process.pid && row.executable.startsWith('/opt/atelier/'),
  );
  assert.equal(
    live.length,
    0,
    'PDF fixture seeding requires the entire application tree to be stopped',
  );
  const storeModule = record(
    (await import(pathToFileURL('/opt/atelier/resources/runtime/server/store.js').href)) as unknown,
  );
  const filesModule = record(
    (await import(
      pathToFileURL('/opt/atelier/resources/runtime/server/infra/attachments/artifacts.js').href
    )) as unknown,
  );
  assert.equal(typeof storeModule.Store, 'function');
  assert.equal(typeof filesModule.FileRecords, 'function');
  // Only declarations come from development source. Both executed implementations
  // are imported from the read-only installed artifact after its writer exits.
  const StoreConstructor = storeModule.Store as typeof Store;
  const FileRecordsConstructor = filesModule.FileRecords as typeof FileRecords;
  const output = join(directory, 'fixture-output');
  await mkdir(output, { mode: 0o700 });
  await writeFile(join(output, 'installed-sample.pdf'), samplePdf(), { mode: 0o600 });
  const store = new StoreConstructor(join(directory, 'data'));
  try {
    const run = store.get('runs', runId);
    assert.equal(run.status, 'completed');
    const artifact = await new FileRecordsConstructor(store).publishFile(
      run,
      output,
      'installed-sample.pdf',
    );
    assert.equal(artifact.mime, 'application/pdf');
    ctx.evidence.checks.pdfFixture = {
      seededBy: 'installed FileRecords.publishFile',
      applicationStopped: true,
      singleWriter: true,
      bytes: artifact.size,
    };
    return artifact.id;
  } finally {
    store.close();
  }
}

export async function previewPdf(
  run: Launch,
  sessionId: string,
  artifactId: string,
  ctx: DriverContext,
): Promise<void> {
  ctx.evidence.phase = 'installed-pdf-preview';
  await ctx.save();
  const workers: { url: string; status: number }[] = [];
  const capture = (response: import('playwright-core').Response): void => {
    if (new URL(response.url()).pathname.endsWith('/pdf.worker.min.mjs'))
      workers.push({ url: response.url(), status: response.status() });
  };
  run.page.on('response', capture);
  try {
    const content = await api(run.page, `/api/artifacts/${artifactId}/content`);
    assert.equal(record(content.artifact).mime, 'application/pdf');
    await run.page.goto(new URL(`/#/sessions/${sessionId}`, run.origin).href);
    await run.page.getByRole('tab', { name: '交付物', exact: true }).click();
    await run.page.getByRole('button', { name: '预览：installed-sample.pdf', exact: true }).click();
    const dialog = run.page.getByRole('dialog');
    const canvas = dialog.locator('canvas').first();
    await canvas.waitFor({ state: 'visible' });
    const pixels = await until(
      async () => {
        const image = await canvas.screenshot({ timeout: 2000 });
        const painted = bluePixels(image);
        if (painted.blue <= 1000) return undefined;
        await writeFile(join(root, 'installed-pdf-canvas.png'), image, { mode: 0o600 });
        return painted;
      },
      20_000,
      'FileVista PDF.js canvas paints sample PDF',
    );
    await until(
      async () =>
        workers.some((worker) => worker.status === 200 && new URL(worker.url).origin === run.origin)
          ? true
          : undefined,
      5000,
      'packaged local PDF worker fetched',
    );
    assert.ok(
      run.page.workers().some((worker) => new URL(worker.url()).origin === run.origin),
      'Real local PDF worker must be running',
    );
    await run.page.screenshot({ path: join(root, 'installed-pdf-preview.png') });
    ctx.evidence.checks.pdfPreview = {
      ...pixels,
      renderer: 'installed FileVista PDF.js canvas',
      workerFetched: true,
      realLocalWorker: true,
      workers: workers.map((worker) => ({
        path: new URL(worker.url).pathname,
        status: worker.status,
      })),
      offline: true,
    };
    await dialog.getByRole('button', { name: '关闭预览', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  } finally {
    run.page.removeListener('response', capture);
  }
}

export async function reopen(
  run: Launch,
  fixture: Fixtures,
  ids: { projectId: string; sessionId: string; runId: string; artifactId: string },
  ctx: DriverContext,
): Promise<void> {
  const bootstrap = await api(run.page, '/api/bootstrap');
  assert.equal(record(bootstrap.connection).available, false);
  const project = array(bootstrap.projects)
    .map((value) => record(value))
    .find((item) => item.id === ids.projectId);
  assert.ok(
    project && project.available === true && project.path === join(run.directory, 'project'),
    'Bound project must reopen offline',
  );
  const state = await api(run.page, `/api/sessions/${ids.sessionId}`);
  assert.equal(record(state.session).id, ids.sessionId);
  assert.ok(
    array(state.runs).some((value) => {
      const row = record(value);
      return row.id === ids.runId && row.status === 'completed';
    }),
  );
  assert.ok(
    array(state.messages).some((value) => {
      const row = record(value);
      return row.role === 'assistant' && JSON.stringify(row).includes(answer);
    }),
  );
  assert.ok(array(state.artifacts).some((value) => record(value).id === ids.artifactId));
  const response = await appFetch(run.page, `/api/artifacts/${ids.artifactId}/download`);
  assert.equal(response.status, 200);
  assert.equal(response.body, receipt);
  const session = record(state.session);
  await run.page
    .getByRole('button')
    .filter({ has: run.page.locator('.history-title', { hasText: string(session.title) }) })
    .click();
  await run.page.getByText(answer, { exact: true }).waitFor({ state: 'visible' });
  const mode = run.page.getByRole('combobox', { name: '运行模式', exact: true });
  await mode.getByText('受控修改', { exact: true }).waitFor({ state: 'visible' });
  const automaticId = string(record(ctx.evidence.checks.automaticToolsSdk).sessionId);
  const automaticState = await api(run.page, `/api/sessions/${automaticId}`);
  const automaticSession = record(automaticState.session);
  assert.equal(record(automaticSession.draft).approvalMode, 'automatic');
  assert.equal(record(automaticSession.draft).model, alternateModel);
  assert.equal(record(automaticSession.draft).effort, 'xhigh');
  await run.page
    .getByRole('button')
    .filter({
      has: run.page.locator('.history-title', { hasText: string(automaticSession.title) }),
    })
    .click();
  await run.page.getByText(automaticFollowupAnswer, { exact: true }).waitFor({ state: 'visible' });
  await mode.getByText('全工具自动化', { exact: true }).waitFor({ state: 'visible' });
  await run.page.getByRole('button', { name: '模型与推理深度', exact: true }).click();
  await run.page
    .getByRole('combobox', { name: '选择模型', exact: true })
    .getByText(alternateModel, { exact: true })
    .waitFor({ state: 'visible' });
  await run.page.keyboard.press('Escape');
  await settings(run.page, true);
  assert.equal(fixture.evidence.requests, 2, 'Offline reopen must make no receipt model request');
  assert.equal(
    fixture.evidence.nativeBrowser.readRequests,
    4,
    'Offline reopen must make no browser read request',
  );
  assert.equal(
    fixture.evidence.nativeBrowser.editRequests,
    5,
    'Offline reopen must make no browser edit request',
  );
  assert.equal(
    fixture.evidence.automatic.requests,
    automaticToolCount + 2,
    'Offline reopen must make no automatic model request',
  );
  assert.equal(
    fixture.evidence.automatic.mcpCalls,
    1,
    'Offline reopen must not replay the approval MCP effect',
  );
  assert.equal(
    await readFile(join(run.directory, 'project', automaticReceiptName), 'utf8'),
    automaticReceipt,
  );
  await run.page.screenshot({
    path: join(root, 'offline-reopened.png'),
    mask: [run.page.locator('.history-meta')],
  });
  ctx.evidence.checks.offlineReopen = {
    project: true,
    session: true,
    messages: true,
    completedRun: true,
    artifactContent: true,
    uiHistory: true,
    connectionUnavailable: true,
    additionalModelRequests: 0,
  };
}
