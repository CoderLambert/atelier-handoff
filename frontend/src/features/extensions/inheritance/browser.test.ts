/**
 * @file 验证 Skill 继承设置和会话草稿的浏览器交互。
 * @implementation 使用 Chromium、合成页面和本地替身接口检查策略操作、草稿选择及语言切换。
 * @updated 2026-11-26T00:06:59+08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, type Page } from 'playwright-core';
import type {
  SkillInheritanceItem,
  SkillInheritancePatch,
} from '@shared/extensions/skill-inheritance';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path));

const host: SkillInheritanceItem = {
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
const missing = '90000000-0000-4000-8000-000000000002';
const legacy: SkillInheritanceItem = {
  ...host,
  description: 'A long legacy Skill description. '.repeat(30),
  id: '90000000-0000-4000-8000-000000000003',
  source: 'atelier',
  library: 'legacy',
  version: 3,
};
const installed: SkillInheritanceItem = {
  ...host,
  id: '90000000-0000-4000-8000-000000000004',
  source: 'atelier',
  library: 'global',
  version: 4,
};

async function fixtureBundle() {
  const root = fileURLToPath(new URL('../../../..', import.meta.url));
  const compiled = await build({
    absWorkingDir: root,
    stdin: {
      resolveDir: root,
      loader: 'tsx',
      contents: `
        import React, { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { uiI18n } from '@/i18n';
        import { Composer } from '@features/chat/composer/composer';
        import ExtensionsPage from '@features/extensions';
        const project = {id:'alpha', name:'Fixture project', path:'/mock', available:true};
        const snapshot = {project, session:{id:'session-alpha',projectId:project.id,status:'active'}, messages:[], attachments:[],
          runs:[{id:'active',status:'running',startedAt:'2026-11-25T00:00:00Z',config:{},extensions:[{id:${JSON.stringify(host.id)},name:'fixture-notes',kind:'skill',version:2}]}]};
        function App() {
          const [draft, setDraft] = useState({mode:'edit', text:'Keep original text', contextPaths:[], attachmentIds:[],
            executionPreference:'native-v1',extensionSelections:[{id:${JSON.stringify(missing)},version:1}]});
          const [sent, setSent] = useState(0);
          return <>
            <ExtensionsPage projects={[project]}/>
            <button type="button" onClick={() => setDraft(d => ({...d, approvalMode:'automatic', executionPreference:'project-v1'}))}>Automatic fixture mode</button>
            <button type="button" onClick={() => setDraft(d => ({...d, approvalMode:undefined, executionPreference:'project-v1'}))}>Controlled fixture mode</button>
            <button type="button" onClick={() => setDraft(d => ({...d, extensionSelections:[...d.extensionSelections, {id:${JSON.stringify(host.id)},version:2}]}))}>Restore saved fixture selection</button>
            <button type="button" onClick={() => void uiI18n.changeLanguage('zh-CN')}>中文</button>
            <Composer snapshot={snapshot} draft={draft} getDraft={() => draft} nativeExecution submitting={false}
              defaultModel="fixture" onDraftChange={setDraft} onRemoveQuote={() => {}} onModeChange={() => {}}
              onModelChange={() => {}} onEffortChange={() => {}} onStop={() => {}}
              onSend={async () => setSent(s => s + 1)}/>
            <output id="draft">{JSON.stringify(draft)}</output><output id="sent">{sent}</output>
          </>;
        }
        uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
          <QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>));
      `,
    },
    tsconfig: `${root}/tsconfig.json`,
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    loader: { '.css': 'empty' },
  });
  const bundle = compiled.outputFiles[0]?.text;
  assert.ok(bundle);
  return bundle;
}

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

test(
  'inheritance controls keep host policy, restrictions and explicit slash selections independent',
  { skip: !browserPath, timeout: 45_000 },
  async () => {
    const bundle = await fixtureBundle();
    const css = ['../../../components/ui/overlay.css', './inheritance.css']
      .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))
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
    const server = createServer((request, response) => {
      void (async () => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        function json(value: unknown, status = 200) {
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(value));
        }
        if (url.pathname === '/bundle.js') {
          response.writeHead(200, { 'Content-Type': 'text/javascript' });
          response.end(bundle);
        } else if (url.pathname === '/fixture.css') {
          response.writeHead(200, { 'Content-Type': 'text/css' });
          // The fixture bundles no Tailwind utilities; provide the shared Dialog positioning classes.
          response.end(`${css}
*, ::before, ::after { box-sizing: border-box; }
          p { margin: 0; } .react-dialog, .react-dialog-overlay { position: fixed; }
          .react-dialog-overlay { inset: 0; }`);
        } else if (url.pathname === '/api/skill-inheritance') {
          if (request.method === 'PATCH') {
            let body = '';
            for await (const chunk of request) body += chunk;
            const patch: SkillInheritancePatch = JSON.parse(body);
            mutations.push({ scope: url.search, patch });
            if (patch.type === 'global') enabled = patch.enabled;
            if (patch.type === 'host') mode = patch.mode;
            if (patch.type === 'session') {
              if (failOnce) {
                failOnce = false;
                json({ error: { code: 'CONFLICT' } }, 409);
                return;
              }
              if (patch.id === legacy.id) legacyOverride = patch.mode;
              else if (patch.id === host.id) override = patch.mode;
            }
          } else {
            queries.push(url.search);
          }
          const session = url.searchParams.has('sessionId');
          const automatic = url.searchParams.has('automatic');
          const native = url.searchParams.has('native');
          if (automatic && native) return json({ error: { code: 'CONFLICT' } }, 400);
          if (automatic && failAutomaticPreview && request.method === 'GET') {
            await automaticPreviewGate;
            return json({ error: { code: 'CONFLICT' } }, 503);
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
            ...host,
            mode,
            effective: reason ? 'off' : session && override === 'manual' ? 'manual' : mode,
            override: session ? override : 'follow',
            reason,
          };
          json({
            enabled,
            projectMode: 'follow',
            items:
              emptyAutomaticPreview && automatic
                ? []
                : session
                  ? [
                      item,
                      {
                        ...legacy,
                        mode: 'auto',
                        override: legacyOverride,
                        effective: legacyOverride === 'off' ? 'off' : 'auto',
                        reason: legacyOverride === 'off' ? 'session-off' : undefined,
                      },
                      { ...installed, auto: false, mode: 'manual', effective: 'manual' },
                    ]
                  : [item],
          });
        } else if (url.pathname === '/api/bootstrap') {
          json({ csrfToken: 'fixture-only', config: { gateway: 'http://localhost:1' } });
        } else if (url.pathname === '/api/config') {
          json({ config: { gateway: 'http://localhost:1' } });
        } else if (url.pathname.startsWith('/api/')) {
          json({ items: [] });
        } else {
          response.writeHead(200, { 'Content-Type': 'text/html' });
          response.end(
            '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="app"></div><script type="module" src="/bundle.js"></script>',
          );
        }
      })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      chromiumSandbox: true,
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(5000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${address.port}`);
      for (const name of ['Skill market', 'Import from a public source', 'Import Markdown']) {
        await page.getByRole('button', { name, exact: true }).waitFor();
      }
      assert.equal(
        await page.getByRole('combobox', { name: 'Local inheritance for this project' }).count(),
        0,
      );
      await page.getByRole('button', { name: 'Local inheritance', exact: true }).click();
      assert.equal(
        await page.getByRole('combobox', { name: 'Select the project for extensions' }).count(),
        0,
      );
      const master = page.getByRole('switch', { name: 'Inherit local Skills' });
      await master.waitFor();
      assert.equal(await master.isChecked(), false);
      const hostPolicy = page.getByRole('combobox', { name: 'Global policy for fixture-notes' });
      await hostPolicy.click();
      await page.getByRole('option', { name: 'Manual only' }).click();
      await hostPolicy.getByText('Manual only').waitFor();
      await page.getByText('Global inheritance is off.', { exact: true }).waitFor();
      assert.equal(await master.isChecked(), false);
      await master.press('Space');
      await page.waitForFunction(() => document.querySelector('[role="switch"]:checked') !== null);
      assert.deepEqual(mutations, [
        { scope: '', patch: { type: 'host', id: host.id, mode: 'manual' } },
        { scope: '', patch: { type: 'global', enabled: true } },
      ]);
      assert.equal(await page.getByRole('button', { name: 'Session Skills' }).count(), 0);
      const { input, menu, openPolicy } = sessionControls(page);
      const option = (source: string) => menu.getByRole('option').filter({ hasText: source });
      await openPolicy();
      const dialog = page.getByRole('dialog', { name: 'Session Skills' });
      await dialog.getByText('Recorded on active run').waitFor();
      const draftGroup = dialog.getByRole('region', { name: 'In draft', exact: true });
      const availableGroup = dialog.getByRole('region', { name: 'Available', exact: true });
      const unavailableGroup = dialog.getByRole('region', { name: 'Unavailable', exact: true });
      await draftGroup
        .getByText('This draft selection is no longer valid.', { exact: false })
        .waitFor();
      const duplicates = availableGroup.getByRole('listitem').filter({ hasText: 'fixture-notes' });
      assert.equal(await duplicates.count(), 3);
      assert.equal(await duplicates.getByText('Local user directory', { exact: true }).count(), 1);
      assert.equal(await duplicates.getByText('Atelier-installed', { exact: true }).count(), 2);
      assert.equal(await dialog.getByText('Workspace directory', { exact: true }).count(), 0);
      const expand = availableGroup.getByRole('button', { name: 'Show full description' });
      await expand.waitFor();
      const description = dialog
        .locator('.session-skills-description > p')
        .filter({ hasText: 'A long legacy' });
      const collapsedHeight = await description.evaluate((element) => element.clientHeight);
      await expand.press('Enter');
      const collapse = availableGroup.getByRole('button', { name: 'Show less' });
      assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
      assert.ok((await description.evaluate((element) => element.clientHeight)) > collapsedHeight);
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
            fits:
              element.scrollWidth <= element.clientWidth && list.scrollWidth <= list.clientWidth,
            scrolled: list.scrollTop > 0,
            headerStill: header.getBoundingClientRect().top === headerTop,
            dialogStill:
              element.getBoundingClientRect().top === dialogTop && element.scrollTop === 0,
            columns: getComputedStyle(row).gridTemplateColumns.split(' ').length,
          };
        });
        assert.equal(layout.fits, true);
        assert.equal(layout.headerStill && layout.dialogStill, true);
        assert.equal(layout.columns, width === 375 ? 1 : 2);
        if (width === 375) assert.equal(layout.scrolled, true);
      }
      await collapse.press('Space');
      await expand.waitFor();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
      await input.fill('please /fixture');
      await menu.waitFor({ state: 'hidden' });
      await input.fill('/fixture');
      for (const source of ['Local user directory', 'Global Skill', 'Legacy project Skill']) {
        await option(source).waitFor();
      }
      assert.equal(await option('Workspace directory').count(), 0);
      await option('Local user directory').click();
      await input.press('End');
      await input.pressSequentially('notes argument');
      assert.equal(await input.textContent(), '/fixture-notes notes argument');
      const readDraft = async () =>
        JSON.parse((await page.locator('#draft').textContent()) ?? '{}');
      const expectedReference = (item: SkillInheritanceItem) => ({
        kind: 'skill',
        text: '/fixture-notes',
        start: 0,
        end: '/fixture-notes'.length,
        id: item.id,
        version: item.version,
      });
      assert.deepEqual((await readDraft()).composerReferences, [expectedReference(host)]);
      assert.deepEqual((await readDraft()).extensionSelections, [{ id: missing, version: 1 }]);
      await page.getByRole('button', { name: 'Restore saved fixture selection' }).click();
      await openPolicy();
      await dialog.getByRole('button', { name: `Remove ${missing} from draft` }).click();
      assert.equal(await page.locator('#sent').textContent(), '0');
      const restriction = dialog.getByRole('combobox', {
        name: 'Session restriction for fixture-notes (Local user directory)',
      });
      await restriction.click();
      await page.getByRole('option', { name: 'Off', exact: true }).click();
      await dialog.getByRole('alert').waitFor();
      await restriction.getByText('Follow parent policy').waitFor();
      await restriction.click();
      await page.getByRole('option', { name: 'Off', exact: true }).click();
      await draftGroup.getByText('Disabled for this session.').waitFor();
      await draftGroup.getByText('Selection expired').waitFor();
      await dialog
        .getByRole('button', { name: 'Remove fixture-notes (Local user directory) from draft' })
        .click();
      assert.deepEqual(
        JSON.parse((await page.locator('#draft').textContent()) ?? '{}').extensionSelections,
        [],
      );
      await unavailableGroup.getByText('Disabled for this session.').waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'prompt-input');
      await input.fill('/fixture');
      await option('Global Skill').waitFor();
      await option('Legacy project Skill').waitFor();
      assert.equal(await option('Local user directory').count(), 0); // Restricted earlier in this session.
      await openPolicy();
      await restriction.click();
      await page.getByRole('option', { name: 'Follow parent policy' }).click();
      await availableGroup.getByText('Local user directory', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'Controlled fixture mode' }).click();
      await openPolicy();
      await dialog.getByText('Available only in Native trust mode.').waitFor();
      assert.equal(await restriction.isDisabled(), true);
      assert.equal(await dialog.getByRole('button', { name: /Add .* to draft/ }).count(), 0);
      assert.ok(queries.includes('?sessionId=session-alpha&native=1'));
      assert.ok(queries.includes('?sessionId=session-alpha'));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await input.fill('/fixture');
      await option('Global Skill').waitFor();
      await option('Legacy project Skill').waitFor();
      assert.equal(await option('Workspace directory').count(), 0);
      await option('Global Skill').click();
      assert.equal(await input.textContent(), '/fixture-notes ');
      assert.deepEqual((await readDraft()).composerReferences, [expectedReference(installed)]);
      assert.deepEqual((await readDraft()).extensionSelections, []);

      await page.getByRole('button', { name: 'Automatic fixture mode' }).click();
      await openPolicy();
      await dialog.getByRole('status').filter({ hasText: 'Loading Skill availability' }).waitFor();
      releaseAutomaticPreview();
      await dialog
        .getByRole('alert')
        .filter({ hasText: 'Couldn’t load Skill availability' })
        .waitFor();
      failAutomaticPreview = false;
      await dialog.getByRole('button', { name: 'Reload' }).click();
      await availableGroup.getByText('Version 3', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await input.fill('/fixture');
      await option('Legacy project Skill').waitFor();
      assert.equal(await option('Local user directory').count(), 0);
      assert.equal(await option('Workspace directory').count(), 0);
      await option('Legacy project Skill').click();
      await openPolicy();
      const legacyPolicy = availableGroup
        .getByRole('listitem')
        .filter({ hasText: 'Version 3' })
        .getByRole('combobox');
      await legacyPolicy.click();
      await page.getByRole('option', { name: 'Off', exact: true }).click();
      await dialog.getByText('Disabled for this session.').waitFor();
      const automaticScope = '?sessionId=session-alpha&automatic=1';
      assert.ok(queries.includes(automaticScope));
      assert.deepEqual(mutations.at(-1), {
        scope: automaticScope,
        patch: { type: 'session', id: legacy.id, mode: 'off' },
      });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'Controlled fixture mode' }).click();
      await page.getByRole('button', { name: '中文', exact: true }).click();
      await openPolicy('本会话 Skills');
      await page
        .getByRole('dialog', { name: '本会话 Skills' })
        .getByText('仅在本机信任模式下可用。')
        .waitFor();
      assert.equal(await page.locator('#sent').textContent(), '0');

      emptyAutomaticPreview = true;
      const emptyPage = await browser.newPage();
      await emptyPage.goto(`http://127.0.0.1:${address.port}`);
      await emptyPage.getByRole('button', { name: 'Automatic fixture mode' }).click();
      await sessionControls(emptyPage).openPolicy();
      const emptyDialog = emptyPage.getByRole('dialog', { name: 'Session Skills' });
      await emptyDialog.getByRole('button', { name: `Remove ${missing} from draft` }).click();
      await emptyDialog.getByText('No Skills in this session.').waitFor();
      assert.equal(await emptyDialog.getByRole('region').count(), 0);
      await emptyPage.close();
      assert.deepEqual(errors, []);
    } finally {
      releaseAutomaticPreview();
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
