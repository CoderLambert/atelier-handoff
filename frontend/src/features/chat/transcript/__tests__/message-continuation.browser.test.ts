/**
 * @file 验证长正文阅读对话框的分片、重试与双语交互。
 * @implementation 在 Chromium 中挂载生产读取器和原语，用回环分页响应验证多段阅读。
 * @updated 2027-01-01T14:20:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const scope = {
  sessionId: 'session',
  projectId: 'project',
  generation: '1',
  instanceId: 'runtime',
};
const pageLength = 30_000;
const pageContents = Array.from({ length: 11 }, (_, index) =>
  String.fromCodePoint(0x1f600 + index).repeat(pageLength / 2),
);

const fixture = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { useWindowText } from '@/use-query/sessions/transcript-bodies';
  import { bindMessageBodies, TranscriptBodyContext } from '@/use-query/sessions/transcript-body-context';
  import { MessageContinuation } from '@features/chat/transcript/message-continuation';
  import { uiI18n } from '@/i18n';

  const message = {};
  bindMessageBodies(message, ['resource']);
  const windowData = {
    scope: ${JSON.stringify(scope)},
    watermark: 1,
    segments: [],
    entries: [{kind: 'thinking', text: {format: 'reference', contentId: 'resource', revision: 1, utf16Length: 330000, preview: 'First preview'}}],
  };

  function Fixture() {
    const bodyReader = useWindowText(windowData);
    return (
      <TranscriptBodyContext value={bodyReader}>
        <button onClick={() => void uiI18n.changeLanguage('en')}>English</button>
        <button onClick={() => void uiI18n.changeLanguage('zh-CN')}>简体中文</button>
        <MessageContinuation message={message} />
      </TranscriptBodyContext>
    );
  }
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}><Fixture /></QueryClientProvider>,
  );
`;

test('long body can retry a failed page, read each chunk and restart with a keyboard', async ({
  page,
  mountBundle,
}) => {
  let failed = false;
  const requests: number[] = [];
  await mountBundle({
    entryCode: fixture,
    onRequest: (_request, response, url) => {
      expect(url.pathname).toBe('/api/sessions/session/transcript/content/resource');
      expect(url.searchParams.get('projectId')).toBe('project');
      const offset = Number(url.searchParams.get('offset'));
      requests.push(offset);
      if (!failed && offset === pageLength) {
        failed = true;
        sendJsonResponse(response, 503, { error: { code: 'SESSION_TRANSCRIPT_NOT_READY' } });
        return;
      }
      const next = offset + pageLength;
      const length = pageLength * pageContents.length;
      sendJsonResponse(response, 200, {
        scope,
        version: 1,
        revision: 1,
        contentId: 'resource',
        offset,
        utf16Length: length,
        text: pageContents[offset / pageLength],
        nextOffset: next < length ? next : null,
      });
    },
  });
  await page.getByRole('button', { name: 'English' }).click();
  const trigger = page.getByRole('button', { name: 'Read full text' });
  await trigger.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Full text' });
  await expect(dialog.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(dialog.getByText('Showing 1–30,000 of 330,000')).toBeVisible();
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByText('Showing 1–150,000 of 330,000')).toBeVisible();
  await dialog.getByRole('button', { name: 'Read more' }).click();
  await expect(dialog.getByText('Showing 1–210,000 of 330,000')).toBeVisible();
  await dialog.getByRole('button', { name: 'Read more' }).click();
  await expect(dialog.getByText('Showing 210,001–330,000 of 330,000')).toBeVisible();
  const text = await dialog.locator('pre').textContent();
  expect(text).toBe(pageContents.slice(7).join(''));
  expect(requests.slice(0, 3)).toEqual([0, 30_000, 30_000]);

  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: '简体中文' }).click();
  await page.getByRole('button', { name: '阅读完整内容' }).click();
  const localized = page.getByRole('dialog', { name: '长正文' });
  await expect(localized.getByText('当前范围 210,001–330,000，总长 330,000')).toBeVisible();
  await localized.getByRole('button', { name: '从头读取' }).click();
  await expect(localized.getByText('当前范围 1–120,000，总长 330,000')).toBeVisible();
});
