/**
 * @file 验证本机更新的候选、正常退出和 SQLite 快照边界。
 * @implementation 用临时目录和真实 Unix socket 测试繁忙、重试、文件变更及历史校验，不操作日用安装。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmod, lstat, mkdir, mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { classifyOverlay } from '../../scripts/linux/local-update/build.mjs';
import { bindLocalUpdate } from '../../desktop/host/lifecycle/local-update.mjs';
import { localUpdateSocketName } from '../../shared/desktop/local-update.js';
import {
  loadLocalUpdateConfig,
  localUpdateOptions,
} from '../../scripts/linux/local-update/config.mjs';
import {
  digest,
  statIfPresent,
  switchRelease,
  verifyCandidate,
  writeState,
} from '../../scripts/linux/local-update/files.mjs';
import {
  acquireLocalDataOwner,
  backupDatabase,
  checkPreserved,
  controlDesktop,
} from '../../scripts/linux/local-update/runtime.mjs';
import { resolvePinnedShunt } from '../../scripts/linux/package/inputs.mjs';

test('explicit plugin overlays allow source files and only the tracked client entry bundle', () => {
  const root = 'examples/plugins/code-explorer-ide/';
  const manifest = root + 'atelier-plugin.json';
  assert.deepEqual(classifyOverlay(root + 'src/client/nested/Example.tsx'), {
    manifest,
    trackedOnly: false,
  });
  assert.deepEqual(classifyOverlay(root + 'src/client/registration.ts'), {
    manifest,
    trackedOnly: false,
  });
  assert.deepEqual(classifyOverlay(root + 'dist/client/index.mjs'), {
    manifest,
    trackedOnly: true,
  });
  for (const path of [
    'dist/client/other.mjs',
    'dist/worker/index.mjs',
    'src/dist/bundle.ts',
    'src/client/../x.ts',
    'src/.secret.ts',
    'src/node_modules/x.ts',
    'src/client/index.mjs',
    'src/client\\x.ts',
    'atelier-plugin.json',
  ]) {
    assert.throws(() => classifyOverlay(root + path), /supported release source/u);
  }
});

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'at-update-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test(
  'local update preset is private and explicit source selection takes precedence',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const root = await fixture(t);
    assert.equal(await loadLocalUpdateConfig(root), undefined);
    await mkdir(join(root, '.local'));
    const path = join(root, '.local/desktop-update.json');
    const config = {
      data: join(root, 'data'),
      profile: join(root, 'profile'),
      buildShunt: join(root, 'pinned-shunt'),
      include: ['shared/models.ts'],
    };
    await writeState(path, config);
    const loaded = await loadLocalUpdateConfig(root);
    assert.deepEqual(loaded, config);
    assert.equal(localUpdateOptions(loaded, {}).buildShunt, config.buildShunt);
    assert.deepEqual(localUpdateOptions(loaded, {}).include, config.include);
    assert.deepEqual(localUpdateOptions(loaded, { ref: 'HEAD' }).include, []);
    assert.deepEqual(localUpdateOptions(loaded, { include: ['package.json'] }).include, [
      'package.json',
    ]);
    assert.equal(localUpdateOptions(loaded, { data: '/explicit' }, '/env').data, '/explicit');
    await writeState(path, { ...config, profile: 'relative' });
    await assert.rejects(loadLocalUpdateConfig(root), /Invalid local update configuration/u);
    await rm(path);
    await writeFile(path, JSON.stringify(config), { mode: 0o644 });
    await assert.rejects(loadLocalUpdateConfig(root), /Expected a private file/u);
  },
);

test(
  'private desktop update socket defers until both browser and runtime are idle',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const profile = await fixture(t);
    let browserBusy = true;
    let runtimeBusy = true;
    let probes = 0;
    let quit = 0;
    const done = new EventTarget();
    const dispose = bindLocalUpdate({
      profile,
      data: profile,
      ready: () => true,
      browserBusy: () => browserBusy,
      reserve: async () => {
        probes++;
        return !runtimeBusy;
      },
      quit: () => {
        quit++;
        done.dispatchEvent(new Event('quit'));
      },
    });
    try {
      assert.equal((await controlDesktop(profile, 'status'))?.state, 'ready');
      assert.equal((await controlDesktop(profile, 'restart'))?.state, 'browser-busy');
      assert.equal(probes, 0);
      browserBusy = false;
      assert.equal((await controlDesktop(profile, 'restart'))?.state, 'runtime-busy');
      assert.equal(quit, 0);
      runtimeBusy = false;
      const accepted = once(done, 'quit', { signal: AbortSignal.timeout(2_000) });
      assert.equal((await controlDesktop(profile, 'restart'))?.state, 'accepted');
      await accepted;
      assert.equal(quit, 1);
    } finally {
      dispose();
    }
    assert.equal(await statIfPresent(join(profile, localUpdateSocketName)), undefined);
  },
);

test('candidate checksum rejects changed or unexpected files and pointer replacement is atomic', async (t) => {
  const root = await fixture(t);
  const app = join(root, 'candidate');
  await mkdir(join(app, 'resources/runtime/server'), { recursive: true });
  const files = await Promise.all(
    ['atelier', 'resources/runtime/server/main.js'].map(async (path) => {
      const full = join(app, path);
      await writeFile(full, 'fixture', { mode: 0o755 });
      const stat = await lstat(full);
      return {
        path,
        bytes: stat.size,
        mode: (stat.mode & 0o777).toString(8),
        sha256: await digest(full),
      };
    }),
  );
  await writeState(join(app, 'resources/resource-inventory.json'), {
    schemaVersion: 1,
    platform: 'linux-x64-glibc',
    files,
  });
  const checksum = await verifyCandidate(app);
  assert.equal(await verifyCandidate(app, checksum), checksum);
  const current = join(root, 'current');
  await switchRelease(current, 'releases/old');
  await switchRelease(current, 'releases/new');
  assert.equal(await readlink(current), 'releases/new');
  await writeFile(join(app, 'unexpected'), 'fixture');
  await assert.rejects(verifyCandidate(app, checksum), /inventory/u);
  await rm(join(app, 'unexpected'));
  await writeFile(join(app, 'atelier'), 'modified');
  await assert.rejects(verifyCandidate(app, checksum), /inventory/u);
});

test('backup retains project, session and settings identity and detects a missing record', async (t) => {
  const root = await fixture(t);
  const path = join(root, 'atelier.sqlite');
  const saved = join(root, 'before.sqlite');
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA user_version=18;
      CREATE TABLE projects(id TEXT PRIMARY KEY); INSERT INTO projects VALUES ('p');
      CREATE TABLE sessions(id TEXT PRIMARY KEY); INSERT INTO sessions VALUES ('s');
      CREATE TABLE settings(key TEXT PRIMARY KEY); INSERT INTO settings VALUES ('k');`);
    await backupDatabase(path, saved);
    assert.equal((await lstat(saved)).mode & 0o777, 0o600);
    assert.doesNotThrow(() => checkPreserved(path, saved, 18));
    db.exec("DELETE FROM sessions WHERE id='s'");
    assert.throws(() => checkPreserved(path, saved, 18), /sessions/u);
  } finally {
    db.close();
  }
});

test('apply.mts bundles as standalone ESM without dynamic require errors and holds data owner lock', async (t) => {
  const root = await fixture(t);
  const worker = join(root, 'apply.mjs');
  await build({
    entryPoints: ['scripts/linux/local-update/apply.mts'],
    outfile: worker,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
  });
  const exec = promisify(execFile);
  await assert.rejects(
    exec(process.execPath, [worker]),
    (error: unknown) =>
      error instanceof Error &&
      'stderr' in error &&
      typeof error.stderr === 'string' &&
      error.stderr.includes('Missing update receipt directory') &&
      !error.stderr.includes('Dynamic require'),
  );
  const data = join(root, 'data');
  const release = acquireLocalDataOwner(data);
  try {
    assert.throws(() => acquireLocalDataOwner(data), /locked/u);
  } finally {
    release();
  }
  const reacquired = acquireLocalDataOwner(data);
  reacquired();
});

test(
  'resolvePinnedShunt falls through mismatched PATH/cargo binaries to installed pinned ELF and fails closed on explicit mismatch',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const root = await fixture(t);
    const pathBin = join(root, 'bin');
    const cargoBin = join(root, '.cargo/bin');
    const installedDir = join(root, '.local/opt/atelier/current/resources/shunt');
    await mkdir(pathBin, { recursive: true });
    await mkdir(cargoBin, { recursive: true });
    await mkdir(installedDir, { recursive: true });

    const elf64x64 = Buffer.alloc(24);
    elf64x64[0] = 0x7f;
    elf64x64[1] = 0x45;
    elf64x64[2] = 0x4c;
    elf64x64[3] = 0x46;
    elf64x64[4] = 2; // ELF64
    elf64x64[5] = 1; // Little endian
    elf64x64[7] = 0; // System V ABI
    elf64x64.writeUInt16LE(3, 16); // PIE executable
    elf64x64.writeUInt16LE(62, 18); // x86-64
    const expectedSha256 = createHash('sha256').update(elf64x64).digest('hex');

    const pathShunt = join(pathBin, 'shunt');
    const cargoShunt = join(cargoBin, 'shunt');
    const installedShunt = join(installedDir, 'shunt');
    await writeFile(pathShunt, 'other-path-build');
    await writeFile(cargoShunt, 'other-cargo-build');
    await writeFile(installedShunt, elf64x64);
    await chmod(pathShunt, 0o755);
    await chmod(cargoShunt, 0o755);
    await chmod(installedShunt, 0o755);

    const resolved = await resolvePinnedShunt({
      pathEnv: pathBin,
      homeDir: root,
      expectedSha256,
      version: '0.66.2',
    });
    assert.equal(resolved.path, installedShunt);
    assert.equal(resolved.sha256, expectedSha256);

    await assert.rejects(
      resolvePinnedShunt({
        explicit: cargoShunt,
        pathEnv: pathBin,
        homeDir: root,
        expectedSha256,
        version: '0.66.2',
      }),
      /SHA-256 mismatch/u,
    );

    const nonElf = join(root, 'not-elf');
    const nonElfBytes = Buffer.from('#!/bin/sh\necho hi\n');
    await writeFile(nonElf, nonElfBytes);
    await chmod(nonElf, 0o755);
    await assert.rejects(
      resolvePinnedShunt({
        explicit: nonElf,
        expectedSha256: createHash('sha256').update(nonElfBytes).digest('hex'),
        version: '0.66.2',
      }),
      /Linux x64 ELF executable/u,
    );
  },
);
