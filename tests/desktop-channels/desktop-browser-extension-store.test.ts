/**
 * @file 验证 Vimium 本地导入和桌面浏览器启用偏好。
 * @implementation 使用独立临时目录覆盖扩展元数据兼容与非法输入，以及偏好持久化、复制限制、替换和中断恢复。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  createBrowserExtensionStore,
  getBrowserExtensionProjectMode,
  resolveBrowserExtensionEnabled,
} from '../../desktop/browser/extension-store.mjs';

const frontend = 'content_scripts/vimium_frontend.js';
const worker = 'background_scripts/main.js';
const manifest = {
  manifest_version: 3,
  name: 'Vimium',
  version: '2.4.2',
  background: { service_worker: worker },
  content_scripts: [{ js: [frontend] }],
};

async function fixture(t: TestContext) {
  const workspace = await mkdtemp(join(tmpdir(), 'atelier-vimium-'));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const root = join(workspace, 'userData', 'browser-extensions');
  const source = join(workspace, 'official-unpacked');
  const store = createBrowserExtensionStore(root);
  return { root, source, store, workspace };
}

async function writeVimium(source: string, fields: Record<string, unknown> = {}) {
  await mkdir(join(source, 'content_scripts'), { recursive: true });
  await mkdir(join(source, 'background_scripts'), { recursive: true });
  await writeFile(join(source, 'manifest.json'), JSON.stringify({ ...manifest, ...fields }));
  await writeFile(join(source, frontend), 'throw new Error("import must never execute JS");');
  await writeFile(join(source, worker), 'throw new Error("import must never execute JS");');
}

const symlinks = {
  skip: process.platform === 'win32' ? 'Requires permission to create symlinks' : false,
};

test('persists opt-in default and project modes without losing concurrent changes', async (t) => {
  const { root, store } = await fixture(t);
  const empty = await store.readPreferences();
  assert.deepEqual(empty, { defaultEnabled: false, projectOverrides: {} });
  assert.equal(getBrowserExtensionProjectMode(empty, 'new'), 'inherit');
  assert.equal(resolveBrowserExtensionEnabled(empty, 'new'), false);
  assert.equal(await store.readVimium(), null);
  await assert.rejects(stat(root), { code: 'ENOENT' });

  await Promise.all([
    store.setDefaultEnabled(true),
    store.setProjectMode('disabled', 'off'),
    store.setProjectMode('enabled', 'on'),
    store.setProjectMode('__proto__', 'off'),
  ]);
  const reopened = createBrowserExtensionStore(root);
  const saved = await reopened.readPreferences();
  assert.equal(getBrowserExtensionProjectMode(saved, 'new'), 'inherit');
  assert.equal(getBrowserExtensionProjectMode(saved, 'enabled'), 'on');
  assert.equal(getBrowserExtensionProjectMode(saved, 'disabled'), 'off');
  assert.equal(getBrowserExtensionProjectMode(saved, 'constructor'), 'inherit');
  assert.equal(resolveBrowserExtensionEnabled(saved, 'new'), true);
  assert.equal(resolveBrowserExtensionEnabled(saved, 'disabled'), false);
  assert.equal(resolveBrowserExtensionEnabled(saved, '__proto__'), false);

  await reopened.setDefaultEnabled(false);
  assert.equal(resolveBrowserExtensionEnabled(await reopened.readPreferences(), 'enabled'), true);
  const cleared = await reopened.setProjectMode('enabled', 'inherit');
  assert.equal(getBrowserExtensionProjectMode(cleared, 'enabled'), 'inherit');
  assert.equal(resolveBrowserExtensionEnabled(cleared, 'enabled'), false);
  const persisted = JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'));
  assert.equal(persisted.formatVersion, 1);
  assert.equal(Object.hasOwn(persisted.projectOverrides, 'enabled'), false);
  assert.deepEqual(await readdir(root), ['preferences.json']);
});

test('rejects invalid on-disk preferences without overwriting them', async (t) => {
  const { root, store } = await fixture(t);
  const path = join(root, 'preferences.json');
  await mkdir(root, { recursive: true });
  const invalidValues = [
    'not JSON',
    '{/* Comments are only allowed in extension metadata */ "formatVersion":1,"defaultEnabled":false,"projectOverrides":{}}',
    '{"formatVersion":2,"defaultEnabled":false,"projectOverrides":{}}',
    '{"formatVersion":1,"defaultEnabled":true,"projectOverrides":{"project":true}}',
  ];
  for (const invalid of invalidValues) {
    await writeFile(path, invalid);
    await assert.rejects(store.readPreferences());
    await assert.rejects(store.setProjectMode('another', 'off'));
    assert.equal(await readFile(path, 'utf8'), invalid);
    assert.deepEqual(await readdir(root), ['preferences.json']);
  }
});

