/**
 * @file 验证 Project Memory 工具栏与工作台对项目偏好建议的确认流程。
 * @implementation 隔离挂载插件源码与宿主控件，用可控 Worker 替身模拟事件、写入失败与乱序响应，检查双语双主题 DOM 和项目切换。
 * @updated 2026-12-31T23:32:00+08:00
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const preference = {
  id: 'style-2',
  title: 'Response style',
  content: `Use concise replies. ${'long-content-'.repeat(18)}`,
  previousContent: 'Give detailed explanations.',
};
const empty = { items: [], autoInject: true, storageMode: 'fs' };
const pending = { ...empty, suggestion: preference };

async function mountMemory(page: Page, compose = false) {
  return mountComponentBundle(page, {
    serveHttp: false,
    htmlLang: 'zh-CN',
    esbuildPlugins: [
      {
        name: 'plugin-inline-css',
        setup(build) {
          build.onLoad({ filter: /\.css$/ }, async ({ path: file }) => ({
            contents: await readFile(file, 'utf8'),
            loader: 'text',
          }));
        },
      },
    ],
    entryCode: `
      import { createRoot } from 'react-dom/client';
      import { Button } from './src/components/ui/button';
      import { Badge } from './src/components/ui/badge';
      import { Input } from './src/components/ui/input';
      import { Checkbox } from './src/components/ui/checkbox';
      import { Textarea } from './src/components/ui/textarea';
      import { Switch } from './src/components/ui/switch';
      import { AppTooltip, TooltipProvider } from './src/components/ui/tooltip';
      import { activate } from '../examples/plugins/project-memory/src/client/index';
      const root = createRoot(document.getElementById('app'));
      let Indicator, Studio, projectId = 'project-a', params;
      function render() {
        root.render(<TooltipProvider><div data-plugin-id="community.project-memory">
          <Indicator projectId={projectId} />
          {params && <div style={{ width: '40vw', height: '90vh' }}>
            <Studio projectId={projectId} params={params} refreshSeq={0} />
          </div>}
        </div></TooltipProvider>);
      }
      activate({
        context: { getActiveProjectId: () => document.body.dataset.active ?? projectId },
        workbench: { chat: { insertToComposer: request => window.insertDraft(request) } },
        ui: {
          toast: () => {},
          components: { Button, Badge, Input, Switch, Checkbox, Textarea, Tooltip: AppTooltip },
          registerSlot: slot => { if (slot.id === 'memory-indicator') Indicator = slot.render; },
          registerSurface: surface => { Studio = surface.render; },
          registerCommand: () => {},
          openSurface: request => { params = ${compose} ? { compose: true } : request.params; render(); },
        },
        worker: {
          async call(...args) {
            const result = await window.workerCall(...args);
            if (result.late) requestAnimationFrame(() => document.body.dataset.late = 'received');
            return result;
          },
          async onEvent(listener, { projectId }) {
            const update = () => listener({ event: 'memory.updated' });
            window.addEventListener(projectId, update);
            return () => window.removeEventListener(projectId, update);
          },
        },
      });
      window.addEventListener('switch-project', e => { projectId = e.detail; render(); });
      render();
    `,
    headHtml: (
      await Promise.all(
        ['tokens', 'themes'].map((name) =>
          readFile(path.join(FRONTEND_ROOT, 'src/styles', `${name}.css`), 'utf8'),
        ),
      )
    )
      .map((css) => `<style>${css}</style>`)
      .join(''),
  });
}

test('reviews a replacement, retries save and ignores a late list response', async ({ page }) => {
  const writes: unknown[] = [];
  const slow = Promise.withResolvers<typeof pending & { late: true }>();
  let hold = false;
  let waiting = false;
  let saved = false;
  const item = { ...preference, category: 'rule', pinned: true, tags: [] };
  await page.exposeFunction(
    'workerCall',
    async (method: string, params: unknown, options: unknown) => {
      if (method === 'memory.list') {
        if (hold) {
          waiting = true;
          return slow.promise;
        }
        return saved ? { ...empty, items: [item] } : pending;
      }
      writes.push({ method, params, options });
      if (writes.length === 1) throw new Error('write failed');
      saved = true;
      return { ...empty, items: [item] };
    },
  );
  const mounted = await mountMemory(page);
  const indicator = page.locator('.pm-pill-main');
  await expect(indicator).toContainText('待确认', { timeout: 3000 });
  await indicator.click();
  const card = page.getByRole('region', { name: '偏好建议' });
  await expect(card).toContainText(preference.title);
  await expect(card).toContainText(preference.content);
  await expect(card).toContainText(`将替换`);
  await expect(card).toContainText(preference.previousContent);
  await expect(card).toContainText('仅本项目');
  await expect(card).toContainText('.atelier/project-memory.json');
  const colors = new Set<string>();
  for (const [theme, width, height] of [
    ['obsidian', 1280, 800],
    ['midnight', 1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await expect(card).toBeVisible();
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    colors.add(await card.evaluate((el) => getComputedStyle(el).backgroundColor));
  }
  expect(colors.size).toBe(2);
  expect(writes).toHaveLength(0);
  const save = card.getByRole('button', { name: '保存偏好' });
  await save.click();
  await expect(card.getByRole('alert')).toContainText('重试');
  await expect(save).toBeEnabled();
  hold = true;
  await page.evaluate(() => window.dispatchEvent(new Event('project-a')));
  await expect.poll(() => waiting).toBe(true);
  await save.click();
  await expect(card).toHaveCount(0);
  await expect(indicator).toContainText('1');
  slow.resolve({ ...pending, late: true });
  await expect(page.locator('body')).toHaveAttribute('data-late', 'received');
  await expect(page.getByRole('article')).toContainText(preference.content);
  await expect(indicator).not.toContainText('待确认');
  const accept = {
    method: 'memory.acceptSuggestion',
    params: { id: preference.id },
    options: { projectId: 'project-a' },
  };
  expect(writes).toEqual([accept, accept]);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

test('refreshes on events and dismisses only in the selected project', async ({ page }) => {
  const writes: unknown[] = [];
  const reads: string[] = [];
  let suggest = false;
  const response = Promise.withResolvers<typeof empty>();
  await page.exposeFunction(
    'workerCall',
    (method: string, params: unknown, options: { projectId: string }) => {
      if (method === 'memory.list') {
        reads.push(options?.projectId);
        if (options?.projectId !== 'project-b') return pending;
        return suggest
          ? { ...empty, suggestion: { id: 'b', title: 'Language', content: 'Use English.' } }
          : empty;
      }
      writes.push({ method, params, options });
      return response.promise;
    },
  );
  const mounted = await mountMemory(page);
  const indicator = page.locator('.pm-pill-main');
  await indicator.click();
  const switchProject = (id: string | null) =>
    page.evaluate((detail) => {
      window.dispatchEvent(new CustomEvent('switch-project', { detail }));
    }, id);
  await expect(page.getByText(preference.title)).toBeVisible({ timeout: 3000 });
  await switchProject(null);
  await expect(page.getByText(preference.title)).toHaveCount(0);
  await expect(indicator).toHaveCount(0);
  await expect(page.getByText('请先打开项目以管理项目记忆。')).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.lang = 'en';
  });
  await switchProject('project-b');
  await expect.poll(() => reads.includes('project-b')).toBe(true);
  expect(reads.every((id) => id === 'project-a' || id === 'project-b')).toBe(true);
  await expect(indicator).not.toContainText('Review');
  suggest = true;
  await page.evaluate(() => window.dispatchEvent(new Event('project-b')));
  const card = page.getByRole('region', { name: 'Suggested preference' });
  await expect(card).toContainText('Use English.');
  await expect(card).toContainText('This project only');
  await expect(card).not.toContainText('Replaces');
  await expect(indicator).toContainText('Review');
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card.getByRole('button', { name: 'Save preference' })).toBeDisabled();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        method: 'memory.dismissSuggestion',
        params: { id: 'b' },
        options: { projectId: 'project-b' },
      },
    ]);
  response.resolve(empty);
  await expect(card).toHaveCount(0);
  await expect(indicator).not.toContainText('Review');
  await switchProject('project-a');
  await expect(card).toContainText(preference.title);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

const match = {
  kind: 'scoped',
  source: '.claude/rules/web.md',
  line: 8,
  excerpt: 'Avoid inline CSS.',
  paths: ['frontend/**/*.tsx'],
  relation: 'opposite',
};
const clear = { partial: false, sensitive: false, matches: [] };
const found = { ...clear, matches: [match] };
const existing = { ...preference, category: 'rule', pinned: true, tags: [] };

