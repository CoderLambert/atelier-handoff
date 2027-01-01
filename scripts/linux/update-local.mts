/**
 * @file 编排 Linux 用户级菜单版更新。
 * @implementation 选定源码快照，复用已验证候选，并交给独立用户服务完成安全切换。
 * 获取串行锁时写入 owner 并自动回收无存活进程的遗留锁，终止信号在交接前释放锁。
 * @updated 2027-01-01T18:15:00+08:00
 */
import { lstat, mkdtemp, readFile, readlink, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { candidateFor, exec, sourceSelection } from './local-update/build.mjs';
import { loadLocalUpdateConfig, localUpdateOptions } from './local-update/config.mjs';
import {
  statIfPresent,
  digest,
  privateDirectory,
  readJson,
  writeState,
} from './local-update/files.mjs';
import { acquireUpdateLock, releaseUpdateLock, writeLockOwner } from './local-update/lock.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({
  options: {
    help: { type: 'boolean' },
    status: { type: 'boolean' },
    'prepare-only': { type: 'boolean' },
    ref: { type: 'string' },
    include: { type: 'string', multiple: true },
    install: { type: 'string', default: join(homedir(), '.local/opt/atelier') },
    'desktop-id': { type: 'string', default: 'atelier-deepseek' },
    data: { type: 'string' },
    profile: { type: 'string' },
    'wait-seconds': { type: 'string', default: '120' },
  },
});

