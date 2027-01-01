/**
 * @file 验证共享增强控件在独立受控表单与外部草稿订阅模式中的交互。
 * @implementation 通过 Playwright component project 与可控制的模型回执验证竞态保护、取消、撤销、焦点恢复及外部订阅无逐字重渲染边界。
 * @updated 2027-01-01T17:30:00+08:00
 */
import { EventEmitter, once } from 'node:events';
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const ENTRY_CODE = `
  import React, { useRef, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { TextEnhanceAction } from '@features/text-enhancement/text-enhance-action';
  import { useTextEnhancement } from '@features/text-enhancement/use-text-enhancement';

  function Form() {
    const [target, setTarget] = useState('first-form');
    const [text, setText] = useState('first draft');
    const current = useRef(text);
    const [submitted, setSubmitted] = useState('');
    function write(next) {
      current.current = next;
      setText(next);
    }
    const action = useTextEnhancement({
      target, kind: 'instruction', text,
      onReplace(expected, replacement) {
        if (current.current !== expected) return false;
        write(replacement);
        return true;
      },
    });
    return <form onSubmit={event => {
      event.preventDefault();
      action.cancel();
      setSubmitted(current.current);
    }}>
      <textarea aria-label="Draft" value={text} onChange={event => write(event.target.value)} />
      <TextEnhanceAction action={action} />
      <button type="submit">Save</button>
      <button type="button" onClick={() => setTarget('second-form')}>Switch</button>
      <output aria-label="Saved">{submitted}</output>
    </form>;
  }
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <Form />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('a standalone form can enhance, undo, cancel and reject stale responses', async ({ page }) => {
  await page.route('**/api/bootstrap', (route) =>
    route.fulfill({ json: { csrfToken: 'fixture' } }),
  );
  // Ignore fetch cancellation deliberately so stale responses still reach the hook.
  await page.addInitScript(() => {
    const fetchFromBrowser = window.fetch;
    let delivered = 0;
    window.fetch = async (input, init) => {
      if (input !== '/api/text-enhancements') return fetchFromBrowser(input, init);
      const response = await fetchFromBrowser(input, { ...init, signal: undefined });
      const readJson = response.json.bind(response);
      response.json = async () => {
        const value: unknown = await readJson();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            document.body.dataset.delivered = String(++delivered);
          }),
        );
        return value;
      };
      return response;
    };
  });

  const requests = new EventEmitter();
  let requestCount = 0;
  await page.route('**/api/text-enhancements', async (route) => {
    requestCount++;
    const reply = await new Promise<string>((resolve) => requests.emit('request', resolve));
    await route.fulfill({ json: { text: reply } });
  });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh-CN',
    entryCode: ENTRY_CODE,
  });

  try {
    const draft = page.getByRole('textbox', { name: 'Draft' });
    const enhance = page.getByRole('button', { name: '增强提示词', exact: true });
    const cancel = page.getByRole('button', { name: '取消增强', exact: true });
    const undo = page.getByRole('button', { name: '撤销增强', exact: true });

    async function start() {
      const index = requestCount + 1;
      const requested = once(requests, 'request');
      await enhance.evaluate((el: HTMLElement) => {
        el.click();
        el.click();
      });
      const [reply] = (await requested) as [(text: string) => void];
      expect(typeof reply).toBe('function');
      await cancel.waitFor();
      return async (text: string) => {
        reply(text);
        await page.waitForFunction(
          (count) => document.body.dataset.delivered === count,
          String(index),
        );
      };
    }

    const first = await start();
    await first('enhanced draft');
    await undo.waitFor();
    expect(requestCount).toBe(1);
    expect(await draft.inputValue()).toBe('enhanced draft');

    await undo.press('Enter');
    expect(await draft.inputValue()).toBe('first draft');
    expect(await enhance.evaluate((button) => button === document.activeElement)).toBe(true);

    const cancelled = await start();
    await cancel.press('Space');
    await cancelled('late after cancel');
    expect(await draft.inputValue()).toBe('first draft');
    expect(await undo.count()).toBe(0);

    const afterEdit = await start();
    await draft.fill('edited in flight');
    await afterEdit('late after edit');
    expect(await draft.inputValue()).toBe('edited in flight');
    expect(await undo.count()).toBe(0);

    const afterSave = await start();
    await page.getByRole('button', { name: 'Save' }).click();
    await afterSave('late after save');
    expect(await draft.inputValue()).toBe('edited in flight');
    expect(await undo.count()).toBe(0);
    expect(await page.getByLabel('Saved').textContent()).toBe('edited in flight');

    const afterSwitch = await start();
    await page.getByRole('button', { name: 'Switch' }).click();
    await afterSwitch('late after target switch');
    expect(await draft.inputValue()).toBe('edited in flight');
    expect(await undo.count()).toBe(0);

    const final = await start();
    await final('enhanced again');
    await undo.waitFor();
    await draft.fill('manual edit');
    await undo.waitFor({ state: 'hidden' });
    await draft.fill('enhanced again');
    expect(await undo.count()).toBe(0);
    expect(await draft.inputValue()).toBe('enhanced again');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

const EXTERNAL_STORE_ENTRY_CODE = `
  import React, { useLayoutEffect, useRef } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { TextEnhanceAction } from '@features/text-enhancement/text-enhance-action';
  import { useTextEnhancement } from '@features/text-enhancement/use-text-enhancement';

  let externalText = '';
  const listeners = new Set();
  const getText = () => externalText;
  const subscribeText = (notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  };
  function writeExternal(next) {
    if (externalText === next) return;
    externalText = next;
    for (const listener of listeners) listener();
  }

  function ExternalForm() {
    const inputRef = useRef(null);
    const renders = useRef(0);
    const action = useTextEnhancement({
      target: 'external-session',
      kind: 'instruction',
      getText,
      subscribeText,
      onReplace(expected, replacement) {
        if (externalText !== expected) return false;
        writeExternal(replacement);
        return true;
      },
    });
    useLayoutEffect(() => {
      renders.current += 1;
      document.body.dataset.renders = String(renders.current);
    });
    useLayoutEffect(() => {
      const sync = () => {
        if (inputRef.current && inputRef.current.value !== externalText) {
          inputRef.current.value = externalText;
        }
      };
      sync();
      return subscribeText(sync);
    }, []);
    return (
      <div>
        <textarea
          ref={inputRef}
          aria-label="External draft"
          defaultValue=""
          onChange={(event) => writeExternal(event.target.value)}
        />
        <TextEnhanceAction action={action} />
        <button type="button" onClick={() => writeExternal('external override')}>
          External override
        </button>
        <button type="button" onClick={() => writeExternal('enhanced external 2')}>
          Restore text
        </button>
      </div>
    );
  }

  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <ExternalForm />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('an external draft store updates enhance and undo availability without per-keystroke rerenders', async ({
  page,
}) => {
  await page.route('**/api/bootstrap', (route) =>
    route.fulfill({ json: { csrfToken: 'fixture' } }),
  );
  let replyText = 'enhanced external 1';
  await page.route('**/api/text-enhancements', async (route) => {
    await route.fulfill({ json: { text: replyText } });
  });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh-CN',
    entryCode: EXTERNAL_STORE_ENTRY_CODE,
  });

  try {
    const draft = page.getByRole('textbox', { name: 'External draft' });
    const enhance = page.getByRole('button', { name: '增强提示词', exact: true });
    const undo = page.getByRole('button', { name: '撤销增强', exact: true });

    await expect(enhance).toBeDisabled();

    await draft.fill('   ');
    await expect(enhance).toBeDisabled();

    await draft.fill('a');
    await expect(enhance).toBeEnabled();

    const rendersAfterFirstChar = await page.evaluate(() => Number(document.body.dataset.renders));
    await draft.fill('ab');
    await draft.fill('abc');
    await draft.fill('abcd');
    await expect(enhance).toBeEnabled();
    const rendersAfterTyping = await page.evaluate(() => Number(document.body.dataset.renders));
    expect(rendersAfterTyping).toBe(rendersAfterFirstChar);

    await enhance.click();
    await expect(undo).toBeVisible();
    await expect(draft).toHaveValue('enhanced external 1');

    await undo.click();
    await expect(undo).toBeHidden();
    await expect(draft).toHaveValue('abcd');
    await expect(enhance).toBeEnabled();

    replyText = 'enhanced external 2';
    await enhance.click();
    await expect(undo).toBeVisible();
    await expect(draft).toHaveValue('enhanced external 2');

    await page.getByRole('button', { name: 'External override' }).click();
    await expect(undo).toBeHidden();
    await expect(draft).toHaveValue('external override');

    await page.getByRole('button', { name: 'Restore text' }).click();
    await expect(draft).toHaveValue('enhanced external 2');
    await expect(undo).toHaveCount(0);

    await draft.fill('');
    await expect(enhance).toBeDisabled();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
