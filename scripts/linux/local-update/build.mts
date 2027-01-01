/**
 * @file 组装本机菜单更新候选并在隔离环境启动。
 * @implementation 冻结明确的 Git 源码，校验显式插件源码、既有插件清单和已跟踪客户端入口，再复用同版发行组装。
 * @updated 2027-01-01T16:51:00+08:00
 */
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { _electron } from 'playwright-core';
import { z } from 'zod';
import {
  statIfPresent,
  candidateSchema,
  digest,
  readJson,
  verifyCandidate,
  writeState,
  type Candidate,
} from './files.mjs';
import { controlDesktop, dataIdle, identify, schemaVersion } from './runtime.mjs';

export const exec = promisify(execFile);
const inputPath = /^(?:[^/]+\/)*[^/]+$/u;

export function classifyOverlay(path: string) {
  const parts = path.split('/');
  if (
    !inputPath.test(path) ||
    parts.some((part) => part.startsWith('.') || part === 'node_modules')
  )
    throw new Error(`Not a supported release source path: ${path}`);
  const plugin = /^examples\/plugins\/([a-z0-9][a-z0-9-]*)\/(.+)$/u.exec(path);
  if (plugin?.[1]) {
    if (/[\\\u0000-\u001f\u007f]/u.test(path))
      throw new Error(`Not a supported release source path: ${path}`);
    const manifest = 'examples/plugins/' + plugin[1] + '/atelier-plugin.json';
    if (plugin[2] === 'dist/client/index.mjs') return { manifest, trackedOnly: true };
    if (plugin[2]?.startsWith('src/') && /\.tsx?$/u.test(path) && !parts.includes('dist'))
      return { manifest, trackedOnly: false };
  } else if (
    !parts.includes('dist') &&
    /^(?:(?:desktop|frontend|packages|scripts|server|shared|tests|prototype)\/|package(?:-lock)?\.json$|tsconfig[^/]*\.json$)/u.test(
      path,
    )
  )
    return { trackedOnly: false };
  throw new Error(`Not a supported release source path: ${path}`);
}

export async function sourceSelection(root: string, ref: string | undefined, include: string[]) {
  const git = async (...args: string[]) =>
    (await exec('git', ['-C', root, ...args], { maxBuffer: 8_000_000 })).stdout;
  if (ref && include.length) throw new Error('Choose either --ref or explicit --include files.');
  if (
    !ref &&
    !include.length &&
    (await git('status', '--porcelain=v1', '--untracked-files=normal')).length
  )
    throw new Error(
      'Working tree is dirty. Use --ref for a committed version, or explicitly select files with repeated --include.',
    );
  const commit = (
    await git('rev-parse', '--verify', '--end-of-options', `${ref ?? 'HEAD'}^{commit}`)
  ).trim();
  const shortCommit = (
    await git('rev-parse', '--short', '--verify', '--end-of-options', commit)
  ).trim();
  const committedAt = (await git('show', '-s', '--format=%cI', commit)).trim();
  let branch = 'HEAD';
  try {
    const resolvedBranch = (
      await git('rev-parse', '--abbrev-ref', '--verify', '--end-of-options', ref ?? 'HEAD')
    ).trim();
    if (resolvedBranch) branch = resolvedBranch;
    else if (ref?.trim()) branch = ref.trim();
  } catch {
    if (ref?.trim()) branch = ref.trim();
  }
  const overlays: { path: string; content: Buffer; mode: number }[] = [];
  const pluginManifests = new Set<string>();
  for (const path of [...new Set(include)].sort()) {
    const selection = classifyOverlay(path);
    if (selection.manifest && !pluginManifests.has(selection.manifest)) {
      const known = await git('ls-tree', '-z', '--name-only', commit, '--', selection.manifest);
      if (known !== selection.manifest + '\0')
        throw new Error(`Select a plugin present in the build revision: ${path}`);
      pluginManifests.add(selection.manifest);
    }
    const names = (
      await git(
        'ls-files',
        '--cached',
        ...(selection.trackedOnly ? [] : ['--others', '--exclude-standard']),
        '-z',
        '--',
        `:(literal)${path}`,
      )
    ).split('\0');
    const fullPath = join(root, path);
    const info = await statIfPresent(fullPath);
    if (
      !names.includes(path) ||
      !info?.isFile() ||
      info.size > 16_000_000 ||
      (await realpath(fullPath)) !== fullPath
    )
      throw new Error(`Select an exact, non-ignored regular source file: ${path}`);
    overlays.push({ path, content: await readFile(fullPath), mode: info.mode & 0o777 });
  }
  const hash = createHash('sha256').update(
    JSON.stringify([1, commit, process.versions.node, process.env.SOURCE_DATE_EPOCH ?? 'default']),
  );
  for (const item of overlays)
    hash.update(
      JSON.stringify([
        item.path,
        item.mode,
        createHash('sha256').update(item.content).digest('hex'),
      ]),
    );
  return { commit, shortCommit, committedAt, branch, overlays, id: hash.digest('hex') };
}

