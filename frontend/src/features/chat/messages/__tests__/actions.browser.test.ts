/**
 * @file 验证消息布局、操作、引用草稿、快捷插入及任务清单的真实浏览器行为。
 * @implementation 通过 Playwright component project 验证消息操作、Lexical 行内引用与草稿恢复、发送重试、回退弹窗及输入布局。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { composerTextLimit, formatMessageText } from '@shared/sessions/message-quotes';
import type { Draft, Permission, Run, ToolCall } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  FRONTEND_ROOT,
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const at = '2026-11-21T00:00:00.000Z';
const userText = '原始用户正文\n第二行';
const assistantText =
  '# 回复\n\n[链接](https://example.test)\n\n第一段内容。\n\n第二段内容。\n\n```ts\nconst answer = 42;\n```';

const initialDraft: Draft = {
  text: '待续草稿',
  mode: 'edit',
  contextPaths: ['current.txt'],
  attachmentIds: ['current-file'],
  extensionSelections: [],
  model: 'fixture-model',
  effort: 'high',
};

const run: Run = {
  id: 'run',
  sessionId: 'session-a',
  projectId: 'project',
  prompt: userText,
  status: 'failed',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: at,
  reason: null,
  error: 'fixture interrupted',
  retryOf: null,
  contextPaths: ['historical.txt'],
  attachmentIds: ['old-file'],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'old-model', maxTurns: 1, timeoutMs: 1000 },
};

const permission: Permission = {
  id: 'permission',
  sessionId: 'session-a',
  runId: 'run',
  toolCallId: 'tool',
  kind: 'write',
  path: '/fixture/file.txt',
  command: null,
  before: null,
  after: 'fixture',
  diff: '',
  baseFingerprint: null,
  version: 'v1',
  status: 'pending',
  createdAt: at,
  expiresAt: at,
  reason: 'fixture',
};

const snapshot: Snapshot = {
  session: {
    id: 'session-a',
    projectId: 'project',
    title: 'Fixture A',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: initialDraft,
  },
  project: {
    id: 'project',
    name: 'Fixture',
    path: '/fixture',
    branch: '',
    available: true,
    createdAt: at,
  },
  messageQueue: { items: [], paused: false },
  messages: [
    {
      id: 'user',
      forkAnchor: { sdkSessionId: 'sdk', messageId: 'native-user' },
      sessionId: 'session-a',
      runId: 'run',
      role: 'user',
      text: userText,
      createdAt: at,
    },
    {
      id: 'assistant',
      forkAnchor: { sdkSessionId: 'sdk', messageId: 'native-assistant' },
      sessionId: 'session-a',
      runId: 'run',
      role: 'assistant',
      text: assistantText,
      createdAt: at,
    },
    {
      id: 'empty',
      sessionId: 'session-a',
      runId: 'empty-run',
      role: 'assistant',
      text: '',
      createdAt: at,
    },
  ],
  runs: [run],
  tools: [],
  permissions: [],
  artifacts: [],
  events: [],
  cursor: 0,
  attachments: ['current-file', 'old-file'].map((id) => ({
    id,
    sessionId: 'session-a',
    name: `${id}.txt`,
    mime: 'text/plain',
    size: 10,
    status: 'ready' as const,
    createdAt: at,
  })),
};

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Provider } from 'react-redux';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import SessionChat from '@/app/session/chat';
  import { actions, store } from '@/app/store';
  import { readDraft, updateDraft } from '@/app/drafts';
  import { sessionKeys } from '@/use-query/sessions/keys';
  import { permissionKeys } from '@/use-query/permissions/keys';

  const initial = ${JSON.stringify(snapshot)};
  const initialDraft = ${JSON.stringify(initialDraft)};
  let current = initial;
  const root = createRoot(document.getElementById('app'));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } },
  });
  window.events = [];
  let historyReads = 0;
  let rewindMode = 'reject';

  async function rewind(messageId, expectedHeadId) {
    const id = current.session.id;
    window.events.push(['rewind', id, messageId, expectedHeadId]);
    if (rewindMode === 'hold') {
      await new Promise((resolve, reject) => {
        window.resolveRewind = resolve;
        window.rejectRewind = () => reject(new Error('回退接口暂时失败'));
      });
    } else if (rewindMode === 'reject') {
      throw new Error('回退接口暂时失败');
    }
    if (current.session.id !== id) return;
    const index = current.messages.findIndex((message) => message.id === messageId);
    current = { ...current, messages: current.messages.slice(0, index + 1) };
    render();
  }

  function render() {
    root.render(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <TooltipProvider>
            <SessionChat
              snapshot={current}
              defaultModel="default"
              onSent={async (id) => {
                window.events.push(['sent', id]);
              }}
              onError={(error) => window.events.push(['error', error])}
              onTrace={() => {}}
              onStop={() => {}}
              onRetry={(id) => window.events.push(['retry', id])}
              onForkMessage={(id) => window.events.push(['fork', id])}
              onRewindMessage={rewind}
            />
          </TooltipProvider>
        </QueryClientProvider>
      </Provider>,
    );
  }

  window.fixture = {
    longHistory: () => {
      const history = Array.from({ length: 60 }, (_, index) => ({
        id: 'history-' + index,
        role: 'assistant',
        createdAt: initial.session.createdAt,
        text: initial.messages[1].text.repeat(6),
      }));
      current = {
        ...current,
        get inheritedMessages() {
          historyReads++;
          return history;
        },
      };
      render();
    },
    resetHistoryReads: () => {
      historyReads = 0;
    },
    historyReads: () => historyReads,
    rewindMode: (mode) => {
      rewindMode = mode;
    },
    appendMessage: () => {
      current = {
        ...current,
        messages: [
          ...current.messages,
          { ...initial.messages[1], id: 'later-message', sessionId: current.session.id },
        ],
      };
      render();
    },
    holdMutation: (type) => {
      const mutationKey =
        type === 'queue' ? sessionKeys.messageQueue(current.session.id) : permissionKeys.decide;
      const mutation = client.getMutationCache().build(client, {
        mutationKey,
        mutationFn: () =>
          new Promise((resolve) => {
            window.resolveMutation = resolve;
          }),
      });
      void mutation.execute(undefined);
    },
    draft: (id = current.session.id) => readDraft(id, initialDraft),
    text: (text) =>
      updateDraft(current.session.id, (previous) => ({ ...previous, text }), initialDraft),
    addAttachment: () =>
      updateDraft(
        current.session.id,
        (previous) => ({ ...previous, attachmentIds: [...previous.attachmentIds, 'later-file'] }),
        initialDraft,
      ),
    switch: (id = 'session-a') => {
      current = {
        ...initial,
        session: { ...initial.session, id },
        messages: initial.messages.map((message) => ({ ...message, sessionId: id })),
        runs: initial.runs.map((item) => ({ ...item, sessionId: id })),
      };
      render();
    },
    setRuns: (runs, tools) => {
      current = { ...current, runs, tools };
      render();
    },
    patch: (options) => {
      current = {
        ...current,
        session: {
          ...current.session,
          ...(options.archived === undefined
            ? {}
            : { status: options.archived ? 'archived' : 'active' }),
        },
        ...(options.active === undefined
          ? {}
          : {
              runs: current.runs.map((item) => ({
                ...item,
                status: options.active ? 'running' : 'failed',
              })),
            }),
        ...(options.assistantText === undefined
          ? {}
          : {
              messages: current.messages.map((message) =>
                message.id === 'assistant' ? { ...message, text: options.assistantText } : message,
              ),
            }),
        ...(options.queue === undefined
          ? {}
          : { messageQueue: options.queue === 'missing' ? undefined : options.queue }),
        ...(options.permission === undefined
          ? {}
          : { permissions: options.permission ? [${JSON.stringify(permission)}] : [] }),
        ...(options.inherited
          ? {
              inheritedMessages: [
                {
                  id: 'inherited',
                  role: 'assistant',
                  text: '**继承正文**',
                  createdAt: initial.session.createdAt,
                },
              ],
            }
          : {}),
      };
      if (options.submitting !== undefined) {
        store.dispatch(actions.setSubmitting({ id: current.session.id, pending: options.submitting }));
      }
      render();
    },
  };

  let clipboardMode = 'ok';
  window.copies = [];
  window.setClipboardMode = (mode) => {
    clipboardMode = mode;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value:
        mode === 'missing'
          ? undefined
          : {
              writeText: async (text) => {
                window.copies.push(text);
                if (clipboardMode === 'reject') throw new Error('permission denied');
                if (clipboardMode === 'hold') {
                  await new Promise((resolve) => {
                    window.releaseCopy = resolve;
                  });
                }
              },
            },
    });
  };
  window.setClipboardMode('ok');
  render();
`;

test('renderer actions preserve draft scope, focus and idempotent send/queue behavior', async ({
  page,
}) => {
  const utilities = await compile(
    [
      readFileSync(path.join(FRONTEND_ROOT, 'src/styles.css'), 'utf8'),
      readFileSync(path.join(FRONTEND_ROOT, 'src/features/chat/chat.css'), 'utf8').replace(
        /@import\s+['"](\.\/[^'"]+)['"]\s*;/g,
        (_m, rel: string) =>
          readFileSync(path.join(FRONTEND_ROOT, 'src/features/chat', rel.slice(2)), 'utf8'),
      ),
    ].join('\n'),
    { base: path.join(FRONTEND_ROOT, 'src'), onDependency() {} },
  );
  const buttonClasses = Array.from(
    readFileSync(path.join(FRONTEND_ROOT, 'src/components/ui/button.tsx'), 'utf8').matchAll(
      /'([^']+)'/g,
    ),
    (match) => match[1] ?? '',
  ).flatMap((value) => value.split(/\s+/));
  const styles = utilities.build([...buttonClasses, 'sr-only', 'truncate', 'shrink-0']);

  const sends: { path: string; body: Draft & { idempotencyKey: string } }[] = [];
  const inserts: { path: string; body: unknown }[] = [];
  let rejectInsert = false;
  let insertionAvailable = true;

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    headHtml: `<style>${styles}</style>`,
    bodyHtml:
      '<main style="display:flex;flex-direction:column;height:100dvh;max-width:1000px;margin:auto"><div id="app" style="display:contents"></div></main>',
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      const reqPath = `${url.pathname}${url.search}`;
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        return;
      }
      if (reqPath.endsWith('/extensions?scope=picker')) {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname.endsWith('/draft')) {
        sendJsonResponse(res, 200, { ok: true });
        return;
      }
      if (url.pathname.endsWith('/insert')) {
        const body = await readJsonBody(req);
        inserts.push({ path: reqPath, body });
        if (rejectInsert) {
          sendJsonResponse(res, 409, {
            error: { code: 'QUEUE_CHANGED', message: '消息不能实时插入' },
          });
          return;
        }
        sendJsonResponse(res, 200, { ok: true });
        return;
      }
      if (url.pathname.endsWith('/messages')) {
        const body = (await readJsonBody(req)) as unknown as Draft & { idempotencyKey: string };
        sends.push({ path: reqPath, body });
        if (sends.length === 1) {
          sendJsonResponse(res, 503, { error: { code: 'FIXTURE', message: '发送暂时失败' } });
          return;
        }
        sendJsonResponse(res, 200, {
          queuedMessage: {
            id: 'queued',
            text: userText,
            createdAt: at,
            error: null,
            extensions: [],
            ...(insertionAvailable ? { insertion: 'live' } : {}),
          },
        });
        return;
      }
      sendJsonResponse(res, 404, { error: { message: `Unexpected fixture request ${reqPath}` } });
    },
  });

  try {
    const user = page.locator('[data-message-id="user"]');
    const assistant = page.locator('[data-message-id="assistant"]');
    const input = page.getByRole('textbox').and(page.locator('#prompt-input[contenteditable]'));
    const readInput = () =>
      input.evaluate((element) => {
        if (!(element instanceof HTMLElement)) throw new Error('Missing contenteditable composer');
        return element.dataset.empty === 'true' ? element.textContent : element.innerText;
      });
    const quotes = input.locator('[data-reference-kind="quote"]');
    const quoteLiteral = (text: string) => formatMessageText('', [{ id: 'assistant', text }]);
    const removeQuote = async (index: number) => {
      const card = quotes.nth(index);
      await card.scrollIntoViewIfNeeded();
      const box = await card.boundingBox();
      expect(box, 'Missing inline quote card bounding box').not.toBeNull();
      if (box) {
        await page.mouse.click(box.x + box.width - 14, box.y + 14);
      }
    };
    const edit = user.getByRole('button', { name: '编辑后发送', exact: true });
    const quote = assistant.getByRole('button', { name: '引用回复', exact: true });
    const copy = assistant.getByRole('button', { name: '复制 Markdown', exact: true });
    const readDraft = () => page.evaluate('window.fixture.draft()') as Promise<Draft>;

    await input.waitFor();
    const bubble = await user.locator('.user-message-bubble').boundingBox();
    const row = await user.boundingBox();
    const footer = await user.locator('.message-footer').boundingBox();
    const timestamp = user.locator('time[datetime]');
    const time = await timestamp.boundingBox();
    expect(bubble).not.toBeNull();
    expect(row).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(time).not.toBeNull();
    if (bubble && row && footer && time) {
      expect(bubble.width).toBeLessThan(row.width * 0.7);
      expect(Math.abs(bubble.x + bubble.width - (row.x + row.width))).toBeLessThan(1);
      expect(footer.y).toBeGreaterThanOrEqual(bubble.y + bubble.height);
      expect(Math.abs(time.x + time.width - (bubble.x + bubble.width))).toBeLessThan(1);
    }
    expect(await user.locator('.message-footer').getByText('只读', { exact: true }).count()).toBe(
      0,
    );
    expect(await page.locator('.message .avatar').count()).toBe(0);
    expect(await readInput()).toBe(initialDraft.text);
    expect(await page.locator('[data-message-id="empty"] .message-actions').count()).toBe(0);

    const send = page.getByRole('button', { name: '发送任务', exact: true });
    const iconWidth = (button: typeof edit) =>
      button.locator('svg').evaluate((svg) => svg.getBoundingClientRect().width);
    expect(await Promise.all([iconWidth(edit), iconWidth(send)])).toEqual([16, 16]);

    // Copy uses original user text and assistant Markdown, including fences and links.
    await user.getByRole('button', { name: '复制消息', exact: true }).focus();
    expect((await timestamp.boundingBox())?.x).toBe(time?.x);
    await page.keyboard.press('Enter');
    await user.getByRole('status').filter({ hasText: '已复制' }).waitFor();
    await copy.click();
    await assistant.getByRole('status').filter({ hasText: '已复制' }).waitFor();
    expect(await page.evaluate('window.copies')).toEqual([userText, assistantText]);

    await page.evaluate("window.setClipboardMode('reject')");
    await copy.click();
    await assistant.getByRole('alert').waitFor();
    const fallback = assistant.getByRole('textbox', { name: '待复制的 Markdown' });
    expect(await fallback.inputValue()).toBe(assistantText);
    await fallback.focus();
    expect(
      await fallback.evaluate((element: HTMLTextAreaElement) => ({
        start: element.selectionStart,
        end: element.selectionEnd,
      })),
    ).toEqual({ start: 0, end: assistantText.length });

    await page.evaluate("window.setClipboardMode('missing')");
    await user.getByRole('button', { name: '复制消息', exact: true }).click();
    await user.getByRole('alert').waitFor();
    expect(await user.getByRole('textbox', { name: '待复制的消息正文' }).inputValue()).toBe(
      userText,
    );

    // Cancellation and Esc return to the exact trigger, preserving all draft fields.
    await edit.click();
    const dialog = page.getByRole('dialog');
    const keep = dialog.getByRole('button', { name: '保留草稿', exact: true });
    await keep.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === '保留草稿');
    await keep.click();
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === '编辑后发送',
    );
    expect(await readDraft()).toEqual(initialDraft);

    await edit.click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === '编辑后发送',
    );
    expect(await readDraft()).toEqual(initialDraft);

    await edit.click();
    await dialog.getByRole('button', { name: '替换草稿正文', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    expect(await readInput()).toBe(userText);
    expect(await input.getAttribute('aria-describedby')).toBe(
      'input-help chat-composer-error composer-edit-help',
    );
    expect(await readDraft()).toEqual({ ...initialDraft, text: userText });
    expect(sends.length).toBe(0);
    expect(await user.locator('.message-text').innerText()).toBe(userText);

    // An attachment update while the replacement dialog is open survives confirmation.
    await edit.click();
    await dialog.waitFor();
    await page.evaluate('window.fixture.addAttachment()');
    await dialog.getByRole('button', { name: '替换草稿正文', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    expect((await readDraft()).attachmentIds).toEqual(['current-file', 'later-file']);

    await quote.click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    await quotes.first().waitFor();
    const wholeQuote = quoteLiteral(assistantText);
    expect(await quotes.first().textContent()).toBe(wholeQuote);
    const quotedDraft = await readDraft();
    expect(quotedDraft.text).toBe(`${userText}\n\n${wholeQuote}\n\n`);
    expect(quotedDraft.composerReferences).toEqual([
      {
        kind: 'quote',
        id: 'assistant',
        text: wholeQuote,
        start: userText.length + 2,
        end: userText.length + 2 + wholeQuote.length,
      },
    ]);
    expect(quotedDraft.messageQuotes).toBeUndefined();
    expect(
      await input.evaluate((element) => {
        const selection = getSelection();
        if (!selection?.isCollapsed || !element.contains(selection.anchorNode)) return false;
        const tail = document.createRange();
        tail.selectNodeContents(element);
        tail.setStart(selection.anchorNode ?? element, selection.anchorOffset);
        return tail.toString() === '';
      }),
      'focus lands past the appended quote',
    ).toBe(true);

    await quote.click();
    expect(await quotes.count()).toBe(1);
    expect(await readDraft()).toEqual(quotedDraft);
    await removeQuote(0);
    await quotes.first().waitFor({ state: 'detached' });
    expect((await readDraft()).text.trimEnd()).toBe(userText);
    expect((await readDraft()).contextPaths).toEqual(initialDraft.contextPaths);

    const selectionQuote = page.getByRole('button', { name: '引用所选', exact: true });
    const firstParagraph = assistant.getByText('第一段内容。', { exact: true });
    const lastParagraph = assistant.getByText('第二段内容。', { exact: true });
    await firstParagraph.scrollIntoViewIfNeeded();
    await lastParagraph.scrollIntoViewIfNeeded();
    const first = await firstParagraph.boundingBox();
    const last = await lastParagraph.boundingBox();
    expect(first).not.toBeNull();
    expect(last).not.toBeNull();
    if (first && last) {
      await page.mouse.move(first.x + 1, first.y + first.height / 2);
      await page.mouse.down();
      await page.mouse.move(last.x + 45, last.y + last.height / 2, { steps: 8 });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      expect(await selectionQuote.count()).toBe(0);
      await page.mouse.up();
    }
    await selectionQuote.waitFor();
    const selected = await page.evaluate(() => getSelection()?.toString());
    expect(selected ?? '').toMatch(/第一段内容。\n+第二段/);
    await selectionQuote.click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    const selectedQuote = quoteLiteral(selected ?? '');
    expect(await quotes.first().textContent()).toBe(selectedQuote);
    const selectionState = (await readDraft()).composerReferences;
    expect(selectionState?.[0]?.id).toBe('assistant');
    expect(selectionState?.[0]?.text).toBe(selectedQuote);

    const selectText = async (locator: typeof firstParagraph) => {
      await locator.scrollIntoViewIfNeeded();
      await locator.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
      await selectionQuote.waitFor();
    };
    await selectText(firstParagraph);
    await page.keyboard.press('Escape');
    await selectionQuote.waitFor({ state: 'hidden' });
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('第一段内容。');

    await selectText(lastParagraph);
    await page.keyboard.press('Alt+Shift+q');
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    const paragraphQuote = '> 第二段内容。';
    expect(await quotes.allTextContents()).toEqual([selectedQuote, paragraphQuote]);
    const twoQuotes = await readDraft();
    await selectText(lastParagraph);
    await selectionQuote.click();
    expect(await readDraft()).toEqual(twoQuotes);

    await selectText(firstParagraph);
    await page.evaluate("window.fixture.switch('session-b')");
    await page.locator('[data-session-id="session-b"]').waitFor();
    expect(await selectionQuote.count()).toBe(0);
    expect(await quotes.count()).toBe(0);
    await page.evaluate("window.fixture.switch('session-a')");
    await page.locator('[data-session-id="session-a"]').waitFor();
    expect(await quotes.allTextContents()).toEqual([selectedQuote, paragraphQuote]);
    expect(await readDraft()).toEqual(twoQuotes);
    await removeQuote(0);
    await quotes.nth(1).waitFor({ state: 'detached' });
    expect(await quotes.first().textContent()).toBe(paragraphQuote);
    await removeQuote(0);
    await quotes.first().waitFor({ state: 'detached' });

    await page.evaluate(() => {
      const userNode = document.querySelector('[data-message-id="user"] .message-text')?.firstChild;
      const replyNode = document.querySelector(
        '[data-message-id="assistant"] .chat-markdown h1',
      )?.firstChild;
      if (!userNode || !replyNode) throw new Error('Missing cross-message selection fixture.');
      const range = document.createRange();
      range.setStart(userNode, 0);
      range.setEnd(replyNode, 1);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await selectionQuote.count()).toBe(0);
    await page.evaluate(() => getSelection()?.removeAllRanges());
    await page.evaluate(
      `window.fixture.text(${JSON.stringify('x'.repeat(composerTextLimit - 1))})`,
    );
    await selectText(lastParagraph);
    await selectionQuote.click();
    await page.getByRole('alert').filter({ hasText: '选中的文字会超过输入上限' }).waitFor();
    expect(await quotes.count()).toBe(0);
    await quote.click();
    await page.getByRole('alert').filter({ hasText: '整条引用会超过输入上限' }).waitFor();
    expect((await readDraft()).text.length).toBe(composerTextLimit - 1);

    // Switching with a dialog or clipboard promise in flight never changes the other draft/focus.
    await edit.click();
    await dialog.waitFor();
    await page.evaluate("window.fixture.switch('session-b')");
    await page.locator('[data-session-id="session-b"]').waitFor();
    expect(await dialog.count()).toBe(0);
    expect(await readInput()).toBe(initialDraft.text);

    await page.evaluate("window.setClipboardMode('hold')");
    await copy.click();
    await assistant.getByRole('status').filter({ hasText: '正在复制' }).waitFor();
    await page.evaluate("window.fixture.switch('session-a'); window.releaseCopy()");
    await page.locator('[data-session-id="session-a"]').waitFor();
    expect(await assistant.getByText('已复制', { exact: true }).count()).toBe(0);
    expect((await readDraft()).text.length).toBe(composerTextLimit - 1);

    await page.evaluate("window.fixture.text(''); window.fixture.patch({ archived: true })");
    await page.waitForFunction(
      () => document.querySelector('#prompt-input')?.getAttribute('contenteditable') === 'false',
    );
    expect(await edit.isDisabled()).toBe(true);
    expect(await quote.isDisabled()).toBe(true);
    expect(await copy.isEnabled()).toBe(true);
    await page.evaluate("window.setClipboardMode('ok')");
    await copy.click();
    await assistant.getByRole('status').filter({ hasText: '已复制' }).waitFor();

    await page.evaluate('window.fixture.patch({ archived: false, submitting: true })');
    expect(await edit.isDisabled()).toBe(true);
    await page.evaluate(
      'window.fixture.patch({ submitting: false, active: true, inherited: true })',
    );
    await edit.click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    expect(await readInput()).toBe(userText);
    const inherited = page.getByRole('region', { name: '分支继承的对话', exact: true });
    expect(await inherited.locator('strong').filter({ hasText: '继承正文' }).count()).toBe(1);
    expect(await inherited.getByRole('button').count()).toBe(0);
    const queue = page.getByRole('button', { name: '加入队列', exact: true });
    await queue.waitFor();
    expect(await queue.textContent()).toBe('');
    expect(
      await page.locator('#input-help').evaluate((el) => el.getBoundingClientRect().height),
    ).toBe(1);

    // IME Enter keeps editing; a deliberate send uses the existing draft/submit pipeline.
    await quote.click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    await selectText(lastParagraph);
    await selectionQuote.click();
    const submittedDraft = await readDraft();
    expect(submittedDraft.composerReferences?.map(({ text }) => text)).toEqual([
      wholeQuote,
      paragraphQuote,
    ]);
    expect(submittedDraft.text).toBe(`${userText}\n\n${wholeQuote}\n\n${paragraphQuote}\n\n`);
    await input.dispatchEvent('compositionstart');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+Enter');
    expect(sends.length).toBe(0);
    expect(inserts.length).toBe(0);
    await input.dispatchEvent('compositionend');
    await queue.click();
    await page.waitForFunction("window.events.some(([type]) => type === 'error')");
    expect(await readDraft()).toEqual(submittedDraft);
    expect(await quotes.allTextContents()).toEqual([wholeQuote, paragraphQuote]);
    await queue.click();
    await page.waitForFunction("window.events.some(([type]) => type === 'sent')");
    expect(sends.length).toBe(2);
    expect(sends[0]).toEqual(sends[1]);
    expect(sends[0]?.path).toBe('/api/sessions/session-a/messages');
    expect(sends[0]?.body.text).toBe(submittedDraft.text);
    expect(sends[0]?.body.messageQuotes).toBeUndefined();
    expect(sends[0]?.body.composerReferences).toBeUndefined();
    expect(inserts.length).toBe(0);
    await quotes.first().waitFor({ state: 'detached' });
    expect(sends[0]?.body.model).toBe(initialDraft.model);
    expect(sends[0]?.body.mode).toBe(initialDraft.mode);
    expect(sends[0]?.body.attachmentIds).toEqual(['current-file', 'later-file']);
    expect(sends[0]?.body.contextPaths).toEqual(['current.txt']);
    expect(await readInput()).toBe('');
    const clearedDraft = await readDraft();
    expect(clearedDraft.text).toBe('');
    expect(clearedDraft.composerReferences?.length ?? 0).toBe(0);
    expect(await page.getByText('编辑后将作为新一轮发送', { exact: true }).count()).toBe(0);
    expect(await input.getAttribute('aria-keyshortcuts')).toBe('Control+Enter Alt+Enter');

    await input.fill('立即补充');
    await input.press('Control+Enter');
    await page.waitForFunction("window.events.filter(([type]) => type === 'sent').length === 2");
    expect(sends[2]?.body.text).toBe('立即补充');
    expect(inserts).toEqual([
      {
        path: '/api/sessions/session-a/message-queue/queued/insert',
        body: { runId: 'run', mode: 'live' },
      },
    ]);

    rejectInsert = true;
    await input.fill('不兼容的补充');
    await input.press('Alt+Enter');
    await page.waitForFunction("window.events.filter(([type]) => type === 'sent').length === 3");
    expect(sends[3]?.body.text).toBe('不兼容的补充');
    expect(inserts.length).toBe(2);
    expect(
      ((await page.evaluate('window.events')) as string[][]).some(
        (event) => event[0] === 'error' && event[1]?.includes('消息已提交'),
      ),
    ).toBe(true);
    expect(await readInput()).toBe('');

    const errorsBeforeQueueing = await page.evaluate(
      "window.events.filter(([type]) => type === 'error').length",
    );
    insertionAvailable = false;
    await input.fill('启动期间排队');
    await input.press('Control+Enter');
    await page.waitForFunction("window.events.filter(([type]) => type === 'sent').length === 4");
    expect(sends[4]?.body.text).toBe('启动期间排队');
    expect(inserts.length).toBe(2);
    expect(await page.evaluate("window.events.filter(([type]) => type === 'error').length")).toBe(
      errorsBeforeQueueing,
    );

    await page.evaluate('window.fixture.patch({ active: false })');
    const progress = page.getByRole('button', { name: '只读续接', exact: true });
    await progress.click();
    expect(
      ((await page.evaluate('window.events')) as unknown[][]).some(
        (event) => event[0] === 'retry' && event[1] === 'run',
      ),
    ).toBe(true);
    expect(
      await page
        .getByText('只读续接会发起新一轮模型请求，基于现有结果继续，不会重放写入或命令。', {
          exact: true,
        })
        .count(),
    ).toBe(1);

    // Rewind keeps a separate affordance and confirmation; cancellation preserves the draft.
    await page.evaluate(
      "window.fixture.switch('session-a'); window.fixture.text('回退时保留的草稿')",
    );
    const rewind = user.getByRole('button', { name: '回退对话到此处', exact: true });
    const fork = user.getByRole('button', { name: '从这里分支', exact: true });
    await rewind.waitFor();
    expect(await page.getByRole('button', { name: '回退对话到此处', exact: true }).count()).toBe(2);
    await fork.click();
    expect(
      ((await page.evaluate('window.events')) as unknown[][]).some(
        (event) => event[0] === 'fork' && event[1] === 'user',
      ),
    ).toBe(true);
    expect(await dialog.count()).toBe(0);

    const beforeRewind = await readDraft();
    await rewind.click();
    const cancelRewind = dialog.getByRole('button', { name: '取消', exact: true });
    const confirmRewind = dialog.getByRole('button', { name: '确认回退', exact: true });
    await page.waitForFunction(() => document.activeElement?.textContent === '取消');
    expect(await dialog.locator('blockquote').textContent()).toBe(userText);
    expect(await dialog.innerText()).toContain('后续 2 条消息');
    expect(await dialog.innerText()).toContain('/fixture');
    expect(await dialog.innerText()).toContain('回退前');
    expect(await dialog.innerText()).toContain('当前的文件、浏览器状态和运行环境');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.textContent === '确认回退');
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === '回退对话到此处',
    );
    await rewind.click();
    await cancelRewind.click();
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === '回退对话到此处',
    );
    expect(await readDraft()).toEqual(beforeRewind);

    const waitForRewindDisabled = (value: boolean) =>
      page.waitForFunction(
        (disabled) =>
          document.querySelector<HTMLButtonElement>(
            '[data-message-id="user"] [aria-label="回退对话到此处"]',
          )?.disabled === disabled,
        value,
      );
    const queued = {
      items: [{ id: 'pending', text: '尚未处理', createdAt: at, error: null }],
      paused: true,
    };
    for (const [patch] of [
      [{ queue: 'missing' }, '尚未确认'],
      [{ queue: queued }, '待处理消息'],
      [
        {
          queue: {
            ...queued,
            items: queued.items.map((item) => ({ ...item, delivery: 'unknown' })),
          },
        },
        '投递结果待确认',
      ],
      [{ queue: { items: [], paused: false }, active: true }, '任务'],
      [{ active: false, permission: true }, '审批'],
      [{ permission: false, submitting: true }, '提交'],
    ] as const) {
      await page.evaluate(`window.fixture.patch(${JSON.stringify(patch)})`);
      await waitForRewindDisabled(true);
      expect(await fork.isEnabled()).toBe(!('submitting' in patch && patch.submitting));
    }
    await page.evaluate('window.fixture.patch({ submitting: false })');
    await waitForRewindDisabled(false);

    for (const type of ['queue', 'approval']) {
      await page.evaluate(`window.fixture.holdMutation(${JSON.stringify(type)})`);
      await waitForRewindDisabled(true);
      await page.evaluate('window.resolveMutation()');
      await waitForRewindDisabled(false);
    }

    // A live status change blocks an already open dialog; a changed tail never expands its boundary.
    await rewind.click();
    await page.evaluate('window.fixture.patch({ submitting: true })');
    await dialog.getByRole('alert').filter({ hasText: '消息正在提交' }).waitFor();
    expect(await confirmRewind.isDisabled()).toBe(true);
    await page.evaluate(
      'window.fixture.patch({ submitting: false }); window.fixture.appendMessage()',
    );
    await dialog.getByRole('alert').filter({ hasText: '对话历史已变化' }).waitFor();
    expect(await confirmRewind.isDisabled()).toBe(true);
    expect(await dialog.innerText()).toContain('后续 2 条消息');
    await cancelRewind.click();
    expect(
      ((await page.evaluate('window.events')) as unknown[][]).filter(
        (event) => event[0] === 'rewind',
      ).length,
    ).toBe(0);
    await page.evaluate("window.fixture.switch('session-a')");
    await waitForRewindDisabled(false);

    // Rejection stays inline; synchronous repeated confirmations issue exactly one callback.
    await rewind.click();
    await confirmRewind.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await dialog.getByRole('alert').filter({ hasText: '回退接口暂时失败' }).waitFor();
    const rewindEvents = () =>
      page.evaluate('window.events.filter(event => event[0] === "rewind")') as Promise<unknown[][]>;
    expect(await rewindEvents()).toEqual([['rewind', 'session-a', 'user', 'empty']]);
    expect(await readDraft()).toEqual(beforeRewind);
    expect(await confirmRewind.isEnabled()).toBe(true);

    await page.evaluate("window.fixture.rewindMode('hold')");
    await confirmRewind.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await dialog.getByRole('status').filter({ hasText: '正在回退对话' }).waitFor();
    expect((await rewindEvents()).length).toBe(2);
    expect(await cancelRewind.isDisabled()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await dialog.count()).toBe(1);
    await page.evaluate('window.rejectRewind()');
    await dialog.getByRole('alert').filter({ hasText: '回退接口暂时失败' }).waitFor();

    await page.evaluate("window.fixture.rewindMode('success')");
    await confirmRewind.click();
    await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
    expect(await dialog.count()).toBe(0);
    expect(await user.count()).toBe(1);
    expect(await assistant.count()).toBe(0);
    expect(await page.locator('[data-message-id="empty"]').count()).toBe(0);
    expect(await readDraft()).toEqual(beforeRewind);
    expect((await rewindEvents()).length).toBe(3);
    expect(await rewind.count()).toBe(0);
    expect(await fork.count()).toBe(1);

    // Switching sessions while the callback settles cannot reopen the dialog or alter the new draft.
    await page.evaluate("window.fixture.switch('session-a'); window.fixture.rewindMode('hold')");
    await rewind.click();
    await confirmRewind.click();
    await dialog.getByRole('status').filter({ hasText: '正在回退对话' }).waitFor();
    await page.evaluate("window.fixture.switch('session-b')");
    await page.locator('[data-session-id="session-b"]').waitFor();
    await input.focus();
    const otherDraft = await readDraft();
    await page.evaluate('window.resolveRewind()');
    expect(await dialog.count()).toBe(0);
    expect(await readDraft()).toEqual(otherDraft);
    expect(await input.evaluate((element) => document.activeElement === element)).toBe(true);

    const steps: Run['plan'] = [
      { content: '检查工作区', status: 'completed' },
      { content: '验证结果', status: 'in_progress' },
      { content: '整理结论', status: 'pending' },
    ];
    const running: Run = { ...run, status: 'running', plan: steps };
    const finished: Run = {
      ...running,
      status: 'completed',
      endedAt: new Date(Date.parse(at) + 10_000).toISOString(),
      plan: steps.map((step) => ({ ...step, status: 'completed' })),
    };
    const setRuns = (runs: Run[], tools: ToolCall[] = []) =>
      page.evaluate(`window.fixture.setRuns(${JSON.stringify(runs)}, ${JSON.stringify(tools)})`);
    const dock = page.locator('.chat-composer .chat-task-plan');
    expect(await dock.count()).toBe(0);
    await page.evaluate("window.fixture.switch('session-a')");
    await setRuns([running]);
    const toggle = dock.getByRole('button', { name: /1 \/ 3 已完成/ });
    await toggle.waitFor();
    expect(await toggle.getAttribute('aria-expanded')).toBe('true');
    expect(await page.locator('.chat-conversation .chat-task-plan').count()).toBe(0);

    const composerBox = page.locator('.chat-composer .composer-box');
    const planBounds = await dock.boundingBox();
    const composerBounds = await composerBox.boundingBox();
    expect(planBounds).not.toBeNull();
    expect(composerBounds).not.toBeNull();
    if (planBounds && composerBounds) {
      expect(planBounds.x).toBe(composerBounds.x);
      expect(planBounds.width).toBe(composerBounds.width);
      expect(composerBounds.y - (planBounds.y + planBounds.height)).toBeGreaterThanOrEqual(8);
    }
    expect(
      await composerBox.evaluate((element) => getComputedStyle(element).borderTopLeftRadius),
    ).not.toBe('0px');

    const fade = await page.locator('.chat-composer').evaluate((element) => {
      const style = getComputedStyle(element, '::before');
      return {
        height: style.height,
        pointerEvents: style.pointerEvents,
        paint: style.backgroundImage,
      };
    });
    expect(Number.parseFloat(fade.height)).toBeGreaterThan(0);
    expect(fade.pointerEvents).toBe('none');
    expect(fade.paint).toMatch(/^linear-gradient/);
    expect(await dock.evaluate((element) => element.nextElementSibling?.className)).toBe(
      'composer-box',
    );

    await toggle.press('Space');
    expect(await toggle.getAttribute('aria-expanded')).toBe('false');
    await toggle.press('Space');
    expect(await toggle.getAttribute('aria-expanded')).toBe('true');

    // Remount to exercise the automatic behavior without a manual override.
    await setRuns([]);
    await dock.waitFor({ state: 'detached' });
    await setRuns([running]);
    await toggle.waitFor();
    expect(await toggle.getAttribute('aria-expanded')).toBe('true');
    await setRuns([finished]);
    const finalToggle = dock.getByRole('button', { name: /3 \/ 3 已完成/ });
    await finalToggle.waitFor();
    expect(await finalToggle.getAttribute('aria-expanded')).toBe('false');
    await finalToggle.press('Enter');
    expect(await dock.getByRole('listitem').count()).toBe(3);
    expect(
      await dock
        .getByText('验证结果', { exact: true })
        .evaluate((element) => getComputedStyle(element).textDecorationLine),
    ).toBe('none');
    expect(await finalToggle.evaluate((element) => document.activeElement === element)).toBe(true);

    const calls: ToolCall[] = Array.from({ length: 17 }, (_, index) => ({
      id: `tool-${index + 1}`,
      runId: run.id,
      sessionId: run.sessionId,
      name: 'Read',
      inputSummary: `file-${index + 1}.txt`,
      status: index < 2 ? 'failed' : 'succeeded',
      output: '',
      startedAt: at,
      endedAt: finished.endedAt,
    }));
    await setRuns([finished, { ...run, id: 'next', status: 'running' }], calls);
    await dock.waitFor({ state: 'detached' });
    const history = assistant.getByRole('button', { name: /已完成 · 用时 10(?:\.0)? 秒/ });
    expect(await history.getAttribute('aria-expanded')).toBe('false');
    expect(await assistant.getByText('验证结果', { exact: true }).count()).toBe(0);
    await history.press('Enter');
    await assistant.getByText('验证结果', { exact: true }).waitFor();
    expect(await assistant.getByRole('listitem').count()).toBe(3);
    expect(await assistant.locator('.chat-task-plan-toggle').count()).toBe(0);
    expect(await assistant.getByText('工具调用 · 17 次', { exact: true }).count()).toBe(1);
    expect(await assistant.getByText('2 次失败', { exact: true }).count()).toBe(1);
    const callRows = assistant.locator('.run-tool-list [data-tool-id]');
    expect(await callRows.count()).toBe(4);
    expect(await assistant.getByText('已显示 4 / 17 次', { exact: true }).count()).toBe(1);
    await assistant.getByRole('button', { name: '再显示 12 次', exact: true }).press('Enter');
    expect(await callRows.count()).toBe(16);
    await assistant.getByRole('button', { name: '再显示 1 次', exact: true }).click();
    expect(await callRows.count()).toBe(17);
    expect(await assistant.getByText('已显示 17 / 17 次', { exact: true }).count()).toBe(1);
    expect(await assistant.getByRole('button', { name: /再显示/ }).count()).toBe(0);
    await history.press('Space');
    expect(await history.getAttribute('aria-expanded')).toBe('false');

    await setRuns([finished]);
    await finalToggle.waitFor();
    expect(await finalToggle.getAttribute('aria-expanded')).toBe('false');
    expect(await dock.getByRole('listitem').count()).toBe(0);
    await page.evaluate("window.fixture.switch('session-b')");
    await page.locator('[data-session-id="session-b"]').waitFor();
    expect(await page.locator('.chat-task-plan').count()).toBe(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await setRuns([{ ...running, sessionId: 'session-b' }]);
    await toggle.waitFor();
    await page.evaluate('window.fixture.longHistory()');
    await page.locator('.inherited-message').last().waitFor({ state: 'attached' });
    await input.fill('');
    await page.evaluate('window.fixture.resetHistoryReads()');

    const scrollHeightReads = await input.evaluateHandle((element) => {
      const read = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')?.get;
      if (!read) throw new Error('Missing native scrollHeight getter');
      const reads = { count: 0 };
      Object.defineProperty(element, 'scrollHeight', {
        configurable: true,
        get() {
          reads.count++;
          return read.call(this) as number;
        },
      });
      return reads;
    });
    await input.pressSequentially('typing a draft');
    expect(await readInput()).toBe('typing a draft');
    expect((await readDraft()).text).toBe('typing a draft');
    const { count } = await scrollHeightReads.jsonValue();
    await scrollHeightReads.dispose();
    await input.evaluate((element) => Reflect.deleteProperty(element, 'scrollHeight'));
    expect(count, 'Contenteditable sizing should not synchronously read scroll geometry').toBe(0);

    const readHeight = () => input.evaluate((element) => element.clientHeight);
    const initialHeight = await readHeight();
    await input.fill('first\nsecond\nthird\nfourth');
    expect(await readHeight()).toBeGreaterThan(initialHeight);
    await input.fill('overflowing\n'.repeat(40));
    expect(await readHeight()).toBe(220);
    expect(await input.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await input.fill('typing a draft');
    expect(await readHeight()).toBe(initialHeight);
    expect(
      await page.evaluate('window.fixture.historyReads()'),
      'Draft keystrokes should not re-render conversation history per keystroke',
    ).toBeLessThanOrEqual(2);
    await page.evaluate("window.fixture.patch({ assistantText: '更新中的回复' })");
    await assistant.getByText('更新中的回复', { exact: true }).waitFor();
    expect(await readInput()).toBe('typing a draft');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
