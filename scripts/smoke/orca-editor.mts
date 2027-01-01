/**
 * @file 在隔离 Electron 内通过 Code Explorer 打开、修改、保存并重开 Excalidraw 文件。
 * @implementation 对照多标签文件、只读错误文档、外部修改冲突、源代码与项目白板隔离。
 * @updated 2027-01-01T03:11:25+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';
import { expect } from '@playwright/test';
import { seedLocalPlugin } from '#e2e/seeding/plugin-seed.js';
import { z } from 'zod';
const repo = resolve(import.meta.dirname, '../..');
const root = await mkdtemp(join(tmpdir(), 'atelier-orca-editor-'));
const evidence = resolve(
  process.env.ATELIER_ORCA_EDITOR_EVIDENCE_DIR ?? join(repo, '.cache/orca-p4/desktop'),
);
let desktop: ElectronApplication | undefined;
let page: Page | undefined;
let passed = false;
const log: string[] = [];
try {
  const project = join(root, 'project');
  await Promise.all([
    mkdir(join(root, 'home')),
    mkdir(project),
    mkdir(evidence, { recursive: true }),
  ]);
  const names = ['first.excalidraw', 'second.excalidraw.json', 'broken.excalidraw', 'other.json'];
  const blank = JSON.stringify({ type: 'excalidraw', version: 2, elements: [] });
  await Promise.all(
    names.map((name, i) =>
      writeFile(join(project, name), i === 2 ? 'broken document' : i === 3 ? '{}' : blank),
    ),
  );
  const systemEnv = Object.fromEntries(
    [
      'DISPLAY',
      'WAYLAND_DISPLAY',
      'XDG_RUNTIME_DIR',
      'XAUTHORITY',
      'DBUS_SESSION_BUS_ADDRESS',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY',
    ].flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])),
  );
  desktop = await _electron.launch({
    executablePath: join(repo, 'node_modules/electron/dist/electron'),
    cwd: repo,
    args: [
      join(repo, 'dist/desktop/main.mjs'),
      '--user-data-dir=' + join(root, 'profile'),
      '--disable-gpu',
      '--ozone-platform=headless',
      '--ozone-override-screen-size=1600,1000',
    ],
    env: {
      ...systemEnv,
      HOME: join(root, 'home'),
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      SHELL: '/bin/bash',
      LANG: 'zh_CN.UTF-8',
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_CACHE_HOME: join(root, 'cache'),
      XDG_DATA_HOME: join(root, 'xdg-data'),
      ATELIER_ENABLE_LOCAL_PLUGINS: '1',
      ATELIER_ORCA_PLUGINS_DIR: join(repo, '.local/orca-plugins'),
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_MAGPIE_URL: '',
    },
  });
  page = await desktop.firstWindow();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => log.push(e.message));
  const binder = page.getByRole('dialog', { name: '绑定项目目录' });
  await binder.getByLabel('本机目录').fill(project);
  await binder.getByRole('button', { name: '绑定项目', exact: true }).click();
  await binder.waitFor({ state: 'hidden' });
  await openPersistedSessionFixture(page);
  await seedLocalPlugin(page, 'code-explorer-ide');
  await page.getByRole('button', { name: '工作台设置', exact: true }).click();
  await page.getByRole('button', { name: '工作台插件', exact: true }).click();
  await page.locator('[data-install-orca-plugin="orca.excalidraw"]').click();
  const install = page.getByRole('dialog');
  await install.locator('[data-single-plugin-preview]').waitFor();
  await install.getByRole('switch').click();
  await install.locator('[data-single-confirm-install]').click();
  await install.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '返回工作台' }).click();
  await page.locator('button.wb-topbar-capsule').first().click();
  const ui = page;
  const open = (name: string) =>
    ui
      .locator('.ce-tree-row, [role="treeitem"]')
      .filter({ hasText: new RegExp('^' + name.replaceAll('.', '\\.') + '$') })
      .first()
      .dblclick();
  const view = ui.frameLocator('.ce-custom-viewer-shell iframe');
  const canvas = view.locator('canvas.interactive');
  const save = ui.locator('.ce-toolbar--editor').getByRole('button', { name: '保存', exact: true });
  const elementIds = async (name: string) =>
    z
      .object({ elements: z.array(z.object({ id: z.string() })) })
      .parse(JSON.parse(await readFile(join(project, name), 'utf8')))
      .elements.map((e) => e.id);
  async function draw() {
    await canvas.waitFor();
    await view.locator('label:has([data-testid="toolbar-rectangle"])').click();
    const box = await canvas.boundingBox();
    assert.ok(box && box.width > 180 && box.height > 180);
    await ui.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.45);
    await ui.mouse.down();
    await ui.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.65, { steps: 8 });
    await ui.mouse.up();
    await expect(save).toBeEnabled();
  }
  await open('first.excalidraw');
  await canvas.waitFor();
  await expect(save).toBeDisabled();
  await draw();
  await open('second.excalidraw.json');
  await draw();
  await save.click();
  await expect.poll(() => elementIds('second.excalidraw.json')).toHaveLength(1);
  await ui.getByRole('tab', { name: /first\.excalidraw/ }).click();
  assert.deepEqual(await elementIds('first.excalidraw'), []);
  await save.click();
  await expect.poll(() => elementIds('first.excalidraw')).toHaveLength(1);
  assert.notDeepEqual(
    await elementIds('first.excalidraw'),
    await elementIds('second.excalidraw.json'),
  );
  await ui.getByLabel('Close first.excalidraw', { exact: true }).click();
  await open('first.excalidraw');
  await canvas.waitFor();
  const storedIds = await elementIds('first.excalidraw');
  assert.equal(storedIds.length, 1);
  await expect(save).toBeDisabled();
  await ui.screenshot({ path: join(evidence, 'reopened-drawing.png') });
  await ui.getByRole('button', { name: '切换文件查看器或设置默认打开方式' }).click();
  await ui.getByRole('menuitemradio', { name: '代码编辑器' }).click();
  await ui.locator('.monaco-editor').first().waitFor();
  await ui.getByRole('button', { name: '切换文件查看器或设置默认打开方式' }).click();
  await ui.getByRole('menuitemradio', { name: 'Excalidraw' }).click();
  await draw();
  const external = JSON.stringify({ type: 'excalidraw', elements: [], source: 'external' });
  await writeFile(join(project, 'first.excalidraw'), external);
  await save.click();
  await ui.getByRole('button', { name: '强制覆盖' }).waitFor();
  assert.equal(await readFile(join(project, 'first.excalidraw'), 'utf8'), external);
  await open('broken.excalidraw');
  await view.getByRole('alert').waitFor();
  assert.equal(await readFile(join(project, 'broken.excalidraw'), 'utf8'), 'broken document');
  await open('other.json');
  await expect(ui.locator('.ce-custom-viewer-shell iframe')).toHaveCount(0);
  const boot: unknown = await ui.evaluate(async () => (await fetch('/api/bootstrap')).json());
  const {
    projects: [{ id }],
  } = z.object({ projects: z.tuple([z.object({ id: z.uuid() })]) }).parse(boot);
  const board: unknown = await ui.evaluate(async (projectId) => {
    const res = await fetch(
      '/api/plugins/orca.excalidraw/storage?' +
        new URLSearchParams({ scope: 'project:' + projectId, key: 'drawing' }),
    );
    if (!res.ok) throw new Error('Project drawing storage: ' + res.status);
    return res.json();
  }, id);
  assert.equal(z.object({ item: z.unknown() }).parse(board).item, null);
  await page.screenshot({ path: join(evidence, 'editor.png') });
  const result = {
    reopenedIds: storedIds,
    projectBoardUntouched: true,
    firstDisk: external,
    secondIds: await elementIds('second.excalidraw.json'),
    conflictDetected: true,
    invalidPreserved: true,
    plainJsonUsesCode: true,
  };
  await writeFile(join(evidence, 'report.json'), JSON.stringify(result, null, 2));
  passed = true;
} catch (error) {
  console.error('Retained fixture', root);
  await page
    ?.screenshot({ path: join(evidence, 'failed.png'), timeout: 3000 })
    .catch(() => undefined);
  const body = await page
    ?.locator('body')
    .innerText({ timeout: 3000 })
    .catch(() => '');
  await writeFile(join(evidence, 'failure.log'), [String(error), body, ...log].join('\n'));
  throw error;
} finally {
  await desktop?.close();
  if (passed) await rm(root, { recursive: true, force: true });
}
