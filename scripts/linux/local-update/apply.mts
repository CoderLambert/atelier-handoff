/**
 * @file 在独立进程中切换已验收的用户级桌面发行目录。
 * @implementation 等宿主预约退出和释放数据锁，再备份、切换、启动并核对；失败时只做安全回退。
 * 交接后立即把串行锁 owner 改写为 worker，结束时统一释放。
 * @updated 2026-12-08T16:09:00+08:00
 */
import { execFile } from 'node:child_process';
import { lstat, readlink, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { acquireDataOwner } from '#server/data-owner.js';
import {
  statIfPresent,
  candidateSchema,
  digest,
  privateDirectory,
  readJson,
  switchRelease,
  writeState,
} from './files.mjs';
import { releaseUpdateLock, writeLockOwner } from './lock.mjs';
import {
  backupDatabase,
  checkPreserved,
  controlDesktop,
  dataIdle,
  identify,
  profileOwner,
  schemaVersion,
  until,
} from './runtime.mjs';

const exec = promisify(execFile);
export const receiptSchema = z.strictObject({
  install: z.string().startsWith('/'),
  profile: z.string().startsWith('/'),
  data: z.string().startsWith('/'),
  desktopId: z.string().regex(/^atelier(?:-[a-z0-9-]+)?$/u),
  applicationHome: z.string().startsWith('/'),
  menuHash: z.string().regex(/^[0-9a-f]{64}$/u),
  tag: z.string().regex(/^local-[0-9a-f]{64}$/u),
  candidate: candidateSchema,
  wait: z.int().min(0).max(1800),
});
export type ApplyReceipt = z.infer<typeof receiptSchema>;

async function main(job: string) {
  const input = receiptSchema.parse(await readJson(join(job, 'request.json')));
  const { install, profile, data, desktopId, applicationHome, menuHash, candidate, tag, wait } =
    input;
  const menu = join(applicationHome, 'applications', `${desktopId}.desktop`);
  const current = join(install, 'current');
  const next = `releases/${tag}`;
  const previous = await readlink(current);
  if (!/^releases\/[a-zA-Z0-9][a-zA-Z0-9.-]*$/u.test(previous))
    throw new Error('Unsupported current release pointer.');
  const before = join(install, previous);
  const after = join(install, next);
  const database = join(data, 'atelier.sqlite');
  const backup = join(job, 'before.sqlite');
  const stateFile = join(install, '.updates/status.json');
  const lock = join(install, '.updates/lock');
  const started = Date.now();
  // 交接后锁由 worker 持有：立刻改写 owner，避免编排进程退出后被误判为遗留锁。
  await privateDirectory(lock);
  await writeLockOwner(lock, { role: 'apply', pid: process.pid, started });
  let switched = false;
  let oldStopped = false;
  let phase = '';
  let failed = false;
  async function state(status: string, detail?: string) {
    if (status === phase && !detail) return;
    phase = status;
    await writeState(stateFile, {
      status,
      detail,
      candidate: next,
      previous,
      job,
      started,
      elapsedMs: Date.now() - started,
    });
    console.log(detail ? `${status}: ${detail}` : status);
  }
  async function verifyReady(root: string) {
    return until(35, async () => {
      const value = await controlDesktop(profile, 'status');
      if (!value || value.state !== 'ready') return;
      await identify(value, join(root, 'atelier'), data);
      if (await dataIdle(data)) return;
      return value;
    });
  }
  async function verifyMenu() {
    const info = await lstat(menu);
    if (
      !info.isFile() ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o022 ||
      (await digest(menu)) !== menuHash
    )
      throw new Error('Menu entry changed after update preparation.');
  }
  async function launch() {
    await verifyMenu();
    // The desktop must outlive the updater service's cgroup.
    await exec(
      'systemd-run',
      [
        '--user',
        '--quiet',
        '--collect',
        '--property=ExitType=cgroup',
        `--setenv=XDG_DATA_HOME=${applicationHome}`,
        'gtk-launch',
        desktopId,
      ],
      { timeout: 12_000 },
    );
  }
  try {
    if ((await realpath(before)) !== before || (await realpath(after)) !== after)
      throw new Error('Release paths must be real directories.');
    if (previous === next) {
      await state('up-to-date');
      return;
    }
    if (!(await lstat(database)).isFile())
      throw new Error('The selected data directory is not an existing workspace.');
    if (schemaVersion(database) > candidate.schemaVersion)
      throw new Error('Candidate would downgrade the workspace schema.');
    await verifyMenu();
    const readyToSwap = await until(wait, async () => {
      if ((await readlink(current)) !== previous)
        throw new Error('Menu pointer changed while waiting.');
      const old = await controlDesktop(profile, 'status');
      if (!old) {
        if ((await dataIdle(data)) && !(await profileOwner(profile))) return true;
        await state('waiting-for-normal-quit');
        return;
      }
      await identify(old, join(before, 'atelier'), data);
      const response = await controlDesktop(profile, 'restart');
      if (response?.pid !== old.pid) {
        await state('waiting-for-desktop');
        return;
      }
      if (response.state === 'accepted') {
        await state('waiting-for-shutdown');
        const exited = await until(20, async () => {
          if (
            (await dataIdle(data)) &&
            !(await profileOwner(profile)) &&
            !(await statIfPresent(`/proc/${old.pid}`))
          )
            return true;
        });
        if (!exited) throw new Error('Desktop accepted the request but did not fully exit.');
        return true;
      }
      await state(
        response.state === 'browser-busy' ? 'waiting-for-browser' : 'waiting-for-runtime',
      );
    });
    if (!readyToSwap) {
      await state(
        'deferred',
        'Desktop is busy or does not support the restart protocol. Quit normally if necessary; rerun to reuse the candidate.',
      );
      return;
    }
    oldStopped = true;
    const priorVersion = schemaVersion(database);
    if (priorVersion > candidate.schemaVersion)
      throw new Error('Candidate would downgrade the workspace schema.');
    await state('backing-up');
    const release = acquireDataOwner(data);
    try {
      await backupDatabase(database, backup);
      if ((await readlink(current)) !== previous || (await profileOwner(profile)))
        throw new Error('Desktop reopened or menu pointer changed during backup.');
      await verifyMenu();
      await switchRelease(current, next);
      switched = true;
    } finally {
      release();
    }
    await state('starting-new-desktop');
    await launch();
    if (!(await verifyReady(after))) throw new Error('The new desktop did not report readiness.');
    checkPreserved(database, backup, candidate.schemaVersion);
    await state('updated');
  } catch (error) {
    failed = true;
    let detail = error instanceof Error ? error.message : String(error);
    let outcome = 'failed';
    if (oldStopped && (await dataIdle(data)) && !(await profileOwner(profile))) {
      try {
        if (
          switched &&
          (await readlink(current)) === next &&
          schemaVersion(database) === schemaVersion(backup)
        ) {
          await switchRelease(current, previous);
          switched = false;
        }
        if (!switched && (await readlink(current)) === previous) {
          await launch();
          outcome = (await until(12, async () =>
            !(await dataIdle(data)) && (await profileOwner(profile)) ? true : undefined,
          ))
            ? 'rolled-back'
            : 'rollback-launched';
        }
      } catch {
        detail += ' Automatic fallback could not be started.';
      }
    }
    await state(outcome, detail);
  } finally {
    await releaseUpdateLock(lock);
  }
  if (failed) process.exitCode = 1;
}

const [job] = process.argv.slice(2);
if (!job) throw new Error('Missing update receipt directory.');
await main(job);
