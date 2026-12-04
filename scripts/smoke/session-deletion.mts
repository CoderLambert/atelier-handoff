/**
 * @file 验收隔离 Electron 中的双语会话删除确认与重开。
 * @implementation 使用临时 profile 和数据根创建文本会话，检查真实菜单、预览、焦点、退出和持久回执。
 * @updated 2026-11-30T14:00:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { z } from 'zod';
import { sessionDeletionStatusSchema } from '../../shared/session-deletion.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now } from '../../shared/types.js';

const root = await mkdtemp(join(tmpdir(), 'atelier-session-delete-ui-'));
const data = join(root, 'data');
const profile = join(root, 'profile');
const project = join(root, 'fixture');
const installed = process.argv[2];
let app: ElectronApplication | undefined;

async function launch() {
  app = await _electron.launch({
    executablePath: resolve(installed ?? 'node_modules/electron/dist/electron'),
    args: [
      ...(installed ? [] : [resolve('dist/desktop/main.mjs')]),
      `--user-data-dir=${profile}`,
      '--disable-gpu',
      ...(process.env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : []),
    ],
    env: {
      ...process.env,
      ATELIER_DATA_DIR: data,
      ATELIER_PORT: '0',
      ATELIER_GATEWAY: 'http://127.0.0.1:1',
      ATELIER_MAGPIE_URL: '',
    },
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  const page = await app.firstWindow();
  page.setDefaultTimeout(12_000);
  return page;
}

function bootstrap(page: Page) {
  return page.evaluate(async () => (await fetch('/api/bootstrap')).json() as unknown);
}

const bootstrapSchema = z.object({
  sessions: z.array(z.object({ id: z.uuid() })),
  projects: z.array(z.object({ id: z.uuid() })),
  csrfToken: z.string(),
});

async function exercise(page: Page, title: string, english: boolean) {
  const info = bootstrapSchema.parse(await bootstrap(page));
  const id = randomUUID();
  const projectId = info.projects[0]?.id;
  assert.ok(projectId);
  const created = await page.evaluate(
    async ({ id, title, projectId, csrfToken }) =>
      (
        await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': csrfToken },
          body: JSON.stringify({ draftId: id, title, projectId }),
        })
      ).status,
    { id, title, projectId, csrfToken: info.csrfToken },
  );
  assert.equal(created, 201);
  await page.goto(new URL(`/#/sessions/${id}`, page.url()).href);
  await page.reload();
  const node = page.locator(`[data-session-node="${id}"]`);
  const group = page.locator(`[data-project-id="${projectId}"] .sidebar-project-toggle`);
  await group.waitFor();
  if ((await group.getAttribute('aria-expanded')) === 'false') await group.click();
  await node.locator('.history-item').click();
  await page.waitForURL(`**/#/sessions/${id}`);
  const trigger = node.locator('.sidebar-session-menu-trigger');
  const deleteName = english ? /^Delete session$/ : /^删除会话$/;
  async function open() {
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: deleteName }).click();
    const dialog = page.getByRole('dialog', { name: deleteName });
    await dialog.waitFor().catch(async (error: unknown) => {
      console.error(await page.locator('body').ariaSnapshot());
      throw error;
    });
    await dialog.getByRole('heading', { name: deleteName }).waitFor();
    return dialog;
  }
  const initial = await open();
  await page.keyboard.press('Escape');
  await initial.waitFor({ state: 'hidden' });
  await page.waitForFunction(
    (id) =>
      document.activeElement?.closest('[data-session-node]')?.getAttribute('data-session-node') ===
      id,
    id,
  );
  const dialog = await open();
  const button = dialog.getByRole('button', { name: deleteName });
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/sessions/${id}`) && response.request().method() === 'DELETE',
  );
  await dialog
    .getByText(english ? 'Links removed automatically' : '将自动解除的关联', { exact: true })
    .waitFor();
  await button.click();
  const response = await responsePromise;
  assert.equal(response.status(), 202);
  const accepted = sessionDeletionStatusSchema.parse(await response.json());
  await node.waitFor({ state: 'detached' });
  assert.ok(!page.url().endsWith(`/sessions/${id}`));
  await page.waitForFunction(async ({ operationId }) => {
    const result = await fetch(`/api/session-deletions/${operationId}`);
    return result.ok && (await result.json()).state === 'completed';
  }, accepted);
  console.log(
    `Passed ${english ? 'English' : 'Chinese'} deletion preview, Escape focus, acceptance and cleanup`,
  );
  return id;
}

const retainedId = randomUUID();
try {
  await mkdir(project);
  const legacy = new Store(data);
  try {
    legacy.put('sessions', {
      id: retainedId,
      title: 'v23 retained session',
      projectId: null,
      status: 'active',
      sdkSessionId: null,
      createdAt: now(),
      updatedAt: now(),
      draft: emptyDraft(),
    });
    legacy.db.exec(
      'DROP TABLE session_deletion_members; DROP TABLE session_deletions; PRAGMA user_version=23;',
    );
  } finally {
    legacy.close();
  }
  let page = await launch();
  assert.ok(
    bootstrapSchema.parse(await bootstrap(page)).sessions.some(({ id }) => id === retainedId),
  );
  const bind = page.getByRole('dialog', { name: '绑定项目目录' });
  await bind.getByLabel('本机目录').fill(project);
  await bind.getByRole('button', { name: '绑定项目', exact: true }).click();
  await bind.waitFor({ state: 'hidden' });
  const zh = await exercise(page, 'Batch 3A Chinese fixture', false);
  await page.goto(new URL('/#/settings/models', page.url()).href);
  await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  const en = await exercise(page, 'Batch 3A English fixture', true);
  await app?.close();
  app = undefined;
  page = await launch();
  assert.ok(
    !bootstrapSchema.parse(await bootstrap(page)).sessions.some(({ id }) => id === zh || id === en),
  );
  console.log('Passed Electron restart; both deleted sessions remain absent');
} finally {
  await app?.close();
  await rm(root, { recursive: true, force: true });
}
