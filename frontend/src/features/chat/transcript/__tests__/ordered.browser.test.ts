/**
 * @file 验证权威对话顺序、运行状态和原消息操作的真实浏览器表现。
 * @implementation 通过 Playwright component project 与真实样式夹具，覆盖双语续接、反序完成、工具焦点、只读折叠与轮次间距。
 * @updated 2027-01-01T02:14:35+08:00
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

const activityReplay: ToolCall[] = [
  ...Array.from({ length: 20 }, (_, index): ToolCall => ({
    ...tool(`batch-${index}`, 20 + index),
    name: index % 4 === 3 ? 'Grep' : 'Read',
    inputSummary: index % 4 === 3 ? 'conversation viewport' : `frontend/fixture-${index}.tsx`,
    status: 'succeeded',
    output: index === 0 ? 'First file contents' : '',
    endedAt: at,
  })),
  {
    ...tool('failed-search', 40),
    name: 'Grep',
    status: 'failed',
    output: 'Fixture path is unavailable',
    endedAt: at,
  },
  { ...tool('approval-read', 41), name: 'Read', status: 'awaiting_permission' },
];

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
            key={snapshot.session.id}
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
    longHistory: (sessionId, update = false) => {
      const message = ${JSON.stringify(messages[1])};
      const current = { ...${JSON.stringify(run)}, sessionId };
      const text = Array.from({ length: update ? 60 : 50 }, (_, index) =>
        'Paragraph ' + index + ' · 对话内容 · Conversation text',
      ).join('\\n\\n');
      snapshot = {
        ...snapshot,
        session: { ...snapshot.session, id: sessionId },
        tools: [],
        permissions: [],
        runs: [current],
        messages: [{
          ...message,
          sessionId,
          text,
          transcriptParts: [{ ...message.transcriptParts[0], start: 0, end: text.length }],
        }],
      };
      render();
    },
    activity: () => {
      snapshot = {
        ...snapshot,
        tools: ${JSON.stringify(activityReplay)},
        permissions: [{
          id: 'fixture-approval',
          runId: 'run',
          sessionId: 'session',
          toolCallId: 'approval-read',
          kind: 'command',
          path: null,
          command: 'echo fixture',
          before: null,
          after: null,
          diff: '',
          baseFingerprint: null,
          version: '1',
          status: 'pending',
          createdAt: ${JSON.stringify(at)},
          expiresAt: ${JSON.stringify(at)},
          reason: 'Fixture approval',
        }],
      };
      render();
    },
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
    bodyHtml:
      '<div id="app" style="display:flex;flex-direction:column;height:540px;width:100%"></div>',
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
    await page.getByRole('button', { name: '2 reads', exact: true }).click();
    expect(await firstRead.isVisible()).toBe(false);
    await page.getByRole('button', { name: '2 reads', exact: true }).click();
    expect(await firstRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.reads("failed")');
    await page
      .locator('[data-tool-id="read-0"] .tool-detail__status[data-status="failed"]')
      .waitFor();
    expect(await page.getByRole('button', { name: '2 reads', exact: true }).count()).toBe(0);
    expect(await firstRead.isVisible()).toBe(true);

    await page.evaluate('window.fixture.reads("succeeded", "fresh-mouse")');
    const mouseRead = page.locator('[data-tool-id="fresh-mouse-0"] > summary');
    const toggle = page.getByRole('button', {
      name: '2 reads',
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

    await page.evaluate('window.fixture.activity()');
    const readBatch = page.getByRole('button', { name: '15 reads, 5 searches', exact: true });
    await expect(readBatch).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-tool-id="batch-0"]')).toBeHidden();
    await expect(page.locator('[data-tool-id="approval-read"]')).toBeVisible();
    const failedSearch = page.locator('[data-tool-id="failed-search"]');
    await failedSearch.locator('summary').click();
    await expect(failedSearch.getByText('Fixture path is unavailable')).toBeVisible();
    await readBatch.press('Enter');
    await expect(readBatch).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-tool-id^="batch-"]:visible')).toHaveCount(20);
    await expect(page.locator('[data-transcript-order="40"]')).toBeVisible();
    await expect(page.locator('[data-transcript-order="41"]')).toBeVisible();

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
    const viewport = page.locator('#conversation-content');
    const distance = () =>
      viewport.evaluate(
        (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
      );

    await page.evaluate('window.fixture.longHistory("reader-session")');
    await expect(
      viewport.getByText('Paragraph 49 · 对话内容 · Conversation text', { exact: true }),
    ).toBeVisible();
    await expect.poll(distance).toBeLessThan(2);

    await viewport.evaluate((element) => {
      element.scrollTop = 330;
    });
    await viewport.locator('.new-messages').waitFor();
    await page.evaluate('window.fixture.longHistory("reader-session", true)');
    await expect(
      viewport.getByText('Paragraph 59 · 对话内容 · Conversation text', { exact: true }),
    ).toBeVisible();
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(330);

    await page.locator('#app').evaluate((element) => {
      if (element instanceof HTMLElement) element.style.height = '420px';
    });
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(330);
    await page.evaluate('window.fixture.longHistory("other-session")');
    await expect(viewport.locator('[data-session-id="other-session"]')).toBeVisible();
    await expect.poll(distance).toBeLessThan(2);
    await page.evaluate('window.fixture.longHistory("reader-session", true)');
    await expect(viewport.locator('[data-session-id="reader-session"]')).toBeVisible();
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(330);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('execution details can inspect the current plan and differently scoped file changes', async ({
  page,
}) => {
  const snapshotWithPlan: Snapshot = {
    ...snapshot,
    runs: [
      {
        ...run,
        plan: [
          { content: 'Inspect workspace', status: 'completed' },
          { content: 'Verify state', status: 'in_progress' },
        ],
      },
    ],
    permissions: [
      {
        id: 'recorded-file',
        runId: run.id,
        sessionId: snapshot.session.id,
        toolCallId: 'edit-file',
        kind: 'edit',
        path: 'reviewed.ts',
        command: null,
        before: 'old',
        after: 'new',
        diff: '',
        baseFingerprint: null,
        version: '1',
        status: 'allowed',
        createdAt: at,
        expiresAt: at,
        reason: 'Fixture file operation',
      },
    ],
  };
  const statusRequests: string[] = [];
  const mounted = await mountComponentBundle(page, {
    bodyHtml:
      '<main style="display:grid;grid-template-columns:1fr 328px;height:480px"><div id="app"></div><div id="execution-host"></div></main>',
    entryCode: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { TooltipProvider } from '@components/ui/tooltip';
      import { SessionExecutionHost } from '@components/session-controls/session-control-slot';
      import { SessionExecutionDetails } from '@features/chat/run/session-execution-details';
      import { uiI18n } from '@/i18n';
      const client = new QueryClient();
      const snapshot = ${JSON.stringify(snapshotWithPlan)};
      const root = createRoot(document.getElementById('app'));
      window.traces = [];
      window.renderSession = (gitEnabled, second = false, wide = false) => root.render(
        <QueryClientProvider client={client}>
          <TooltipProvider>
            <SessionExecutionHost.Provider value={wide ? document.getElementById('execution-host') : null}>
            <SessionExecutionDetails
              snapshot={second ? { ...snapshot, session: { ...snapshot.session, id: 'second' }, runs: [] } : snapshot}
              gitEnabled={gitEnabled}
              onTrace={(id) => window.traces.push(id)}
            />
            </SessionExecutionHost.Provider>
          </TooltipProvider>
        </QueryClientProvider>
      );
      uiI18n.changeLanguage('en').then(() => window.renderSession(false));
    `,
    onRequest: (_request, response, url) => {
      response.setHeader('Content-Type', 'application/json');
      if (url.pathname.endsWith('/status')) {
        statusRequests.push(url.pathname);
        response.end(
          JSON.stringify({
            files: [{ path: 'other.ts', index: '.', worktree: 'M', kind: 'tracked' }],
            ignored: [],
            rebuildable: [],
          }),
        );
      } else if (url.pathname === '/api/permissions/recorded-file/diff') {
        response.end(JSON.stringify(snapshotWithPlan.permissions[0]));
      } else if (url.pathname === '/api/permissions/recorded-file') {
        response.end(JSON.stringify({ permission: snapshotWithPlan.permissions[0] }));
      } else if (url.pathname.endsWith('/diff')) {
        response.end(
          JSON.stringify({
            text: 'diff --git a/other.ts b/other.ts\n--- a/other.ts\n+++ b/other.ts\n@@ -1 +1 @@\n-old\n+new\n',
            binary: false,
          }),
        );
      } else {
        response.end(JSON.stringify({ csrfToken: 'fixture' }));
      }
    },
  });

  try {
    const trigger = page.getByRole('button', { name: /Execution details:.*1 \/ 2 complete/ });
    await trigger.press('Enter');
    await expect(page.locator('.session-execution-details')).toHaveAttribute(
      'data-layout',
      'popover',
    );
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1');
    await expect(page.getByText('Verify state', { exact: true })).toBeVisible();
    await expect(page.locator('[data-tool-id="slow"]')).toBeVisible();
    expect(statusRequests).toHaveLength(0);

    const files = page.getByRole('tab', { name: 'File changes' });
    await files.click();
    await expect(page.getByText('reviewed.ts', { exact: true })).toBeVisible();
    await expect(page.getByText('The Git plugin is disabled for this project.')).toBeVisible();
    expect(statusRequests).toHaveLength(0);

    await page.evaluate('window.renderSession(true)');
    const diffAction = page.getByRole('button', { name: 'View other.ts (Unstaged)' });
    await expect(page.getByText(/Includes all uncommitted worktree changes/)).toBeVisible();
    await diffAction.click();
    await expect(diffAction).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.git-diff-text').getByText('new', { exact: true })).toBeVisible();
    expect(statusRequests).toHaveLength(1);

    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await expect(page.getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'View execution trace', exact: true }).click();
    expect(await page.evaluate('window.traces')).toEqual(['run']);
    await page.evaluate('window.renderSession(true, false, true)');
    await trigger.press('Enter');
    const dock = page.getByRole('complementary', { name: 'Execution details' });
    await expect(dock).toBeFocused();
    await expect(page.locator('#execution-host > .session-execution-details')).toHaveCount(1);
    await expect(trigger).toHaveAttribute('aria-controls', (await dock.getAttribute('id')) ?? '');
    await dock.getByRole('tab', { name: 'File changes' }).click();
    const approvalFile = dock.getByRole('button', { name: /reviewed.ts/ });
    await approvalFile.click();
    const approval = page.getByRole('dialog', { name: 'File changes and approval' });
    await expect(approval).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(approval).toHaveCount(0);
    await expect(approvalFile).toBeFocused();
    await trigger.press('Escape');
    await expect(dock).toBeVisible();
    await dock.getByRole('tab', { name: 'File changes' }).press('Escape');
    await expect(dock).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await dock.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await page.evaluate('window.renderSession(true, true, true)');
    await expect(trigger).toHaveCount(0);
    await expect(page.getByText('Verify state', { exact: true })).toHaveCount(0);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
