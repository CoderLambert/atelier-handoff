/**
 * @file 验证会话命令输入 Hook 在外部草稿订阅模式下能正确响应临时命令与外部变更。
 * @implementation 通过 Playwright component project 验证普通输入不触发逐字重渲染、带草稿时选择 `/plan` 保持生效以及外部写入及时失效临时覆盖。
 * @updated 2027-01-01T17:30:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const ENTRY_CODE = `
  import React, { useLayoutEffect, useRef } from 'react';
  import { createRoot } from 'react-dom/client';
  import { useComposerCommandInput } from '@features/chat/hooks/use-composer-command-input';

  let draftText = '';
  const listeners = new Set();
  const getDraftText = () => draftText;
  const subscribeDraft = (notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  };
  function writeDraft(next) {
    if (draftText === next) return;
    draftText = next;
    for (const listener of listeners) listener();
  }

  function CommandHarness() {
    const renders = useRef(0);
    const commandInput = useComposerCommandInput(getDraftText, true, writeDraft, subscribeDraft);
    useLayoutEffect(() => {
      renders.current += 1;
      document.body.dataset.renders = String(renders.current);
    });
    return (
      <div>
        <output aria-label="Transient">{String(commandInput.transient)}</output>
        <output aria-label="Command">{commandInput.command ? commandInput.command.name + ':' + commandInput.command.argument : 'none'}</output>
        <output aria-label="Text">{commandInput.text}</output>
        <button type="button" onClick={() => writeDraft('hello')}>Type hello</button>
        <button type="button" onClick={() => writeDraft('hello world')}>Type more</button>
        <button type="button" onClick={() => commandInput.pickPlan()}>Pick plan</button>
        <button type="button" onClick={() => writeDraft('external update')}>External update</button>
        <button type="button" onClick={() => writeDraft('/compact focus')}>Write compact</button>
        <button type="button" onClick={() => commandInput.clear()}>Clear</button>
      </div>
    );
  }

  createRoot(document.getElementById('app')).render(<CommandHarness />);
`;

test('useComposerCommandInput tracks external draft changes without per-keystroke rerenders', async ({
  page,
}) => {
  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh-CN',
    entryCode: ENTRY_CODE,
  });

  try {
    const transient = page.getByLabel('Transient');
    const command = page.getByLabel('Command');
    const text = page.getByLabel('Text');

    await expect(transient).toHaveText('false');
    await expect(command).toHaveText('none');

    const initialRenders = await page.evaluate(() => Number(document.body.dataset.renders));
    await page.getByRole('button', { name: 'Type hello' }).click();
    await page.getByRole('button', { name: 'Type more' }).click();
    const rendersAfterNormalTyping = await page.evaluate(() =>
      Number(document.body.dataset.renders),
    );
    expect(rendersAfterNormalTyping).toBe(initialRenders);

    await page.getByRole('button', { name: 'Pick plan' }).click();
    await expect(transient).toHaveText('true');
    await expect(command).toHaveText('plan:');
    await expect(text).toHaveText('/plan ');

    await page.getByRole('button', { name: 'External update' }).click();
    await expect(transient).toHaveText('false');
    await expect(command).toHaveText('none');

    await page.getByRole('button', { name: 'Write compact' }).click();
    await expect(transient).toHaveText('false');
    await expect(command).toHaveText('compact:focus');
    await expect(text).toHaveText('/compact focus');

    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
