/**
 * @file 验证应用 Skill 库与项目扩展的路由隔离。
 * @implementation 用 Chromium 和 HTTP 替身实测无项目 CRUD、市场安装、旧项复制冲突及对话项目。
 * @updated 2026-11-30T02:14:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import type { Extension } from '@shared/types';
import type { PublicEntry } from '@shared/extensions/public-extensions';

const browserPath = [process.env.ATELIER_TEST_CHROMIUM, '/usr/bin/chromium'].find(
  (path) => path && existsSync(path),
);

const reservedScope = 'fixture-global-not-a-project';
const legacySkill = {
  id: 'legacy',
  projectId: 'alpha',
  name: 'legacy-skill',
  description: '',
  body: '# Legacy',
  kind: 'skill',
  source: 'manual',
  version: 7,
  enabled: true,
  supported: true,
  userInvocable: true,
} satisfies Extension;
const catalogEntry = {
  kind: 'skill',
  name: 'market-skill',
  key: 'demo/example',
  location: 'skillhub:demo/example',
  description: 'Skill from the fixture market',
  body: '# Example',
  revision: 'market-v1',
} satisfies PublicEntry;

test(
  'app library is project-independent, but legacy copy and chat use real project identifiers',
  {
    skip: !browserPath,
    timeout: 40_000,
  },
  async () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const built = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
        import React, { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { uiI18n } from '@/i18n';
        import ExtensionsPage from '@features/extensions';
        const projects = ['alpha', 'beta'].map(id => ({ id, name: id, path: '/fixture/' + id, available: true }));
        function Fixture() {
          const [hasProjects, setHasProjects] = useState(false);
          const [chat, setChat] = useState('');
          return <>
            <button onClick={() => setHasProjects(true)}>Add fixture projects</button>
            <button onClick={() => void uiI18n.changeLanguage('zh-CN')}>中文</button>
            <output>{chat}</output>
            <ExtensionsPage projects={hasProjects ? projects : []} projectId="beta" onStartSkill={async (projectId, selection) => setChat(projectId + ':' + selection.id + ':' + selection.version)} />
          </>;
        }
        uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <Fixture />
          </QueryClientProvider>
        ));
      `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      loader: { '.css': 'empty' },
    });
    const bundle = built.outputFiles[0]?.contents;
    assert.ok(bundle);
    const server = createServer((request, response) => {
      const script = request.url === '/bundle.js';
      response.setHeader('Content-Type', script ? 'text/javascript' : 'text/html');
      response.end(
        script
          ? bundle
          : '<!doctype html><meta charset="utf-8"><div id="app"></div><script type="module" src="/bundle.js"></script>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(5000);
      const requests: { method: string; path: string; body: unknown }[] = [];
      const skills = new Map<string, Extension>();
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.route('**/api/**', async (route) => {
        const request = route.request();
        const { pathname, search, searchParams } = new URL(request.url());
        const method = request.method();
        const body: unknown = request.postDataJSON();
        requests.push({ method, path: pathname + search, body });
        if (pathname === '/api/bootstrap') return route.fulfill({ json: { csrfToken: 'fixture' } });
        if (pathname === '/api/skills' && method === 'GET')
          return route.fulfill({ json: { items: [...skills.values()] } });
        if (pathname === '/api/skills' && method === 'POST') {
          const item = {
            ...legacySkill,
            id: 'new-app-skill',
            projectId: reservedScope,
            name: 'new-skill',
            version: 1,
            autoInvoke: false,
          };
          skills.set(item.id, item);
          return route.fulfill({ json: { item } });
        }
        if (pathname === '/api/skills/new-app-skill') {
          const item = skills.get('new-app-skill');
          if (!item) return route.fulfill({ status: 404 });
          if (method === 'PATCH') {
            const saved = { ...item, enabled: false, version: 2 };
            skills.set(item.id, saved);
            return route.fulfill({ json: { item: saved } });
          }
          if (method === 'DELETE' && searchParams.get('version') === '2') {
            skills.delete(item.id);
            return route.fulfill({ json: { ok: true } });
          }
        }
        if (pathname === '/api/skills/skillhub-search') {
          return route.fulfill({
            json: {
              items: [
                {
                  source: catalogEntry.location,
                  coordinate: catalogEntry.key,
                  title: 'Example Market Skill',
                  version: '1',
                  description: catalogEntry.description,
                },
              ],
            },
          });
        }
        if (pathname === '/api/skills/public-preview')
          return route.fulfill({ json: { items: [catalogEntry] } });
        if (pathname === '/api/skills/public-import') {
          const item = {
            ...legacySkill,
            id: 'market-app-skill',
            projectId: reservedScope,
            name: catalogEntry.name,
            version: 1,
            autoInvoke: false,
            origin: {
              location: catalogEntry.location,
              key: catalogEntry.key,
              revision: catalogEntry.revision,
            },
          };
          skills.set(item.id, item);
          return route.fulfill({ json: { item, changed: true } });
        }
        if (pathname === '/api/skills/copy-from-project') {
          if (
            JSON.stringify(body) ===
            JSON.stringify({ projectId: 'alpha', id: 'legacy-market', version: 8 })
          ) {
            return route.fulfill({
              status: 409,
              json: { error: { code: 'EXTENSION_NAME_TAKEN' } },
            });
          }
          const item = {
            ...legacySkill,
            id: 'copied-app-skill',
            projectId: reservedScope,
            version: 1,
            autoInvoke: false,
            copiedFrom: { id: legacySkill.id, version: legacySkill.version },
          };
          skills.set(item.id, item);
          return route.fulfill({ json: { item } });
        }
        if (method === 'GET' && pathname === '/api/projects/alpha/extensions') {
          return route.fulfill({
            json: {
              items: [
                legacySkill,
                { ...legacySkill, id: 'legacy-market', name: catalogEntry.name, version: 8 },
                { ...legacySkill, id: 'project-command', name: 'project-command', kind: 'command' },
              ],
            },
          });
        }
        if (method === 'GET' && pathname === '/api/projects/beta/extensions')
          return route.fulfill({ json: { items: [] } });
        return route.fulfill({ status: 404 });
      });
      await page.goto(`http://127.0.0.1:${address.port}`);

      const projectSelector = page.getByRole('combobox', {
        name: /^(Select the project for extensions|Source project)$/,
      });
      const newSkill = page.getByRole('button', { name: 'New Skill', exact: true });
      await newSkill.waitFor();
      assert.equal(await projectSelector.count(), 0);
      await newSkill.click();
      const editor = page.getByRole('dialog', { name: 'New Skill' });
      await editor.getByText('Destination · App Skill library').waitFor();
      assert.equal(await editor.getByText('Configure tool bindings', { exact: true }).count(), 0);
      assert.equal(await editor.getByRole('switch').count(), 1);
      await editor.getByRole('textbox', { name: /^Name/ }).fill('new-skill');
      await editor.getByRole('textbox', { name: 'Markdown instruction body' }).fill('# New Skill');
      await editor.getByRole('button', { name: 'Save', exact: true }).click();
      const created = page.getByRole('article').filter({ hasText: 'new-skill' });
      await created.waitFor();
      assert.equal(await created.getByRole('button', { name: 'Use in chat' }).count(), 0);
      await created.getByRole('switch', { name: 'Disable new-skill' }).click();
      await created.getByRole('switch', { name: 'Enable new-skill' }).waitFor();
      await created.getByRole('button', { name: 'Delete', exact: true }).click();
      await page
        .getByRole('dialog', { name: 'Delete extension' })
        .getByRole('button', { name: 'Confirm delete' })
        .click();
      await created.waitFor({ state: 'detached' });

      await page.getByRole('button', { name: 'Skill market', exact: true }).click();
      const market = page.getByRole('dialog', { name: 'SkillHub market' });
      await market.getByRole('button', { name: /Example Market Skill/ }).click();
      await market.getByRole('button', { name: 'Import into app library' }).click();
      await market.getByText('Imported into the app library').waitFor();
      await page.keyboard.press('Escape');
      await market.waitFor({ state: 'detached' });
      assert.equal(
        requests.some(({ path }) => path.startsWith('/api/projects/')),
        false,
      );

      await page.getByRole('button', { name: 'Add fixture projects' }).click();
      assert.equal(await projectSelector.count(), 0);
      await page.getByRole('button', { name: 'Copy legacy project Skills' }).click();
      await page.getByRole('combobox', { name: 'Source project' }).click();
      await page.getByRole('option', { name: 'alpha' }).click();
      const copy = page.getByRole('button', { name: 'Copy legacy-skill to app library' });
      await copy.click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Copied legacy-skill to the app library.' })
        .waitFor();
      assert.equal(await page.getByRole('button', { name: 'New Skill' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'View and edit' }).count(), 0);
      await page.getByRole('button', { name: '中文' }).click();
      await page.getByRole('button', { name: '复制 market-skill 到应用库' }).click();
      await page
        .getByRole('alert')
        .filter({ hasText: '应用库已有同名 Skill，未覆盖现有条目。' })
        .waitFor();
      await page.getByRole('button', { name: '应用 Skill 库' }).click();
      const copied = page.getByRole('article').filter({ hasText: 'legacy-skill' });
      await copied.getByRole('button', { name: '到对话中使用' }).click();
      await page.getByText('beta:copied-app-skill:1', { exact: true }).waitFor();

      assert.deepEqual(
        requests.filter(({ method }) => method !== 'GET').map(({ method, path }) => [method, path]),
        [
          ['POST', '/api/skills'],
          ['PATCH', '/api/skills/new-app-skill'],
          ['DELETE', '/api/skills/new-app-skill?version=2'],
          ['POST', '/api/skills/public-preview'],
          ['POST', '/api/skills/public-import'],
          ['POST', '/api/skills/copy-from-project'],
          ['POST', '/api/skills/copy-from-project'],
        ],
      );
      assert.ok(requests.some(({ path }) => path === '/api/skills/skillhub-search?q='));
      assert.deepEqual(
        requests.find(({ method, path }) => method === 'POST' && path === '/api/skills')?.body,
        {
          kind: 'skill',
          name: 'new-skill',
          description: '',
          enabled: true,
          source: 'manual',
          body: '# New Skill',
          autoInvoke: false,
        },
      );
      assert.deepEqual(requests.find(({ method }) => method === 'PATCH')?.body, {
        version: 1,
        enabled: false,
      });
      assert.deepEqual(
        requests
          .filter(({ path }) => path === '/api/skills/copy-from-project')
          .map(({ body }) => body),
        [
          { projectId: 'alpha', id: 'legacy', version: 7 },
          { projectId: 'alpha', id: 'legacy-market', version: 8 },
        ],
      );
      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
