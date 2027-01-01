/**
 * @file 驱动隔离 Electron 扩展回归。
 * @implementation 在隔离 profile 的多次启动中验证合成 MV3 扩展加载，并可验证官方 Vimium 包原样导入和重新读取。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = promisify(execFile);
const officialSource = process.env.ATELIER_TEST_VIMIUM_DIR;
const desktopSmoke = process.env.ATELIER_TEST_DESKTOP_SHORTCUTS === '1';

async function withExtensionApp(
  verify: (
    dir: string,
    start: (step: string, source?: string) => Promise<unknown>,
  ) => Promise<void>,
) {
  const electron: unknown = createRequire(import.meta.url)('electron');
  assert.ok(typeof electron === 'string');
  const dir = await mkdtemp(join(tmpdir(), 'atelier-extension-electron-'));
  const entry = join(dir, 'main.cjs');
  try {
    await build({
      absWorkingDir: root,
      entryPoints: ['tests/fixtures/browser-extension-app.ts'],
      outfile: entry,
      bundle: true,
      platform: 'node',
      external: ['electron'],
      format: 'cjs',
    });
    await verify(dir, (step, source) =>
      run(
        electron,
        [
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : []),
          `--user-data-dir=${join(dir, 'profile')}`,
          entry,
        ],
        {
          timeout: 20_000,
          env: {
            ...process.env,
            ATELIER_EXTENSION_FIXTURE: source,
            ATELIER_EXTENSION_STEP: step,
          },
        },
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test(
  'Electron enables Vimium-shaped extension only in the opted-in project and stops on restart',
  { skip: !desktopSmoke },
  async () => {
    await withExtensionApp(async (dir, start) => {
      const source = join(dir, 'source');
      const script = 'content_scripts/vimium_frontend.js';
      await mkdir(join(source, 'content_scripts'), { recursive: true });
      await Promise.all([
        writeFile(
          join(source, 'manifest.json'),
          String.raw`{
            // Exercise the same syntax in Atelier's importer and the native loader.
            "name": "Vi\x6dium", /* Vimium */
            "description": "first
second",
            "version": "1.0.0",
            "manifest_version": 3,
            "background": { "service_worker": "background.js" },
            "content_scripts": [{ "matches": ["http://127.0.0.1/*"], "js": ["${script}"] }]
          }`,
        ),
        writeFile(
          join(source, 'background.js'),
          'chrome.runtime.onInstalled.addListener(() => {});',
        ),
        writeFile(
          join(source, script),
          'document.querySelector("input").ariaLabel = "Extension active";',
        ),
      ]);
      await start('first', source);
      await start('second');
    });
  },
);

test(
  'Electron imports and reopens the unmodified official Vimium 2.4.2 package without loading it',
  { skip: !desktopSmoke || !officialSource },
  async () => {
    assert.ok(officialSource);
    const original = await readFile(join(officialSource, 'manifest.json'));
    await withExtensionApp(async (dir, start) => {
      await start('official-import', officialSource);
      await start('official-reopen');
      const managed = join(
        dir,
        'profile',
        'browser-extensions',
        'managed',
        'vimium',
        'manifest.json',
      );
      assert.deepEqual(await readFile(managed), original);
    });
  },
);
