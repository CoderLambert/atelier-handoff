/**
 * @file 验证 @ 文件候选的选中项和编辑器光标（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture，检查候选导航、光标恢复、外部正文同步与输入节点替换。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const ENTRY_CODE = `
  import React, { useRef, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { ExtensionPicker } from '@features/extensions/picker/picker';
  import { extensionPickerKeys } from '@features/extensions/api';
  import { ComposerEditor } from '@features/chat/editor';
  import { useComposerKeymap } from '@features/chat/use-composer-keymap';
  import { projectKeys } from '@/use-query/projects/keys';

  const projectId = 'project';
  const sessionId = 'session';
  const skillScope = { type: 'session', projectId, sessionId, mode: 'controlled' };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(extensionPickerKeys.list(projectId), []);
  client.setQueryData(projectKeys.searchFiles(projectId, '', sessionId), { items: [
    { path: 'README.md', isDirectory: false, size: 12 },
    { path: 'src', isDirectory: true, size: 0 },
  ] });
  client.setQueryData(projectKeys.searchFiles(projectId, 'src/', sessionId), { items: [
    { path: 'src/index.ts', isDirectory: false, size: 12 },
  ] });

  function App() {
    const [input, setInput] = useState(null);
    const [version, setVersion] = useState(0);
    const [submissions, setSubmissions] = useState([]);
    const pickerKeyHandlerRef = useRef(null);
    const [draft, setDraft] = useState({ text: '', mode: 'edit', executionPreference: 'native-v1',
      contextPaths: [], attachmentIds: [] });
    const keymap = useComposerKeymap({
      insertRunId: 'run',
      consumeCompletion: (event) => pickerKeyHandlerRef.current?.handleKeyDown(event) ?? false,
      onSubmit: (id) => setSubmissions((previous) => [...previous, id ?? 'send']),
    });
    window.fixture = {
      replaceInput: () => setVersion((previous) => previous + 1),
      setText: (text) => { input?.setText(text, { start: text.length, end: text.length }); setDraft((previous) => ({ ...previous, text })); },
    };
    return <>
      <ComposerEditor key={version} ref={setInput} aria-label="Composer" initialText={draft.text}
        onKeyDownCapture={keymap.onKeyDown} onCompositionStart={keymap.onCompositionStart}
        onCompositionEnd={keymap.onCompositionEnd}
        onChange={({ text }) => setDraft((previous) => ({ ...previous, text }))} />
      <ExtensionPicker projectId={projectId} sessionId={sessionId} skillScope={skillScope}
        sessionSkillIds={new Set()} draft={draft} selectionMode="readonly"
        onChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
        editor={input} composing={keymap.composing} keyHandlerRef={pickerKeyHandlerRef} />
      <output id="draft">{JSON.stringify(draft)}</output>
      <output id="submissions">{JSON.stringify(submissions)}</output>
    </>;
  }

  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><App /></QueryClientProvider>
  );
`;

test('file completion exposes its active option and restores the editor caret', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({
    entryCode: ENTRY_CODE,
    serveHttp: false,
    format: 'iife',
  });

  const input = page.getByRole('textbox', { name: 'Composer' });
  await input.fill('@');

  async function assertActiveOption(name: string) {
    const option = page.getByRole('option', { name: new RegExp(name) });
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute('aria-selected', 'true');
    const optionId = await option.getAttribute('id');
    expect(optionId).toBeTruthy();
    await expect(input).toHaveAttribute('aria-activedescendant', optionId ?? '');
  }

  await assertActiveOption('README');
  await input.press('ArrowDown');
  await assertActiveOption('src/');
  await input.press('Enter');
  await assertActiveOption('index');
  await expect(input).toHaveText('@src/');
  await expect(page.locator('#submissions')).toHaveText('[]');
  await page.getByRole('option', { name: /index/ }).click();
  await page.waitForFunction(() => {
    const el = document.querySelector('[role="textbox"]');
    return (
      el?.textContent === '@src/index.ts ' &&
      el === document.activeElement &&
      document.getSelection()?.isCollapsed &&
      el.querySelector('[data-reference-kind="file"]')?.textContent === '@src/index.ts' &&
      !el.hasAttribute('aria-activedescendant')
    );
  });
  expect((await page.locator('#draft').textContent()) ?? '').toMatch(
    /"executionPreference":"native-v1"/,
  );

  await page.evaluate("window.fixture.setText('@')");
  await assertActiveOption('README');
  await input.press('ArrowUp');
  await assertActiveOption('src/');
  await input.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await input.press('Enter');
  await expect(page.locator('#submissions')).toHaveText('["send"]');

  const previous = await input.elementHandle();
  expect(previous).toBeTruthy();
  await page.evaluate('window.fixture.replaceInput()');
  if (previous) {
    await page.waitForFunction((element) => !element.isConnected, previous);
    expect(await previous.getAttribute('aria-autocomplete')).toBeNull();
  }
  await input.focus();
  await input.press('End');
  await assertActiveOption('README');
  await input.press('Control+Enter');
  await expect(page.locator('#submissions')).toHaveText('["send","run"]');
  await input.press('Tab');
  await expect(input).toHaveText('@README.md ');
  await expect(page.locator('#submissions')).toHaveText('["send","run"]');
});