type Source = Awaited<ReturnType<typeof sourceSelection>>;

async function run(
  program: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(program, args, { ...options, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`${program} exited ${code ?? signal}`)),
    );
  });
}

export async function smokeCandidate(executable: string, check?: string) {
  const home = await mkdtemp(join(tmpdir(), 'atelier-update-smoke-'));
  const data = join(home, 'data');
  const profile = join(home, 'p');
  try {
    // Deliberately omit model API credentials and bootstrap an offline workspace.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(?:PATH|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|XAUTHORITY|LANG|LC_.*)$/u.test(
          key,
        ),
      ),
    );
    const desktop = await _electron.launch({
      executablePath: executable,
      chromiumSandbox: true,
      args: [
        `--user-data-dir=${profile}`,
        ...(env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : []),
        '--disable-gpu',
      ],
      timeout: 35_000,
      env: {
        ...env,
        HOME: home,
        XDG_CONFIG_HOME: join(home, 'config'),
        XDG_DATA_HOME: join(home, 'share'),
        ATELIER_DATA_DIR: data,
        ATELIER_GATEWAY: 'http://127.0.0.1:1',
        ATELIER_MAGPIE_URL: '',
      },
    });
    let closed = false;
    try {
      const page = await desktop.firstWindow({ timeout: 25_000 });
      await page.waitForFunction(
        async () => {
          const response = await fetch('/api/bootstrap');
          if (!response.ok) return false;
          const value = await response.json();
          return (
            Array.isArray(value?.projects) &&
            Array.isArray(value?.sessions) &&
            typeof value?.config === 'object'
          );
        },
        undefined,
        { timeout: 15_000 },
      );
      const state = await controlDesktop(profile, 'status');
      if (!state || state.state !== 'ready')
        throw new Error('Candidate does not implement the update control protocol.');
      await identify(state, executable, data);
      const version = schemaVersion(join(data, 'atelier.sqlite'));
      if (check)
        await run(process.execPath, ['--import', 'tsx', check, executable], { cwd: process.cwd() });
      await desktop.close();
      closed = true;
      if (!(await dataIdle(data)))
        throw new Error('Candidate smoke did not release its data lock.');
      return version;
    } catch (error) {
      if (!closed) await desktop.close().catch(() => {});
      throw error;
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

export async function candidateFor(
  root: string,
  releases: string,
  metadata: string,
  source: Source,
  check?: string,
) {
  const tag = `local-${source.id}`;
  const candidate = join(releases, tag);
  const accepted = join(metadata, `${tag}.json`);
  const verify = join(candidate, 'atelier');
  if (await statIfPresent(accepted)) {
    const existing = candidateSchema.parse(await readJson(accepted));
    if (existing.source !== source.id) throw new Error('Candidate source does not match receipt.');
    await verifyCandidate(candidate, existing.inventory);
    if (check) await smokeCandidate(verify, check);
    return { tag, candidate, existing, reused: true };
  }
  if (await statIfPresent(candidate))
    throw new Error('Candidate directory exists without a receipt; inspect it before retrying.');
  const build = await mkdtemp(join(metadata, 'build-'));
  const stage = join(build, 'source');
  try {
    await mkdir(stage);
    const archive = join(build, 'source.tar');
    await run('git', ['archive', '-o', archive, source.commit], { cwd: root });
    await run('tar', ['-xf', archive, '-C', stage], { cwd: build });
    for (const item of source.overlays) {
      const path = join(stage, item.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, item.content, { mode: item.mode });
    }
    if (
      (await digest(join(root, 'package-lock.json'))) !==
      (await digest(join(stage, 'package-lock.json')))
    )
      throw new Error(
        'Selected lockfile and installed dependencies differ. Install the selected tree’s dependencies first.',
      );
    await cp(join(root, 'node_modules'), join(stage, 'node_modules'), {
      recursive: true,
      verbatimSymlinks: true,
      mode: constants.COPYFILE_FICLONE,
    });
    await run('npm', ['run', 'package:linux', '--', '--stage-only'], {
      cwd: stage,
      env: {
        ...process.env,
        ATELIER_BUILD_BRANCH: source.branch,
        ATELIER_BUILD_COMMIT: source.shortCommit,
        ATELIER_BUILD_COMMITTED_AT: source.committedAt,
        ATELIER_BUILD_DIRTY: source.overlays.length > 0 ? '1' : '0',
      },
    });
    const output = join(stage, 'dist/local-linux/atelier');
    const inventory = await verifyCandidate(output);
    const schemaVersion = z
      .int()
      .min(1)
      .parse(await smokeCandidate(join(output, 'atelier'), check));
    const existing: Candidate = { source: source.id, inventory, schemaVersion };
    await rename(output, candidate);
    await writeState(accepted, existing);
    return { tag, candidate, existing, reused: false };
  } finally {
    await rm(build, { recursive: true, force: true });
  }
}
