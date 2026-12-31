/**
 * @file 核对运行记忆的明细、证据层次与遗忘边界。
 * @implementation 真实 Chromium 按需回查个人版本与项目 Worker 替身，检查只加载已选正文、关闭后重新验证和中英文键盘访问。
 * @updated 2027-01-01T01:22:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const selected = 'a'.repeat(64);
const skipped = 'b'.repeat(64);
test('inspect memory only on demand and forget stale versions on reopen', async ({
  page,
  mountBundle,
}) => {
  let reads = 0;
  const calls: Record<string, unknown>[] = [];
  await mountBundle({
    serveHttp: true,
    bodyHtml: '<div id="app"></div>',
    entryCode: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {TooltipProvider} from '@components/ui/tooltip';
    import {uiI18n} from '@/i18n';
    import {UserMessageBubble} from '@features/chat/transcript/turn-parts';
    const client=new QueryClient();
    const run={id:'run',projectId:'demo',attachmentIds:[],contextPaths:[],memoryTrace:{entries:[
       {revision:'${selected}',reason:'triggers'},{revision:'${skipped}',reason:'budget'}
    ],personal:{revision:3,entries:[{reason:'default'}]},status:'checked',omitted:0,sdkRead:true}};
    window.english=()=>uiI18n.changeLanguage('en');
    uiI18n.changeLanguage('zh-CN').then(()=>createRoot(document.getElementById('app')).render(
      <QueryClientProvider client={client}><TooltipProvider><UserMessageBubble text="test" run={run} attachments={[]} /></TooltipProvider></QueryClientProvider>));
   `,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/projects/demo/personal-memory') {
        reads += 1;
        return sendJsonResponse(res, 200, {
          revision: reads === 1 ? 3 : 4,
          choices: [reads === 1 ? 'chinese' : 'english'],
          enabled: true,
          projectRevision: 0,
        });
      }
      if (url.pathname === '/api/bootstrap') return sendJsonResponse(res, 200, { csrfToken: 'ok' });
      if (url.pathname !== '/api/plugins/community.project-memory/worker/call')
        return sendJsonResponse(res, 404, {});
      calls.push(await readJsonBody(req));
      return sendJsonResponse(res, 200, {
        result: {
          items:
            calls.length === 1
              ? [
                  {
                    id: 'x',
                    revision: selected,
                    title: '测试流程',
                    line: '- [RULE] 测试流程: 先验证',
                    updatedAt: '2027-01-01',
                  },
                ]
              : [],
        },
      });
    },
  });
  const button = page.getByRole('button', { name: /本轮记忆/ });
  await expect(button).toBeVisible({ timeout: 3000 });
  expect(calls).toEqual([]);
  expect(reads).toBe(0);
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('先验证');
  await expect(dialog).toContainText('SDK');
  await expect(dialog).toContainText('默认用中文回答', { timeout: 2500 });
  await expect(dialog).toContainText('预算');
  expect(calls).toEqual([
    {
      method: 'memory.inspect',
      projectId: 'demo',
      params: { revisions: [selected, skipped], include: [selected] },
    },
  ]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.evaluate('window.english()');
  await page.getByRole('button', { name: /Turn memory/ }).click();
  await expect(dialog).toContainText('changed or deleted');
  await expect(dialog).not.toContainText('先验证');
  await expect.poll(() => reads).toBe(2);
  await expect(dialog).not.toContainText('Reply in English');
  await expect(dialog).not.toContainText('Reply in Chinese');
  expect(calls).toHaveLength(2);
});
