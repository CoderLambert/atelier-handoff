/**
 * @file 验证 @ 文件、子代理与 /agents 候选的选中项和编辑器光标（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture，验证异步候选、历史草稿、版本变化、双主题对比度、键盘与光标恢复。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { readFileSync } from 'node:fs';
import { FRONTEND_ROOT, sendJsonResponse } from '#e2e/drivers/component-bundle.js';
import { expect, test } from '#e2e/component-fixtures.js';

const ENTRY_CODE = `
  import React, { useRef, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { ExtensionPicker } from '@features/extensions/picker/picker';
  import { extensionPickerKeys } from '@features/extensions/api';
  import { ComposerEditor } from '@features/chat/editor';
  import { useComposerKeymap } from '@features/chat/use-composer-keymap';
  import { uiI18n } from '@/i18n';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { subagentProjectKey } from '@/use-query/subagents/use-project-subagents';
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

  const role = (slug,source='project_file')=>({slug,source,id:slug,name:slug,description:'Check '+slug,version:'ver-1',location:slug,tools:['Read'],missingTools:[],invocation:'manual',sdkName:slug,hasUnmappedFields:false});
  const catalogKey = [...subagentProjectKey(projectId),'readonly'];
  const catalog = {projectId,mode:'readonly',previewOnly:true,complete:true,items:[],issues:[]};
  client.setQueryData(catalogKey,catalog);
  for (const q of ['agent-', 'agent-api', 'agent-missing']) client.setQueryData(projectKeys.searchFiles(projectId,q,sessionId),{items:[]});
  function App() {
    const [input, setInput] = useState(null);
    const [version, setVersion] = useState(0);
    const [mode,setMode]=useState('readonly');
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
      locale: (locale)=>uiI18n.changeLanguage(locale),
      browse: ()=>pickerKeyHandlerRef.current.browseRoles(),
      edit: ()=>setMode('edit'),
      refresh: ()=>client.setQueryData(catalogKey,{...catalog,items:[role('api'),{...role('docs'),version:'ver-2'}]}),
      roles: ()=>client.setQueryData(catalogKey,{...catalog,items:[role('api'),role('docs'),role('snippet-architect','builtin'),{...role('disabled'),tools:[]},{...role('long'),name:'Example'.repeat(30)}]}),
      lateFiles: ()=>client.setQueryData(projectKeys.searchFiles(projectId,'agent-',sessionId),{items:[{path:'agent-test.ts',size:1,isDirectory:false}]}),
      rootFile: () => client.setQueryData(projectKeys.searchFiles(projectId,'agent-api',sessionId),{items:[{path:'agent-api',size:1,isDirectory:false}]}),
      references: () => input.getReferences(),
      replaceInput: () => setVersion((previous) => previous + 1),
      setText: (text) => { input?.setText(text, { start: text.length, end: text.length }); setDraft((previous) => ({ ...previous, text })); },
    };
    return <>
      <ComposerEditor key={version} ref={setInput} aria-label="Composer" initialText={draft.text}
        onKeyDownCapture={keymap.onKeyDown} onCompositionStart={keymap.onCompositionStart}
        onCompositionEnd={keymap.onCompositionEnd}
        onChange={({ text }) => setDraft((previous) => ({ ...previous, text }))} />
      <ExtensionPicker projectId={projectId} sessionId={sessionId} skillScope={skillScope}
        sessionSkillIds={new Set()} draft={draft} selectionMode={mode}
        onChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
        editor={input} composing={keymap.composing} keyHandlerRef={pickerKeyHandlerRef} />
      <output id="draft">{JSON.stringify(draft)}</output>
      <output id="submissions">{JSON.stringify(submissions)}</output>
    </>;
  }

  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider><App /></TooltipProvider></QueryClientProvider>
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

for (const [locale, theme, width, height] of [
  ['zh-CN', 'classic', 1280, 800],
  ['en', 'midnight', 1440, 900],
  ['en', 'classic', 1280, 800],
  ['zh-CN', 'midnight', 1440, 900],
] as const) {
  test(`role picker uses explicit text, not file references (${locale}, ${theme})`, async ({
    page,
    mountBundle,
  }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const styles = [
      'styles/tokens.css',
      'styles/themes.css',
      'features/extensions/styles/completion.css',
    ]
      .map((file) => readFileSync(`${FRONTEND_ROOT}/src/${file}`, 'utf8'))
      .join('\n');
    await mountBundle({
      entryCode: ENTRY_CODE,
      serveHttp: false,
      format: 'iife',
      headHtml: `<style>${styles}\n* {box-sizing:border-box} #app {max-width:480px;margin:440px auto 0;overflow-wrap:anywhere}</style>`,
    });
    const input = page.getByRole('textbox');
    await expect(input).toBeVisible();
    await page.evaluate(
      `document.documentElement.dataset.theme='${theme}';window.fixture.roles();window.fixture.locale('${locale}')`,
    );
    await input.fill('@');
    await expect(page.getByRole('option', { selected: true })).toContainText('README');
    await input.fill('@agent-');
    const selected = page.getByRole('option', { selected: true });
    await expect(selected).toContainText('@agent-api');
    await input.press('ArrowDown');
    await expect(selected).toContainText('@agent-docs');
    await page.evaluate('window.fixture.lateFiles()');
    await expect(page.getByText('agent-test.ts')).toBeVisible();
    await expect(selected).toContainText('@agent-docs');
    await input.press('Enter');
    await expect(input).toHaveText('@agent-docs ');
    await expect(input.locator('[data-reference-kind]')).toHaveCount(0);
    await expect(input.locator('[data-agent-mention="docs"]')).toHaveText('@agent-docs');
    expect(await page.evaluate('window.fixture.references()')).toEqual([
      {
        kind: 'agent',
        text: '@agent-docs',
        start: 0,
        end: 11,
        binding: { slug: 'docs', id: 'docs', source: 'project_file', version: 'ver-1' },
      },
    ]);
    await input.fill('/agents');
    await expect(selected).toContainText('/agents');
    await input.press('Enter');
    const list = page.getByRole('listbox');
    await expect(list).toContainText(locale === 'en' ? 'Read-only' : '只读');
    await expect(list).toContainText(locale === 'en' ? 'Advisor' : '顾问');
    await expect(list).toContainText('ver-1');
    const contrast = await selected.evaluate((el) => {
      function light(color: string) {
        const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? [])
          .map((value) => Number(value) / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      const background = light(getComputedStyle(el).backgroundColor);
      const foreground = light(getComputedStyle(el).color);
      const muted = light(getComputedStyle(el.querySelector('small') ?? el).color);
      const card = light(getComputedStyle(el.closest('.ext-completion') ?? el).backgroundColor);
      return {
        card,
        ratios: [foreground, muted].map(
          (v) => (Math.max(v, background) + 0.05) / (Math.min(v, background) + 0.05),
        ),
      };
    });
    expect(contrast.card > 0.5).toBe(theme === 'classic');
    expect(Math.min(...contrast.ratios)).toBeGreaterThanOrEqual(4.5);
    await expect(page.getByRole('option', { name: /@agent-disabled/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(
      await list.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top >= 0,
      ),
    ).toBe(true);
    await input.press('Escape');
    await expect(list).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveText('/agents');
    await input.press('Enter');
    await page.getByRole('option', { name: /@agent-api/ }).click();
    await expect(input).toHaveText('@agent-api ');
    await expect(input).toBeFocused();
    expect(await page.evaluate('window.fixture.references()[0].binding')).toEqual({
      slug: 'api',
      id: 'api',
      source: 'project_file',
      version: 'ver-1',
    });
    await page.evaluate(`window.fixture.setText('请：@agent-api，@agent-api')`);
    await expect(
      page.locator('div[role=status] > div').filter({ hasText: /@agent-api/ }),
    ).toHaveCount(1);
    await input.fill('@agent-api ');
    await expect
      .poll(() =>
        page.evaluate(
          `Array.from(CSS.highlights.get('atelier-composer-agent')??[],range=>range.toString())`,
        ),
      )
      .toEqual(['@agent-api']);
    await expect(input.locator('[data-reference-kind]')).toHaveCount(0);
    await input.fill('@agent-missing ');
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /@agent-missing/ })
        .first(),
    ).toContainText(locale === 'en' ? 'Unavailable' : '未启用');
    for (const literal of ['` @agent-api', '```\n@agent-api', '> @agent-api']) {
      await page.evaluate(`window.fixture.setText(${JSON.stringify(literal)})`);
      await expect(list).toBeHidden();
    }
    await input.fill('/agents ');
    await input.press('Enter');
    await expect(list).toBeVisible();
    await page.getByRole('option', { name: /@agent-api/ }).click();
    await expect(input).toHaveText('@agent-api ');
    await input.fill('review existing draft');
    await page.evaluate('window.fixture.browse()');
    await expect(list).toBeVisible();
    await expect(input).toHaveText('review existing draft');
    await input.press('ArrowDown');
    await expect(selected).toContainText('@agent-docs');
    await page.evaluate('window.fixture.refresh()');
    await expect(list).toContainText('ver-2');
    await expect(selected).toHaveCount(0);
    await input.press('Enter');
    await expect(input).toHaveText('review existing draft');
    await page.getByRole('option', { name: /@agent-api/ }).click();
    await expect(input).toHaveText('@agent-api review existing draft');
    await page.evaluate('window.fixture.edit()');
    await input.fill('@agent-api');
    const editableRole = page.getByRole('option', { name: /@agent-api/ });
    await expect(editableRole).toHaveAttribute('aria-disabled', 'false');
    await editableRole.click();
    await expect(input).toHaveText('@agent-api ');
    expect(await page.evaluate('window.fixture.references()[0].binding.slug')).toEqual('api');
    await expect(page.locator('#submissions')).toHaveText('[]');
    expect(errors).toEqual([]);
  });
}

test('same-name root file stays a file beside a role, and refreshing does not rebind a pick', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({ entryCode: ENTRY_CODE, serveHttp: false, format: 'iife' });
  const input = page.getByRole('textbox');
  await expect(input).toBeVisible();
  await page.evaluate('window.fixture.roles(); window.fixture.rootFile()');
  await input.fill('@agent-api');
  await expect(page.getByRole('option', { selected: true })).toContainText('@agent-api');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveText('@./agent-api ');
  await expect(input.locator('[data-reference-kind="file"]')).toHaveText('@./agent-api');
  await expect(page.locator('div[role=status] > div')).toHaveCount(0);
  await input.fill('@agent-');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveText('@agent-docs ');
  await page.evaluate('window.fixture.refresh(); window.fixture.browse()');
  await expect(page.getByRole('listbox')).toContainText('ver-2');
  expect(await page.evaluate('window.fixture.references()[0].binding.version')).toBe('ver-1');
  await expect(page.locator('div[role=status] > div')).toContainText(/重新选择|Select it again/);
});

test('catalog failure keeps the draft and retries in place without dispatch', async ({
  page,
  mountBundle,
}) => {
  let requests = 0;
  await mountBundle({
    entryCode: ENTRY_CODE.replace('client.setQueryData(catalogKey,catalog);', ''),
    serveHttp: true,
    format: 'iife',
    onRequest: (req, res) => {
      if (!req.url?.startsWith('/api/projects/project/subagents?mode=readonly'))
        return sendJsonResponse(res, 404, {});
      requests++;
      sendJsonResponse(
        res,
        200,
        requests === 1
          ? {}
          : {
              projectId: 'project',
              mode: 'readonly',
              previewOnly: true,
              complete: true,
              items: [],
              issues: [],
            },
      );
    },
  });
  const input = page.getByRole('textbox');
  await input.fill('/agents');
  await input.press('Enter');
  const list = page.getByRole('listbox');
  await expect(list).toContainText(/无法读取角色目录|Could not read/);
  await list.getByRole('button', { name: /重新加载|Reload/ }).click();
  await expect(list).toContainText(/未启用|Unavailable/);
  await expect(input).toHaveText('/agents');
  await expect(input).toBeFocused();
  await expect(page.locator('#submissions')).toHaveText('[]');
  expect(requests).toBe(2);
});
