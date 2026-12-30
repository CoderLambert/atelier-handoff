/**
 * @file 验证 Skill 继承设置和会话草稿的浏览器交互（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 与本地替身接口检查策略操作、草稿选择、响应式布局及语言切换。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';
import type {
  SkillInheritanceItem,
  SkillInheritancePatch,
} from '@shared/extensions/skill-inheritance';

const HOST: SkillInheritanceItem = {
  id: '90000000-0000-4000-8000-000000000001',
  name: 'fixture-notes',
  description: 'Synthetic Skill',
  version: 2,
  source: 'host',
  mode: 'off',
  effective: 'off',
  override: 'follow',
  manual: true,
  auto: true,
};
const MISSING = '90000000-0000-4000-8000-000000000002';
const LEGACY: SkillInheritanceItem = {
  ...HOST,
  description: 'A long legacy Skill description. '.repeat(30),
  id: '90000000-0000-4000-8000-000000000003',
  source: 'atelier',
  library: 'legacy',
  version: 3,
};
const INSTALLED: SkillInheritanceItem = {
  ...HOST,
  id: '90000000-0000-4000-8000-000000000004',
  source: 'atelier',
  library: 'global',
  version: 4,
};

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { uiI18n } from '@/i18n';
  import { Composer } from '@features/chat/composer/composer';
  import ExtensionsPage from '@features/extensions';
  const project = {id:'alpha', name:'Fixture project', path:'/mock', available:true};
  const snapshot = {project, session:{id:'session-alpha',projectId:project.id,status:'active'}, messages:[], attachments:[],
    runs:[{id:'active',status:'running',startedAt:'2026-11-25T00:00:00Z',config:{},extensions:[{id:${JSON.stringify(HOST.id)},name:'fixture-notes',kind:'skill',version:2}]}]};
  function App() {
    const [draft, setDraft] = useState({mode:'edit', text:'Keep original text', contextPaths:[], attachmentIds:[],
      executionPreference:'native-v1',extensionSelections:[{id:${JSON.stringify(MISSING)},version:1}]});
    const [sent, setSent] = useState(0);
    return <>
      <ExtensionsPage projects={[project]}/>
      <button type="button" onClick={() => setDraft(d => ({...d, approvalMode:'automatic', executionPreference:'project-v1'}))}>Automatic fixture mode</button>
      <button type="button" onClick={() => setDraft(d => ({...d, approvalMode:undefined, executionPreference:'project-v1'}))}>Controlled fixture mode</button>
      <button type="button" onClick={() => setDraft(d => ({...d, extensionSelections:[...d.extensionSelections, {id:${JSON.stringify(HOST.id)},version:2}]}))}>Restore saved fixture selection</button>
      <button type="button" onClick={() => void uiI18n.changeLanguage('zh-CN')}>中文</button>
      <Composer snapshot={snapshot} draft={draft} getDraft={() => draft} nativeExecution submitting={false}
        defaultModel="fixture" onDraftChange={setDraft} onRemoveQuote={() => {}} onModeChange={() => {}}
        onModelChange={() => {}} onEffortChange={() => {}} onStop={() => {}}
        onSend={async () => setSent(s => s + 1)}/>
      <output id="draft">{JSON.stringify(draft)}</output><output id="sent">{sent}</output>
    </>;
  }
  uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}><TooltipProvider><App /></TooltipProvider></QueryClientProvider>));
`;

function sessionControls(page: Page) {
  const input = page.locator('#prompt-input');
  const menu = page.getByRole('listbox', { name: /Choose a command or Skill|选择命令或 Skill/ });
  return {
    input,
    menu,
    async openPolicy(name = 'Session Skills') {
      await input.press('ControlOrMeta+a');
      await input.press('Backspace');
      await input.pressSequentially('/session-skills');
      await menu.getByRole('option').filter({ hasText: name }).click();
    },
  };
}

test('inheritance controls keep host policy, restrictions and explicit slash selections independent', async ({
  page,
  context,
  mountBundle,
}) => {
  const css = [
    path.join(FRONTEND_ROOT, 'src', 'components', 'ui', 'overlay.css'),
    path.join(FRONTEND_ROOT, 'src', 'features', 'extensions', 'inheritance', 'inheritance.css'),
  ]
    .map((filePath) => readFileSync(filePath, 'utf8'))
    .join('\n');

  let enabled = false;
  let mode: SkillInheritanceItem['mode'] = 'off';
  let override: SkillInheritanceItem['override'] = 'follow';
  let legacyOverride: SkillInheritanceItem['override'] = 'follow';
  let failOnce = true;
  let failAutomaticPreview = true;
  let emptyAutomaticPreview = false;
  let releaseAutomaticPreview: () => void = () => {};
  const automaticPreviewGate = new Promise<void>((resolve) => {
    releaseAutomaticPreview = resolve;
  });
  const mutations: { scope: string; patch: SkillInheritancePatch }[] = [];
  const queries: string[] = [];

  const mounted = await mountBundle({
    entryCode: ENTRY_CODE,
    headHtml: '<link rel="stylesheet" href="/fixture.css">',
    async onRequest(req, res, url) {
      if (url.pathname === '/fixture.css') {
        res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
        res.end(
          `${css}\n*, ::before, ::after { box-sizing: border-box; }\np { margin: 0; } .react-dialog, .react-dialog-overlay { position: fixed; }\n.react-dialog-overlay { inset: 0; }`,
        );
        return;
      }
      if (url.pathname === '/api/skill-inheritance') {
        if (req.method === 'PATCH') {
          const patch = (await readJsonBody(req)) as unknown as SkillInheritancePatch;
          mutations.push({ scope: url.search, patch });
          if (patch.type === 'global') enabled = patch.enabled;
          if (patch.type === 'host') mode = patch.mode;
          if (patch.type === 'session') {
            if (failOnce) {
              failOnce = false;
              sendJsonResponse(res, 409, { error: { code: 'CONFLICT' } });
              return;
            }
            if (patch.id === LEGACY.id) legacyOverride = patch.mode;
            else if (patch.id === HOST.id) override = patch.mode;
          }
        } else {
          queries.push(url.search);
        }
        const session = url.searchParams.has('sessionId');
        const automatic = url.searchParams.has('automatic');
        const native = url.searchParams.has('native');
        if (automatic && native) {
          sendJsonResponse(res, 400, { error: { code: 'CONFLICT' } });
          return;
        }
        if (automatic && failAutomaticPreview && req.method === 'GET') {
          await automaticPreviewGate;
          sendJsonResponse(res, 503, { error: { code: 'CONFLICT' } });
          return;
        }
        const reason = !enabled
          ? 'global-off'
          : session && !native
            ? 'not-native'
            : mode === 'off'
              ? 'disabled'
              : session && override === 'off'
                ? 'session-off'
                : undefined;
        const item: SkillInheritanceItem = {
          ...HOST,
          mode,
          effective: reason ? 'off' : session && override === 'manual' ? 'manual' : mode,
          override: session ? override : 'follow',
          reason,
        };
        sendJsonResponse(res, 200, {
          enabled,
          projectMode: 'follow',
          items:
            emptyAutomaticPreview && automatic
              ? []
              : session
                ? [
                    item,
                    {
                      ...LEGACY,
                      mode: 'auto',
                      override: legacyOverride,
                      effective: legacyOverride === 'off' ? 'off' : 'auto',
                      reason: legacyOverride === 'off' ? 'session-off' : undefined,
                    },
                    { ...INSTALLED, auto: false, mode: 'manual', effective: 'manual' },
                  ]
                : [item],
        });
        return;
      }
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
          csrfToken: 'fixture-only',
          config: { gateway: 'http://localhost:1' },
        });
        return;
      }
      if (url.pathname === '/api/config') {
        sendJsonResponse(res, 200, { config: { gateway: 'http://localhost:1' } });
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onBeforeClose() {
      releaseAutomaticPreview();
    },
  });

  for (const name of ['Skill market', 'Import from a public source', 'Import Markdown']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(
    page.getByRole('combobox', { name: 'Local inheritance for this project' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Local inheritance', exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: 'Select the project for extensions' }),
  ).toHaveCount(0);
  const master = page.getByRole('switch', { name: 'Inherit local Skills' });
  await expect(master).toBeVisible();
  await expect(master).not.toBeChecked();
  const hostPolicy = page.getByRole('combobox', { name: 'Global policy for fixture-notes' });
  await hostPolicy.click();
  await page.getByRole('option', { name: 'Manual only' }).click();
  await expect(hostPolicy.getByText('Manual only')).toBeVisible();
  await expect(page.getByText('Global inheritance is off.', { exact: true })).toBeVisible();
  await expect(master).not.toBeChecked();
  await master.press('Space');
  await expect(master).toBeChecked();
  expect(mutations).toEqual([
    { scope: '', patch: { type: 'host', id: HOST.id, mode: 'manual' } },
    { scope: '', patch: { type: 'global', enabled: true } },
  ]);
  await expect(page.getByRole('button', { name: 'Session Skills' })).toHaveCount(0);

  const { input, menu, openPolicy } = sessionControls(page);
  const option = (source: string) => menu.getByRole('option').filter({ hasText: source });
  await openPolicy();
  const dialog = page.getByRole('dialog', { name: 'Session Skills' });
  await expect(dialog.getByText('Recorded on active run')).toBeVisible();
  const draftGroup = dialog.getByRole('region', { name: 'In draft', exact: true });
  const availableGroup = dialog.getByRole('region', { name: 'Available', exact: true });
  const unavailableGroup = dialog.getByRole('region', { name: 'Unavailable', exact: true });
  await expect(
    draftGroup.getByText('This draft selection is no longer valid.', { exact: false }),
  ).toBeVisible();
  const duplicates = availableGroup.getByRole('listitem').filter({ hasText: 'fixture-notes' });
  await expect(duplicates).toHaveCount(3);
  await expect(duplicates.getByText('Local user directory', { exact: true })).toHaveCount(1);
  await expect(duplicates.getByText('Atelier-installed', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('Workspace directory', { exact: true })).toHaveCount(0);

  const expand = availableGroup.getByRole('button', { name: 'Show full description' });
  await expect(expand).toBeVisible();
  const description = dialog
    .locator('.session-skills-description > p')
    .filter({ hasText: 'A long legacy' });
  const collapsedHeight = await description.evaluate((element) => element.clientHeight);
  await expand.press('Enter');
  const collapse = availableGroup.getByRole('button', { name: 'Show less' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  expect(await description.evaluate((element) => element.clientHeight)).toBeGreaterThan(
    collapsedHeight,
  );

  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 600 : 900 });
    const layout = await dialog.evaluate((element) => {
      const header = element.querySelector('.session-skills-header');
      const list = element.querySelector('.session-skills-scroll');
      const row = element.querySelector('.session-skills-row');
      if (!header || !list || !row) throw new Error('Missing Skill dialog layout');
      const headerTop = header.getBoundingClientRect().top;
      const dialogTop = element.getBoundingClientRect().top;
      list.scrollTop = list.scrollHeight;
      return {
        fits: element.scrollWidth <= element.clientWidth && list.scrollWidth <= list.clientWidth,
        scrolled: list.scrollTop > 0,
        headerStill: header.getBoundingClientRect().top === headerTop,
        dialogStill: element.getBoundingClientRect().top === dialogTop && element.scrollTop === 0,
        columns: getComputedStyle(row).gridTemplateColumns.split(' ').length,
      };
    });
    expect(layout.fits).toBe(true);
    expect(layout.headerStill && layout.dialogStill).toBe(true);
    expect(layout.columns).toBe(width === 375 ? 1 : 2);
    if (width === 375) expect(layout.scrolled).toBe(true);
  }

  await collapse.press('Space');
  await expect(expand).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
  await input.fill('please /fixture');
  await expect(menu).toBeHidden();
  await input.fill('/fixture');
  for (const source of ['Local user directory', 'Global Skill', 'Legacy project Skill']) {
    await expect(option(source)).toBeVisible();
  }
  await expect(option('Workspace directory')).toHaveCount(0);
  await option('Local user directory').click();
  await input.press('End');
  await input.pressSequentially('notes argument');
  await expect(input).toHaveText('/fixture-notes notes argument');

  const readDraft = async () =>
    JSON.parse((await page.locator('#draft').textContent()) ?? '{}') as {
      composerReferences?: unknown[];
      extensionSelections?: unknown[];
    };
  const expectedReference = (item: SkillInheritanceItem) => ({
    kind: 'skill',
    text: '/fixture-notes',
    start: 0,
    end: '/fixture-notes'.length,
    id: item.id,
    version: item.version,
  });
  expect((await readDraft()).composerReferences).toEqual([expectedReference(HOST)]);
  expect((await readDraft()).extensionSelections).toEqual([{ id: MISSING, version: 1 }]);

  await page.getByRole('button', { name: 'Restore saved fixture selection' }).click();
  await openPolicy();
  await dialog.getByRole('button', { name: `Remove ${MISSING} from draft` }).click();
  await expect(page.locator('#sent')).toHaveText('0');
  const restriction = dialog.getByRole('combobox', {
    name: 'Session restriction for fixture-notes (Local user directory)',
  });
  await restriction.click();
  await page.getByRole('option', { name: 'Off', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(restriction.getByText('Follow parent policy')).toBeVisible();
  await restriction.click();
  await page.getByRole('option', { name: 'Off', exact: true }).click();
  await expect(draftGroup.getByText('Disabled for this session.')).toBeVisible();
  await expect(draftGroup.getByText('Selection expired')).toBeVisible();
  await dialog
    .getByRole('button', { name: 'Remove fixture-notes (Local user directory) from draft' })
    .click();
  expect((await readDraft()).extensionSelections).toEqual([]);
  await expect(unavailableGroup.getByText('Disabled for this session.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
  await input.fill('/fixture');
  await expect(option('Global Skill')).toBeVisible();
  await expect(option('Legacy project Skill')).toBeVisible();
  await expect(option('Local user directory')).toHaveCount(0);

  await openPolicy();
  await restriction.click();
  await page.getByRole('option', { name: 'Follow parent policy' }).click();
  await expect(availableGroup.getByText('Local user directory', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Controlled fixture mode' }).click();
  await openPolicy();
  await expect(dialog.getByText('Available only in Native trust mode.')).toBeVisible();
  await expect(restriction).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /Add .* to draft/ })).toHaveCount(0);
  expect(queries).toContain('?sessionId=session-alpha&native=1');
  expect(queries).toContain('?sessionId=session-alpha');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await input.fill('/fixture');
  await expect(option('Global Skill')).toBeVisible();
  await expect(option('Legacy project Skill')).toBeVisible();
  await expect(option('Workspace directory')).toHaveCount(0);
  await option('Global Skill').click();
  await expect(input).toHaveText('/fixture-notes ');
  expect((await readDraft()).composerReferences).toEqual([expectedReference(INSTALLED)]);
  expect((await readDraft()).extensionSelections).toEqual([]);

  await page.getByRole('button', { name: 'Automatic fixture mode' }).click();
  await openPolicy();
  await expect(
    dialog.getByRole('status').filter({ hasText: 'Loading Skill availability' }),
  ).toBeVisible();
  releaseAutomaticPreview();
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'Couldn’t load Skill availability' }),
  ).toBeVisible();
  failAutomaticPreview = false;
  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(availableGroup.getByText('Version 3', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await input.fill('/fixture');
  await expect(option('Legacy project Skill')).toBeVisible();
  await expect(option('Local user directory')).toHaveCount(0);
  await expect(option('Workspace directory')).toHaveCount(0);
  await option('Legacy project Skill').click();
  await openPolicy();
  const legacyPolicy = availableGroup
    .getByRole('listitem')
    .filter({ hasText: 'Version 3' })
    .getByRole('combobox');
  await legacyPolicy.click();
  await page.getByRole('option', { name: 'Off', exact: true }).click();
  await expect(dialog.getByText('Disabled for this session.')).toBeVisible();
  const automaticScope = '?sessionId=session-alpha&automatic=1';
  expect(queries).toContain(automaticScope);
  expect(mutations.at(-1)).toEqual({
    scope: automaticScope,
    patch: { type: 'session', id: LEGACY.id, mode: 'off' },
  });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Controlled fixture mode' }).click();
  await page.getByRole('button', { name: '中文', exact: true }).click();
  await openPolicy('本会话 Skills');
  await expect(
    page.getByRole('dialog', { name: '本会话 Skills' }).getByText('仅在本机信任模式下可用。'),
  ).toBeVisible();
  await expect(page.locator('#sent')).toHaveText('0');

  emptyAutomaticPreview = true;
  const emptyPage = await context.newPage();
  try {
    await emptyPage.goto(`${mounted.origin ?? ''}/`);
    await emptyPage.getByRole('button', { name: 'Automatic fixture mode' }).click();
    await sessionControls(emptyPage).openPolicy();
    const emptyDialog = emptyPage.getByRole('dialog', { name: 'Session Skills' });
    await emptyDialog.getByRole('button', { name: `Remove ${MISSING} from draft` }).click();
    await expect(emptyDialog.getByText('No Skills in this session.')).toBeVisible();
    await expect(emptyDialog.getByRole('region')).toHaveCount(0);
  } finally {
    await emptyPage.close();
  }
  expect(mounted.pageErrors).toEqual([]);
});
