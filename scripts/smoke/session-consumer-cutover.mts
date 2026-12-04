/**
 * @file 验收安装候选件的 v24 助手迁移和双语通道配置。
 * @implementation 在临时数据根中预置旧路由，启动真实 Electron 并检查会话、渲染层和 IPC 契约。
 * @updated 2026-11-30T18:24:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { channelAssistantProjectId, channelSessionMappingSchema } from '../../shared/channels.js';
import { emptyDraft, now } from '../../shared/types.js';
import { Store } from '../../server/store.js';

const root = await mkdtemp(join(tmpdir(), 'atelier-cutover-desktop-'));
const data = join(root, 'data');
const oldWorkspace = join(data, 'channel-assistant');
const project = join(root, 'fixture');
const id = randomUUID();
const revision = randomUUID();
const binding = randomUUID();
const installed = process.argv[2];
try {
  await Promise.all([mkdir(oldWorkspace, { recursive: true }), mkdir(project)]);
  const store = new Store(data);
  try {
    store.put('projects', {
      id: channelAssistantProjectId,
      name: 'Legacy assistant',
      path: oldWorkspace,
      branch: '',
      available: true,
      createdAt: now(),
    });
    store.put('projects', {
      id: randomUUID(),
      name: 'Cutover project',
      path: project,
      branch: '',
      available: true,
      createdAt: now(),
    });
    store.put('sessions', {
      id,
      title: 'Migrated Telegram history',
      projectId: channelAssistantProjectId,
      status: 'active',
      sdkSessionId: null,
      createdAt: now(),
      updatedAt: now(),
      draft: emptyDraft(),
    });
    store.channels.upsertBinding({
      channel: 'telegram',
      chatId: '100',
      id: binding,
      label: 'Offline fixture',
      username: null,
      createdAt: now(),
    });
    store.db.exec('ALTER TABLE channel_sessions DROP COLUMN target_kind; PRAGMA user_version=24;');
    store.db
      .prepare(
        `INSERT INTO channel_sessions(channel, chat_id, atelier_session_id, project_id, workspace_path, updated_at, route_revision, assistant_session_id, execution_mode) VALUES ('telegram', '100', ?, ?, ?, ?, ?, ?, 'readonly')`,
      )
      .run(id, channelAssistantProjectId, oldWorkspace, now(), revision, id);
  } finally {
    store.close();
  }
  const app = await _electron.launch({
    executablePath: resolve(installed ?? 'node_modules/electron/dist/electron'),
    args: [
      ...(installed ? [] : [resolve('dist/desktop/main.mjs')]),
      `--user-data-dir=${join(root, 'profile')}`,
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
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    await page.goto(new URL('/#/settings/channels', page.url()).href);
    async function verify(english: boolean) {
      const change = english ? 'Change conversation link' : '更改会话关联';
      await page.getByRole('button', { name: change }).click();
      const dialog = page.getByRole('dialog', { name: change });
      await dialog.getByText(english ? 'Standalone chat' : '独立对话', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: english ? 'Save link' : '保存关联' }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    await verify(false);
    await page.goto(new URL('/#/settings/models', page.url()).href);
    await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    await page.goto(new URL('/#/settings/channels', page.url()).href);
    await verify(true);
    await page.getByText('Migrated Telegram history', { exact: true }).waitFor();
    console.log('Passed v24 assistant migration and bilingual Electron channel controls.');
  } finally {
    await app.close();
  }
  const verified = new Store(data);
  try {
    assert.equal(verified.db.prepare('PRAGMA user_version').get()?.user_version, 25);
    assert.equal(verified.get('sessions', id).projectId, null);
    const route = channelSessionMappingSchema.parse(
      verified.channels.getSession('telegram', '100'),
    );
    assert.equal(route.targetKind, 'assistant');
    assert.equal(route.atelierSessionId, id);
    assert.notEqual(route.routeRevision, revision);
    assert.equal(verified.get('projects', channelAssistantProjectId).path, oldWorkspace);
  } finally {
    verified.close();
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
