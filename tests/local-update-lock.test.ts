/**
 * @file 验证 Linux 本地更新锁的互斥与遗留锁回收。
 * @implementation 用临时目录构造新旧锁和 owner.json，并派生 cmdline 带更新特征的存活进程，
 * 校验忙锁拒绝、宽限期保护与无存活进程时的回收。
 * @updated 2026-12-07T23:30:00+08:00
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  STALE_GRACE_MS,
  LockBusyError,
  acquireUpdateLock,
  findLiveHolder,
  holderFromCmdline,
  parseOwner,
  releaseUpdateLock,
  writeLockOwner,
} from '../scripts/linux/local-update/lock.mjs';

async function withTempMetadata(): Promise<{ metadata: string; lock: string }> {
  const metadata = await mkdtemp(join(tmpdir(), 'atelier-lock-test-'));
  return { metadata, lock: join(metadata, 'lock') };
}

function spawnHolder(args: string[]) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)', ...args], {
    stdio: 'ignore',
  });
  return child;
}

async function waitForProc(pid: number) {
  const { existsSync } = await import('node:fs');
  for (let i = 0; i < 50; i += 1) {
    if (existsSync(`/proc/${pid}/cmdline`)) return;
    await delay(10);
  }
  throw new Error(`holder process ${pid} never appeared in /proc`);
}

test('parseOwner accepts only well-formed records', () => {
  assert.deepEqual(
    parseOwner(JSON.stringify({ role: 'apply', pid: 42, started: 1796654822319 })),
    { role: 'apply', pid: 42, started: 1796654822319 },
  );
  assert.equal(parseOwner('not json'), undefined);
  assert.equal(parseOwner(JSON.stringify({ role: 'nope', pid: 42, started: 1 })), undefined);
  assert.equal(parseOwner(JSON.stringify({ role: 'apply', pid: -1, started: 1 })), undefined);
  assert.equal(parseOwner(JSON.stringify({ role: 'apply', pid: 42, started: 0 })), undefined);
});

test('holderFromCmdline recognizes orchestrator and scoped apply worker', () => {
  const meta = '/home/u/.local/opt/atelier/.updates';
  assert.equal(
    holderFromCmdline(
      1,
      `node --import tsx /repo/scripts/linux/update-local.mts --wait-seconds 600`,
      meta,
      100,
    )?.role,
    'prepare',
  );
  assert.equal(
    holderFromCmdline(
      2,
      `node ${meta}/apply-ab12/apply.mjs ${meta}/apply-ab12`,
      meta,
      100,
    )?.role,
    'apply',
  );
  // 其他安装目录的 worker 不算本目录持锁者。
  assert.equal(
    holderFromCmdline(3, '/other/.updates/apply-x/apply.mjs /other/.updates/apply-x', meta, 100),
    undefined,
  );
  assert.equal(holderFromCmdline(4, 'node server/main.js', meta, 100), undefined);
});

test('fresh lock is acquired and released', async () => {
  const { metadata, lock } = await withTempMetadata();
  try {
    const result = await acquireUpdateLock(lock, 'prepare', Date.now());
    assert.deepEqual(result, {});
    await writeLockOwner(lock, { role: 'prepare', pid: process.pid, started: Date.now() });
    await releaseUpdateLock(lock);
    const again = await acquireUpdateLock(lock, 'prepare', Date.now());
    assert.deepEqual(again, {});
  } finally {
    await rm(metadata, { recursive: true, force: true });
  }
});

test('stale ownerless lock is reclaimed after the grace period', async () => {
  const { metadata, lock } = await withTempMetadata();
  try {
    const result = await acquireUpdateLock(lock, 'prepare', Date.now());
    assert.deepEqual(result, {});
    await releaseUpdateLock(lock);
    // 模拟异常退出留下的空锁。
    await mkdir(lock, { mode: 0o700 });
    const old = (Date.now() - STALE_GRACE_MS - 5_000) / 1000;
    await utimes(lock, old, old);
    const reclaimed = await acquireUpdateLock(lock, 'prepare', Date.now());
    assert.ok(reclaimed.reclaimed);
    assert.equal(reclaimed.reclaimed?.owner, undefined);
    assert.ok((reclaimed.reclaimed?.ageMs ?? 0) >= STALE_GRACE_MS);
  } finally {
    await rm(metadata, { recursive: true, force: true });
  }
});

test('recent ownerless lock stays busy within the grace period', async () => {
  const { metadata, lock } = await withTempMetadata();
  try {
    await acquireUpdateLock(lock, 'prepare', Date.now());
    await releaseUpdateLock(lock);
    await mkdir(lock, { mode: 0o700 });
    await assert.rejects(
      () => acquireUpdateLock(lock, 'prepare', Date.now()),
      (error: unknown) => error instanceof LockBusyError,
    );
  } finally {
    await rm(metadata, { recursive: true, force: true });
  }
});

test('live apply worker blocks takeover even when owner.json names a dead pid', async () => {
  const { metadata, lock } = await withTempMetadata();
  const child = spawnHolder([
    join(metadata, 'apply-ab12cd', 'apply.mjs'),
    join(metadata, 'apply-ab12cd'),
  ]);
  try {
    await waitForProc(child.pid ?? 0);
    await acquireUpdateLock(lock, 'prepare', Date.now());
    await writeLockOwner(lock, { role: 'apply', pid: 999_999, started: Date.now() - 60_000 });
    const old = (Date.now() - 120_000) / 1000;
    await utimes(lock, old, old);
    await assert.rejects(
      () => acquireUpdateLock(lock, 'prepare', Date.now()),
      (error: unknown) => error instanceof LockBusyError && /role apply/u.test(error.message),
    );
    const holder = await findLiveHolder(metadata);
    assert.equal(holder?.pid, child.pid);
  } finally {
    child.kill('SIGKILL');
    await rm(metadata, { recursive: true, force: true });
  }
});

test('live orchestrator blocks takeover', async () => {
  const { metadata, lock } = await withTempMetadata();
  const child = spawnHolder(['scripts/linux/update-local.mts', '--status']);
  try {
    await waitForProc(child.pid ?? 0);
    await acquireUpdateLock(lock, 'prepare', Date.now());
    const old = (Date.now() - 120_000) / 1000;
    await utimes(lock, old, old);
    await assert.rejects(
      () => acquireUpdateLock(lock, 'prepare', Date.now()),
      (error: unknown) => error instanceof LockBusyError && /role prepare/u.test(error.message),
    );
  } finally {
    child.kill('SIGKILL');
    await rm(metadata, { recursive: true, force: true });
  }
});