async function main() {
  if (values.help) {
    console.log(`npm run desktop:update-local -- [options]
  Local defaults: .local/desktop-update.json (data, profile, optional include, buildNode and buildShunt)
  --data ABSOLUTE_PATH    Existing application data directory
  --profile ABSOLUTE_PATH Existing Electron profile
  --ref REVISION          Build an explicit commit, ignoring local edits
  --include SOURCE_FILE   Overlay only this file on HEAD (repeatable)
  --prepare-only          Validate and retain the candidate without changing the menu
  --status                Show the latest local update state
  --install ABSOLUTE_PATH User installation root (default ~/.local/opt/atelier)
  --desktop-id ID         Menu entry (default atelier-deepseek)
  --wait-seconds N       Wait for safe exit in the independent service (default 120)`);
    return;
  }
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.())
    throw new Error('Local update requires a non-root Linux x64 desktop user.');
  if (!isAbsolute(values.install)) throw new Error('Installation path must be absolute.');
  const install = await realpath(values.install);
  const metadata = join(install, '.updates');
  const status = join(metadata, 'status.json');
  if (values.status) {
    if (!(await statIfPresent(status))) console.log('No update receipt yet.');
    else console.log(JSON.stringify(await readJson(status), null, 2));
    return;
  }
  const config =
    values.install === join(homedir(), '.local/opt/atelier') &&
    values['desktop-id'] === 'atelier-deepseek'
      ? await loadLocalUpdateConfig(root)
      : undefined;
  const { data, profile, include, buildNode, buildShunt } = localUpdateOptions(
    config,
    values,
    process.env.ATELIER_DATA_DIR,
  );
  if (!data || !profile || !isAbsolute(data) || !isAbsolute(profile))
    throw new Error(
      'Set existing data and profile paths in .local/desktop-update.json or pass --data and --profile.',
    );
  const targetData = await realpath(data);
  const targetProfile = await realpath(profile);
  const uid = process.getuid();
  for (const path of [install, targetData, targetProfile, join(install, 'releases')]) {
    const info = await lstat(path);
    if (!info.isDirectory() || info.uid !== uid || info.mode & 0o022)
      throw new Error(`Not a user-owned, non-shared directory: ${path}`);
  }
  const releases = join(install, 'releases');
  if ((await realpath(releases)) !== releases)
    throw new Error('The release directory cannot be a symlink.');
  const current = await readlink(join(install, 'current'));
  if (!/^releases\/[a-zA-Z0-9][a-zA-Z0-9.-]*$/u.test(current))
    throw new Error('Not a supported user-level Atelier installation.');
  const desktopId = values['desktop-id'];
  if (!/^atelier(?:-[a-z0-9-]+)?$/u.test(desktopId))
    throw new Error('Select an Atelier desktop entry.');
  const applicationHome = process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share');
  if (!isAbsolute(applicationHome)) throw new Error('XDG_DATA_HOME must be absolute.');
  const menu = join(applicationHome, 'applications', `${desktopId}.desktop`);
  const menuFile = await lstat(menu);
  const menuHash = await digest(menu);
  const desktopExec = /^Exec=(.+)$/mu.exec(await readFile(menu, 'utf8'))?.[1];
  if (
    !menuFile.isFile() ||
    menuFile.uid !== uid ||
    menuFile.mode & 0o022 ||
    !desktopExec ||
    !desktopExec.startsWith(`${install}/current/`)
  )
    throw new Error(
      'The current user menu must launch through this installation’s current pointer.',
    );
  const wait = Number(values['wait-seconds']);
  if (!/^\d+$/u.test(values['wait-seconds']) || !Number.isInteger(wait) || wait < 0 || wait > 1800)
    throw new Error('--wait-seconds must be an integer from 0 to 1800.');
  const source = await sourceSelection(root, values.ref, include);
  if (buildNode && !process.env.ATELIER_BUILD_NODE && !process.env.ATELIER_NODE_BINARY)
    process.env.ATELIER_BUILD_NODE = buildNode;
  if (buildShunt && !process.env.ATELIER_BUILD_SHUNT) process.env.ATELIER_BUILD_SHUNT = buildShunt;
  await privateDirectory(metadata);
  const lock = join(metadata, 'lock');
  const begun = Date.now();
  const { reclaimed } = await acquireUpdateLock(lock, 'prepare', begun);
  if (reclaimed)
    console.warn(
      `Reclaimed a stale update lock (previous role ${reclaimed.owner?.role ?? 'unknown'}, age ${Math.round(reclaimed.ageMs / 1000)} s).`,
    );
  await writeLockOwner(lock, { role: 'prepare', pid: process.pid, started: begun });
  let handedOff = false;
  const terminateSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const onTerminate = (signal: (typeof terminateSignals)[number]) => {
    if (handedOff) {
      process.off(signal, onTerminate);
      process.kill(process.pid, signal);
      return;
    }
    void releaseUpdateLock(lock).finally(() => {
      process.exit(128 + (signal === 'SIGINT' ? 2 : 15));
    });
  };
  for (const signal of terminateSignals) process.once(signal, onTerminate);
  try {
    if (current === `releases/local-${source.id}`) {
      await writeState(status, {
        status: 'up-to-date',
        source: source.id,
        elapsedMs: Date.now() - begun,
      });
      console.log('The menu already points to the selected release. No switch performed.');
      return;
    }
    await writeState(status, { status: 'preparing', source: source.id, started: begun });
    const { tag, existing, reused } = await candidateFor(root, releases, metadata, source);
    const elapsedMs = Date.now() - begun;
    await writeState(status, { status: 'prepared', candidate: tag, reused, elapsedMs });
    console.log(
      `Prepared ${tag} (${reused ? 'reused' : 'built and smoke tested'}, ${elapsedMs} ms).`,
    );
    if (values['prepare-only']) return;
    const job = await mkdtemp(join(metadata, 'apply-'));
    const worker = join(job, 'apply.mjs');
    await build({
      entryPoints: [join(root, 'scripts/linux/local-update/apply.mts')],
      outfile: worker,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node24',
    });
    await writeState(join(job, 'request.json'), {
      install,
      profile: targetProfile,
      data: targetData,
      desktopId,
      applicationHome,
      menuHash,
      tag,
      candidate: existing,
      wait,
    });
    await writeState(status, { status: 'scheduled', candidate: tag, job, reused, elapsedMs });
    const unit = `atelier-local-update-${tag.slice(6, 18)}-${Date.now()}`;
    await exec('systemd-run', [
      '--user',
      '--quiet',
      '--collect',
      `--unit=${unit}`,
      '--property=UMask=0077',
      `--property=StandardOutput=append:${join(job, 'apply.log')}`,
      `--property=StandardError=append:${join(job, 'apply.log')}`,
      process.execPath,
      worker,
      job,
    ]);
    handedOff = true;
    console.log(
      `Switch scheduled; not yet complete. Check npm run desktop:update-local -- --status or ${join(job, 'apply.log')}.`,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await writeState(status, { status: 'failed', detail, elapsedMs: Date.now() - begun });
    throw error;
  } finally {
    for (const signal of terminateSignals) process.off(signal, onTerminate);
    if (!handedOff) await releaseUpdateLock(lock);
  }
}
await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
