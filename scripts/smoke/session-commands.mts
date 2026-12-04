/**
 * @file 从隔离 Electron 窗口验证桌面规划和侧边对话。
 * @implementation 使用锁定 SDK 和回环模型，核对右栏独立、队列与转正、方案批准和双语交互。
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
import { sendModelReply } from '../../tests/fixtures/subagent-gateway.js';

const root = await mkdtemp(join(tmpdir(), 'atelier-session-command-smoke-'));
const project = join(root, 'project');
await mkdir(project);
await writeFile(join(project, 'private-fixture.txt'), 'UNREFERENCED_FILE_BYTES');
const planTitle = 'Review fixture plan';
const planText =
  '# Review fixture plan\n\n1. Inspect fixture.\n2. Verify controlled results without expanding @private-fixture.txt.\n';
const revisedTitle = 'Review revised fixture plan';
const revisedText =
  '# Review revised fixture plan\n\nInspect fixture after considering the feedback.\n';
const liveWrite = 'mcp__atelier_edit__write_file';
const sideAnswer = 'The known value is 42.';
const queuedAnswer = 'The queued discussion finished.';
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
    if (content.includes('GLOBAL_SKILL_SMOKE')) {
      // The native SDK can append a separate reminder after the user message.
      assert.match(content, /Global fixture: \[GLOBAL_SKILL_SMOKE\]/u);
      observed.push('global-skill');
      sendModelReply(res, model, 'GLOBAL_SKILL_OK');
    } else if (latest.includes('QUEUED_SIDE_SMOKE')) {
      assert.deepEqual(tools, []);
      observed.push('side-queued');
      sendModelReply(res, model, queuedAnswer);
    } else if (latest.includes('CANCEL_SIDE_SMOKE')) {
      assert.deepEqual(tools, []);
      assert.ok(!observed.includes('side-cancel'));
      observed.push('side-cancel');
      res.once('close', cancelledSideClosed.release);
      cancelledSideStarted.release();
    } else if (latest.includes('SIDE_QUESTION_SMOKE')) {
      assert.deepEqual(tools, []);
      assert.match(content, /KNOWN_42/);
      observed.push('side');
      sendModelReply(res, model, sideAnswer);
    } else if (tools.includes(liveWrite)) {
      assert.match(content, /Investigate a safe fixture change/u);
      assert.match(content, /User has approved your plan/u);
      assert.ok(!content.includes('Implement the user-approved plan below.'));
      assert.ok(!content.includes('UNREFERENCED_FILE_BYTES'));
      observed.push('implementation');
      sendModelReply(res, model, 'IMPLEMENTATION_SMOKE_OK');
    } else if (tools.includes('ExitPlanMode')) {
      const output = payload.messages.flatMap(({ content: blocks }) =>
        Array.isArray(blocks) ? blocks : [],
      );
      const receipts = JSON.stringify(output);
      if (
        !receipts.includes('toolu_write_smoke') ||
        (receipts.includes('Review feedback fixture') && !receipts.includes('toolu_write_revised'))
      ) {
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
        const revised = receipts.includes('toolu_write_smoke');
        sendModelReply(res, model, [
          {
            id: revised ? 'toolu_write_revised' : 'toolu_write_smoke',
            name: 'Write',
            input: { file_path: path, content: revised ? revisedText : planText },
          },
        ]);
      } else {
        const revised = receipts.includes('toolu_write_revised');
        observed.push(revised ? 'proposal-revised' : 'proposal');
        sendModelReply(
          res,
          model,
          [
            {
              id: revised ? 'toolu_exit_revised' : 'toolu_exit_smoke',
              name: 'ExitPlanMode',
              input: {},
            },
          ],
          undefined,
          2_000,
        );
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
  const id = z.uuid().parse(new URL(page.url()).hash.match(/^#\/sessions\/([^/?]+)/u)?.[1]);
  return page.evaluate(async (sessionId) => {
    const response = await fetch(`/api/sessions/${sessionId}`);
    if (!response.ok)
      throw new Error(`Session snapshot HTTP ${response.status}: ${await response.text()}`);
    return response.json() as Promise<unknown>;
  }, id);
}

async function verifySessionNavigation(page: Page, language: 'zh' | 'en') {
  const labels =
    language === 'zh'
      ? { runs: '执行记录', trace: '执行轨迹', files: '交付物', chat: '会话', extensions: '扩展' }
      : {
          runs: 'Run history',
          trace: 'Activity',
          files: 'Deliverables',
          chat: 'Conversation',
          extensions: 'Extensions',
        };
  const sidebar = page.locator('.sidebar-bottom');
  await sidebar.getByRole('button', { name: labels.extensions, exact: true }).waitFor();
  for (const name of [labels.runs, labels.files]) {
    assert.equal(await sidebar.getByRole('button', { name, exact: true }).count(), 0);
  }
  const tabs = page.locator('.workspace-session-tabs');
  const current = new URL(page.url());
  const base = /^#\/sessions\/[^/?]+/u.exec(current.hash)?.[0];
  assert.ok(base, `Expected a session route before checking tabs: ${current.hash}`);
  current.hash = base;
  const sessionUrl = current.href;
  await tabs.getByRole('tab', { name: labels.trace, exact: true }).click();
  await page.waitForURL(`${sessionUrl}/trace`);
  await tabs.getByRole('tab', { name: labels.files, exact: true }).click();
  await page.waitForURL(`${sessionUrl}/artifacts`);
  await tabs.getByRole('tab', { name: labels.chat, exact: true }).click();
  await page.waitForURL(sessionUrl);
}

try {
  const packaged = process.env.ATELIER_TEST_DESKTOP_EXECUTABLE;
  const electron = await _electron.launch({
    chromiumSandbox: true,
    executablePath: resolve(packaged ?? 'node_modules/electron/dist/electron'),
    args: [
      ...(packaged ? [] : [resolve('dist/desktop/main.mjs')]),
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
    await verifySessionNavigation(page, 'zh');
    const composer = page.locator('#prompt-input');
    await send(page, 'WAIT_MAIN_SMOKE');
    await awaitLatch(mainStarted.promise, 'Main query never reached the fixture gateway');
    await composer.fill('Draft stays in the main composer');
    const composerTools = page.locator('form.chat-composer .composer-toolbar-left');
    const sideToggle = composerTools.locator('button[aria-label="侧边对话"]');
    const openSide = () => sideToggle.click();
    const sidePanel = page.getByRole('region', { name: '侧边对话', exact: true });
    const sideInput = sidePanel.locator('.composer-editor');
    assert.equal(await sideToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.topbar button[aria-label="侧边对话"]').count(), 0);
    await sideToggle.press('Enter');
    await sidePanel.waitFor();
    assert.equal(await sideToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await sidePanel.locator('button[aria-label="侧边对话"]').count(), 0);
    await sideInput.waitFor();
    const initialTab = sidePanel.getByRole('tab');
    const initialSideId = z.uuid().parse(await initialTab.getAttribute('data-thread-id'));
    assert.ok(!observed.includes('side'));
    await sideInput.fill('SIDE_QUESTION_SMOKE');
    await sidePanel.getByRole('button', { name: '发送任务', exact: true }).click();
    assert.equal(await composer.textContent(), 'Draft stays in the main composer');
    await sidePanel.getByText(sideAnswer, { exact: true }).waitFor();
    assert.ok(observed.includes('main-started'));
    assert.ok(!observed.includes('main-released'));
    const running = JSON.stringify(await snapshot(page));
    assert.ok(!running.includes('SIDE_QUESTION_SMOKE'));
    assert.ok(!running.includes(sideAnswer));
    await sideInput.fill('CANCEL_SIDE_SMOKE');
    await sidePanel.getByRole('button', { name: '发送任务', exact: true }).click();
    await awaitLatch(
      cancelledSideStarted.promise,
      'The cancellable side query never reached the gateway',
    );
    await sideInput.fill('QUEUED_SIDE_SMOKE');
    await sidePanel.getByRole('button', { name: '加入队列', exact: true }).click();
    // Target the visible preview, not the duplicate text in its collapsed details.
    await sidePanel.getByLabel('查看消息 1：QUEUED_SIDE_SMOKE', { exact: true }).waitFor();
    await sidePanel.getByRole('button', { name: /^(停止|停止当前轮)$/u }).click();
    await awaitLatch(
      cancelledSideClosed.promise,
      'Stopping the side chat did not close its model request',
    );
    await sidePanel.getByText(queuedAnswer, { exact: true }).waitFor();
    assert.ok(!observed.includes('main-released'));
    releaseMain();
    await page.getByText('MAIN_SMOKE_OK', { exact: true }).waitFor();
    await sideInput.fill('Persistent side draft');
    await sidePanel.getByRole('button', { name: '收起侧边对话', exact: true }).click();
    await sidePanel.waitFor({ state: 'hidden' });
    await openSide();
    await sidePanel.getByText(queuedAnswer, { exact: true }).waitFor();
    assert.equal(await sideInput.textContent(), 'Persistent side draft');
    assert.equal(await initialTab.getAttribute('data-thread-id'), initialSideId);
    await sidePanel.getByRole('button', { name: /^关闭标签：/u }).click();
    await sideInput.waitFor({ state: 'hidden' });
    await sidePanel.getByText('标签已关闭，可从历史重新打开。', { exact: true }).waitFor();
    await sidePanel.getByRole('button', { name: '收起侧边对话', exact: true }).click();
    await page.getByRole('button', { name: '浏览器', exact: true }).click();
    await page.getByRole('region', { name: '桌面浏览器', exact: true }).waitFor();
    await page.getByRole('button', { name: '收起浏览器面板', exact: true }).click();
    await openSide();
    await sideInput.waitFor();
    assert.equal(await initialTab.getAttribute('data-thread-id'), initialSideId);
    assert.equal(await sideInput.textContent(), 'Persistent side draft');
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1000, 800),
    );
    await page.waitForFunction(() => {
      const composer = document.querySelector('#prompt-input');
      return Boolean(composer?.closest('[inert]'));
    });
    await page.reload();
    await page.getByText('MAIN_SMOKE_OK', { exact: true }).waitFor();
    if ((await sideToggle.getAttribute('aria-pressed')) !== 'true') await openSide();
    await sidePanel.getByText(queuedAnswer, { exact: true }).waitFor();
    const originalTab = sidePanel.getByRole('tab').first();
    await sidePanel.getByRole('button', { name: '新建侧边对话', exact: true }).click();
    await page.getByRole('menuitem', { name: '新建空白对话', exact: true }).click();
    const blankTab = sidePanel.getByRole('tab').nth(1);
    await blankTab.waitFor();
    assert.equal(await sideInput.textContent(), '');
    await blankTab.press('ArrowLeft');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tab');
    assert.equal(await originalTab.getAttribute('aria-selected'), 'true');
    const selectedAnswer = sidePanel.getByText(queuedAnswer, { exact: true });
    await selectedAnswer.waitFor();
    await selectedAnswer.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await sidePanel.getByRole('button', { name: '引用到主会话草稿', exact: true }).click();
    await sidePanel.getByRole('button', { name: '收起侧边对话', exact: true }).click();
    await sideToggle.evaluate((node) => {
      if (node.getAttribute('aria-pressed') !== 'false')
        throw new Error('Side chat is still pressed');
    });
    await page.waitForFunction(() =>
      document.activeElement?.matches('.composer-toolbar-left button[aria-label="侧边对话"]'),
    );
    await composer.waitFor({ state: 'visible' });
    const inlineQuote = composer.locator('.composer-inline-reference');
    await inlineQuote.waitFor();
    assert.equal(await inlineQuote.textContent(), `> ${queuedAnswer}`);
    assert.ok((await composer.textContent())?.startsWith('Draft stays in the main composer'));
    assert.ok(!JSON.stringify(await snapshot(page)).includes('QUEUED_SIDE_SMOKE'));

    const mainDraft = 'Keep this draft during command submission';
    await composer.press('Control+a');
    await page.keyboard.insertText(mainDraft);
    assert.equal(await composer.textContent(), mainDraft);

    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900),
    );
    await page.waitForFunction(() => window.innerWidth >= 1120);
    const planCommand = '/plan Investigate a safe fixture change';
    const preview = page.getByRole('region', { name: '方案预览', exact: true });
    const revisionRequests: string[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/revisions/'))
        revisionRequests.push(`${response.status()} ${response.url()}`);
    });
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
      await composer.fill(planCommand);
      await page.waitForFunction(() => {
        const editor = document.querySelector('#prompt-input');
        if (!editor) return false;
        const highlight = CSS.highlights.get('atelier-composer-command');
        return (
          highlight?.size === 1 &&
          [...highlight].some(
            (range) =>
              range instanceof Range &&
              editor.contains(range.startContainer) &&
              range.toString() === '/plan',
          ) &&
          getComputedStyle(editor, '::highlight(atelier-composer-command)').backgroundColor !==
            'rgba(0, 0, 0, 0)'
        );
      });
      await composer.press('Enter');
      await awaitLatch(planRequestSeen.promise, 'Inline plan did not reach the API').catch(
        async (error: unknown) => {
          console.error(
            'Inline plan fixture:',
            await composer.textContent(),
            await page.getByRole('listbox').allTextContents(),
            observed,
            await page.locator('#conversation-content').innerText(),
          );
          throw error;
        },
      );
      await page.getByText('正在提交规划目标…', { exact: true }).waitFor();
      assert.equal(await composer.isEditable(), false);
      assert.equal(await page.getByRole('button', { name: '关闭命令面板' }).isDisabled(), true);
      await composer.press('Escape');
      await composer.press('A');
      assert.equal(await composer.textContent(), planCommand);
    } finally {
      planResponse.release();
    }
    await page.getByRole('alert').getByText('无法开始规划，目标已保留。').waitFor();
    assert.equal(await composer.textContent(), planCommand);
    assert.equal(await composer.isEditable(), true);
    await composer.press('Enter');
    const approve = page.getByRole('button', { name: '批准并继续', exact: true });
    await approve.waitFor();
    await preview.getByRole('heading', { name: planTitle, exact: true }).waitFor();
    assert.ok(await composer.evaluate((node) => !node.closest('[inert]')));
    assert.equal(await composer.textContent(), mainDraft);
    assert.ok(!observed.includes('implementation'));
    const planState = z.object({
      runs: z.array(z.object({ id: z.uuid(), mode: z.string(), livePlan: z.unknown().optional() })),
    });
    const before = planState.parse(await snapshot(page));
    const planRun = before.runs.find((run) => run.livePlan);
    assert.ok(planRun);
    assert.equal(planRun.mode, 'readonly');
    await page.reload();
    await approve.waitFor();
    await preview
      .getByRole('heading', { name: planTitle, exact: true })
      .waitFor()
      .catch(async (error: unknown) => {
        console.error(
          'Plan preview fixture:',
          revisionRequests,
          await preview.allTextContents(),
          await page.getByRole('alert').allTextContents(),
          await page.getByRole('heading').allTextContents(),
        );
        throw error;
      });
    await page.getByRole('button', { name: '收起方案预览', exact: true }).click();
    await page.getByRole('textbox', { name: '反馈（可选）' }).fill('Review feedback fixture');
    await page.getByRole('button', { name: '继续规划', exact: true }).click();
    const previewRevised = page.getByRole('button', {
      name: `预览第 2 版：${revisedTitle}`,
      exact: true,
    });
    await previewRevised.waitFor();
    await preview.getByRole('heading', { name: revisedTitle, exact: true }).waitFor();
    await approve.click();
    await approve.waitFor({ state: 'detached' });
    const approvedHistory = page.locator('[data-plan-history]').filter({ has: previewRevised });
    await approvedHistory.getByText('已批准', { exact: true }).waitFor();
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
    assert.equal(observed.filter((item) => item === 'proposal-revised').length, 1);
    const after = planState.parse(await snapshot(page));
    assert.equal(after.runs.length, before.runs.length);
    assert.equal(after.runs.find(({ id }) => id === planRun.id)?.mode, 'edit');
    await page.goto(new URL('/#/settings/models', conversation).href);
    await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900),
    );
    await page.waitForFunction(() => window.innerWidth >= 1120);
    await page.goto(conversation);
    const englishSide = page.getByRole('region', { name: 'Side chat', exact: true });
    const englishToggle = composerTools.locator('button[aria-label="Side chat"]');
    if ((await englishToggle.getAttribute('aria-pressed')) !== 'true') await englishToggle.click();
    await englishSide.getByText(queuedAnswer, { exact: true }).waitFor();
    const parentId = new URL(conversation).hash.split('/').at(-1);
    const ids = await page.evaluate(async (id) => {
      const response = await fetch(`/api/sessions/${id}/side-chats`);
      return response.json() as Promise<unknown>;
    }, parentId);
    const originalId = z
      .object({
        threads: z.array(z.object({ sessionId: z.uuid(), anchorMessageId: z.uuid().nullable() })),
      })
      .parse(ids)
      .threads.find(({ anchorMessageId }) => anchorMessageId !== null)?.sessionId;
    assert.ok(originalId);
    await englishSide.getByRole('button', { name: 'Side chat actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Promote to main session', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Promote to main session', exact: true })
      .click();
    await page.waitForURL(`**/#/sessions/${originalId}`);
    await page.getByText(queuedAnswer, { exact: true }).waitFor();
    await page.goto(conversation);
    await page
      .getByRole('button', { name: `Preview revision 1: ${planTitle}`, exact: true })
      .click();
    const englishFullPreview = page.getByRole('dialog', { name: 'Plan preview', exact: true });
    const englishPreview = page
      .getByRole('region', { name: 'Plan preview', exact: true })
      .or(englishFullPreview);
    const revealConversation = async () => {
      if (await englishFullPreview.isVisible()) {
        await englishFullPreview
          .getByRole('button', { name: 'Collapse plan preview', exact: true })
          .click();
        await page.waitForFunction(
          () => !document.querySelector('#prompt-input')?.closest('[inert]'),
        );
      }
    };
    await englishPreview.getByRole('heading', { name: planTitle, exact: true }).waitFor();
    await revealConversation();
    await page.getByRole('button', { name: 'Browser', exact: true }).click();
    await page.getByRole('region', { name: 'Desktop browser', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Hide browser panel', exact: true }).click();
    await page
      .getByRole('button', { name: `Preview revision 2: ${revisedTitle}`, exact: true })
      .click();
    await englishPreview.getByRole('heading', { name: revisedTitle, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close this plan preview', exact: true }).click();
    await send(page, '/plan');
    const mode = page.getByText('Plan mode', { exact: true });
    await mode.waitFor();
    await send(page, 'Draft another fixture plan to dismiss');
    await englishPreview.getByRole('heading', { name: planTitle, exact: true }).waitFor();
    await revealConversation();
    await page.getByRole('button', { name: 'Dismiss review', exact: true }).click();
    await page.getByText('Dismissed', { exact: true }).waitFor();
    assert.equal(await mode.isVisible(), true);
    await send(page, '/plan off');
    await mode.waitFor({ state: 'hidden' });
    await verifySessionNavigation(page, 'en');
    const installation = await page.evaluate(async () => {
      const { csrfToken } = await (await fetch('/api/bootstrap')).json();
      const response = await fetch('/api/skills', {
        method: 'POST',
        headers: { 'X-Atelier-Token': csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'skill',
          name: 'fixture-notes',
          description: 'Fixture notes',
          enabled: true,
          body: 'Global fixture: [$ARGUMENTS]',
        }),
      });
      return { status: response.status, result: (await response.json()) as unknown };
    });
    assert.equal(installation.status, 201, JSON.stringify(installation.result));
    await page.getByRole('button', { name: 'New session', exact: true }).click();
    await page.waitForURL('**/#/drafts/*');
    await composer.locator('p').waitFor({ state: 'attached' });
    await composer.pressSequentially('/fixture-notes');
    const choice = page.getByRole('option', { name: /fixture-notes/u });
    await choice.waitFor();
    await composer.press('Tab');
    assert.equal(
      await composer.locator('.composer-inline-reference').textContent(),
      '/fixture-notes',
    );
    await page.keyboard.insertText('GLOBAL_SKILL_SMOKE');
    await composer.press('Enter');
    await page
      .getByText('GLOBAL_SKILL_OK', { exact: true })
      .waitFor()
      .catch(async (error: unknown) => {
        console.error(
          'Global Skill fixture:',
          failures,
          observed,
          await page.locator('body').innerText(),
        );
        throw error;
      });
    assert.equal(observed.filter((item) => item === 'global-skill').length, 1);
    assert.equal(observed.filter((item) => item === 'implementation').length, 1);
    assert.deepEqual(failures, []);
    console.log(
      'Linux Electron: independent side chat, queue and cancel, recovery, tabs, promotion, localized plan approval, and global Skill invocation.',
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
