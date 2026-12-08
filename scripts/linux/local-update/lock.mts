/**
 * @file 管理本地更新串行锁并自动回收遗留锁。
 * @implementation 以 0700 lock 目录为互斥量并写入 owner（角色/pid/起始时间）；EEXIST 时扫描 /proc
 * cmdline 判定是否仍有更新编排或切换进程，用 /proc/<pid> 的 ctime 排除 PID 复用；只有确认无存活进程且
 * 锁超过宽限期才接管，避免中断正在编译或正在切换的任务。
 * @updated 2026-12-07T23:25:00+08:00
 */
import { lstat, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { writeState } from './files.mjs';

export type LockRole = 'prepare' | 'apply';
export interface LockOwner {
  role: LockRole;
  pid: number;
  started: number;
}
export interface LockHolder extends LockOwner {
  /** /proc/<pid> ctime，秒级进程起始时间。 */
  procStartSec: number;
}
export interface ReclaimedLock {
  ageMs: number;
  owner: LockOwner | undefined;
}

/** 无 owner 证据的新锁至少经过该宽限期才允许接管，覆盖交接与 owner 写入的瞬间。 */
export const STALE_GRACE_MS = 30_000;

export class LockBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LockBusyError';
  }
}

export function parseOwner(raw: string): LockOwner | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  const candidate = value as Record<string, unknown>;
  if (candidate.role !== 'prepare' && candidate.role !== 'apply') return;
  if (typeof candidate.pid !== 'number' || !Number.isInteger(candidate.pid) || candidate.pid <= 0)
    return;
  if (
    typeof candidate.started !== 'number' ||
    !Number.isFinite(candidate.started) ||
    candidate.started <= 0
  )
    return;
  return { role: candidate.role, pid: candidate.pid, started: candidate.started };
}

/** 根据 cmdline 判断进程是否为本地更新编排进程或属于本安装目录的切换 worker。 */
export function holderFromCmdline(
  pid: number,
  cmdline: string,
  metadataDir: string,
  procStartSec: number,
): LockHolder | undefined {
  if (cmdline.includes(join('scripts', 'linux', 'update-local')))
    return { role: 'prepare', pid, started: procStartSec * 1000, procStartSec };
  if (cmdline.includes(`${metadataDir}${join('/')}apply-`) && cmdline.includes('apply.mjs'))
    return { role: 'apply', pid, started: procStartSec * 1000, procStartSec };
  return;
}

/**
 * 扫描 /proc 查找仍在运行的更新相关进程。owner.json 中的 pid 会再核对起始时间以排除 PID 复用。
 */
export async function findLiveHolder(
  metadataDir: string,
  options: { procRoot?: string; selfPid?: number } = {},
): Promise<LockHolder | undefined> {
  const procRoot = options.procRoot ?? '/proc';
  const selfPid = options.selfPid ?? process.pid;
  let entries: string[];
  try {
    entries = await readdir(procRoot);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!/^\d+$/u.test(entry)) continue;
    const pid = Number(entry);
    if (pid === selfPid) continue;
    const pidDir = join(procRoot, entry);
    try {
      const [info, raw] = await Promise.all([
        stat(pidDir),
        readFile(join(pidDir, 'cmdline'), 'utf8'),
      ]);
      const cmdline = raw.replaceAll('\0', ' ');
      const holder = holderFromCmdline(pid, cmdline, metadataDir, Math.floor(info.ctimeMs / 1000));
      if (holder) return holder;
    } catch {
      // 进程可能刚好退出，或 cmdline 不可读，跳过。
    }
  }
  return;
}

async function readOwner(lock: string): Promise<LockOwner | undefined> {
  try {
    return parseOwner(await readFile(join(lock, 'owner.json'), 'utf8'));
  } catch {
    return;
  }
}
/**
 * 获取本地更新锁。遇到遗留锁时，只有 /proc 中不存在更新进程且锁龄超过宽限期才回收；
 * 否则抛出 LockBusyError，保持与既有“另一个更新正在进行”相同的防重入语义。
 */
export async function acquireUpdateLock(
  lock: string,
  role: LockRole,
  started: number,
  options: { procRoot?: string; now?: number; graceMs?: number } = {},
): Promise<{ reclaimed?: ReclaimedLock }> {
  try {
    await mkdir(lock, { mode: 0o700 });
    return {};
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
  }
  const metadataDir = join(lock, '..');
  const holder = await findLiveHolder(metadataDir, {
    procRoot: options.procRoot,
    selfPid: process.pid,
  });
  if (holder)
    throw new LockBusyError(
      `Another local update is active (pid ${holder.pid}, role ${holder.role}). Inspect --status before retrying.`,
    );

  const owner = await readOwner(lock);
  const now = options.now ?? Date.now();
  let info;
  try {
    info = await lstat(lock);
  } catch (error2) {
    if (error2 instanceof Error && 'code' in error2 && error2.code === 'ENOENT') return {};
    throw error2;
  }
  const ageMs = now - info.mtimeMs;
  const graceMs = options.graceMs ?? STALE_GRACE_MS;
  if (ageMs < graceMs)
    throw new LockBusyError(
      `A recent local update lock has no live owner (age ${Math.max(0, Math.round(ageMs))} ms). Inspect --status or retry shortly.`,
    );
  await rm(lock, { recursive: true, force: true });
  await mkdir(lock, { mode: 0o700 });
  return { reclaimed: { ageMs, owner } };
}

export async function writeLockOwner(lock: string, owner: LockOwner): Promise<void> {
  await writeState(join(lock, 'owner.json'), owner);
}

export async function releaseUpdateLock(lock: string): Promise<void> {
  await rm(lock, { recursive: true, force: true });
}
