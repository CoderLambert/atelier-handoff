/**
 * @file 测试系统 CLI 真探活模块（识别失效 mise/asdf shim、版本提取与短 TTL 缓存自愈）及 EditorExtensionService 联动。
 * @implementation 使用真实临时可执行脚本（无需 mock child_process）验证健康 CLI、报错 shim、TTL 过期自愈以及服务层 failed + lastError 上报。
 * @updated 2026-12-22T17:43:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  clearCliProbeCache,
  createEditorExtensionService,
  extractCliVersion,
  getCliProbeArgs,
  probeSystemCliHealth,
} from '#server/modules/editor-extensions/index.js';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-cli-probe-'));
  try {
    await fn(dir);
  } finally {
    clearCliProbeCache();
    await rm(dir, { recursive: true, force: true });
  }
}

test('getCliProbeArgs and extractCliVersion handle gofmt, gopls, and semver banners', () => {
  assert.deepEqual(getCliProbeArgs('gofmt'), []);
  assert.deepEqual(getCliProbeArgs('gopls'), ['version']);
  assert.deepEqual(getCliProbeArgs('shfmt'), ['--version']);

  assert.equal(extractCliVersion('v3.14.1\n'), '3.14.1');
  assert.equal(extractCliVersion('ruff 0.11.4 (abc123 2026-01-01)\n'), '0.11.4');
  assert.equal(extractCliVersion('rustfmt 1.8.0-stable (deadbeef)\n'), '1.8.0-stable');
  assert.equal(extractCliVersion(''), undefined);
});

test('probeSystemCliHealth reports ok + version for healthy CLI and failed + stderr for broken mise shim', async () => {
  await withTempDir(async (dir) => {
    const okBin = join(dir, 'shfmt-ok');
    await writeFile(okBin, '#!/bin/sh\necho "v3.14.1"\nexit 0\n', 'utf8');
    await chmod(okBin, 0o755);

    const brokenShim = join(dir, 'shfmt-broken');
    await writeFile(
      brokenShim,
      '#!/bin/sh\necho "mise ERROR No version is set for shim: shfmt. Run \\`mise use -g shfmt@3.14.1\\`" >&2\nexit 1\n',
      'utf8',
    );
    await chmod(brokenShim, 0o755);

    const okResult = await probeSystemCliHealth(okBin, 'shfmt', { bypassCache: true });
    assert.equal(okResult.ok, true);
    assert.equal(okResult.version, '3.14.1');

    const failResult = await probeSystemCliHealth(brokenShim, 'shfmt', { bypassCache: true });
    assert.equal(failResult.ok, false);
    assert.match(failResult.error ?? '', /mise ERROR No version is set for shim: shfmt/u);
  });
});

test('probeSystemCliHealth recovers automatically after failure TTL expires once shim is fixed', async () => {
  await withTempDir(async (dir) => {
    const shim = join(dir, 'shfmt');
    await writeFile(shim, '#!/bin/sh\necho "mise ERROR no version set" >&2\nexit 1\n', 'utf8');
    await chmod(shim, 0o755);

    let fakeNow = 1_000;
    const first = await probeSystemCliHealth(shim, 'shfmt', { now: () => fakeNow });
    assert.equal(first.ok, false);

    // Fix shim on disk; within 5s failure TTL it returns cached failure, after 5s it re-probes and succeeds.
    await writeFile(shim, '#!/bin/sh\necho "v3.14.1"\nexit 0\n', 'utf8');
    await chmod(shim, 0o755);

    fakeNow += 2_000;
    const cachedFail = await probeSystemCliHealth(shim, 'shfmt', { now: () => fakeNow });
    assert.equal(cachedFail.ok, false);

    fakeNow += 5_000;
    const recovered = await probeSystemCliHealth(shim, 'shfmt', { now: () => fakeNow });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.version, '3.14.1');
  });
});

test('EditorExtensionService marks broken system-path shfmt shim as failed with lastError instead of fake installed', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    const projectRoot = join(dir, 'project');
    const binDir = join(dir, 'bin');
    await writeFile(join(dir, '.keep'), '', 'utf8');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(dataDir, { recursive: true });
    await mkdir(projectRoot, { recursive: true });
    await mkdir(binDir, { recursive: true });

    const brokenShfmt = join(binDir, 'shfmt');
    await writeFile(
      brokenShfmt,
      '#!/bin/sh\necho "mise ERROR No version is set for shim: shfmt." >&2\nexit 1\n',
      'utf8',
    );
    await chmod(brokenShfmt, 0o755);

    const prevPath = process.env.PATH;
    process.env.PATH = `${binDir}:${prevPath ?? ''}`;
    try {
      const service = createEditorExtensionService({
        dataDir,
        resolveProjectRoot: () => projectRoot,
      });
      const snapshot = await service.list('proj-1');
      const shfmtItem = snapshot.items.find((item) => item.manifest.id === 'formatter.shfmt');
      assert.ok(shfmtItem);
      assert.equal(shfmtItem.resolvedSource, 'system-path');
      assert.equal(shfmtItem.installState, 'failed');
      assert.match(shfmtItem.lastError ?? '', /mise ERROR No version is set for shim: shfmt/u);
    } finally {
      process.env.PATH = prevPath;
    }
  });
});
