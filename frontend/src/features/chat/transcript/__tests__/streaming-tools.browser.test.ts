/**
 * @file 验证流式正文更新与同一轮已有工具回执的渲染隔离。
 * @implementation 用真实对话组件记录回执访问，核对新正文、审批变化与失败回执均能独立更新。
 * @updated 2027-01-02T01:24:50-08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

test('streaming message updates skip unchanged tool receipts without hiding approvals or failures', async ({
  page,
}) => {
  const mounted = await mountComponentBundle(page, {
    bodyHtml: '<div id="root"></div>',
    entryCode: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { TooltipProvider } from '@components/ui/tooltip';
      import { Conversation } from '@features/chat/conversation';

      const at = new Date().toISOString();
      const ids = { sessionId: 'session', runId: 'run' };
      const run = {
        ...ids, id: 'run', prompt: 'test', status: 'running', startedAt: at, createdAt: at,
        transcript: { version: 1, notices: [] }, config: { model: 'fixture' },
        contextPaths: [], attachmentIds: [], plan: [],
      };
      const tool = {
        ...ids, id: 'tool', name: 'Bash', status: 'succeeded', startedAt: at, endedAt: at,
        transcriptOrder: 2, inputSummary: 'echo fixture',
        get output() { window.reads++; return 'fixture'; },
      };
      const root = createRoot(document.getElementById('root'));
      const client = new QueryClient();
      window.renderStream = (text, approved = false, failed = false) => {
        window.reads = 0;
        const snapshot = {
          session: { id: 'session', status: 'active', draft: {} }, runs: [run],
          tools: [failed ? { ...tool, status: 'failed', output: 'exited' } : tool],
          permissions: approved ? [{ ...ids, id: 'p', toolCallId: tool.id, status: 'allowed', decisionSource: 'automatic' }] : [],
          events: [], attachments: [], artifacts: [],
          messages: [
            { ...ids, id: 'q', text: 'test', role: 'user', createdAt: at, transcriptOrder: 1 },
            { ...ids, id: 'a', text, role: 'assistant', createdAt: at,
              transcriptParts: [{ id: 'part', at, order: 3, start: 0, end: text.length }] },
          ],
        };
        root.render(
          <QueryClientProvider client={client}>
            <TooltipProvider>
              <Conversation snapshot={snapshot} onRetry={() => {}} onTrace={() => {}} submitting={false} />
            </TooltipProvider>
          </QueryClientProvider>
        );
      };
      window.renderStream('first');
    `,
  });
  try {
    const summary = page.locator('.tool-detail__summary');
    await expect(summary).toBeVisible();
    expect(await page.evaluate('window.reads')).toBeGreaterThan(0);
    await page.evaluate("window.renderStream('second')");
    await expect(page.locator('.assistant-message')).toContainText('second');
    expect(await page.evaluate('window.reads')).toBe(0);
    await page.evaluate("window.renderStream('second', true)");
    await expect(summary.locator('.tool-detail__approval')).toBeVisible();
    await page.evaluate("window.renderStream('third', true, true)");
    await expect(summary.locator('.tool-detail__status[data-status="failed"]')).toBeVisible();
    await summary.click();
    await expect(page.locator('.tool-detail__body')).toContainText('exited');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
