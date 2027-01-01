/**
 * @file 验证本机个人偏好的双语配置、预览、撤销与项目隔离。
 * @implementation 用 HTTP 替身核对只读预览和带版本的确认，模拟冲突、切换项目及旧插件。
 * @updated 2027-01-01T01:19:00+08:00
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
  const client = new QueryClient();
  window.english = () => uiI18n.changeLanguage('en');
  function App() {
    const [projectId, setProjectId] = useState('alpha');
    window.changeProject = setProjectId;
    return <MemoryPauseMenu projectId={projectId} newSession onChange={()=>{}} disabled={false} />;
  }
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider><App/></TooltipProvider></QueryClientProvider>
  );
`;

const original = { revision: 1, projectRevision: 2, choices: ['english'], enabled: true };
test('promote only selected choices, review replacements, and undo with both current versions', async ({
  page,
}) => {
  const writes: Record<string, unknown>[] = [];
  let previews = 0;
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (url.pathname === '/api/projects/alpha/personal-memory/preview' && req.method === 'POST') {
        previews++;
        expect(await readJsonBody(req)).toEqual({});
        return sendJsonResponse(res, 200, { available: true, choices: ['chinese', 'concise'] });
      }
      if (url.pathname !== '/api/projects/alpha/personal-memory')
        return sendJsonResponse(res, 404, {});
      if (req.method === 'GET') return sendJsonResponse(res, 200, { ...original, future: true });
      if (req.method !== 'PUT') return sendJsonResponse(res, 405, {});
      const body = await readJsonBody(req);
      writes.push(body);
      return sendJsonResponse(res, 200, {
        revision: 1 + writes.length,
        projectRevision: 2 + writes.length,
        enabled: body.enabled,
        choices: body.choices,
      });
    },
  });
  try {
    const trigger = page.getByRole('button', { name: '自动记忆' });
    await trigger.click();
    await page.getByRole('menuitem', { name: '个人偏好' }).click();
    const dialog = page.getByRole('dialog', { name: '个人偏好' });
    await expect(dialog).toContainText('本机');
    await expect(dialog).toContainText('模型');
    const chinese = dialog.getByRole('checkbox', { name: '默认用中文回答' });
    const english = dialog.getByRole('checkbox', { name: '默认用英文回答' });
    await expect(english).toBeChecked();
    expect(previews).toBe(0);
    await dialog.getByRole('button', { name: '预览项目偏好' }).click();
    await expect(dialog.getByText('来自项目', { exact: true })).toHaveCount(2);
    await expect(chinese).not.toBeChecked();
    await chinese.click();
    await expect(english).not.toBeChecked();
    await dialog.getByRole('switch').click();
    await dialog.getByRole('button', { name: '查看更改' }).click();
    await expect(dialog).toContainText('默认用英文回答');
    await expect(dialog).toContainText('默认用中文回答');
    expect(writes).toEqual([]);
    await dialog.getByRole('button', { name: '确认保存' }).click();
    await dialog.getByRole('button', { name: '撤销' }).click();
    await expect(english).toBeChecked();
    await expect(dialog.getByRole('switch')).toBeChecked();
    expect(writes).toEqual([
      { ...original, enabled: false, choices: ['chinese'], confirmed: true },
      { ...original, revision: 2, projectRevision: 3, confirmed: true },
    ]);
    await english.click();
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: '继续编辑' }).click();
    await expect(english).not.toBeChecked();
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: '放弃更改' }).click();
    await expect(trigger).toBeFocused();
    expect(writes).toHaveLength(2);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('keep the draft on conflict, explicitly reload and isolate projects even without a plugin', async ({
  page,
}) => {
  const writes: string[] = [];
  let revision = 1;
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'en',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (url.pathname.endsWith('/preview'))
        return sendJsonResponse(res, 200, { available: false, choices: [] });
      if (req.method === 'GET')
        return sendJsonResponse(res, 200, {
          ...original,
          revision,
          enabled: url.pathname.includes('alpha'),
          choices: revision === 1 ? ['english'] : ['concise'],
        });
      if (req.method === 'PUT') {
        writes.push(url.pathname);
        revision++;
        return sendJsonResponse(res, 409, { error: { message: 'stale' } });
      }
      return sendJsonResponse(res, 404, {});
    },
  });
  try {
    await page.evaluate('window.english()');
    async function open() {
      await page.getByRole('button', { name: 'Automatic memory' }).click();
      await page.getByRole('menuitem', { name: 'Personal preferences' }).click();
    }
    await open();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Preview project preferences' }).click();
    await expect(dialog).toContainText('Project preview is unavailable');
    const english = dialog.getByRole('checkbox', { name: 'Reply in English by default' });
    await english.click();
    await dialog.getByRole('button', { name: 'Review changes' }).click();
    await dialog.getByRole('button', { name: 'Confirm and save' }).click();
    await expect(dialog.getByRole('alert')).toContainText('changed elsewhere');
    await expect(english).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Discard draft and reload' }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Keep replies concise' })).toBeChecked();
    await english.click();
    await dialog.getByRole('button', { name: 'Review changes' }).click();
    await page.evaluate("window.changeProject('beta')");
    await expect(dialog).toHaveCount(0);
    await open();
    await expect(english).not.toBeChecked();
    await expect(dialog.getByRole('switch')).not.toBeChecked();
    expect(writes).toEqual(['/api/projects/alpha/personal-memory']);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('retry transient failures and keep a delayed save bound to the confirmed project', async ({
  page,
}) => {
  const writes: string[] = [];
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let initial = true;
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (initial) {
        initial = false;
        return sendJsonResponse(res, 500, {});
      }
      if (req.method === 'GET') return sendJsonResponse(res, 200, original);
      if (req.method !== 'PUT') return sendJsonResponse(res, 405, {});
      writes.push(url.pathname);
      if (writes.length === 1) return sendJsonResponse(res, 503, {});
      await pending;
      return sendJsonResponse(res, 200, { ...original, enabled: false, projectRevision: 3 });
    },
  });
  try {
    async function open() {
      await page.getByRole('button', { name: '自动记忆' }).click();
      await page.getByRole('menuitem', { name: '个人偏好' }).click();
    }
    await open();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '重试' }).click();
    await dialog.getByRole('switch').click();
    async function confirm() {
      await dialog.getByRole('button', { name: '查看更改' }).click();
      await dialog.getByRole('button', { name: '确认保存' }).click();
    }
    await confirm();
    await expect(dialog.getByRole('alert')).toContainText('无法确认保存结果');
    await expect(dialog.getByRole('switch')).not.toBeChecked();
    await confirm();
    await expect(dialog.getByRole('button', { name: '正在保存' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.evaluate("window.changeProject('beta')");
    await open();
    await expect(dialog.getByRole('switch')).toBeChecked();
    const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
    release();
    await saved;
    await expect(dialog.getByRole('switch')).toBeChecked();
    expect(writes).toEqual([
      '/api/projects/alpha/personal-memory',
      '/api/projects/alpha/personal-memory',
    ]);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    release();
    await mounted.close();
  }
});
