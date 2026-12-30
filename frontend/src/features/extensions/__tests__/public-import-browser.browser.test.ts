/**
 * @file 验证 GitHub 仓库查询到安装的界面流程（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 与受控路由核对推荐版本、手动切换、安装按钮及固定提交请求。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import type { PublicEntry, PublicImportInput } from '@shared/extensions/public-extensions';

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { uiI18n } from '@/i18n';
  import { PublicImport } from '@features/extensions/public-import';
  uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}><TooltipProvider>
      <PublicImport scope={{ type: 'global' }} kind="skill" onClose={() => {}} onSaved={() => {}} />
    </TooltipProvider></QueryClientProvider>
  ));
`;

test('GitHub repository results open the recommended preview and keep installation explicit', async ({
  page,
  mountBundle,
}) => {
  const source = 'https://github.com/sample/repo.git';
  const ambiguousSource = `${source}?catalog=ambiguous`;
  const commit = 'a'.repeat(40);
  const entries: PublicEntry[] = ['.claude', '.agents'].map((dir) => {
    const dirPath = `${dir}/skills/sample`;
    const key = `${dirPath}/SKILL.md`;
    return {
      kind: 'skill',
      name: 'sample',
      description: dir,
      key,
      location: `https://raw.githubusercontent.com/sample/repo/HEAD/${key}`,
      github: { ref: 'HEAD', commit, path: dirPath },
      recommended: dir === '.claude',
    };
  });
  const imported: PublicImportInput[] = [];

  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/bootstrap') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (pathname === '/api/extensions/github-connection')
      return route.fulfill({ json: { login: null } });
    if (pathname === '/api/skills/public-preview') {
      const input = route.request().postDataJSON() as {
        source: string;
        github?: PublicEntry['github'];
      };
      if (input.source === source) return route.fulfill({ json: { items: entries } });
      if (input.source === ambiguousSource)
        return route.fulfill({
          json: { items: entries.map((entry) => ({ ...entry, recommended: false })) },
        });

      const match = entries.find(({ location }) => location === input.source);
      expect(match).toBeDefined();
      expect(input.github).toEqual(match?.github);
      return route.fulfill({
        json: {
          items: [
            {
              ...match,
              body: '# Fixture Skill',
              revision: 'body-revision',
              packageManifest: { digest: 'b'.repeat(64), files: ['SKILL.md'] },
            },
          ],
        },
      });
    }
    if (pathname === '/api/skills/public-import') {
      imported.push(route.request().postDataJSON() as PublicImportInput);
      return route.fulfill({
        json: {
          changed: true,
          item: {
            id: 'fixture-skill',
            projectId: 'global',
            name: 'sample',
            description: '.agents',
            source: 'public',
            body: '# Fixture Skill',
            kind: 'skill',
            enabled: true,
            supported: true,
            userInvocable: true,
            version: 1,
          },
        },
      });
    }
    return route.abort();
  });

  await mountBundle({ entryCode: ENTRY_CODE });

  const link = page.getByLabel('GitHub repository, folder, or file link');
  await link.fill(source);
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  const install = page.getByRole('button', { name: 'Install Skill', exact: true });
  await expect(install).toBeEnabled();

  const claude = page.getByRole('button', { name: /\.claude\/skills\/sample/ });
  await expect(claude).toHaveAttribute('aria-pressed', 'true');
  expect(imported).toHaveLength(0);

  const agents = page.getByRole('button', { name: /\.agents\/skills\/sample/ });
  await agents.click();
  await expect(agents).toHaveAttribute('aria-pressed', 'true');
  await install.click();
  await expect(page.getByRole('dialog', { name: 'Imported into the app library' })).toBeVisible();
  expect(imported).toHaveLength(1);
  expect(imported[0]?.key).toBe(entries[1]?.key);
  expect(imported[0]?.github).toEqual(entries[1]?.github);
  expect(imported[0]?.packageDigest).toBe('b'.repeat(64));
});
