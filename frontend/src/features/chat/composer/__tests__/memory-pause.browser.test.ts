/**
 * @file 检查自动记忆停用控件与首条任务的请求边界。
 * @implementation 在隔离浏览器中操作中英文菜单，通过本地 HTTP 替身核对创建、发送和已停用会话。
 * @updated 2027-01-01T01:05:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const entryCode = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { uiI18n } from '@/i18n';
  import { MemoryPauseMenu } from '@features/chat/composer/memory-pause-menu';
  import { useStartDraftSession } from '@features/chat/hooks/use-start-draft-session';
  const client = new QueryClient();
  function App() {
    const [value, setValue] = useState();
    const [stage, setStage] = useState('new');
    const [result, setResult] = useState('ready');
    const send = useStartDraftSession('project','draft');
    window.stage = setStage;
    window.english = () => uiI18n.changeLanguage('en');
    return <>
      <MemoryPauseMenu newSession={stage === 'new'} sessionDisabled={stage === 'fixed'}
        value={value} onChange={setValue} disabled={false}/>
      <button type="button" onClick={async () => {
        setResult('sending');
        try {
          await send({
            sessionId:'new:draft',
            disableSessionMemory:value === 'session' || undefined,
            body:{ text:'hello', mode:'readonly', attachmentIds:[], contextPaths:[], idempotencyKey:'key', memoryDisabled: value ? true : undefined }
          });
          setResult('sent');
        } catch (error) {
          setResult(error.code || error.message);
        }
      }}>test send</button>
      <output>{result}</output>
    </>;
  }
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider><App/></TooltipProvider></QueryClientProvider>
  );
`;

test('memory menu distinguishes the next turn and the new session and preserves the server choice', async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  let confirm = true;
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (req.method !== 'POST') return sendJsonResponse(res, 404, {});
      const body = await readJsonBody(req);
      requests.push(body);
      if (url.pathname === '/api/sessions')
        return sendJsonResponse(res, 200, {
          session: {
            id: 'draft',
            projectId: 'project',
            title: '',
            status: 'active',
            sdkSessionId: null,
            createdAt: '',
            updatedAt: '',
            draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
            memoryDisabled: confirm ? body.memoryDisabled : undefined,
          },
        });
      return sendJsonResponse(res, 200, {
        queuedMessage: { id: 'q', text: 'hello', createdAt: '', error: null },
      });
    },
  });
  try {
    const trigger = page.getByRole('button', { name: /自动记忆/ });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText(/无法撤回/)).toBeVisible();
    await page.getByRole('menuitemradio', { name: '仅本轮停用' }).click();
    await page.getByRole('button', { name: 'test send' }).click();
    await expect(page.locator('output')).toHaveText('sent');
    expect(requests[0]).not.toHaveProperty('memoryDisabled');
    expect(requests[1]?.memoryDisabled).toBe(true);
    await trigger.click();
    await page.getByRole('menuitemradio', { name: '整个新会话停用' }).click();
    await page.getByRole('button', { name: 'test send' }).click();
    await expect.poll(() => requests.length).toBe(4);
    await expect(page.locator('output')).toHaveText('sent');
    expect(requests[2]?.memoryDisabled).toBe(true);
    expect(requests[3]?.memoryDisabled).toBe(true);
    confirm = false;
    await page.getByRole('button', { name: 'test send' }).click();
    await expect(page.locator('output')).toHaveText('MEMORY_START_UNAVAILABLE');
    expect(requests).toHaveLength(5);
    await page.evaluate('window.english()');
    await page.evaluate("window.stage('fixed')");
    await page.getByRole('button', { name: /Automatic memory/ }).click();
    await expect(page.getByText(/already sent/)).toBeVisible();
    await expect(page.getByRole('menuitemradio')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate("window.stage('ongoing')");
    await page.getByRole('button', { name: /Automatic memory/ }).click();
    await expect(page.getByRole('menuitemradio')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Automatic memory/ })).toBeFocused();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
