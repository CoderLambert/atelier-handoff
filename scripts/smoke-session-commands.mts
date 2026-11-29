/**
 * @file 从隔离 Electron 窗口验证桌面规划和旁问。
 * @implementation 使用锁定 SDK 和回环模型，核对主任务独立、方案评审与批准后的实施。
 * @updated 2026-11-29T16:28:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type Page } from 'playwright-core';
import { z } from 'zod';
import { sendModelReply } from '../tests/fixtures/subagent-gateway.js';

const root = await mkdtemp(join(tmpdir(), 'atelier-session-command-smoke-'));
const project = join(root, 'project');
await mkdir(project);
await writeFile(join(project, 'private-fixture.txt'), 'UNREFERENCED_FILE_BYTES');
const planText =
  '# Review fixture plan\n\n1. Inspect fixture.\n2. Verify controlled results without expanding @private-fixture.txt.\n';
const sideAnswer = 'The known value is 42.';
const model = 'session-commands-loopback';
const observed: string[] = [];
const failures: unknown[] = [];
function latch() {
  let release: () => void = () => {};
  const promise = new Promise<void>((done) => {
    release = done;
  });
  return { promise, release };
}
const mainStarted = latch();
const mainWait = latch();
const cancelledSideStarted = latch();
const cancelledSideClosed = latch();
const releaseMain = mainWait.release;
async function awaitLatch(signal: Promise<void>, failure: string) {
  await Promise.race([
    signal,
    once(AbortSignal.timeout(20_000), 'abort').then(() => assert.fail(failure)),
  ]);
}
const gateway = createServer(async (req, res) => {
  if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) {
    res.end('{}');
    return;
  }
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const payload = z
      .object({
        messages: z.array(z.object({ content: z.unknown() })),
        tools: z.array(z.object({ name: z.string() })).default([]),
      })
      .parse(JSON.parse(raw));
    const content = JSON.stringify(payload.messages);
    const latest = JSON.stringify(payload.messages.at(-1));
    const tools = payload.tools.map(({ name }) => name);
    if (latest.includes('CANCEL_SIDE_SMOKE')) {
      assert.deepEqual(tools, []);
      assert.ok(!observed.includes('side-cancel'));
      observed.push('side-cancel');
      res.once('close', cancelledSideClosed.release);
      cancelledSideStarted.release();
    } else if (content.includes('SIDE_QUESTION_SMOKE')) {
      assert.deepEqual(tools, []);
      assert.match(content, /KNOWN_42/);
      observed.push('side');
      sendModelReply(res, model, sideAnswer);
    } else if (
      !tools.includes('ExitPlanMode') &&
      content.includes('Implement the user-approved plan below.')
    ) {
      assert.ok(
        content.includes('Review fixture plan') && content.includes('@private-fixture.txt'),
      );
      assert.ok(!content.includes('UNREFERENCED_FILE_BYTES'));
      observed.push('implementation');
      sendModelReply(res, model, 'IMPLEMENTATION_SMOKE_OK');
    } else if (tools.includes('ExitPlanMode')) {
      const output = payload.messages.flatMap(({ content: blocks }) =>
        Array.isArray(blocks) ? blocks : [],
      );
      if (!JSON.stringify(output).includes('toolu_write_smoke')) {
        const texts = payload.messages.flatMap(({ content: blocks }) =>
          typeof blocks === 'string'
            ? [blocks]
            : Array.isArray(blocks)
              ? blocks.flatMap(
                  (block: unknown) =>
                    z.object({ text: z.string() }).safeParse(block).data?.text ?? [],
                )
              : [],
        );
        const path = texts.join('\n').match(/(?:\s|`)(\/[^\s`<>]+\/plans\/[^\s`<>]+?\.md)\b/u)?.[1];
        assert.ok(path);
        sendModelReply(res, model, [
          { id: 'toolu_write_smoke', name: 'Write', input: { file_path: path, content: planText } },
        ]);
      } else {
        observed.push('proposal');
        sendModelReply(res, model, [{ id: 'toolu_exit_smoke', name: 'ExitPlanMode', input: {} }]);
      }
    } else if (content.includes('WAIT_MAIN_SMOKE')) {
      observed.push('main-started');
      mainStarted.release();
      await mainWait.promise;
      observed.push('main-released');
      sendModelReply(res, model, 'MAIN_SMOKE_OK');
    } else {
      sendModelReply(res, model, 'KNOWN_42');
    }
  } catch (error) {
    failures.push(error);
    res.writeHead(500).end();
  }
});
gateway.listen(0, '127.0.0.1');
await once(gateway, 'listening');
const address = gateway.address();
assert.ok(address && typeof address !== 'string');

async function send(page: Page, text: string) {
  const prompt = page.locator('#prompt-input');
  await prompt.fill(text);
  await prompt.press('Enter');
}
async function snapshot(page: Page) {
  const id = new URL(page.url()).hash.split('/').at(-1);
  return page.evaluate(async (sessionId) => {
    const response = await fetch(`/api/sessions/${sessionId}`);
    return response.json() as Promise<unknown>;
  }, id);
}

try {
  const electron = await _electron.launch({
    chromiumSandbox: true,
    executablePath: resolve('node_modules/electron/dist/electron'),
    args: [
      resolve('dist/desktop/main.mjs'),
      `--user-data-dir=${join(root, 'profile')}`,
      '--disable-gpu',
      ...(process.env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : []),
    ],
    env: {
      ...process.env,
      ATELIER_PORT: '0',
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_GATEWAY: `http://127.0.0.1:${address.port}`,
      ATELIER_GATEWAY_TOKEN: model,
      ATELIER_MODEL: model,
      ATELIER_MAGPIE_URL: '',
    },
  });
  try {
    const page = await electron.firstWindow();
    page.setDefaultTimeout(20_000);
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(1440, 900),
    );
    const bind = page.getByRole('dialog', { name: '绑定项目目录' });
    await bind.getByLabel('本机目录').fill(project);
    await bind.getByRole('button', { name: '绑定项目', exact: true }).click();
    await bind.waitFor({ state: 'hidden' });
    await send(page, 'Start smoke fixture');
    await page.getByText('KNOWN_42', { exact: true }).waitFor();
    await page.waitForURL('**/#/sessions/*');
    const conversation = page.url();
    await send(page, 'WAIT_MAIN_SMOKE');
    await awaitLatch(mainStarted.promise, 'Main query never reached the fixture gateway');
    const composer = page.locator('#prompt-input');
    await composer.fill('Draft stays in the main composer');
    await composer.fill('/btw SIDE_QUESTION_SMOKE');
    const beforeSide = JSON.stringify(await snapshot(page));
    assert.ok(!beforeSide.includes('SIDE_QUESTION_SMOKE'));
    await composer.press('Enter');
    assert.equal(await composer.inputValue(), 'Draft stays in the main composer');
    await page.getByText(sideAnswer, { exact: true }).waitFor();
    assert.ok(observed.includes('main-started'));
    assert.ok(!observed.includes('main-released'));
    const running = JSON.stringify(await snapshot(page));
    assert.ok(!running.includes('SIDE_QUESTION_SMOKE'));
    assert.ok(!running.includes(sideAnswer));
    await page.getByRole('button', { name: '清空旁问', exact: true }).click();
    await page.getByText(sideAnswer, { exact: true }).waitFor({ state: 'detached' });
    await send(page, '/btw CANCEL_SIDE_SMOKE');
    await awaitLatch(
      cancelledSideStarted.promise,
      'The cancellable side query never reached the gateway',
    );
    await page.getByRole('button', { name: '停止旁问', exact: true }).click();
    const sidePanel = page.getByRole('region', { name: '/btw 临时旁问', exact: true });
    const stopped = sidePanel.getByText('旁问已停止。', { exact: true });
    await stopped.waitFor({ timeout: 3_000 }).catch(async (error: unknown) => {
      console.error(
        'Side panel after stop:',
        await sidePanel.innerText({ timeout: 1_000 }).catch(() => '(closed)'),
      );
      throw error;
    });
    await awaitLatch(
      cancelledSideClosed.promise,
      'Stopping side question did not close its model request',
    );
    assert.ok(!observed.includes('main-released'));
    releaseMain();
    await page.getByText('MAIN_SMOKE_OK', { exact: true }).waitFor();
    await send(page, '/btw SIDE_QUESTION_SMOKE');
    await page.getByText(sideAnswer, { exact: true }).waitFor();
    await page.reload();
    await page.getByText('MAIN_SMOKE_OK', { exact: true }).waitFor();
    assert.equal(await page.getByText(sideAnswer, { exact: true }).count(), 0);

    const mainDraft = 'Keep this draft during command submission';
    await composer.fill(mainDraft);
    const longQuestion = `/btw ${'x'.repeat(4_001)}`;
    await send(page, longQuestion);
    await page.getByRole('alert').getByText('旁问不能超过 4,000 个字符。').waitFor();
    assert.equal(await composer.inputValue(), longQuestion);
    assert.equal(await composer.getAttribute('aria-invalid'), 'true');
    await composer.press('Escape');
    assert.equal(await composer.inputValue(), mainDraft);

    const planCommand = '/plan Investigate a safe fixture change';
    const planRoute = '**/api/sessions/*/commands/plan';
    const planRequestSeen = latch();
    const planResponse = latch();
    await page.route(
      planRoute,
      async (route) => {
        planRequestSeen.release();
        await planResponse.promise;
        await route.fulfill({ status: 503, json: { error: { code: 'FIXTURE_PLAN_FAILURE' } } });
      },
      { times: 1 },
    );
    try {
      await send(page, planCommand);
      await awaitLatch(planRequestSeen.promise, 'Inline plan did not reach the API');
      await page.getByText('正在提交规划目标…', { exact: true }).waitFor();
      assert.equal(await composer.isEditable(), false);
      assert.equal(await page.getByRole('button', { name: '关闭命令面板' }).isDisabled(), true);
      await composer.press('Escape');
      await composer.press('A');
      assert.equal(await composer.inputValue(), planCommand);
    } finally {
      planResponse.release();
    }
    await page.getByRole('alert').getByText('无法开始规划，目标已保留。').waitFor();
    assert.equal(await composer.inputValue(), planCommand);
    assert.equal(await composer.isEditable(), true);
    await composer.press('Enter');
    const approve = page.getByRole('button', { name: /批准|Approve/u }).first();
    await approve.waitFor();
    assert.equal(await composer.inputValue(), mainDraft);
    assert.ok(!observed.includes('implementation'));
    await approve.click();
    await page
      .getByText('IMPLEMENTATION_SMOKE_OK', { exact: true })
      .waitFor()
      .catch(async (error: unknown) => {
        console.error(
          'Implementation fixture:',
          failures,
          observed,
          await page.locator('#conversation-content').innerText(),
        );
        throw error;
      });
    assert.equal(observed.filter((item) => item === 'implementation').length, 1);
    await page.goto(new URL('/#/settings/models', conversation).href);
    await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(1280, 800),
    );
    await page.goto(conversation);
    await send(page, longQuestion);
    await page.getByRole('alert').getByText('Side questions cannot exceed 4,000 characters.').waitFor();
    assert.equal(await composer.inputValue(), longQuestion);
    await composer.press('Escape');
    await page.getByRole('button', { name: '/btw Ask a side question', exact: true }).click();
    await composer.fill('SIDE_QUESTION_SMOKE');
    await composer.press('Enter');
    await page
      .getByRole('region', { name: 'Side question answer', exact: true })
      .getByText(sideAnswer)
      .waitFor();
    await page.getByRole('button', { name: 'Clear side question', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    await page.getByRole('button', { name: '/plan Draft a plan', exact: true }).click();
    await composer.fill('Draft a second fixture plan, then cancel it');
    await composer.press('Enter');
    const cancel = page.getByRole('button', { name: 'Cancel plan', exact: true });
    await cancel.click();
    await page.getByText('Cancelled', { exact: true }).waitFor();
    assert.equal(observed.filter((item) => item === 'implementation').length, 1);
    assert.deepEqual(failures, []);
    console.log(
      'Linux Electron: both commands, side isolation while main is running, one approval and localized desktop flows.',
    );
  } finally {
    releaseMain();
    await electron.close();
  }
} finally {
  releaseMain();
  gateway.closeAllConnections();
  await new Promise<void>((done) => gateway.close(() => done()));
  await rm(root, { recursive: true, force: true });
}