test(
  'does not read linked preference files or use linked managed directories',
  symlinks,
  async (t) => {
    const { root, source, store, workspace } = await fixture(t);
    await mkdir(root, { recursive: true });
    const external = join(workspace, 'external.json');
    const valid = '{"formatVersion":1,"defaultEnabled":true,"projectOverrides":{}}';
    await writeFile(external, valid);
    await symlink(external, join(root, 'preferences.json'));
    await assert.rejects(store.readPreferences(), /regular file without links/);
    await assert.rejects(store.setDefaultEnabled(false), /regular file without links/);
    assert.equal(await readFile(external, 'utf8'), valid);

    const target = join(workspace, 'external');
    await mkdir(target);
    await symlink(target, join(root, 'managed'), 'dir');
    await writeVimium(source);
    await assert.rejects(store.importVimium(source), /not a link/);
    await assert.rejects(store.readVimium(), /not a link/);
    assert.deepEqual(await readdir(target), []);
  },
);

test('imports a local copy and replaces it at the same path without enabling it', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  await writeFile(join(source, 'obsolete.js'), 'old');
  const first = await store.importVimium(source);
  assert.deepEqual(first, { directory: join(root, 'managed', 'vimium'), version: '2.4.2' });
  assert.equal((await store.readPreferences()).defaultEnabled, false);
  await rm(source, { recursive: true });
  assert.deepEqual(await createBrowserExtensionStore(root).readVimium(), first);
  assert.match(await readFile(join(first.directory, frontend), 'utf8'), /never execute JS/);

  await writeVimium(source, { version: '2.4.3' });
  const second = await store.importVimium(source);
  assert.deepEqual(second, { directory: first.directory, version: '2.4.3' });
  await assert.rejects(stat(join(second.directory, 'obsolete.js')), { code: 'ENOENT' });
  assert.deepEqual(await readdir(join(root, 'managed')), ['vimium']);
});

test('imports Chromium manifest syntax unchanged and reads the installed copy on reopen', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  const description = JSON.stringify('https://example.com/a/*b*/ "quoted" \\x41');
  const original = Buffer.from(
    '\u{FEFF}{\r\n' +
      '  // Chromium allows comments between members\r\n' +
      String.raw`  "\x6eame": "Vi\x6dium",` +
      '\n' +
      `  "description": ${description},\n` +
      '  "lineBreaks": "first\r\nsecond",\n' +
      '  "version": /* keep this comment */ "2.4.2",\n' +
      '  "manifest_version": 3,\n' +
      `  "background": { "service_worker": "${worker}" },\n` +
      `  "content_scripts": [{ "js": ["${frontend}"] }]\n` +
      '} // comment at EOF',
  );
  await writeFile(join(source, 'manifest.json'), original);
  const installed = await store.importVimium(source);
  assert.equal(installed.version, '2.4.2');
  assert.deepEqual(await readFile(join(installed.directory, 'manifest.json')), original);
  assert.deepEqual(await createBrowserExtensionStore(root).readVimium(), installed);
  assert.equal((await store.readPreferences()).defaultEnabled, false);
});

test('rejects malformed extension JSON instead of treating it as comments or JSON5', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  const installed = await store.importVimium(source);
  const valid = JSON.stringify(manifest);
  for (const input of [
    `${valid} /* unterminated`,
    `${valid} // comment\r\nfalse`,
    valid.replace('"version":', '"version" /* missing colon */'),
    valid.replace('"manifest_version":3', '"manifest_version":1/* separator */2'),
    valid.replace('"Vimium"', "'Vimium'"),
    valid.replace('"Vimium"', String.raw`"Vimium\xGG"`),
    valid.replace('"Vimium"', String.raw`"Vimium\uD800"`),
    valid.replace('"Vimium"', '"Vimium\t"'),
    valid.replace('"Vimium"', String.raw`"Vimium\v"`),
    valid.replace('"name":', '"ignored": [true,], "name":'),
    `${valid.slice(0, -1)}, /* trailing comma */}`,
  ]) {
    await writeFile(join(source, 'manifest.json'), input);
    await assert.rejects(store.importVimium(source), SyntaxError, input);
    assert.deepEqual(await store.readVimium(), installed);
  }
  assert.deepEqual(await readdir(join(root, 'managed')), ['vimium']);
});

test('resolves localized manifest names using the declared default locale', async (t) => {
  const { source, store, root } = await fixture(t);
  const locale = join(source, '_locales', 'en');
  await writeVimium(source, { name: '__MSG_ExtensionName__', default_locale: 'en' });
  await mkdir(locale, { recursive: true });
  const messages = join(locale, 'messages.json');
  await writeFile(messages, JSON.stringify({ extensionName: { message: 'Vimium C' } }));
  await assert.rejects(store.importVimium(source), /does not match/);
  await writeFile(messages, '{ /* Extension name */ "extensionName": { "message": "Vimium" } }');
  assert.equal((await store.importVimium(source)).version, '2.4.2');
  assert.deepEqual(await readdir(join(root, 'managed')), ['vimium']);
});

