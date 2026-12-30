/**
 * @file 验证权威对话顺序、运行状态和原消息操作的真实浏览器表现。
 * @implementation 通过 Playwright component project 与真实样式夹具，覆盖双语续接、反序完成、工具焦点、只读折叠与轮次间距。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import type { Message, Run, ToolCall } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const at = new Date().toISOString();

const run: Run = {
  id: 'run',
  sessionId: 'session',
  projectId: 'project',
  prompt: 'begin',
  status: 'running',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: null,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  transcript: {
    version: 1,
    notices: [{ kind: 'api_retry', order: 6, at, attempt: 1, maxRetries: 3 }],
  },
};

const messages: Message[] = [
  {
    id: 'user',
    sessionId: 'session',
    runId: 'run',
    role: 'user',
    text: 'begin',
    createdAt: at,
    transcriptOrder: 1,
  },
  {
    id: 'assistant',
    sessionId: 'session',
    runId: 'run',
    role: 'assistant',
    text: 'First 🧭\n\nSecond\n\nLast',
    createdAt: at,
    forkAnchor: { sdkSessionId: 'sdk', messageId: 'anchor' },
    transcriptParts: [
      { id: 'first', order: 2, at, start: 0, end: 10 },
      { id: 'second', order: 4, at, start: 10, end: 18 },
      { id: 'last', order: 8, at, start: 18, end: 22 },
    ],
  },
  {
    id: 'insertion',
    sessionId: 'session',
    runId: 'run',
    role: 'user',
    text: 'inserted',
    createdAt: at,
    transcriptOrder: 7,
  },
];

const tool = (id: string, order: number): ToolCall => ({
  id,
  runId: 'run',
  sessionId: 'session',
  name: 'Bash',
  inputSummary: `echo ${id}`,
  status: 'running',
  output: '',
  startedAt: at,
  endedAt: null,
  transcriptOrder: order,
});

const tools = [tool('slow', 3), tool('fast', 5)];

const snapshot: Snapshot = {
  cursor: 0,
  session: {
    id: 'session',
    projectId: 'project',
    title: 'fixture',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: {
      text: '',
      mode: 'readonly',
      contextPaths: [],
      attachmentIds: [],
      extensionSelections: [],
    },
  },
  project: {
    id: 'project',
    name: 'fixture',
    path: '/fixture',
    branch: '',
    available: true,
    createdAt: at,
  },
  runs: [run],
  messages,
  tools,
  permissions: [],
  events: [],
  attachments: [],
  artifacts: [],
  subagents: [],
};

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { Conversation } from '@features/chat/conversation';
  import { uiI18n } from '@/i18n';

  let snapshot = ${JSON.stringify(snapshot)};
  const root = createRoot(document.getElementById('app'));
  const client = new QueryClient();
  window.actions = [];
  window.copies = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => window.copies.push(text) },
  });
  let stopPendingRunId;

  function render() {
    root.render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Conversation
            snapshot={snapshot}
            stopPendingRunId={stopPendingRunId}
            onRetry={() => {}}
            onTrace={() => {}}
            onForkMessage={(id) => window.actions.push(id)}
            submitting={false}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
  }

  window.fixture = {
    waiting: () => {
      snapshot = {
        ...snapshot,
        events: [
          ...snapshot.events,
          { id: 2, runId: 'run', sessionId: 'session', seq: 2, type: 'sdk.initialized', at: ${JSON.stringify(at)}, payload: {} },
        ],
        runs: snapshot.runs.map((current) => ({
          ...current,
          status: 'running',
          endedAt: null,
          transcript: { version: 1, notices: [] },
        })),
      };
      render();
    },
    retry: (status, pending = false) => {
      stopPendingRunId = pending ? 'run' : undefined;
      snapshot = {
        ...snapshot,
        tools: [],
        events: [
          { id: 3, runId: 'run', sessionId: 'session', seq: 3, type: 'sdk.api_retry', at: ${JSON.stringify(at)}, payload: {} },
        ],
        runs: snapshot.runs.map(() => ({
          ...${JSON.stringify(run)},
          status,
          endedAt: status === 'stopped' ? ${JSON.stringify(at)} : null,
        })),
      };
      render();
    },
    finishFast: () => {
      snapshot = {
        ...snapshot,
        tools: snapshot.tools.map((item) =>
          item.id === 'fast'
            ? { ...item, status: 'succeeded', endedAt: new Date().toISOString(), output: 'done' }
            : item,
        ),
      };
      render();
    },
    finish: () => {
      snapshot = {
        ...snapshot,
        runs: snapshot.runs.map((current) => ({
          ...current,
          status: 'completed',
          endedAt: new Date().toISOString(),
        })),
        tools: snapshot.tools.map((item) => ({
          ...item,
          status: 'succeeded',
          endedAt: new Date().toISOString(),
        })),
      };
      render();
    },
    locale: (locale) => uiI18n.changeLanguage(locale),
    reads: (status, prefix = 'read') => {
      snapshot = {
        ...snapshot,
        tools: [9, 10].map((order, index) => ({
          ...${JSON.stringify(tools[0])},
          id: prefix + '-' + index,
          name: 'Read',
          status,
          transcriptOrder: order,
        })),
      };
      render();
    },
    restoreContext: () => {
      snapshot = {
        ...snapshot,
        session: {
          ...snapshot.session,
          fork: { sourceSessionId: 'source', sourceMessageId: 'anchor', sourceTitle: 'Source' },
        },
        events: [
          { id: 1, runId: 'run', sessionId: 'session', seq: 1, type: 'sdk.context_restarted', at: ${JSON.stringify(at)}, payload: {} },
        ],
      };
      render();
    },
    notice: (kind) => {
      const { transcriptOrder: _ignored, ...hookOnly } = snapshot.tools[0];
      snapshot = {
        ...snapshot,
        tools: [{ ...hookOnly, id: 'pending', name: 'Bash', status: 'running' }],
        runs: snapshot.runs.map((current) => ({
          ...current,
          status: 'running',
          endedAt: null,
          transcript: {
            version: 1,
            notices: [{ kind, toolCallId: 'pending', toolName: 'Bash', order: 11, at: ${JSON.stringify(at)} }],
          },
        })),
      };
      render();
    },
    actualTool: () => {
      snapshot = {
        ...snapshot,
        tools: snapshot.tools.map((item) => ({ ...item, transcriptOrder: 11 })),
        runs: snapshot.runs.map((current) => ({
          ...current,
          transcript: { version: 1, notices: [] },
        })),
      };
      render();
    },
    spacing: (status, nextLegacy, hasText) => {
      const previous = { ...${JSON.stringify(run)}, status, endedAt: ${JSON.stringify(at)} };
      const next = {
        ...previous,
        id: 'next',
        prompt: 'next message',
        status: 'running',
        endedAt: null,
        transcript: nextLegacy ? undefined : { version: 1, notices: [] },
      };
      snapshot = {
        ...snapshot,
        runs: [previous, next],
        tools: [],
        events: [],
        messages: [
          { ...${JSON.stringify(messages[0])}, id: 'previous-user' },
          ...(hasText ? [{ ...${JSON.stringify(messages[1])}, id: 'previous-assistant' }] : []),
          { ...${JSON.stringify(messages[0])}, id: 'next-user', runId: 'next', text: 'next message' },
        ],
      };
      render();
    },
  };
  render();
`;

test('ordered renderer preserves tool focus, full-message actions and live status in both languages', async ({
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
  const styles = utilities.build([]);

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    headHtml: `<style>${styles}</style>`,
    bodyHtml: '<div id="app"></div>',
    entryCode: ENTRY_CODE,
  });

  try {
    await page.locator('[data-run-live-status]').waitFor();
    expect(
      await page
        .locator('[data-transcript-order]')
        .evaluateAll((nodes) =>
          nodes.map((node) => [
            node.getAttribute('data-transcript-kind'),
            Number(node.getAttribute('data-transcript-order')),
          ]),
        ),
    ).toEqual([
      ['user', 1],
      ['text', 2],
      ['tool', 3],
      ['text', 4],
      ['tool', 5],
      ['user', 7],
      ['text', 8],
    ]);
    expect(
      await page.locator('[data-transcript-part-id="last"][data-last-message="true"]').count(),
    ).toBe(1);
    expect(await page.locator('[data-transcript-part-id="first"][data-last-message]').count()).toBe(
      0,
    );

    await page.evaluate('window.fixture.restoreContext()');
    await page
      .locator('[data-transcript-kind="user"]')
      .first()
      .getByText('本轮使用该分支的历史正文恢复上下文。', { exact: true })
      .waitFor();

    const slow = page.locator('[data-tool-id="slow"] > summary');
    await slow.focus();
    await page.evaluate('window.fixture.finishFast()');
    expect(await slow.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(
      await page
        .locator('[data-tool-id="fast"] .tool-detail__status[data-status="succeeded"]')
        .count(),
    ).toBe(1);
    expect(await page.locator('[data-message-id="assistant"] .message-actions').count()).toBe(1);

    await page.getByRole('button', { name: '复制 Markdown', exact: true }).click();
    expect(await page.evaluate('window.copies')).toEqual([messages[1]?.text]);
    await page.getByRole('button', { name: '从这里分支', exact: true }).click();
    expect(await page.evaluate('window.actions')).toEqual(['assistant']);

    const elapsed = await page.locator('[data-run-elapsed]').textContent();
    await expect.poll(() => page.locator('[data-run-elapsed]').textContent()).not.toBe(elapsed);

    await page.evaluate('window.fixture.locale("en")');
    expect(await page.locator('[data-transcript-notice-kind="api_retry"]').count()).toBe(0);
    expect(await page.locator('[data-run-live-status]').innerText()).toMatch(/Calling Bash/);

    await page.evaluate('window.fixture.finish()');
    await page.locator('[data-transcript-kind="summary"]').waitFor();
    expect(await page.locator('[data-run-live-status]').count()).toBe(0);
    expect(await page.locator('[data-transcript-kind="summary"] button').count()).toBe(1);

    await page.evaluate('window.fixture.waiting()');
    const liveStatus = page.locator(
      '#conversation-content .ordered-run > .transcript-run-end:last-child > [data-run-live-status]:last-child',
    );
    await liveStatus.getByText('Waiting for the model to reply', { exact: true }).waitFor();
    await liveStatus.locator('[data-run-since-activity]').waitFor();
    expect(await page.locator('[data-run-live-status]').count()).toBe(1);

    await page.evaluate('window.fixture.locale("zh-CN")');
    await liveStatus.getByText('正在等待模型回复', { exact: true }).waitFor();
    await page.evaluate('window.fixture.retry("running")');
    await liveStatus.getByText('等待模型重试结果', { exact: true }).waitFor();
    await page.evaluate('window.fixture.retry("running", true)');
    await page.locator('[data-run-live-status][data-status="stopping"]').waitFor();
    expect(await liveStatus.getByText('等待模型重试结果', { exact: true }).count()).toBe(0);
    expect(await liveStatus.locator('[data-run-since-activity]').count()).toBe(0);

    await page.evaluate('window.fixture.retry("running")');
    await liveStatus.getByText('等待模型重试结果', { exact: true }).waitFor();
    await page.evaluate('window.fixture.retry("stopping")');
    await page.locator('[data-run-live-status][data-status="stopping"]').waitFor();
    await page.evaluate('window.fixture.retry("stopped")');
    await page.getByRole('button', { name: '只读续接', exact: true }).waitFor();
    expect(
      await page
        .locator('[data-run-live-status], [data-transcript-notice-kind="api_retry"]')
        .count(),
    ).toBe(0);

    await page.evaluate('window.fixture.locale("en")');
    await page.getByRole('button', { name: 'Resume read-only', exact: true }).waitFor();
    await page.evaluate('window.fixture.waiting()');
    await page.evaluate('window.fixture.reads("running")');
    await liveStatus.getByText('Calling Read file', { exact: true }).waitFor();

    const firstRead = page.locator('[data-tool-id="read-0"] > summary');
    await firstRead.focus();
    await page.evaluate('window.fixture.reads("succeeded")');
    expect(await firstRead.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await firstRead.isVisible()).toBe(true);
    await page.getByRole('button', { name: '2 reads and searches completed', exact: true }).click();
    expect(await firstRead.isVisible()).toBe(false);
    await page.getByRole('button', { name: '2 reads and searches completed', exact: true }).click();
    expect(await firstRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.reads("failed")');
    await page
      .locator('[data-tool-id="read-0"] .tool-detail__status[data-status="failed"]')
      .waitFor();
    expect(
      await page
        .getByRole('button', { name: '2 reads and searches completed', exact: true })
        .count(),
    ).toBe(0);
    expect(await firstRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.reads("succeeded", "fresh-mouse")');
    const mouseRead = page.locator('[data-tool-id="fresh-mouse-0"] > summary');
    const toggle = page.getByRole('button', {
      name: '2 reads and searches completed',
      exact: true,
    });
    await mouseRead.waitFor({ state: 'attached' });
    await toggle.waitFor();
    expect(await mouseRead.isVisible()).toBe(false);
    await toggle.click();
    expect(await mouseRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.reads("succeeded", "fresh-keyboard")');
    const keyboardRead = page.locator('[data-tool-id="fresh-keyboard-0"] > summary');
    await keyboardRead.waitFor({ state: 'attached' });
    await toggle.waitFor();
    await toggle.focus();
    expect(await keyboardRead.isVisible()).toBe(false);
    expect(await toggle.getAttribute('aria-expanded')).toBe('false');
    await toggle.press('Enter');
    expect(await keyboardRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.restoreContext()');
    await page
      .getByText('Context for this turn was restored from this branch’s message history.', {
        exact: true,
      })
      .first()
      .waitFor();

    await page.evaluate('window.fixture.notice("tool_interrupted")');
    await page.getByText('Bash stopped before starting', { exact: true }).waitFor();
    expect(await page.locator('[data-tool-id="pending"]').count()).toBe(0);
    expect(await page.locator('[data-run-live-status]').innerText()).toMatch(/Calling Bash/);
    await page.evaluate('window.fixture.locale("zh-CN")');
    await page.getByText('Bash 已在启动前停止', { exact: true }).waitFor();
    await page.evaluate('window.fixture.notice("tool_preparing")');
    await page.getByText('正在准备 Bash', { exact: true }).waitFor();
    await page.evaluate('window.fixture.locale("en")');
    await page.getByText('Preparing Bash', { exact: true }).waitFor();
    expect(
      await page.locator('[data-transcript-notice-kind="tool_preparing"] button').count(),
    ).toBe(0);

    await page.evaluate(() => {
      (window as Window & { noticeRow?: Element }).noticeRow =
        document.querySelector('[data-transcript-notice-kind="tool_preparing"]')?.parentElement ??
        undefined;
    });
    await page.evaluate('window.fixture.actualTool()');
    await page.locator('[data-tool-id="pending"]').waitFor();
    expect(await page.locator('[data-transcript-notice-kind="tool_preparing"]').count()).toBe(0);
    expect(
      await page
        .locator('[data-tool-id="pending"]')
        .evaluate(
          (node) =>
            node.closest('.transcript-tools')?.parentElement ===
            (window as Window & { noticeRow?: Element }).noticeRow,
        ),
    ).toBe(true);
    expect(
      await page.locator('[data-transcript-kind="tool"][data-transcript-order="11"]').count(),
    ).toBe(1);

    for (const status of ['stopped', 'failed', 'interrupted', 'completed']) {
      for (const nextLegacy of [false, true]) {
        for (const hasText of [false, true]) {
          await page.evaluate(
            `window.fixture.spacing(${JSON.stringify(status)}, ${nextLegacy}, ${hasText})`,
          );
          const next = page.locator('[data-message-id="next-user"] .user-message-bubble');
          await next.waitFor();
          const gap = await next.evaluate((bubble) => {
            const previous = document.querySelector('.message-thread > .ordered-run');
            if (!previous) throw new Error('Previous ordered run missing');
            return bubble.getBoundingClientRect().top - previous.getBoundingClientRect().bottom;
          });
          expect(gap, `${status}, legacy=${nextLegacy}, text=${hasText}`).toBe(24);
        }
      }
    }
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
