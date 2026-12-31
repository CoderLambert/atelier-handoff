/**
 * @file 验证子任务的分组、历史展开、实时刷新和审批来源的浏览器交互。
 * @implementation 通过 Playwright component project 与回环 SSE/API 验证子任务归属、进展记录、单分支停止及审批入口。
 * @updated 2026-12-31T22:41:00+08:00
 */
import type { ServerResponse } from 'node:http';
import type { Subagent } from '@shared/run/subagents';
import type { Permission, Run, ToolCall } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const startedAt = '2026-11-20T10:00:00.000Z';
const endedAt = '2026-11-20T10:00:12.000Z';

function run(id = 'active', status: Run['status'] = 'running', sessionId = 'session-a'): Run {
  return {
    id,
    sessionId,
    projectId: 'project',
    prompt: id,
    status,
    mode: 'edit',
    createdAt: startedAt,
    startedAt,
    endedAt: status === 'running' ? null : endedAt,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
}

function subagent(id: string, runId = 'active', status: Subagent['status'] = 'running'): Subagent {
  return {
    id,
    runId,
    sessionId: 'session-a',
    kind: 'worker',
    ...(id === 'worker' ? { displayName: 'API Review', agentType: 'api-review' } : {}),
    title: `任务 ${id}`,
    status,
    summary: status === 'running' ? null : `结果 ${id}`,
    startedAt,
    endedAt: status === 'running' ? null : endedAt,
  };
}

function tool(id: string, subagentId?: string): ToolCall {
  return {
    id,
    subagentId,
    runId: 'active',
    sessionId: 'session-a',
    name: `tool_${id}`,
    inputSummary: `参数 ${id}`,
    status: 'succeeded',
    output: `输出 ${id}`,
    startedAt,
    endedAt,
  };
}

function approval(id = 'approval', subagentId: string | undefined = 'worker'): Permission {
  return {
    id,
    runId: 'active',
    sessionId: 'session-a',
    toolCallId: 'child-tool',
    subagentId,
    kind: 'command',
    path: null,
    command: 'printf fixture',
    before: null,
    after: null,
    diff: '',
    baseFingerprint: null,
    version: 'version-1',
    status: 'pending',
    createdAt: startedAt,
    expiresAt: new Date(Date.now() + 120000).toISOString(),
    reason: '合成测试操作',
  };
}

function snapshot(): Snapshot {
  const runs = [run('old', 'completed'), run()];
  return {
    session: {
      id: 'session-a',
      projectId: 'project',
      title: '合成会话 A',
      status: 'active',
      sdkSessionId: null,
      createdAt: startedAt,
      updatedAt: startedAt,
      draft: { text: '', mode: 'edit', contextPaths: [], attachmentIds: [] },
    },
    project: {
      id: 'project',
      name: 'Fixture',
      path: '/fixture',
      branch: '',
      available: true,
      createdAt: startedAt,
    },
    runs,
    messages: runs.flatMap((item) => [
      {
        id: `user-${item.id}`,
        runId: item.id,
        sessionId: item.sessionId,
        role: 'user' as const,
        text: item.prompt,
        createdAt: startedAt,
      },
      {
        id: `reply-${item.id}`,
        runId: item.id,
        sessionId: item.sessionId,
        role: 'assistant' as const,
        text: `回复 ${item.id}`,
        createdAt: startedAt,
      },
    ]),
    tools: [tool('main-tool'), tool('child-tool', 'worker')],
    subagents: [subagent('old-worker', 'old', 'completed'), subagent('worker'), subagent('peer')],
    permissions: [approval()],
    artifacts: [],
    attachments: [],
    events: [
      {
        id: 1,
        runId: 'active',
        sessionId: 'session-a',
        seq: 1,
        type: 'harness.progress',
        at: startedAt,
        payload: { kind: 'stalled', summary: '连续搜索没有新增证据，正在调整任务。' },
      },
    ],
    cursor: 0,
  };
}

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { Conversation } from '@features/chat/conversation';
  import { RunTrace } from '@features/inspector/run-trace';
  import { useRunEvents, keys } from '@/app/events';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const root = createRoot(document.getElementById('app'));
  function App({ sessionId, view }) {
    useRunEvents(client, 0);
    const { data } = useQuery({
      queryKey: keys.snapshot(sessionId),
      queryFn: () => fetch('/snapshot/' + sessionId).then((r) => r.json()),
    });
    if (!data) return null;
    return view === 'trace'
      ? <RunTrace snapshot={data} runId="active" onSelect={() => {}} />
      : <Conversation key={sessionId} snapshot={data} onRetry={() => {}} onTrace={() => {}} submitting={false} />;
  }
  window.renderFixture = (sessionId = 'session-a', view = 'chat') => root.render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <App sessionId={sessionId} view={view} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  window.renderFixture();
`;

test('React subtask UI preserves independent historical expansion through SSE completion and uses scoped approval dialogs', async ({
  page,
}) => {
  let current = snapshot();
  const streams = new Set<ServerResponse>();
  const requests: string[] = [];
  const decisions: unknown[] = [];
  let seq = 1;
  let stopAttempts = 0;

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      const reqPath = `${url.pathname}${url.search}`;
      requests.push(reqPath);

      if (url.pathname.startsWith('/api/events')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(': connected\n\n');
        streams.add(res);
        res.on('close', () => streams.delete(res));
        return;
      }
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        return;
      }
      if (url.pathname === '/api/runs/active/subagents/peer/stop') {
        expect(req.method).toBe('POST');
        const body = await readJsonBody(req);
        expect(body).toEqual({});
        stopAttempts++;
        if (stopAttempts === 1) {
          sendJsonResponse(res, 503, { error: { message: '合成子任务停止失败' } });
          return;
        }
        current = {
          ...current,
          subagents: current.subagents?.map((item) =>
            item.id === 'peer' ? { ...item, status: 'stopped', endedAt } : item,
          ),
        };
        sendJsonResponse(res, 200, { ok: true });
        return;
      }
      if (url.pathname.startsWith('/snapshot/')) {
        const value =
          url.pathname === '/snapshot/session-a'
            ? current
            : {
                ...snapshot(),
                session: { ...snapshot().session, id: 'session-b' },
                runs: [run('other', 'completed', 'session-b')],
                messages: [
                  {
                    id: 'other-reply',
                    runId: 'other',
                    sessionId: 'session-b',
                    role: 'assistant',
                    text: '其他会话',
                    createdAt: startedAt,
                  },
                ],
                subagents: [
                  { ...subagent('other-worker', 'other', 'completed'), sessionId: 'session-b' },
                ],
                tools: [],
                permissions: [],
              };
        sendJsonResponse(res, 200, value);
        return;
      }
      if (url.pathname.endsWith('/trace')) {
        sendJsonResponse(res, 200, { events: current.events, eventCount: current.events.length });
        return;
      }
      if (url.pathname.startsWith('/api/permissions/')) {
        const item = current.permissions[0];
        if (!item) {
          sendJsonResponse(res, 404, {});
          return;
        }
        if (url.pathname.endsWith('/decision')) {
          const body = await readJsonBody(req);
          decisions.push(body);
          current = { ...current, permissions: [{ ...item, status: 'allowed' }] };
          sendJsonResponse(res, 200, { permission: current.permissions[0] });
          return;
        }
        sendJsonResponse(res, 200, url.pathname.endsWith('/diff') ? item : { permission: item });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onBeforeClose: () => {
      for (const stream of streams) {
        stream.end();
      }
    },
  });

  try {
    const old = page.locator('[data-subagent-id="old-worker"]');
    const worker = page.locator('[data-subagent-id="worker"]');
    const peer = page.locator('[data-subagent-id="peer"]');
    const oldHistory = page.locator('[data-message-id="reply-old"]').getByRole('button', {
      name: /^已完成 · 用时/,
    });
    expect(await oldHistory.getAttribute('aria-expanded')).toBe('false');
    expect(await old.isVisible()).toBe(false);
    await oldHistory.press('Enter');
    await old.locator('summary').first().click();
    expect(await old.innerText()).toMatch(/结果 old-worker/);

    await expect(worker.locator('summary').first()).toContainText('API Review (api-review)');
    await worker.locator('summary').first().click();
    expect(await peer.getAttribute('open')).toBeNull();
    expect(await worker.locator('[data-tool-id="main-tool"]').count()).toBe(0);
    await worker.locator('[data-tool-id="child-tool"] > summary').click();
    expect(await worker.innerText()).toMatch(/输出 child-tool/);
    expect(await page.getByRole('button', { name: '查看并审批', exact: true }).count()).toBe(1);

    await worker.getByRole('button', { name: '查看并审批', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByText('子代理 · API Review (api-review) · 任务 worker', { exact: true })
      .waitFor();
    const allow = dialog.getByRole('button', { name: '允许本次操作', exact: true });
    await allow.waitFor();
    await allow.click();
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    expect(decisions).toEqual([{ decision: 'allow', version: 'version-1' }]);
    expect(await old.getByRole('button', { name: /停止子任务/ }).count()).toBe(0);

    await peer.locator('summary').first().click();
    await peer.getByRole('button', { name: '停止子任务 任务 peer', exact: true }).click();
    await peer.getByRole('alert').getByText('请求未完成，请稍后重试。', { exact: true }).waitFor();
    await peer.getByRole('button', { name: '停止子任务 任务 peer', exact: true }).click();
    await peer.locator('summary').getByText('已停止', { exact: true }).waitFor();
    expect(stopAttempts).toBe(2);
    expect(await peer.getByRole('button', { name: /停止子任务/ }).count()).toBe(0);
    expect(await worker.getByRole('button', { name: /停止子任务/ }).count()).toBe(1);
    await peer.locator('summary').first().click();

    function emit(type: string, sessionId = 'session-a') {
      const event = {
        id: ++seq,
        runId: 'active',
        sessionId,
        seq,
        type,
        at: endedAt,
        payload: {},
      };
      for (const stream of streams) {
        stream.write(`id: ${String(seq)}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    }

    const finished = [
      ['completed', '已完成'],
      ['failed', '失败'],
      ['stopped', '已停止'],
      ['interrupted', '已中断'],
    ] as const;
    for (const [status, label] of finished) {
      current = {
        ...current,
        runs: current.runs.map((item) =>
          item.id === 'active' ? { ...item, status: 'completed', endedAt } : item,
        ),
        subagents: current.subagents?.map((item) =>
          item.id === 'worker' ? { ...item, status, endedAt, summary: `终态 ${status}` } : item,
        ),
      };
      emit('subagent.finished');
      await worker.getByText(`终态 ${status}`, { exact: true }).waitFor();
      expect(await worker.getAttribute('open')).toBe('');
      expect(await old.getAttribute('open')).toBe('');
      expect(await peer.getAttribute('open')).toBeNull();
      const summary = await worker.locator('summary').first().innerText();
      expect(summary).toMatch(/12\.0 秒/);
      expect(summary).toContain(label);
    }

    current = {
      ...current,
      subagents: [...(current.subagents ?? []), subagent('new', 'active')],
    };
    emit('subagent.started');
    await page.locator('[data-subagent-id="new"]').waitFor();
    expect(await page.locator('[data-subagent-id="worker"]').count()).toBe(1);

    await page.evaluate("window.renderFixture('session-b')");
    await page
      .locator('[data-message-id="other-reply"]')
      .getByRole('button', { name: /^已完成 · 用时/ })
      .press('Enter');
    await page.locator('[data-subagent-id="other-worker"]').waitFor();
    expect(await worker.count()).toBe(0);
    emit('subagent.finished');
    expect(await page.locator('[data-subagent-id="worker"]').count()).toBe(0);

    await page.evaluate("window.renderFixture('session-a', 'trace')");
    await page.getByRole('heading', { name: '主助手工具', exact: true }).waitFor();
    const traceWorker = page.locator('[data-subagent-id="worker"]');
    await traceWorker.locator('summary').first().click();
    expect(await traceWorker.locator('[data-tool-id="child-tool"]').count()).toBe(1);
    expect(await traceWorker.locator('[data-tool-id="main-tool"]').count()).toBe(0);
    await traceWorker.getByRole('button', { name: '查看审批记录', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByText('子代理 · API Review (api-review) · 任务 worker', { exact: true })
      .waitFor();
    expect(requests.some((reqPath) => reqPath === '/api/runs/active/trace')).toBe(true);
    expect(requests.filter((reqPath) => reqPath.includes('/subagents')).length).toBe(2);
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
    await page
      .getByText('进展停滞 · 连续搜索没有新增证据，正在调整任务。', { exact: true })
      .waitFor();
    await page.getByRole('combobox', { name: '筛选事件类型', exact: true }).click();
    await page.getByRole('option', { name: '执行进展', exact: true }).click();
    const progressEvents = page.locator('details[data-event-type="harness.progress"]');
    expect(await progressEvents.count()).toBe(1);
    await progressEvents.locator(':scope > summary').click();
    await progressEvents.locator('pre').filter({ hasText: 'harness.progress' }).waitFor();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
