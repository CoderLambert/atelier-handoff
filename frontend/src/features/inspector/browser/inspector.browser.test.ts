/**
 * @file 验证精简后的工作详情与继承对话空态的浏览器交互。
 * @implementation 通过 Playwright component project 与回环接口验证当前及所选运行、会话审批与文件差异弹窗及欢迎页空态，不读取用户数据或调用模型。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import type { Permission, Run } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  FRONTEND_ROOT,
  mountComponentBundle,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const at = '2026-11-21T10:00:00.000Z';

function run(id: string, status: Run['status']): Run {
  return {
    id,
    sessionId: 'session',
    projectId: 'project',
    prompt: `任务 ${id}`,
    status,
    mode: 'readonly',
    createdAt: at,
    startedAt: at,
    endedAt: status === 'running' ? null : at,
    reason: null,
    error: status === 'failed' ? '合成失败原因' : null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
}

function snapshot(): Snapshot {
  return {
    session: {
      id: 'session',
      projectId: 'project',
      title: '合成会话',
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
    },
    project: {
      id: 'project',
      name: '重复项目名称',
      path: '/fixture/private-project',
      branch: 'fixture-branch',
      available: true,
      createdAt: at,
    },
    runs: [],
    messages: [],
    tools: [],
    permissions: [],
    artifacts: [],
    attachments: [],
    events: [],
    cursor: 0,
  };
}

function permission(id: string, runId: string, status: Permission['status']): Permission {
  return {
    id,
    runId,
    sessionId: 'session',
    toolCallId: `tool-${id}`,
    kind: 'write',
    path: `/fixture/${id}.txt`,
    command: null,
    before: null,
    after: `内容 ${id}`,
    diff: '',
    baseFingerprint: null,
    version: `version-${id}`,
    status,
    createdAt: at,
    expiresAt: new Date(Date.now() + 120000).toISOString(),
    reason: `合成审批 ${id}`,
  };
}

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { SessionChanges } from '@features/inspector';
  import { Conversation } from '@features/chat/conversation';
  const root = createRoot(document.getElementById('app'));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } },
  });
  window.renderFixture = (snapshot, runId, view = 'changes') => root.render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        {view === 'chat'
          ? <Conversation key={'chat-' + snapshot.session.id} snapshot={snapshot} onRetry={() => {}} onTrace={() => {}} submitting={false} />
          : <SessionChanges snapshot={snapshot} />}
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('Session changes keeps all approvals and diffs reachable without duplicating run details and inherited welcome', async ({
  page,
}) => {
  const utilities = await compile(
    readFileSync(path.join(FRONTEND_ROOT, 'src/styles.css'), 'utf8'),
    {
      base: path.join(FRONTEND_ROOT, 'src'),
      onDependency() {},
    },
  );
  const candidates = [
    'features/inspector/index.tsx',
    'features/inspector/shared.tsx',
    'components/ui/badge.tsx',
    'components/ui/button.tsx',
    'components/ui/dialog.tsx',
  ].flatMap((rel) =>
    readFileSync(path.join(FRONTEND_ROOT, 'src', rel), 'utf8').split(/[\s"'`{}<>]/),
  );
  const styles = utilities.build(candidates);

  const requests: string[] = [];
  let current = snapshot();

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    headHtml: `<style>${styles}</style>`,
    bodyHtml:
      '<main style="width:320px;height:calc(100dvh - 32px);margin:16px"><div id="app" style="height:100%"></div></main>',
    entryCode: ENTRY_CODE,
    onRequest: (req, res, url) => {
      if (url.pathname.startsWith('/api/')) {
        requests.push(`${req.method ?? 'GET'} ${url.pathname}`);
        if (url.pathname === '/api/bootstrap') {
          sendJsonResponse(res, 200, { csrfToken: 'fixture' });
          return;
        }
        const item = current.permissions.find(
          (entry) =>
            url.pathname === `/api/permissions/${entry.id}` ||
            url.pathname === `/api/permissions/${entry.id}/diff`,
        );
        if (item) {
          sendJsonResponse(res, 200, url.pathname.endsWith('/diff') ? item : { permission: item });
          return;
        }
        sendJsonResponse(res, 404, { error: { message: `Unexpected fixture ${url.pathname}` } });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });

  try {
    async function render(value: Snapshot | undefined, runId?: string, view = 'inspector') {
      current = value ?? snapshot();
      await page.evaluate(
        `window.renderFixture(${JSON.stringify(value)}, ${JSON.stringify(runId)}, ${JSON.stringify(view)})`,
      );
    }

    await render(undefined);
    await page.getByText('正在加载会话变更…', { exact: true }).waitFor();
    await render(snapshot());
    const empty = page.getByRole('status');
    await empty.getByText('暂无操作记录。', { exact: true }).waitFor();
    expect(await page.locator('article').count()).toBe(0);
    expect(await empty.evaluate((element) => element.getBoundingClientRect().height < 100)).toBe(
      true,
    );
    expect(await page.locator('#app').innerText()).not.toMatch(
      /本轮用量|用量暂无|会话管理|重复项目名称|private-project/,
    );

    const old = run('old', 'failed');
    old.plan = [{ content: '历史计划', status: 'completed' }];
    old.usage = {
      model: 'reported-old-model',
      inputTokens: 1234,
      outputTokens: 0,
      cacheReadTokens: null,
      cacheCreationTokens: 0,
      sdkEstimateUsd: 0,
      costEstimateUsd: null,
      pricingBasis: 'unknown',
      complete: false,
    };
    const active = run('current', 'running');
    active.prompt = '长任务'.repeat(150);
    const value = { ...snapshot(), runs: [old, active] };
    value.permissions = [
      permission('older-change', 'old', 'allowed'),
      permission('pending-change', 'current', 'pending'),
    ];
    value.events = [
      {
        id: 1,
        seq: 1,
        sessionId: 'session',
        runId: 'old',
        type: 'tool.finished',
        at,
        payload: { historical: true },
      },
      {
        id: 2,
        seq: 2,
        sessionId: 'session',
        runId: 'current',
        type: 'message.delta',
        at,
        payload: { text: '流式文本' },
      },
    ];
    await render(value, 'old');
    await page.getByText('/fixture/older-change.txt', { exact: true }).waitFor();
    await page.getByText('/fixture/pending-change.txt', { exact: true }).waitFor();
    expect(await page.locator('article').first().innerText()).toMatch(/pending-change/);
    expect(await page.locator('#app').innerText()).not.toMatch(
      /停止运行|任务计划|历史计划|本轮用量|所选运行用量|reported-old-model|工具结束|流式文本/,
    );
    expect(await page.getByRole('tab').count()).toBe(0);

    const approval = page.getByRole('button', { name: '查看详情与审批', exact: true });
    await approval.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('合成审批 pending-change', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: '查看文件差异', exact: true }).click();
    await dialog.getByText('合成审批 older-change', { exact: true }).waitFor();
    expect(requests.includes('GET /api/permissions/older-change/diff')).toBe(true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(viewport);
      expect(
        await page
          .getByRole('region', { name: '会话变更记录', exact: true })
          .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      ).toBe(true);
      expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    }

    await approval.click();
    await dialog.getByText('合成审批 pending-change', { exact: true }).waitFor();
    const other = snapshot();
    other.session.id = 'other-session';
    await render(other);
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('暂无操作记录。', { exact: true }).waitFor();
    expect(await page.locator('article').count()).toBe(0);
    expect(requests.some((reqPath) => /\/(stop|retry)$/.test(reqPath))).toBe(false);

    await render(snapshot(), undefined, 'chat');
    await page.getByRole('heading', { name: '这次想做什么？', exact: true }).waitFor();
    const inherited = {
      ...snapshot(),
      inheritedMessages: [
        { id: 'inherited', role: 'user' as const, text: '继承的历史任务', createdAt: at },
      ],
    };
    await render(inherited, undefined, 'chat');
    await page.getByRole('region', { name: '分支继承的对话', exact: true }).waitFor();
    expect(await page.getByRole('heading', { name: '这次想做什么？', exact: true }).count()).toBe(
      0,
    );
    await render({ ...snapshot(), inheritedMessages: [] }, undefined, 'chat');
    await page.getByRole('heading', { name: '这次想做什么？', exact: true }).waitFor();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
