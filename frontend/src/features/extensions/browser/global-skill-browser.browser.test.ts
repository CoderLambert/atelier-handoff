/**
 * @file 验证应用 Skill 库与项目扩展的路由隔离（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 与受控路由实测无项目 CRUD、市场安装、旧项复制冲突及对话项目。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import type { PublicEntry } from '@shared/extensions/public-extensions';
import type { Extension } from '@shared/types';

const RESERVED_SCOPE = 'fixture-global-not-a-project';
const LEGACY_SKILL = {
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

const CATALOG_ENTRY = {
  kind: 'skill',
  name: 'market-skill',
  key: 'demo/example',
  location: 'skillhub:demo/example',
  description: 'Skill from the fixture market',
  body: '# Example',
  revision: 'market-v1',
} satisfies PublicEntry;

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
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
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider>
      <Fixture />
    </TooltipProvider></QueryClientProvider>
  ));
`;

test('app library is project-independent, but legacy copy and chat use real project identifiers', async ({
  page,
  mountBundle,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const requests: { method: string; path: string; body: unknown }[] = [];
  const skills = new Map<string, Extension>();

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
        ...LEGACY_SKILL,
        id: 'new-app-skill',
        projectId: RESERVED_SCOPE,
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
              source: CATALOG_ENTRY.location,
              coordinate: CATALOG_ENTRY.key,
              title: 'Example Market Skill',
              version: '1',
              description: CATALOG_ENTRY.description,
            },
          ],
        },
      });
    }
    if (pathname === '/api/skills/public-preview')
      return route.fulfill({ json: { items: [CATALOG_ENTRY] } });
    if (pathname === '/api/skills/public-import') {
      const item = {
        ...LEGACY_SKILL,
        id: 'market-app-skill',
        projectId: RESERVED_SCOPE,
        name: CATALOG_ENTRY.name,
        version: 1,
        autoInvoke: false,
        origin: {
          location: CATALOG_ENTRY.location,
          key: CATALOG_ENTRY.key,
          revision: CATALOG_ENTRY.revision,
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
        ...LEGACY_SKILL,
        id: 'copied-app-skill',
        projectId: RESERVED_SCOPE,
        version: 1,
        autoInvoke: false,
        copiedFrom: { id: LEGACY_SKILL.id, version: LEGACY_SKILL.version },
      };
      skills.set(item.id, item);
      return route.fulfill({ json: { item } });
    }
    if (method === 'GET' && pathname === '/api/projects/alpha/extensions') {
      return route.fulfill({
        json: {
          items: [
            LEGACY_SKILL,
            { ...LEGACY_SKILL, id: 'legacy-market', name: CATALOG_ENTRY.name, version: 8 },
            { ...LEGACY_SKILL, id: 'project-command', name: 'project-command', kind: 'command' },
          ],
        },
      });
    }
    if (method === 'GET' && pathname === '/api/projects/beta/extensions')
      return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404 });
  });

  const mounted = await mountBundle({ entryCode: ENTRY_CODE });

  const projectSelector = page.getByRole('combobox', {
    name: /^(Select the project for extensions|Source project)$/,
  });
  const newSkill = page.getByRole('button', { name: 'New Skill', exact: true });
  await expect(newSkill).toBeVisible();
  await expect(projectSelector).toHaveCount(0);
  await newSkill.click();
  const editor = page.getByRole('dialog', { name: 'New Skill' });
  await expect(editor.getByText('Destination · App Skill library')).toBeVisible();
  await expect(editor.getByText('Configure tool bindings', { exact: true })).toHaveCount(0);
  await expect(editor.getByRole('switch')).toHaveCount(1);
  await editor.getByRole('textbox', { name: /^Name/ }).fill('new-skill');
  await editor.getByRole('textbox', { name: 'Markdown instruction body' }).fill('# New Skill');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  const created = page.getByRole('article').filter({ hasText: 'new-skill' });
  await expect(created).toBeVisible();
  await expect(created.getByRole('button', { name: 'Use in chat' })).toHaveCount(0);
  await created.getByRole('switch', { name: 'Disable new-skill' }).click();
  await expect(created.getByRole('switch', { name: 'Enable new-skill' })).toBeVisible();
  await created.getByRole('button', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Delete extension' })
    .getByRole('button', { name: 'Confirm delete' })
    .click();
  await expect(created).toHaveCount(0);

  await page.getByRole('button', { name: 'Skill market', exact: true }).click();
  const market = page.getByRole('dialog', { name: 'SkillHub market' });
  await market.getByRole('button', { name: /Example Market Skill/ }).click();
  await market.getByRole('button', { name: 'Import into app library' }).click();
  await expect(market.getByText('Imported into the app library')).toBeVisible();
  await market.getByRole('button', { name: 'Close dialog' }).click();
  await expect(market).toHaveCount(0);
  expect(requests.some(({ path }) => path.startsWith('/api/projects/'))).toBe(false);

  await page.getByRole('button', { name: 'Add fixture projects' }).click();
  await expect(projectSelector).toHaveCount(0);
  await page.getByRole('button', { name: 'Copy legacy project Skills' }).click();
  await page.getByRole('combobox', { name: 'Source project' }).click();
  await page.getByRole('option', { name: 'alpha' }).click();
  const copy = page.getByRole('button', { name: 'Copy legacy-skill to app library' });
  await copy.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Copied legacy-skill to the app library.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Skill' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View and edit' })).toHaveCount(0);
  await page.getByRole('button', { name: '中文' }).click();
  await page.getByRole('button', { name: '复制 market-skill 到应用库' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: '应用库已有同名 Skill，未覆盖现有条目。' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '应用 Skill 库' }).click();
  const copied = page.getByRole('article').filter({ hasText: 'legacy-skill' });
  await copied.getByRole('button', { name: '到对话中使用' }).click();
  await expect(page.getByText('beta:copied-app-skill:1', { exact: true })).toBeVisible();

  expect(
    requests.filter(({ method }) => method !== 'GET').map(({ method, path }) => [method, path]),
  ).toEqual([
    ['POST', '/api/skills'],
    ['PATCH', '/api/skills/new-app-skill'],
    ['DELETE', '/api/skills/new-app-skill?version=2'],
    ['POST', '/api/skills/public-preview'],
    ['POST', '/api/skills/public-import'],
    ['POST', '/api/skills/copy-from-project'],
    ['POST', '/api/skills/copy-from-project'],
  ]);
  expect(requests.some(({ path }) => path === '/api/skills/skillhub-search?q=')).toBe(true);
  expect(
    requests.find(({ method, path }) => method === 'POST' && path === '/api/skills')?.body,
  ).toEqual({
    kind: 'skill',
    name: 'new-skill',
    description: '',
    enabled: true,
    source: 'manual',
    body: '# New Skill',
    autoInvoke: false,
  });
  expect(requests.find(({ method }) => method === 'PATCH')?.body).toEqual({
    version: 1,
    enabled: false,
  });
  expect(
    requests.filter(({ path }) => path === '/api/skills/copy-from-project').map(({ body }) => body),
  ).toEqual([
    { projectId: 'alpha', id: 'legacy', version: 7 },
    { projectId: 'alpha', id: 'legacy-market', version: 8 },
  ]);
  expect(mounted.pageErrors).toEqual([]);
});
