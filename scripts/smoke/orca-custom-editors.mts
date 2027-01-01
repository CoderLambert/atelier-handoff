/**
 * @file Exercises reviewed marketplace editors against real project files in isolated Linux Electron.
 * @implementation Installs each pinned package through marketplace confirmation, checks original SQLite, image and spreadsheet interactions and verifies persisted edits.
 * @updated 2027-01-01T13:00:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect } from '@playwright/test';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import * as XLSX from 'xlsx';
import { reviewedOrcaEditors } from '#shared/plugins/orca-editors.js';
import { seedLocalPlugin } from '#e2e/seeding/plugin-seed.js';
import { openPersistedSessionFixture } from '../p1-smoke/persisted-session.mjs';

const repo = resolve(import.meta.dirname, '../..');
const root = await mkdtemp(join(tmpdir(), 'atelier-orca-documents-'));
const project = join(root, 'project');
const evidence = resolve(
  process.env.ATELIER_ORCA_EDITOR_EVIDENCE_DIR ?? join(repo, '.cache/orca-custom-editors'),
);
const executable = process.env.ATELIER_ORCA_EDITOR_EXECUTABLE;
const names = process.env.ATELIER_ORCA_EDITOR_KINDS?.split(',');
const editors = reviewedOrcaEditors.filter(({ kind }) => !names || names.includes(kind));
assert.ok(
  editors.length > 0 && (!names || editors.length === names.length),
  'Unknown editor selection',
);
const log: string[] = [];
const completed: string[] = [];
let desktop: ElectronApplication | undefined;
let page: Page | undefined;
let passed = false;
const sheetPath = join(project, 'budget.xlsx');
const imagePath = join(project, 'board.png');
const dbPath = join(project, 'artists.sqlite');
try {
  await Promise.all([
    mkdir(project),
    mkdir(join(root, 'home')),
    mkdir(evidence, { recursive: true }),
  ]);
  execFileSync('python3', [
    '-c',
    `
import sqlite3,struct,sys,zlib
def chunk(name,data):
 return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
w,h=640,400
with open(sys.argv[1],"wb") as f:
 f.write(b"\\x89PNG\\r\\n\\x1a\\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\\0"+bytes([48,140,106])*w)*h))+chunk(b"IEND",b""))
with sqlite3.connect(sys.argv[2]) as db:
 db.execute("CREATE TABLE artists(name TEXT)")
 db.execute("INSERT INTO artists VALUES ('Nora')")
`,
    imagePath,
    dbPath,
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Budget'], [123]]), 'Expenses');
  await writeFile(sheetPath, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  const originalDb = await readFile(dbPath);
  const originalPng = await readFile(imagePath);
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
    executablePath: executable ?? join(repo, 'node_modules/electron/dist/electron'),
    cwd: repo,
    args: [
      ...(executable ? [] : [join(repo, 'dist/desktop/main.mjs')]),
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
      ATELIER_DATA_DIR: join(root, 'data'),
      ATELIER_PORT: '0',
      ATELIER_NATIVE_EXECUTION: '1',
      ATELIER_MAGPIE_URL: '',
    },
  });
  const ui = await desktop.firstWindow();
  page = ui;
  ui.setDefaultTimeout(30000);
  ui.on('pageerror', (e) => log.push(e.message));
  ui.on('console', (msg) => {
    if (msg.type() === 'error') log.push(msg.text());
  });
  ui.on('response', async (response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/api/'))
      log.push(
        response.status() +
          ' ' +
          response.url() +
          ' ' +
          (await response.text().catch(() => '')).slice(0, 400),
      );
  });
  ui.on('requestfailed', (req) => log.push(req.url() + ' ' + req.failure()?.errorText));
  const binder = ui.getByRole('dialog', { name: '绑定项目目录' });
  await binder.getByLabel('本机目录').fill(project);
  await binder.getByRole('button', { name: '绑定项目', exact: true }).click();
  await binder.waitFor({ state: 'hidden' });
  await openPersistedSessionFixture(ui);
  await seedLocalPlugin(ui, 'code-explorer-ide');
  await ui.getByRole('button', { name: '工作台设置', exact: true }).click();
  await ui.getByRole('button', { name: '工作台插件', exact: true }).click();
  for (const editor of editors) {
    await ui.getByRole('button', { name: '浏览市场' }).click();
    const market = ui.getByRole('dialog', { name: 'Orca 扩展市场' });
    if (process.env.ATELIER_ORCA_EDITOR_PINNED_ANALYSIS === '1') {
      await market.getByRole('tab', { name: '源码分析' }).click();
      const url = market.getByRole('textbox', { name: 'GitHub 仓库或插件目录' });
      await url.fill(editor.url);
      await url.press('Enter');
      await market.getByRole('button', { name: '预览转换包' }).click({ timeout: 90000 });
    } else {
      await market.getByRole('searchbox').fill(editor.name);
      const row = market.getByRole('listitem').filter({ hasText: 'stablyai.orca-' + editor.kind });
      await row.getByRole('button', { name: '预览转换包' }).click({ timeout: 90000 });
    }
    const preview = ui.getByRole('dialog', { name: '确认 Orca 转换包' });
    await preview.locator('[data-single-plugin-preview]').waitFor({ timeout: 90000 });
    await expect(preview).toContainText(editor.url);
    await ui.screenshot({ path: join(evidence, editor.kind + '-preview.png') });
    await preview.locator('[data-single-confirm-install]').click();
    await ui.locator('[data-plugin-card="' + editor.pluginId + '"]').waitFor({ timeout: 90000 });
    completed.push('installed ' + editor.kind);
  }
  await ui.getByRole('button', { name: '返回工作台' }).click();
  await ui.locator('button.wb-topbar-capsule').first().click();
  const open = (name: string) =>
    ui
      .locator('.ce-tree-row, [role="treeitem"]')
      .filter({ hasText: new RegExp('^' + name.replaceAll('.', '\\.') + '$') })
      .first()
      .dblclick();
  const frame = ui.frameLocator('.ce-custom-viewer-shell iframe:visible');
  for (const editor of editors) {
    const fileName =
      editor.kind === 'sqlite-browser'
        ? 'artists.sqlite'
        : editor.kind === 'spreadsheet'
          ? 'budget.xlsx'
          : 'board.png';
    await open(fileName);
    const iframe = ui.locator('.ce-custom-viewer-shell iframe:visible');
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    await expect(iframe).toHaveAttribute('title', editor.name);
    if (editor.kind === 'sqlite-browser') {
      await frame.getByText('SQL query', { exact: true }).first().click();
      await frame.locator('#sql').fill('SELECT upper(name) AS artist FROM artists');
      await frame.locator('#run').click();
      await expect(frame.locator('#grid')).toContainText('NORA');
      assert.deepEqual(await readFile(dbPath), originalDb);
    } else if (editor.kind === 'image-markup') {
      await expect(frame.locator('#info')).toContainText('640 × 400');
      await frame.getByRole('button', { name: 'Box', exact: true }).click();
      const box = await frame.locator('#stage').boundingBox();
      assert.ok(box);
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      await ui.mouse.move(x - 40, y - 28);
      await ui.mouse.down();
      await ui.mouse.move(x + 40, y + 28, { steps: 6 });
      await ui.mouse.up();
      await expect(frame.locator('#info')).toContainText('1 mark');
      await ui.keyboard.press('Control+s');
      await expect.poll(async () => (await readFile(imagePath)).equals(originalPng)).toBe(false);
      await ui.getByLabel('Close ' + fileName, { exact: true }).click();
      await open(fileName);
      await expect(frame.locator('#info')).toContainText('1 mark');
      await expect(frame.locator('#status')).toContainText('Opened with markup');
    } else {
      const cell = frame.locator(
        '[role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]',
      );
      await expect(cell).toHaveText('123');
      await cell.click();
      await ui.keyboard.type('456');
      await expect(frame.locator('#cell-editor')).toBeVisible();
      await ui.keyboard.press('Control+s');
      await expect
        .poll(async () => {
          const loaded = XLSX.read(await readFile(sheetPath));
          return loaded.Sheets['Expenses']?.['A2']?.v;
        })
        .toBe(456);
      await ui.getByLabel('Close ' + fileName, { exact: true }).click();
      await open(fileName);
      await expect(cell).toHaveText('456');
    }
    await ui.screenshot({ path: join(evidence, editor.kind + '-document.png') });
    completed.push('verified ' + editor.kind);
  }
  if (
    editors.some((e) => e.kind === 'spreadsheet') &&
    editors.some((e) => e.kind === 'image-markup')
  ) {
    await open('budget.xlsx');
    const cell = frame.locator(
      '[role="row"][aria-rowindex="3"] [role="gridcell"][aria-colindex="2"]',
    );
    const savedSheet = await readFile(sheetPath);
    await cell.click();
    await ui.keyboard.type('789');
    await ui.keyboard.press('Enter');
    await expect(cell).toHaveText('789');
    await open('board.png');
    const savedImage = await readFile(imagePath);
    await frame.getByRole('button', { name: 'Arrow', exact: true }).click();
    const box = await frame.locator('#stage').boundingBox();
    assert.ok(box);
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    await ui.mouse.move(cx - 60, cy - 40);
    await ui.mouse.down();
    await ui.mouse.move(cx + 60, cy + 40, { steps: 5 });
    await ui.mouse.up();
    await expect(frame.locator('#info')).toContainText('2 marks');
    await ui.keyboard.press('Control+s');
    await expect.poll(async () => !(await readFile(imagePath)).equals(savedImage)).toBe(true);
    assert.deepEqual(await readFile(sheetPath), savedSheet);
    await ui.getByRole('tab', { name: /budget\.xlsx/ }).click();
    await expect(cell).toHaveText('789');
    await cell.click();
    await ui.keyboard.press('Control+s');
    await expect
      .poll(async () => XLSX.read(await readFile(sheetPath)).Sheets['Expenses']?.['A2']?.v)
      .toBe(789);
    completed.push('isolated image and spreadsheet drafts across tabs');
  }
  if (editors.some((e) => e.kind === 'sqlite-browser')) {
    await open('artists.sqlite');
    await expect(frame.locator('#app')).toBeVisible();
    await ui.getByRole('button', { name: /返回原会话/ }).click();
    await ui.getByRole('button', { name: '工作台设置', exact: true }).click();
    await ui.getByRole('button', { name: '工作台插件', exact: true }).click();
    const card = ui.locator('[data-plugin-card="orca-converted.official-sqlite-browser"]');
    await card.getByRole('button', { name: '卸载', exact: true }).click();
    await ui.getByRole('dialog').getByRole('button', { name: '确认卸载', exact: true }).click();
    await expect(card).toHaveCount(0);
    await ui.getByRole('button', { name: '返回工作台' }).click();
    await ui.locator('button.wb-topbar-capsule').first().click();
    await open('artists.sqlite');
    await expect(ui.locator('iframe[title="SQLite Browser"]')).toHaveCount(0);
    await expect(
      ui.getByRole('heading', { name: '二进制文件不支持直接作为文本预览' }),
    ).toBeVisible();
    await expect(ui.getByRole('link', { name: '下载文件' })).toBeVisible();
    assert.deepEqual(await readFile(dbPath), originalDb);
    await ui.screenshot({ path: join(evidence, 'sqlite-uninstalled.png') });
    completed.push(
      'uninstalled SQLite Browser and reopened unchanged database with built-in viewer',
    );
  }
  await writeFile(
    join(evidence, 'report.json'),
    JSON.stringify(
      { executable: executable ?? 'development Electron', completed, console: log },
      null,
      2,
    ),
  );
  passed = true;
  console.log(completed.join('\n'), evidence);
} catch (error) {
  console.error('Retained isolated fixture', root);
  await page?.screenshot({ path: join(evidence, 'failure.png'), timeout: 3000 }).catch(() => {});
  const bodies = await Promise.all(
    page?.frames().map(
      async (frame) =>
        frame.url() +
        '\n' +
        (await frame
          .locator('body')
          .innerText({ timeout: 1000 })
          .catch(() => '')),
    ) ?? [],
  );
  await writeFile(
    join(evidence, 'failure.log'),
    [String(error), ...completed, ...log, ...bodies].join('\n'),
  );
  throw error;
} finally {
  await desktop?.close();
  if (passed) await rm(root, { recursive: true, force: true });
}