async function openRule(page: Page, check: (content: string) => unknown, edit = false) {
  const calls: unknown[] = [];
  const writes: unknown[] = [];
  const drafts: { text: string }[] = [];
  await page.exposeFunction('insertDraft', (request: { text: string }) => {
    drafts.push(request);
    return { ok: true };
  });
  await page.exposeFunction(
    'workerCall',
    (method: string, params: { content: string }, options: unknown) => {
      if (method === 'memory.list') return { ...empty, items: [existing] };
      if (method === 'memory.checkRule') {
        calls.push({ params, options });
        return check(params.content);
      }
      writes.push({ method, params, options });
      return empty;
    },
  );
  const mounted = await mountMemory(page);
  await page.locator('.pm-pill-main').click();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button(edit ? 'Edit memory' : 'Add Memory').click();
  const title = page.getByLabel('Memory title');
  const content = page.getByLabel('Memory content');
  await title.fill('Web rule');
  await content.fill('Use inline CSS.');
  return { calls, writes, drafts, button, title, content, mounted };
}

test('rule evidence, explicit chat draft and changed sources before confirmation', async ({
  page,
}) => {
  let result = found;
  const { button, calls, drafts, writes, content, mounted } = await openRule(
    page,
    () => result,
    true,
  );
  const advisor = page.getByRole('region', { name: '本地规则检查' });
  await expect(advisor).toContainText(match.excerpt, { timeout: 3000 });
  await expect(advisor).toContainText(`${match.source}:8`);
  await expect(advisor).toContainText(match.paths[0]);
  await expect(advisor).toContainText('可能相反');
  await expect(advisor).toContainText('当前项目聊天草稿');
  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await advisor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  expect(calls.at(-1)).toEqual({
    params: { id: existing.id, title: 'Web rule', content: 'Use inline CSS.' },
    options: { projectId: 'project-a' },
  });
  await page.evaluate(() => {
    document.body.dataset.active = 'other';
  });
  await button('AI 复核').click();
  await expect(advisor).toContainText('切回');
  expect(drafts).toHaveLength(0);
  await page.evaluate(() => {
    delete document.body.dataset.active;
  });
  await button('AI 复核').click();
  await expect
    .poll(() => drafts)
    .toEqual([
      { text: expect.stringContaining(match.excerpt), mode: 'append', focus: true, submit: false },
    ]);
  expect(drafts[0].text).toContain('Use inline CSS.');
  expect(drafts[0].text).not.toContain(existing.content);
  await button('Save Changes').click();
  await button('继续编辑').click();
  await expect(content).toBeFocused();
  await button('Save Changes').click();
  await expect(button('保留原文并保存')).toBeVisible();
  result = { ...found, matches: [{ ...match, excerpt: 'Updated evidence.' }] };
  await button('保留原文并保存').click();
  await expect(advisor).toContainText('重新审阅');
  await expect(advisor).toContainText('Updated evidence.');
  expect(writes).toHaveLength(0);
  await button('保留原文并保存').click();
  await expect(content).toHaveCount(0);
  expect(writes).toEqual([
    {
      method: 'memory.upsert',
      params: expect.objectContaining({ id: existing.id, content: 'Use inline CSS.' }),
      options: { projectId: 'project-a' },
    },
  ]);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

test('rule draft survives memory events; switching categories bypasses the advisor', async ({
  page,
}) => {
  let reads = 0;
  const writes: unknown[] = [];
  await page.exposeFunction('workerCall', (method: string, params: unknown) => {
    if (method === 'memory.list') {
      reads++;
      return { ...empty, items: reads > 1 ? [existing] : [] };
    }
    if (method === 'memory.checkRule') return found;
    writes.push({ method, params });
    return empty;
  });
  const mounted = await mountMemory(page, true);
  await page.locator('.pm-pill-main').click();
  await page.getByLabel('Memory title').fill('Scratch');
  const content = page.getByLabel('Memory content');
  await content.fill('Unsaved draft');
  await expect(page.getByText(match.excerpt)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('project-a')));
  await expect(page.getByRole('article')).toContainText(existing.title);
  await expect(content).toHaveValue('Unsaved draft');
  await page.getByRole('radio', { name: 'Note' }).click();
  await expect(page.getByRole('region', { name: '本地规则检查' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save Memory' }).click();
  await expect(content).toHaveCount(0);
  expect(writes).toEqual([
    {
      method: 'memory.upsert',
      params: expect.objectContaining({ category: 'note', content: 'Unsaved draft' }),
    },
  ]);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

test('rule check fallback does not silently overwrite a title', async ({ page }) => {
  const { button, title, writes, mounted } = await openRule(page, () => {
    throw new Error('old worker');
  });
  await title.fill(existing.title.toUpperCase());
  await expect(page.getByText(/同名记忆/)).toBeVisible();
  await expect(button('Save Memory')).toBeDisabled();
  expect(writes).toHaveLength(0);
  await title.fill('New title');
  await button('Save Memory').click();
  await expect(button('跳过检查并保存')).toBeVisible();
  expect(writes).toHaveLength(0);
  await button('跳过检查并保存').click();
  await expect(title).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

test('rule checks ignore late drafts and allow direct save when clear', async ({ page }) => {
  const slow = Promise.withResolvers<unknown>();
  const { calls, writes, content, button, mounted } = await openRule(page, (text) =>
    text.startsWith('Use') ? slow.promise : clear,
  );
  await expect.poll(() => calls.length).toBeGreaterThan(0);
  await content.fill('Other rule');
  await page.evaluate(() => {
    document.documentElement.lang = 'en';
  });
  await button('Check now').click();
  await expect(page.getByText('No related rules found.')).toBeVisible();
  slow.resolve({ ...found, late: true });
  await expect(page.locator('body')).toHaveAttribute('data-late', 'received');
  await expect(page.getByText(match.excerpt)).toHaveCount(0);
  await expect(button('AI review')).toBeDisabled();
  await button('Save Memory').click();
  await expect(content).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});

test('rule partial coverage and privacy limits; switching projects cancels a save check', async ({
  page,
}) => {
  const slow = Promise.withResolvers<unknown>();
  let checking = false;
  const { button, content, drafts, writes, mounted } = await openRule(page, (text) => {
    if (text === 'wait') {
      checking = true;
      return slow.promise;
    }
    return { ...found, partial: true, sensitive: text.length < 2000 };
  });
  await expect(page.getByText(/仅检查了部分来源/)).toBeVisible();
  await expect(button('AI 复核')).toBeDisabled();
  await content.fill('x'.repeat(2001));
  await expect(page.getByText(/2000/)).toBeVisible();
  await expect(button('AI 复核')).toBeDisabled();
  await content.fill('wait');
  await button('Save Memory').click();
  await expect.poll(() => checking).toBe(true);
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('switch-project', { detail: 'project-b' })),
  );
  await expect(content).toHaveCount(0);
  slow.resolve({ ...clear, late: true });
  await expect(page.locator('body')).toHaveAttribute('data-late', 'received');
  expect(writes).toHaveLength(0);
  expect(drafts).toHaveLength(0);
  expect(mounted.pageErrors).toEqual([]);
  await mounted.close();
});