test('rejects invalid MV3 and Vimium markers and retains the previous installed copy', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  const installed = await store.importVimium(source);
  for (const [fields, reason] of [
    [{ manifest_version: 2 }, /Manifest V3/],
    [{ manifest_version: '3' }, /Manifest V3/],
    [{ version: '2.x' }, /Manifest V3/],
    [{ name: 'Vimium C' }, /does not match/],
    [{ content_scripts: [] }, /does not match/],
    [{ background: { service_worker: '../outside.js' } }, /Invalid path/],
  ] as const) {
    await writeVimium(source, fields);
    await assert.rejects(store.importVimium(source), reason);
    assert.deepEqual(await store.readVimium(), installed);
    assert.deepEqual(await readdir(join(root, 'managed')), ['vimium']);
  }
  await writeVimium(source);
  await rm(join(source, frontend));
  await assert.rejects(store.importVimium(source), /Missing or linked Vimium file/);
  assert.deepEqual(await store.readVimium(), installed);
});

test('rejects root symlinks and nested symlinks, including dangling links', symlinks, async (t) => {
  const { source, store, workspace } = await fixture(t);
  await writeVimium(source);
  const alias = join(workspace, 'alias');
  await symlink(source, alias, 'dir');
  await assert.rejects(store.importVimium(alias), /non-linked directory/);
  for (const [target, type] of [
    [workspace, 'dir'],
    [join(source, worker), 'file'],
    [join(workspace, 'missing'), 'file'],
  ] as const) {
    const nested = join(source, 'content_scripts', 'alias');
    await symlink(target, nested, type);
    await assert.rejects(store.importVimium(source), /does not allow symbolic links/);
    await rm(nested);
  }
  assert.equal(await store.readVimium(), null);
});

test('rejects hard-linked files without copying them', async (t) => {
  const { source, store, workspace } = await fixture(t);
  await writeVimium(source);
  await link(join(source, worker), join(workspace, 'outside.js'));
  await assert.rejects(store.importVimium(source), /regular file without links/);
  assert.equal(await store.readVimium(), null);
});

test('enforces per-file and total copy limits and removes staging on failure', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  const large = join(source, 'oversized');
  await writeFile(large, '');
  await truncate(large, 8 * 1024 * 1024 + 1);
  await assert.rejects(store.importVimium(source), /copy size limit/);
  await rm(large);
  for (let index = 0; index < 5; index++) {
    const chunk = join(source, `chunk-${index}`);
    await writeFile(chunk, '');
    await truncate(chunk, 7 * 1024 * 1024);
  }
  await assert.rejects(store.importVimium(source), /copy size limit/);
  assert.equal(await store.readVimium(), null);
  assert.deepEqual(await readdir(join(root, 'managed')), []);
});

test('rejects trees above the entry count limit even when the files are empty', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  for (let index = 0; index < 4096; index += 128) {
    await Promise.all(
      Array.from({ length: 128 }, (_, offset) =>
        writeFile(join(source, `entry-${index + offset}`), ''),
      ),
    );
  }
  await assert.rejects(store.importVimium(source), /entry or nesting limit/);
  assert.deepEqual(await readdir(join(root, 'managed')), []);
});

test('rejects source trees that are too deep or overlap the store', async (t) => {
  const { root, source, store, workspace } = await fixture(t);
  await assert.rejects(store.importVimium(workspace), /must not overlap/);
  await assert.rejects(stat(root), { code: 'ENOENT' });
  await writeVimium(source);
  await mkdir(join(source, ...Array.from({ length: 17 }, () => 'nest')), { recursive: true });
  await assert.rejects(store.importVimium(source), /entry or nesting limit/);
  const nested = join(root, 'picked');
  await writeVimium(nested);
  await assert.rejects(store.importVimium(nested), /must not overlap/);
  assert.equal(await store.readVimium(), null);
});

test('recovers the last installed version after an interrupted directory replacement', async (t) => {
  const { root, source, store } = await fixture(t);
  await writeVimium(source);
  const first = await store.importVimium(source);
  const managed = join(root, 'managed');
  await rename(first.directory, join(managed, '.vimium-previous'));
  await writeVimium(join(managed, '.vimium-staging'), { version: '2.4.3' });

  const reopened = createBrowserExtensionStore(root);
  assert.deepEqual(await reopened.readVimium(), first);
  await writeVimium(source, { version: '2.4.4' });
  assert.deepEqual(await reopened.importVimium(source), { ...first, version: '2.4.4' });
  assert.deepEqual(await readdir(managed), ['vimium']);
});
