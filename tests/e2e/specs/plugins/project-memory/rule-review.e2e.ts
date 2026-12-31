/**
 * @file 验收项目记忆工作台内单次授权的 AI 规则复核。
 * @implementation 隔离安装插件，以本机网关检查预览、一次性发送、证据失效与手动笔记落盘。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { expect, test } from '#e2e/fixtures.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';

const title = 'E2E rule review: npm';
const draft = 'Use npm for package installation.';
const updatedRule = 'Use pnpm instead of npm for package installation.\n';
const rule = 'Use npm for package installation in this repository.';

for (const scenario of ['stale evidence', 'stale save', 'manual note']) {
  test(
    'installed rule review: ' + scenario,
    async ({
      appPage,
      seedProject,
      seedPlugin,
      hostShell,
      projectMemory,
      runtime,
      captureThemes,
    }) => {
      const workspace = await seedProject();
      if (!workspace.sessionId) throw new Error('Missing seed session');
      const file = join(workspace.path, 'AGENTS.md');
      await writeFile(file, rule + '\n', { flag: 'wx' });
      await seedPlugin('project-memory');
      await hostShell.openSession(workspace.sessionId);
      await projectMemory.openFromComposerToolbar();

      const records = async () => {
        const response = await pageApiRequest(
          appPage,
          '/api/plugins/community.project-memory/worker/call',
          {
            method: 'POST',
            csrfToken: await readBootstrapCsrfToken(appPage),
            body: { projectId: workspace.id, method: 'memory.list', params: {} },
          },
        );
        expect(response.ok).toBe(true);
        return z.object({ result: z.object({ items: z.array(z.unknown()) }) }).parse(response.json)
          .result.items;
      };
      const start = runtime.mockGateway.requests.length;
      const requests = () =>
        runtime.mockGateway.requests
          .slice(start)
          .filter(({ method, url }) => method === 'POST' && url.startsWith('/v1/'));
      const panel = projectMemory.surfaceRoot;
      await panel.getByRole('button', { name: 'Add Memory' }).first().click();
      await panel.getByRole('radio', { name: 'Rule', exact: true }).click();
      await panel.getByLabel('Memory title').fill(title);
      const content = panel.getByLabel('Memory content');
      await content.fill(draft);
      const name = /AI 复核规则|Review rule with AI/;
      const review = panel.getByRole('region', { name });
      const open = panel.getByRole('button', { name });
      await expect(open).toBeVisible();
      await open.click();
      const confirm = review.getByRole('button', {
        name: /确认发送并复核一次|Send and review once/,
      });
      await expect(confirm).toBeEnabled();
      await expect(review).toContainText('AGENTS.md');
      await expect(review).toContainText(rule);
      expect(requests().length).toBe(0);
      await confirm.click();
      const suggestion = review.getByLabel(/可编辑建议|Editable suggestion/);
      await expect(suggestion).toHaveValue('Use npm and commit the updated lockfile.');
      await expect(review).toContainText('Both rules specify npm for installation.');
      expect(requests().length).toBe(1);
      const request = requests()[0];
      expect(request?.url).toBe('/v1/messages');
      expect(request?.body.includes('Atelier rule review v1')).toBe(true);
      expect(request?.body.includes(rule)).toBe(true);
      expect(request?.body.includes(draft)).toBe(true);
      expect(await records()).toEqual([]);
      await expect(content).toHaveValue(draft);

      if (scenario === 'stale evidence') {
        await suggestion.scrollIntoViewIfNeeded();
        await captureThemes('project-rule-review');
        await writeFile(file, updatedRule);
        await panel.getByRole('button', { name: /采用建议|Apply suggestion/ }).click();
        await expect(review).toContainText(/过期|out of date/i);
        await expect(content).toHaveValue(draft);
        expect(await records()).toEqual([]);
      } else {
        const edited = 'For maintenance, check the lockfile before committing.';
        await suggestion.fill(edited);
        await panel.getByRole('button', { name: /仅存笔记|Use as note only/ }).click();
        await expect(content).toHaveValue(edited);
        await expect(panel.getByRole('radio', { name: 'Note', exact: true })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await expect(panel.getByRole('button', { name: /仅手动|Manual only/ })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        expect(await records()).toEqual([]);
        if (scenario === 'stale save') await writeFile(file, updatedRule);
        await panel.getByRole('button', { name: 'Save Memory' }).click();
        if (scenario === 'stale save') {
          await expect(review).toContainText(/过期|out of date/i);
          await expect(content).toHaveValue(edited);
          expect(await records()).toEqual([]);
        } else {
          await projectMemory.expectEntryVisible(title, edited);
          expect(await records()).toMatchObject([
            { title, content: edited, category: 'note', recall: { mode: 'manual' } },
          ]);
        }
      }
      expect(requests().length).toBe(1);
    },
  );
}
